import { pastedUrl } from '../url';
import { canMove, type Move, type Op, type Rect } from '../table';
import { ask, type Choice, notify } from './dialogs';
import { drawFormulas, undrawn } from './draw';
import type { Format, Tag } from './formats';
import { asWritten, freshen } from './pictures';

export interface CellSpec {
  tag: 'td' | 'th';
  r: number;
  c: number;
  rowspan: number;
  colspan: number;
  source: string;
}

export interface GridHost {
  apply(op: Op, typing: boolean): boolean;
  focusCell(r: number, c: number): void;
  leave(direction: -1 | 1): void;
  linkTargets(): Promise<Choice[]>;
}

type CellEl = HTMLTableCellElement;

const MOVES: Record<string, [Move['kind'], -1 | 1]> = {
  ArrowUp: ['moveRows', -1],
  ArrowDown: ['moveRows', 1],
  ArrowLeft: ['moveCols', -1],
  ArrowRight: ['moveCols', 1],
};

const SAME: Record<Tag, string> = {
  strong: 'strong, b',
  em: 'em, i',
  del: 'del, s, strike',
  code: 'code',
  a: 'a',
};

let active: Grid | undefined;
export const activeGrid = (): Grid | undefined => active;
const listeners: Array<() => void> = [];
const changed = () => {
  for (const f of listeners) f();
};
const activate = (grid: Grid | undefined) => (active = grid);
export const onActiveChange = (f: () => void): void => void listeners.push(f);

export class Grid {
  readonly dom = document.createElement('table');
  private readonly specs = new WeakMap<CellEl, CellSpec>();
  private shape = '';
  private current: CellEl | undefined;
  private picked: Rect | undefined;
  private dragFrom: CellEl | undefined;
  private composing = false;

  constructor(
    private readonly format: Format,
    private readonly host: GridHost,
    rows: CellSpec[][],
  ) {
    this.update(rows);
    this.listen();
  }

  get height(): number {
    return this.dom.rows.length;
  }

  get width(): number {
    return Math.max(...this.cells().map((el) => this.rectOf(el).c2 + 1));
  }

  update(rows: CellSpec[][]): void {
    const shape = JSON.stringify(
      rows.map((row) => row.map((c) => [c.tag, c.r, c.c, c.rowspan, c.colspan])),
    );
    if (shape !== this.shape) {
      this.shape = shape;
      this.build(rows);
      return;
    }
    const cells = this.cells();
    rows.flat().forEach((spec, i) => {
      const el = cells[i];
      const same = this.specs.get(el)!.source === spec.source;
      this.specs.set(el, spec);
      const editing = el === document.activeElement;
      if (same || (editing && (this.composing || this.read(el) === spec.source))) return;
      this.show(el, editing);
    });
  }

  private build(rows: CellSpec[][]) {
    this.current = undefined;
    this.picked = undefined;
    this.dom.replaceChildren();
    for (const row of rows) {
      const tr = this.dom.insertRow();
      for (const spec of row) {
        const el = document.createElement(spec.tag);
        el.rowSpan = spec.rowspan;
        el.colSpan = spec.colspan;
        el.setAttribute('contenteditable', 'plaintext-only');
        el.spellcheck = false;
        this.specs.set(el, spec);
        this.show(el, false);
        tr.append(el);
      }
    }
    changed();
  }

  private show(el: CellEl, editing: boolean) {
    const { source } = this.specs.get(el)!;
    el.innerHTML = editing ? this.format.edit(source) : this.format.view(source);
    freshen(el);
    if (!editing) drawFormulas(el);
  }

  private swap(el: CellEl, editing: boolean) {
    const { source } = this.specs.get(el)!;
    if (this.format.view(source) !== this.format.edit(source)) this.show(el, editing);
  }

  private read(el: CellEl): string {
    const text = this.format.read(el);
    const writtenInSource = /&nbsp;|\u00a0/.test(this.specs.get(el)!.source);
    return writtenInSource ? text : text.replace(/&nbsp;|\u00a0/g, ' ').trim();
  }

  private commit(el: CellEl) {
    if (this.composing) return;
    const { r, c, source } = this.specs.get(el)!;
    const html = this.read(el);
    if (html !== source) this.host.apply({ kind: 'setCell', r, c, html }, true);
  }

  private cells(): CellEl[] {
    return [...this.dom.querySelectorAll<CellEl>(':scope > tbody > tr > :is(td, th)')];
  }

  cellOf(target: EventTarget | null): CellEl | undefined {
    const from =
      target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    const el = from?.closest<CellEl>('td, th');
    return el && this.specs.has(el) ? el : undefined;
  }

  rectOf(el: CellEl): Rect {
    const { r, c, rowspan, colspan } = this.specs.get(el)!;
    return { r1: r, c1: c, r2: r + rowspan - 1, c2: c + colspan - 1 };
  }

  private cellsIn(a: Rect): CellEl[] {
    return this.cells().filter((el) => {
      const b = this.rectOf(el);
      return b.r1 <= a.r2 && b.r2 >= a.r1 && b.c1 <= a.c2 && b.c2 >= a.c1;
    });
  }

  private at(r: number, c: number): CellEl | undefined {
    return this.cellsIn({ r1: r, c1: c, r2: r, c2: c })[0];
  }

  get target(): Rect | undefined {
    return this.picked ?? (this.current?.isConnected ? this.rectOf(this.current) : undefined);
  }

  get cell(): HTMLElement | undefined {
    return this.current?.isConnected ? this.current : undefined;
  }

  get canMerge(): boolean {
    return !!this.picked && this.cellsIn(this.picked).length > 1;
  }

  get canSplit(): boolean {
    const cells = this.target ? this.cellsIn(this.target) : [];
    return cells.length === 1 && (cells[0].rowSpan > 1 || cells[0].colSpan > 1);
  }

  focus(r: number, c: number, atEnd = true): void {
    const el = this.at(r, c);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(!atEnd);
    select(range);
  }

  reveal(r: number, c: number): void {
    document.querySelectorAll('.found').forEach((el) => el.classList.remove('found'));
    const el = this.at(r, c);
    el?.classList.add('found');
    el?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  private pick(a: CellEl, b: CellEl) {
    const join = (x: Rect, y: Rect): Rect => ({
      r1: Math.min(x.r1, y.r1),
      c1: Math.min(x.c1, y.c1),
      r2: Math.max(x.r2, y.r2),
      c2: Math.max(x.c2, y.c2),
    });
    let area = join(this.rectOf(a), this.rectOf(b));
    for (let size = 0; size !== this.cellsIn(area).length;) {
      const cells = this.cellsIn(area);
      size = cells.length;
      area = cells.map((el) => this.rectOf(el)).reduce(join, area);
    }
    this.setPicked(area);
  }

  pickLine(kind: Move['kind'], cell: Rect): void {
    this.focus(cell.r1, cell.c1);
    this.setPicked(
      kind === 'moveRows'
        ? { ...cell, c1: 0, c2: this.width - 1 }
        : { ...cell, r1: 0, r2: this.height - 1 },
    );
  }

  private setPicked(area: Rect | undefined) {
    if (!area && !this.picked) return;
    this.picked = area;
    const on = new Set(area ? this.cellsIn(area) : []);
    for (const el of this.cells()) el.classList.toggle('picked', on.has(el));
    changed();
  }

  private run(op: Op, r: number, c: number) {
    if (this.host.apply(op, false)) this.host.focusCell(r, c);
  }

  addRow(after: boolean): void {
    const a = this.target;
    if (!a) return;
    const r = after ? a.r2 : a.r1;
    this.run({ kind: 'insertRow', r, after }, after ? r + 1 : r, a.c1);
  }

  addCol(after: boolean): void {
    const a = this.target;
    if (!a) return;
    const c = after ? a.c2 : a.c1;
    this.run({ kind: 'insertCol', c, after }, a.r1, after ? c + 1 : c);
  }

  deleteRows(): void {
    const a = this.target;
    if (a) this.run({ kind: 'deleteRows', r1: a.r1, r2: a.r2 }, Math.max(0, a.r1 - 1), a.c1);
  }

  deleteCols(): void {
    const a = this.target;
    if (a) this.run({ kind: 'deleteCols', c1: a.c1, c2: a.c2 }, a.r1, Math.max(0, a.c1 - 1));
  }

  canMove(kind: Move['kind'], first: number, last: number, to: number): boolean {
    const spans = this.cells().map((el): [number, number] => {
      const { r1, r2, c1, c2 } = this.rectOf(el);
      return kind === 'moveRows' ? [r1, r2] : [c1, c2];
    });
    return canMove(spans, { first, last, to });
  }

  move(kind: Move['kind'], first: number, last: number, to: number): void {
    const a = this.current && this.rectOf(this.current);
    const start = to <= first ? to : to - (last - first + 1);
    const [r, c] = kind === 'moveRows' ? [start, a?.c1 ?? 0] : [a?.r1 ?? 0, start];
    this.run({ kind, first, last, to }, r, c);
  }

  private nudge(kind: Move['kind'], direction: -1 | 1) {
    const a = this.target;
    if (!a) return;
    const [first, last, size] =
      kind === 'moveRows' ? [a.r1, a.r2, this.height] : [a.c1, a.c2, this.width];
    for (let to = direction === 1 ? last + 2 : first - 1; to >= 0 && to <= size; to += direction) {
      if (this.canMove(kind, first, last, to)) return this.move(kind, first, last, to);
    }
  }

  merge(): void {
    const a = this.target;
    if (a) this.run({ kind: 'merge', rect: a }, a.r1, a.c1);
  }

  split(): void {
    const a = this.target;
    if (a) this.run({ kind: 'split', r: a.r1, c: a.c1 }, a.r1, a.c1);
  }

  toggleHeader(): void {
    const a = this.target;
    if (a) this.run({ kind: 'toggleHeader', rect: a }, a.r1, a.c1);
  }

  private clear(a: Rect) {
    this.run({ kind: 'clear', rect: a }, a.r1, a.c1);
  }

  wrap(tag: Tag): void {
    const el = this.current;
    const selection = getSelection();
    if (!el || !selection?.rangeCount || !el.contains(selection.anchorNode)) return;
    const range = selection.getRangeAt(0);
    const { marks } = this.format;
    if (marks) {
      insertAtCaret(document.createTextNode(marks[tag][0] + range.toString() + marks[tag][1]));
      this.commit(el);
      return;
    }
    const node =
      selection.anchorNode instanceof Element
        ? selection.anchorNode
        : selection.anchorNode!.parentElement!;
    const outer = node.closest(SAME[tag]);
    if (outer && el.contains(outer)) {
      if (tag === 'a') void this.editLink(el, outer);
      else {
        outer.replaceWith(...outer.childNodes);
        this.commit(el);
      }
      return;
    }
    if (range.collapsed) {
      notify('先に文字を選択してください。');
      return;
    }
    const wrapper = document.createElement(tag);
    wrapper.append(range.extractContents());
    range.insertNode(wrapper);
    if (tag === 'a') void this.editLink(el, wrapper);
    else {
      getSelection()!.selectAllChildren(wrapper);
      this.commit(el);
    }
  }

  private async editLink(el: CellEl, a: Element) {
    const { r, c } = this.specs.get(el)!;
    const old = a.getAttribute('href') ?? '';
    const href = (await ask('リンク先', old, this.host.linkTargets())) ?? old;
    if (href) a.setAttribute('href', href);
    else a.replaceWith(...a.childNodes);
    this.commit(el);
    this.focus(r, c);
  }

  private lineBreak(el: CellEl) {
    const node = this.format.lineBreak();
    insertAtCaret(node);
    if (node instanceof Element && isLastVisible(node, el)) node.after(this.format.lineBreak());
    this.commit(el);
  }

  private listen() {
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      run: (e: HTMLElementEventMap[K], el: CellEl) => void,
    ) =>
      this.dom.addEventListener(type, (e) => {
        const el = this.cellOf(e.target);
        if (el) run(e, el);
      });

    on('focusin', (_, el) => {
      if (active !== this) active?.setPicked(undefined);
      activate(this);
      if (el !== this.current) this.swap(el, true);
      this.current = el;
      changed();
    });
    on('focusout', (e, el) => {
      const windowSwitched = document.activeElement === el;
      if (windowSwitched) return;
      this.swap(el, false);
      this.current = undefined;
      const to = e.relatedTarget;
      if (!this.cellOf(to)) {
        this.setPicked(undefined);
        if (active === this) activate(undefined);
      }
      changed();
    });
    on('compositionstart', () => (this.composing = true));
    on('compositionend', (_, el) => {
      this.composing = false;
      this.commit(el);
    });
    on('input', (_, el) => {
      this.setPicked(undefined);
      this.commit(el);
    });
    on('keydown', (e, el) => {
      if (!e.isComposing && e.keyCode !== 229 && this.key(e, el)) e.preventDefault();
    });

    on('mousedown', (e, el) => {
      if (e.button !== 0) return;
      if (e.shiftKey && this.current && this.current !== el) {
        e.preventDefault();
        this.pick(this.current, el);
        return;
      }
      this.setPicked(undefined);
      this.dragFrom = el;
      window.addEventListener(
        'mouseup',
        () => {
          if (this.picked) this.dragFrom?.focus({ preventScroll: true });
          this.dragFrom = undefined;
          this.dom.classList.remove('picking');
        },
        { once: true },
      );
    });
    on('mouseover', (_, el) => {
      if (!this.dragFrom || (el === this.dragFrom && !this.picked)) return;
      this.dom.classList.add('picking');
      getSelection()?.removeAllRanges();
      this.pick(this.dragFrom, el);
    });

    on('copy', (e) => this.copy(e));
    on('cut', (e) => {
      const area = this.picked;
      if (!area) return;
      this.copy(e);
      this.clear(area);
    });
    on('paste', (e, el) => {
      const text = e.clipboardData
        ?.getData('text/plain')
        .replace(/\r\n?/g, '\n')
        .replace(/\n$/, '');
      if (!text) return;
      e.preventDefault();
      this.paste(el, text);
    });
  }

  private key(e: KeyboardEvent, el: CellEl): boolean {
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === 'enter') this.addRow(!e.shiftKey);
      else if (key === 'e') this.wrap('code');
      else if (key === 'b') this.wrap('strong');
      else if (key === 'i') this.wrap('em');
      else if (key === 'k') this.wrap('a');
      else return false;
      return true;
    }
    if (e.altKey) {
      const [kind, direction] = MOVES[e.key] ?? [];
      if (!kind || !direction || e.shiftKey) return false;
      this.nudge(kind, direction);
      return true;
    }
    switch (e.key) {
      case 'Tab':
        this.step(el, e.shiftKey ? -1 : 1);
        return true;
      case 'Enter':
        if (e.shiftKey) this.lineBreak(el);
        else this.vertical(el, 1);
        return true;
      case 'Escape':
        this.setPicked(undefined);
        return true;
      case 'Delete':
      case 'Backspace':
        if (!this.picked) return false;
        this.clear(this.picked);
        return true;
      case 'ArrowUp':
      case 'ArrowDown': {
        const up = e.key === 'ArrowUp';
        if (e.shiftKey || !atEdge(el, up)) return false;
        this.vertical(el, up ? -1 : 1);
        return true;
      }
      default:
        return false;
    }
  }

  private step(el: CellEl, delta: -1 | 1) {
    const cells = this.cells();
    const next = cells[cells.indexOf(el) + delta];
    if (next) {
      const { r, c } = this.specs.get(next)!;
      this.focus(r, c);
    } else if (delta === 1) {
      this.run({ kind: 'insertRow', r: this.height - 1, after: true }, this.height, 0);
    }
  }

  private vertical(el: CellEl, delta: -1 | 1) {
    const { r1, r2, c1 } = this.rectOf(el);
    const r = delta === 1 ? r2 + 1 : r1 - 1;
    if (r >= 0 && r < this.height) this.focus(r, c1);
    else this.host.leave(delta);
  }

  private copy(e: ClipboardEvent) {
    const area = this.picked;
    if (!area) return;
    e.preventDefault();
    const rows: HTMLElement[][] = Array.from({ length: area.r2 - area.r1 + 1 }, () => []);
    for (const el of this.cellsIn(area)) rows[this.rectOf(el).r1 - area.r1].push(undrawn(el));
    const plain = (el: HTMLElement) => el.innerText.trim().replace(/[\t\n]+/g, ' ');
    const html = rows.map(
      (row) =>
        `<tr>${row.map((el) => `<${el.localName}>${asWritten(el).innerHTML}</${el.localName}>`).join('')}</tr>`,
    );
    e.clipboardData!.setData('text/plain', rows.map((row) => row.map(plain).join('\t')).join('\n'));
    e.clipboardData!.setData('text/html', `<table>${html.join('')}</table>`);
  }

  private linkSelection(el: CellEl, url: string): boolean {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    const text = range.toString();
    const { commonAncestorContainer: around } = range;
    if (!el.contains(around) || !text.trim() || pastedUrl(text)) return false;
    const { marks } = this.format;
    if (marks) {
      if (/[[\]\n]/.test(text)) return false;
      insertAtCaret(document.createTextNode(`[${text}](${url})`));
    } else {
      const parent = around instanceof Element ? around : around.parentElement;
      if (parent?.closest('a') || range.cloneContents().querySelector('a')) return false;
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.append(range.extractContents());
      insertAtCaret(link);
    }
    this.commit(el);
    return true;
  }

  private paste(el: CellEl, text: string) {
    const fromSpreadsheet = text.includes('\t');
    if (fromSpreadsheet) {
      const { r1: r, c1: c } = this.picked ?? this.rectOf(el);
      this.run(
        {
          kind: 'fill',
          r,
          c,
          data: text.split('\n').map((l) => l.split('\t').map((s) => this.format.encode(s))),
        },
        r,
        c,
      );
      return;
    }
    const url = pastedUrl(text);
    if (url && this.linkSelection(el, url)) return;
    const box = document.createDocumentFragment();
    text.split('\n').forEach((l, i) => {
      if (i > 0) box.append(this.format.lineBreak());
      box.append(l);
    });
    insertAtCaret(box);
    this.commit(el);
  }
}

function select(range: Range) {
  const s = getSelection()!;
  s.removeAllRanges();
  s.addRange(range);
}

function insertAtCaret(node: Node) {
  const s = getSelection()!;
  if (s.rangeCount === 0) return;
  const range = s.getRangeAt(0);
  range.deleteContents();
  range.insertNode(node);
  range.collapse(false);
  select(range);
}

function isLastVisible(node: Node, cell: Element): boolean {
  const rest = document.createRange();
  rest.setStartAfter(node);
  rest.setEnd(cell, cell.childNodes.length);
  return !rest.toString() && !rest.cloneContents().querySelector('br, img');
}

function atEdge(el: CellEl, up: boolean): boolean {
  const s = getSelection()!;
  if (s.rangeCount === 0 || !s.isCollapsed) return false;
  const caret = s.getRangeAt(0).getClientRects()[0];
  if (!caret) return true;
  const all = document.createRange();
  all.selectNodeContents(el);
  const box = all.getBoundingClientRect();
  return up
    ? caret.top - box.top < caret.height * 0.8
    : box.bottom - caret.bottom < caret.height * 0.8;
}
