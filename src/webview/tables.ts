// 文書中の表を、その場でセルを編集できる表として表示する。
import { ChangeSet, EditorState, type Extension, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import MarkdownIt from "markdown-it";
import { type Heading, pipeToHtml, type Scan, scan } from "../document";
import { applyPipeOp, needsHtml, parsePipe } from "../pipe";
import { applyOp, minimalReplace, type Op, type Rect, TableError } from "../table";

interface CellSpec {
  tag: "td" | "th";
  r: number;
  c: number;
  rowspan: number;
  colspan: number;
  /** HTML表ではセルのHTML、Markdownの表ではセルのMarkdown。 */
  source: string;
  start: number;
  end: number;
}

interface TableSpec {
  kind: "html" | "pipe";
  /** 表示を置き換える範囲。行の先頭から末尾まで。 */
  from: number;
  to: number;
  /** <table> の位置。 */
  start: number;
  text: string;
  rows: CellSpec[][];
  width: number;
}

type Area = Rect;
type CellEl = HTMLTableCellElement;

const inline = new MarkdownIt({ html: true });
inline.validateLink = () => true;
inline.normalizeLink = (u) => u;

function readTables(text: string, found: Scan): TableSpec[] {
  const out: TableSpec[] = [];
  for (const { start, table } of found.html) {
    if (!table) continue;
    const from = text.lastIndexOf("\n", start - 1) + 1;
    const eol = text.indexOf("\n", table.end);
    const to = eol < 0 ? text.length : eol;
    if (text.slice(from, start).trim() || text.slice(table.end, to).trim()) continue;
    out.push({
      kind: "html", from, to, start, text: text.slice(from, to), width: table.width,
      rows: table.rows.map((row) => row.cells.map((c) => ({
        tag: c.tag, r: c.row, c: c.col, rowspan: c.rowspan, colspan: c.colspan,
        source: text.slice(c.innerStart, c.innerEnd), start: c.openEnd, end: c.closeStart,
      }))),
    });
  }
  for (const p of found.pipe) {
    try {
      const table = parsePipe(text, p.start, p.end);
      const eol = text.indexOf("\n", p.end);
      out.push({
        kind: "pipe", from: p.start, to: eol < 0 ? text.length : eol, start: p.start, text: text.slice(p.start, p.end), width: table.width,
        rows: table.rows.map((row, r) => Array.from({ length: table.width }, (_, c) => {
          const cell = row.cells[c];
          return { tag: r === 0 ? "th" : "td", r, c, rowspan: 1, colspan: 1, source: cell?.text ?? "", start: cell?.start ?? row.end, end: cell?.end ?? row.end };
        })),
      });
    } catch (e) {
      if (!(e instanceof TableError)) throw e;
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

interface TablesValue {
  headings: Heading[];
  tables: TableSpec[];
  deco: DecorationSet;
}

function compute(state: EditorState): TablesValue {
  const text = state.doc.toString();
  const found = scan(text);
  const tables = readTables(text, found);
  const ranges: Range<Decoration>[] = tables.map((t) => Decoration.replace({ widget: new TableWidget(t), block: true }).range(t.from, t.to));
  return { headings: found.headings, tables, deco: Decoration.set(ranges) };
}

export const tablesField = StateField.define<TablesValue>({
  create: compute,
  update: (value, tr) => (tr.docChanged ? compute(tr.state) : value),
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

const instances = new WeakMap<HTMLElement, TableDom>();

class TableWidget extends WidgetType {
  constructor(readonly spec: TableSpec) {
    super();
  }
  eq(o: TableWidget) {
    return o.spec.kind === this.spec.kind && o.spec.text === this.spec.text;
  }
  toDOM(view: EditorView) {
    return new TableDom(view, this.spec).dom;
  }
  updateDOM(dom: HTMLElement) {
    const t = instances.get(dom);
    if (!t || t.kind !== this.spec.kind) return false;
    t.update(this.spec);
    return true;
  }
  get estimatedHeight() {
    return this.spec.rows.length * 36;
  }
  ignoreEvent() {
    return true;
  }
}

interface Info {
  r: number;
  c: number;
  source: string;
}

/** いま編集している表。ツールバーが使う。 */
export let active: TableDom | undefined;
let onChange = () => {};
export const onActiveChange = (f: () => void) => (onChange = f);

export class TableDom {
  readonly dom = document.createElement("div");
  readonly kind: TableSpec["kind"];
  current: CellEl | undefined;
  picked: Area | undefined;
  private readonly table = document.createElement("table");
  private readonly info = new WeakMap<CellEl, Info>();
  private shape = "";
  private composing = false;
  private dragFrom: CellEl | undefined;

  constructor(private readonly view: EditorView, spec: TableSpec) {
    this.kind = spec.kind;
    this.dom.className = "table-box";
    this.dom.append(this.table);
    instances.set(this.dom, this);
    this.update(spec);
    this.listen();
  }

  // --- 表示 ---

  update(spec: TableSpec) {
    const shape = JSON.stringify(spec.rows.map((row) => row.map((c) => [c.tag, c.r, c.c, c.rowspan, c.colspan])));
    if (shape !== this.shape) {
      this.shape = shape;
      this.build(spec);
      return;
    }
    const cells = this.cells();
    spec.rows.flat().forEach((c, i) => {
      const el = cells[i];
      const old = this.info.get(el)!;
      if (old.source === c.source) return;
      old.source = c.source;
      if (el === document.activeElement && (this.composing || this.read(el) === c.source)) return;
      this.show(el, el === document.activeElement);
    });
  }

  private build(spec: TableSpec) {
    this.current = undefined;
    this.picked = undefined;
    this.table.replaceChildren();
    for (const row of spec.rows) {
      const tr = this.table.insertRow();
      for (const c of row) {
        const el = document.createElement(c.tag);
        el.rowSpan = c.rowspan;
        el.colSpan = c.colspan;
        el.setAttribute("contenteditable", "plaintext-only");
        el.spellcheck = false;
        this.info.set(el, { r: c.r, c: c.c, source: c.source });
        this.show(el, false);
        tr.append(el);
      }
    }
    onChange();
  }

  private show(el: CellEl, editing: boolean) {
    const { source } = this.info.get(el)!;
    if (this.kind === "html") el.innerHTML = source;
    else if (editing) el.textContent = source;
    else el.innerHTML = inline.renderInline(source);
  }

  /** 画面のセルの内容を、文書に書く形にする。 */
  private read(el: CellEl): string {
    const { source } = this.info.get(el)!;
    const plain = (s: string) => (/&nbsp;|\u00a0/.test(source) ? s : s.replace(/&nbsp;|\u00a0/g, " "));
    if (this.kind === "pipe") return plain(el.innerText).trim().replace(/\n/g, "<br>");
    return plain(el.innerHTML).replace(/^(\s|<br>)+$/, "").replace(/<br>$/, (s, at: number, all: string) => (all.slice(0, at).endsWith("<br>") ? "" : at > 0 ? "" : s)).trim();
  }

  // --- 文書への書き込み ---

  private spec(): TableSpec | undefined {
    if (!this.dom.isConnected) return undefined;
    const pos = this.view.posAtDOM(this.dom);
    return this.view.state.field(tablesField).tables.find((t) => t.from <= pos && pos <= t.to);
  }

  private write(change: (text: string, t: TableSpec) => string, userEvent: string): boolean {
    const t = this.spec();
    if (!t) return false;
    const before = this.view.state.doc.toString();
    let after: string;
    try {
      after = change(before, t);
    } catch (e) {
      if (!(e instanceof TableError)) throw e;
      notify(e.message);
      return false;
    }
    const edit = minimalReplace(before, after);
    if (!edit) return true;
    this.view.dispatch({ changes: { from: edit.start, to: edit.end, insert: edit.text }, selection: { anchor: t.from }, userEvent });
    return true;
  }

  private commit(el: CellEl) {
    if (this.composing || !this.info.has(el)) return;
    const i = this.info.get(el)!;
    const value = this.read(el);
    if (value === i.source || el.innerHTML === i.source) return;
    // 表示しただけのMarkdownのセルを、書き換えたと見なさない。
    if (this.kind === "pipe" && el !== this.current) return;
    this.write((s, t) => this.apply(s, t, { kind: "setCell", r: i.r, c: i.c, html: value }), "input.type");
  }

  private apply(text: string, t: TableSpec, op: Op): string {
    return t.kind === "html" ? applyOp(text, t.start, op) : applyPipeOp(text, t.start, t.start + t.text.length, op);
  }

  run(op: Op, focus?: { r: number; c: number }) {
    const pos = this.view.posAtDOM(this.dom);
    const ok = this.write((text, t) => {
      if (t.kind === "pipe" && needsHtml(op)) {
        const html = pipeToHtml(text, { start: t.start, end: t.start + t.text.length, line: 0, heading: "" });
        return applyOp(html, html.indexOf("<table>", t.start), op);
      }
      return this.apply(text, t, op);
    }, "input.table");
    if (ok && focus) focusTableAt(this.view, pos, focus.r, focus.c);
  }

  // --- セルの位置と選択 ---

  private cells(): CellEl[] {
    return [...this.table.querySelectorAll<CellEl>(":scope > tbody > tr > th, :scope > tbody > tr > td")];
  }

  private rectOf(el: CellEl): Area {
    const i = this.info.get(el)!;
    return { r1: i.r, c1: i.c, r2: i.r + el.rowSpan - 1, c2: i.c + el.colSpan - 1 };
  }

  target(): Area | undefined {
    return this.picked ?? (this.current?.isConnected ? this.rectOf(this.current) : undefined);
  }

  cellsIn(a: Area): CellEl[] {
    return this.cells().filter((el) => {
      const x = this.rectOf(el);
      return x.r1 <= a.r2 && x.r2 >= a.r1 && x.c1 <= a.c2 && x.c2 >= a.c1;
    });
  }

  private find(r: number, c: number): CellEl | undefined {
    return this.cellsIn({ r1: r, c1: c, r2: r, c2: c })[0];
  }

  focus(r: number, c: number, atEnd = true) {
    const el = this.find(r, c);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(!atEnd);
    const sel = getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  }

  get height() {
    return this.table.rows.length;
  }

  private pick(a: CellEl, b: CellEl) {
    const join = (x: Area, y: Area): Area => ({ r1: Math.min(x.r1, y.r1), c1: Math.min(x.c1, y.c1), r2: Math.max(x.r2, y.r2), c2: Math.max(x.c2, y.c2) });
    let area = join(this.rectOf(a), this.rectOf(b));
    for (;;) {
      const grown = this.cellsIn(area).map((el) => this.rectOf(el)).reduce(join, area);
      if (grown.r1 === area.r1 && grown.c1 === area.c1 && grown.r2 === area.r2 && grown.c2 === area.c2) break;
      area = grown;
    }
    this.picked = area;
    this.paint();
  }

  private unpick() {
    if (!this.picked) return;
    this.picked = undefined;
    this.paint();
  }

  private paint() {
    const on = new Set(this.picked ? this.cellsIn(this.picked) : []);
    for (const el of this.cells()) el.classList.toggle("picked", on.has(el));
    onChange();
  }

  /** 文書の位置にあるセルを見える所に出して、印を付ける。検索で使う。 */
  reveal(pos: number): boolean {
    const c = this.spec()?.rows.flat().find((x) => x.start <= pos && pos <= x.end);
    const el = c && this.find(c.r, c.c);
    if (!el) return false;
    document.querySelectorAll(".found").forEach((x) => x.classList.remove("found"));
    el.classList.add("found");
    el.scrollIntoView({ block: "center", inline: "nearest" });
    return true;
  }

  // --- 操作 ---

  private listen() {
    const at = (n: EventTarget | null): CellEl | undefined => {
      const el = n instanceof Node ? (n instanceof Element ? n : n.parentElement)?.closest<CellEl>("td, th") : undefined;
      return el && this.info.has(el) ? el : undefined;
    };
    const d = this.table;

    d.addEventListener("focusin", (e) => {
      const el = at(e.target);
      if (!el) return;
      const moved = el !== this.current;
      this.current = el;
      if (active !== this) active?.unpick();
      active = this;
      if (moved && this.kind === "pipe") {
        const { source } = this.info.get(el)!;
        // 装飾のないセルは表示と中身が同じなので、クリックした位置のカーソルを保つ。
        if (el.innerHTML !== source) this.show(el, true);
      }
      onChange();
    });
    d.addEventListener("focusout", (e) => {
      const el = at(e.target);
      if (!el) return;
      this.commit(el);
      if (this.kind === "pipe") this.show(el, false);
      if (!document.hasFocus()) return;
      if (this.current === el) this.current = undefined;
      const next = at(e.relatedTarget);
      if (!next) {
        this.unpick();
        if (active === this && !(e.relatedTarget instanceof Element && e.relatedTarget.closest("#bar"))) active = undefined;
      }
      onChange();
    });
    d.addEventListener("compositionstart", () => (this.composing = true));
    d.addEventListener("compositionend", (e) => {
      this.composing = false;
      const el = at(e.target);
      if (el) this.commit(el);
    });
    d.addEventListener("input", (e) => {
      this.unpick();
      const el = at(e.target);
      if (el) this.commit(el);
    });

    d.addEventListener("mousedown", (e) => {
      const el = at(e.target);
      if (!el || e.button !== 0) return;
      if (e.shiftKey && this.current && this.current !== el) {
        e.preventDefault();
        this.pick(this.current, el);
        return;
      }
      this.unpick();
      this.dragFrom = el;
      const up = () => {
        window.removeEventListener("mouseup", up);
        if (this.picked) this.dragFrom?.focus({ preventScroll: true });
        this.dragFrom = undefined;
        d.classList.remove("picking");
      };
      window.addEventListener("mouseup", up);
    });
    d.addEventListener("mouseover", (e) => {
      const el = at(e.target);
      if (!this.dragFrom || !el || (el === this.dragFrom && !this.picked)) return;
      d.classList.add("picking");
      getSelection()?.removeAllRanges();
      this.pick(this.dragFrom, el);
    });

    d.addEventListener("keydown", (e) => {
      const el = at(e.target);
      if (el && !e.isComposing && e.keyCode !== 229 && this.key(e, el)) e.preventDefault();
    });
    d.addEventListener("copy", (e) => this.copy(e));
    d.addEventListener("cut", (e) => {
      if (!this.picked) return;
      this.copy(e);
      this.run({ kind: "clear", rect: this.picked });
    });
    d.addEventListener("paste", (e) => {
      const el = at(e.target);
      const text = e.clipboardData?.getData("text/plain").replace(/\r\n?/g, "\n").replace(/\n$/, "");
      if (el && text) {
        e.preventDefault();
        this.paste(el, text);
      }
    });
  }

  private key(e: KeyboardEvent, el: CellEl): boolean {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const x = this.rectOf(el);
    if (mod && key === "enter") return this.addRow(!e.shiftKey), true;
    if (mod && key === "e") return this.wrap("code"), true;
    if (mod && key === "b") return this.wrap("strong"), true;
    if (mod && key === "k") return this.wrap("a"), true;
    if (mod || e.altKey) return false;
    if (e.key === "Tab") {
      const cells = this.cells();
      const next = cells[cells.indexOf(el) + (e.shiftKey ? -1 : 1)];
      if (next) {
        const i = this.info.get(next)!;
        this.focus(i.r, i.c);
      } else if (!e.shiftKey) this.run({ kind: "insertRow", r: this.height - 1, after: true }, { r: this.height, c: 0 });
      return true;
    }
    if (e.key === "Enter") {
      if (e.shiftKey) this.lineBreak(el);
      else this.vertical(x, 1);
      return true;
    }
    if (e.key === "Escape") return this.unpick(), true;
    if (this.picked && (e.key === "Delete" || e.key === "Backspace")) return this.run({ kind: "clear", rect: this.picked }), true;
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && atEdge(el, e.key === "ArrowUp")) {
      this.vertical(x, e.key === "ArrowUp" ? -1 : 1);
      return true;
    }
    return false;
  }

  /** 上下のセルへ移る。表の端では、本文へ抜ける。 */
  private vertical(x: Area, delta: 1 | -1) {
    const r = delta === 1 ? x.r2 + 1 : x.r1 - 1;
    if (r >= 0 && r < this.height) return this.focus(r, x.c1);
    const t = this.spec();
    if (!t) return;
    const { doc } = this.view.state;
    if (delta === 1) {
      const last = doc.lineAt(t.to).number;
      if (last === doc.lines) this.view.dispatch({ changes: { from: t.to, insert: "\n\n" }, selection: { anchor: t.to + 2 }, scrollIntoView: true });
      else {
        // 表のすぐ下の空行は、表と本文を分けるためのものなので、その次の行へ移る。
        const next = doc.line(last + 1);
        const to = next.length === 0 && last + 2 <= doc.lines ? doc.line(last + 2) : next;
        this.view.dispatch({ selection: { anchor: to.from }, scrollIntoView: true });
      }
    } else if (t.from === 0) this.view.dispatch({ changes: { from: 0, insert: "\n\n" }, selection: { anchor: 0 } });
    else this.view.dispatch({ selection: { anchor: t.from - 1 }, scrollIntoView: true });
    this.view.focus();
  }

  addRow(after: boolean) {
    const a = this.target();
    if (!a) return;
    const r = after ? a.r2 : a.r1;
    this.run({ kind: "insertRow", r, after }, { r: after ? r + 1 : r, c: a.c1 });
  }

  addCol(after: boolean) {
    const a = this.target();
    if (!a) return;
    const c = after ? a.c2 : a.c1;
    this.run({ kind: "insertCol", c, after }, { r: a.r1, c: after ? c + 1 : c });
  }

  private lineBreak(el: CellEl) {
    if (this.kind === "pipe") {
      insertAtCaret(document.createTextNode("<br>"));
    } else {
      const br = document.createElement("br");
      insertAtCaret(br);
      // セルの末尾の <br> は1つでは改行として見えないので、もう1つ置く。保存する内容からは外れる。
      const rest = document.createRange();
      rest.setStartAfter(br);
      rest.setEndAfter(el.lastChild!);
      if (!rest.toString() && !rest.cloneContents().querySelector("br, img")) br.after(document.createElement("br"));
    }
    this.commit(el);
  }

  wrap(tag: "code" | "strong" | "a") {
    const el = this.current;
    const sel = getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    if (this.kind === "pipe") {
      const text = range.toString();
      const [a, b] = tag === "code" ? ["`", "`"] : tag === "strong" ? ["**", "**"] : ["[", "](url)"];
      insertAtCaret(document.createTextNode(a + text + b));
      return this.commit(el);
    }
    const node = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode!.parentElement!;
    const inside = node.closest(tag === "strong" ? "strong, b" : tag);
    if (inside && el.contains(inside)) {
      if (inside instanceof HTMLAnchorElement) return this.askLink(el, inside);
      inside.replaceWith(...inside.childNodes);
      return this.commit(el);
    }
    if (range.collapsed) return notify("先に文字を選択してください。");
    const wrapper = document.createElement(tag);
    if (wrapper instanceof HTMLAnchorElement) {
      wrapper.setAttribute("href", "");
      wrapper.append(range.extractContents());
      range.insertNode(wrapper);
      return this.askLink(el, wrapper);
    }
    wrapper.append(range.extractContents());
    range.insertNode(wrapper);
    sel.selectAllChildren(wrapper);
    this.commit(el);
  }

  /** リンク先を尋ねる。空にするとリンクを外す。 */
  private askLink(el: CellEl, a: HTMLAnchorElement) {
    const { r, c } = this.info.get(el)!;
    const old = a.getAttribute("href") ?? "";
    ask("リンク先", old, (href) => {
      const value = href ?? old;
      if (value) a.setAttribute("href", value);
      else a.replaceWith(...a.childNodes);
      this.current = el;
      this.commit(el);
      this.focus(r, c);
    });
  }

  private copy(e: ClipboardEvent) {
    if (!this.picked) return;
    e.preventDefault();
    const area = this.picked;
    const rows: CellEl[][] = Array.from({ length: area.r2 - area.r1 + 1 }, () => []);
    for (const el of this.cellsIn(area)) rows[Math.max(0, this.rectOf(el).r1 - area.r1)].push(el);
    const plain = (el: CellEl) => el.innerText.trim().replace(/[\t\n]+/g, " ");
    e.clipboardData!.setData("text/plain", rows.map((r) => r.map(plain).join("\t")).join("\n"));
    const html = rows.map((r) => `<tr>${r.map((el) => `<${el.localName}>${el.innerHTML}</${el.localName}>`).join("")}</tr>`).join("");
    e.clipboardData!.setData("text/html", `<table>${html}</table>`);
  }

  private paste(el: CellEl, text: string) {
    if (text.includes("\t")) {
      const a = this.picked ?? this.rectOf(el);
      const encode = (s: string) => (this.kind === "html" ? s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : s);
      this.run({ kind: "fill", r: a.r1, c: a.c1, data: text.split("\n").map((l) => l.split("\t").map(encode)) }, { r: a.r1, c: a.c1 });
      return;
    }
    const box = document.createDocumentFragment();
    text.split("\n").forEach((l, i) => {
      if (i > 0) box.append(this.kind === "html" ? document.createElement("br") : "<br>");
      if (l) box.append(l);
    });
    insertAtCaret(box);
    this.commit(el);
  }
}

function insertAtCaret(node: Node) {
  const sel = getSelection()!;
  if (sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  range.insertNode(node);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

/** カーソルがセルの最初の行（最後の行）にあるか。 */
function atEdge(el: CellEl, up: boolean): boolean {
  const sel = getSelection()!;
  if (sel.rangeCount === 0 || !sel.isCollapsed) return false;
  const caret = sel.getRangeAt(0).getClientRects()[0];
  if (!caret) return true;
  const all = document.createRange();
  all.selectNodeContents(el);
  const box = all.getBoundingClientRect();
  return up ? caret.top - box.top < caret.height * 0.8 : box.bottom - caret.bottom < caret.height * 0.8;
}

function domAt(view: EditorView, pos: number): TableDom | undefined {
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>(".table-box")) {
    const p = view.posAtDOM(el);
    const t = view.state.field(tablesField).tables.find((x) => x.from <= p && p <= x.to);
    if (t && t.from <= pos && pos <= t.to) return instances.get(el);
  }
  return undefined;
}

export function tableAt(state: EditorState, pos: number): TableSpec | undefined {
  return state.field(tablesField).tables.find((t) => t.from <= pos && pos <= t.to);
}

export function focusTableAt(view: EditorView, pos: number, r: number, c: number, atEnd = true) {
  const go = () => {
    const t = domAt(view, pos);
    t?.focus(r < 0 ? t.height - 1 : r, c, atEnd);
    return !!t;
  };
  if (go()) return;
  view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
  view.requestMeasure({ read: () => {}, write: () => void setTimeout(go) });
}

let notify: (message: string) => void = () => {};
let ask: (label: string, value: string, done: (value: string | undefined) => void) => void = () => {};
export const setDialogs = (n: typeof notify, a: typeof ask) => {
  notify = n;
  ask = a;
};

/** 表のすぐ下に書くと表の一部になってしまうので、書き始めたときに空行を挟む。 */
const separate = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent("input.type") || tr.isUserEvent("input.paste"))) return tr;
  const { doc } = tr.startState;
  let at = -1;
  tr.changes.iterChanges((from, to, _a, _b, insert) => {
    const line = doc.lineAt(from);
    if (from !== to || line.length > 0 || line.number === 1 || insert.toString().trim() === "") return;
    if (tr.startState.field(tablesField).tables.some((t) => t.to === line.from - 1)) at = line.from;
  });
  return at < 0 ? tr : [{ changes: { from: at, insert: "\n" } }, { changes: tr.changes.map(ChangeSet.of([{ from: at, insert: "\n" }], doc.length)), selection: { anchor: tr.newSelection.main.head + 1 }, sequential: true, userEvent: "input.type", scrollIntoView: true }];
});

/** 本文のカーソルが表に入ったら、セルの編集に移る。表の中の位置へのスクロールは、そのセルを見せる。 */
export const tables: Extension = [
  tablesField,
  separate,
  EditorView.updateListener.of((u) => {
    if (!u.selectionSet || !u.view.hasFocus || u.transactions.some((t) => t.isUserEvent("select.search") || t.isUserEvent("undo") || t.isUserEvent("redo"))) return;
    const { main } = u.state.selection;
    const t = main.empty ? tableAt(u.state, main.head) : undefined;
    if (!t || u.transactions.some((x) => x.isUserEvent("input"))) return;
    const fromBelow = u.startState.selection.main.head > t.to;
    setTimeout(() => focusTableAt(u.view, t.from, fromBelow ? -1 : 0, 0, fromBelow));
  }),
  EditorView.scrollHandler.of((view, range) => {
    if (range.empty && !active) return false;
    if (!tableAt(view.state, range.from)) return false;
    const t = domAt(view, range.from);
    if (t && range.empty) return true;
    if (t) return t.reveal(range.from);
    view.requestMeasure({ read: () => {}, write: () => void setTimeout(() => domAt(view, range.from)?.reveal(range.from)) });
    return false;
  }),
];
