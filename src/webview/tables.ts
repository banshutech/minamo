// 文書の中の表を、セルを編集できる表(grid.ts)に置き換えて表示する。
import { ensureSyntaxTree } from "@codemirror/language";
import { ChangeSet, EditorState, type Extension, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { type Drawing, type Heading, type Scan, scan } from "../document";
import { parsePipe } from "../pipe";
import { minimalReplace, TableError } from "../table";
import { notify } from "./dialogs";
import { formats, type Place } from "./formats";
import { active, type CellSpec, Grid, type GridHost } from "./grid";
import { addGrips } from "./grips";
import { files } from "./host";
import { targets } from "./links";

type Cell = CellSpec & Place;

interface TableSpec extends Place {
  kind: keyof typeof formats;
  /** 表示を置き換える範囲。行の先頭から末尾まで。 */
  from: number;
  to: number;
  text: string;
  rows: Cell[][];
}

function readTables(text: string, found: Scan): TableSpec[] {
  const out: TableSpec[] = [];
  const add = (kind: TableSpec["kind"], start: number, end: number, rows: Cell[][]) => {
    const from = text.lastIndexOf("\n", start - 1) + 1;
    const eol = text.indexOf("\n", end);
    const to = eol < 0 ? text.length : eol;
    // 同じ行にほかの文字があるときは、それを隠さないよう、ソースのまま見せる。
    if (!text.slice(from, start).trim() && !text.slice(end, to).trim()) out.push({ kind, start, end, from, to, text: text.slice(from, to), rows });
  };
  for (const { start, table } of found.html) {
    if (!table) continue;
    add("html", start, table.end, table.rows.map((row) => row.cells.map((c) => ({
      tag: c.tag, r: c.row, c: c.col, rowspan: c.rowspan, colspan: c.colspan,
      source: text.slice(c.innerStart, c.innerEnd), start: c.openEnd, end: c.closeStart,
    }))));
  }
  for (const { start, end } of found.pipe) {
    try {
      const table = parsePipe(text, start, end);
      add("pipe", start, end, table.rows.map((row, r) => Array.from({ length: table.width }, (_, c) => {
        const { text: source, ...place } = row.cells[c] ?? { text: "", start: row.end, end: row.end };
        return { tag: r === 0 ? "th" : "td", r, c, rowspan: 1, colspan: 1, source, ...place };
      })));
    } catch (e) {
      if (!(e instanceof TableError)) throw e;
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

interface Structure {
  headings: Heading[];
  drawings: Drawing[];
  tables: TableSpec[];
  deco: DecorationSet;
}

function read(state: EditorState): Structure {
  const text = state.doc.toString();
  // 本文の装飾と同じ構文木を使う。変わった所だけ読み直されるので、毎回すべてを解析するより速い。
  const found = scan(text, ensureSyntaxTree(state, state.doc.length, 1000) ?? undefined);
  const tables = readTables(text, found);
  const deco = Decoration.set(tables.map((t) => Decoration.replace({ widget: new TableWidget(t), block: true }).range(t.from, t.to)));
  return { headings: found.headings, drawings: found.drawings, tables, deco };
}

/** 文書の中の見出しと表、数式と図。 */
export const structure = StateField.define<Structure>({
  create: read,
  update: (value, tr) => (tr.docChanged ? read(tr.state) : value),
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

export const tableAt = (state: EditorState, pos: number) => state.field(structure).tables.find((t) => t.from <= pos && pos <= t.to);

const grids = new WeakMap<HTMLElement, { grid: Grid; kind: TableSpec["kind"] }>();

class TableWidget extends WidgetType {
  constructor(readonly spec: TableSpec) {
    super();
  }
  eq(o: TableWidget) {
    return o.spec.kind === this.spec.kind && o.spec.text === this.spec.text;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("div");
    box.className = "table-box";
    const { kind, rows } = this.spec;
    const grid = new Grid(formats[kind], gridHost(view, box), rows);
    box.append(grid.dom);
    addGrips(box, grid);
    grids.set(box, { grid, kind });
    return box;
  }
  updateDOM(box: HTMLElement) {
    const old = grids.get(box);
    if (old?.kind !== this.spec.kind) return false;
    old.grid.update(this.spec.rows);
    return true;
  }
  get estimatedHeight() {
    return this.spec.rows.length * 36;
  }
  ignoreEvent() {
    return true;
  }
}

function gridHost(view: EditorView, box: HTMLElement): GridHost {
  const spec = () => (box.isConnected ? tableAt(view.state, view.posAtDOM(box)) : undefined);
  let from = 0;
  return {
    apply(op, typing) {
      const t = spec();
      if (!t) return false;
      from = t.from;
      const before = view.state.doc.toString();
      try {
        const edit = minimalReplace(before, formats[t.kind].apply(before, t, op));
        if (edit) {
          view.dispatch({
            changes: { from: edit.start, to: edit.end, insert: edit.text },
            selection: { anchor: from },
            userEvent: typing ? "input.type" : "input.table",
          });
        }
        return true;
      } catch (e) {
        if (!(e instanceof TableError)) throw e;
        notify(e.message);
        return false;
      }
    },
    focusCell: (r, c) => focusTable(view, from, (grid) => grid.focus(r, c)),
    leave(direction) {
      const t = spec();
      if (!t) return;
      const { doc } = view.state;
      const move = (anchor: number, insertAt?: number) => {
        view.dispatch({ changes: insertAt === undefined ? [] : { from: insertAt, insert: "\n\n" }, selection: { anchor }, scrollIntoView: true });
        view.focus();
      };
      if (direction === -1) {
        if (t.from === 0) move(0, 0);
        else move(t.from - 1);
        return;
      }
      const last = doc.lineAt(t.to).number;
      if (last === doc.lines) return move(t.to + 2, t.to);
      // 表のすぐ下の空行は、表と本文を分けるためのものなので、その次の行へ移る。
      const next = doc.line(last + 1);
      move(next.length === 0 && last + 2 <= doc.lines ? doc.line(last + 2).from : next.from);
    },
    linkTargets: () => targets(view.state.field(structure).headings, files),
  };
}

function gridAt(view: EditorView, pos: number): Grid | undefined {
  const t = tableAt(view.state, pos);
  const box = t && [...view.contentDOM.querySelectorAll<HTMLElement>(".table-box")].find((el) => tableAt(view.state, view.posAtDOM(el)) === t);
  return box && grids.get(box)?.grid;
}

/** pos にある表に対して行う。まだ画面に描かれていなければ、描かれてから行う。 */
export function focusTable(view: EditorView, pos: number, run: (grid: Grid) => void) {
  const grid = gridAt(view, pos);
  if (grid) return run(grid);
  view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
  afterDraw(view, () => {
    const drawn = gridAt(view, pos);
    if (drawn) run(drawn);
  });
}

/** pos が表の中なら、そのセルを編集する。 */
export function enterTable(view: EditorView, pos: number): boolean {
  const cell = tableAt(view.state, pos)?.rows.flat().find((c) => c.start <= pos && pos <= c.end);
  if (cell) focusTable(view, pos, (grid) => grid.focus(cell.r, cell.c));
  return !!cell;
}

const afterDraw = (view: EditorView, run: () => void) => view.requestMeasure({ read: () => {}, write: () => void setTimeout(run) });

/** 表のすぐ下に書くと表の一部になってしまうので、書き始めたときに空行を挟む。 */
const separate = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent("input.type") || tr.isUserEvent("input.paste"))) return tr;
  const { doc } = tr.startState;
  let at = -1;
  tr.changes.iterChanges((from, to, _a, _b, insert) => {
    const line = doc.lineAt(from);
    if (from === to && line.length === 0 && line.number > 1 && insert.toString().trim() && tableAt(tr.startState, line.from - 1)) at = line.from;
  });
  if (at < 0) return tr;
  const gap = ChangeSet.of([{ from: at, insert: "\n" }], doc.length);
  return [{ changes: gap }, { changes: tr.changes.map(gap), selection: { anchor: tr.newSelection.main.head + 1 }, sequential: true, userEvent: "input.type", scrollIntoView: true }];
});

/** 本文のカーソルが表に入ったら、セルの編集に移る。 */
const enter = EditorView.updateListener.of((u) => {
  const { main } = u.state.selection;
  if (!u.selectionSet || !main.empty || !u.view.hasFocus) return;
  if (u.transactions.some((t) => ["select.search", "undo", "redo", "input"].some((e) => t.isUserEvent(e)))) return;
  const t = tableAt(u.state, main.head);
  if (!t) return;
  const fromBelow = u.startState.selection.main.head > t.to;
  setTimeout(() => focusTable(u.view, t.from, (grid) => grid.focus(fromBelow ? grid.height - 1 : 0, 0, fromBelow)));
});

/** 表の中の位置へスクロールするときは、表の先頭ではなく、そのセルを見せる。 */
const scroll = EditorView.scrollHandler.of((view, range) => {
  const t = tableAt(view.state, range.from);
  if (!t) return false;
  // セルの編集による移動。セルの側でスクロールしている。
  if (range.empty) return !!active;
  const reveal = () => {
    const now = tableAt(view.state, range.from);
    const cell = now?.rows.flat().find((c) => c.start <= range.from && range.from <= c.end);
    const grid = gridAt(view, range.from);
    if (cell) grid?.reveal(cell.r, cell.c);
    return !!grid;
  };
  if (reveal()) return true;
  afterDraw(view, reveal);
  return false;
});

export const tables: Extension = [structure, separate, enter, scroll];
