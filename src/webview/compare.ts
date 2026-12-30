import { type EditorState, type Extension, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import type { HunkAction, Side } from '../protocol';
import { difference, type OwnHunk, sourceOffsets } from './diff';
import { tableAt } from './tables';

interface Comparison {
  side: Side;
  other: string;
  actions: HunkAction[];
}

export interface Compared extends Comparison {
  otherLines: number;
  hunks: OwnHunk[];
  words: Array<[number, number]>;
  deco: DecorationSet;
}

const HIGHLIGHT = 'differs';

export const compareWith = StateEffect.define<Comparison>();

const differs = Decoration.line({ class: 'differs' });
const word = Decoration.mark({ class: 'differs-word' });

function read({ doc }: EditorState, { side, other, actions }: Comparison): Compared {
  const own = doc.toString();
  const isOriginal = side === 'original';
  const found = isOriginal ? difference(own, other) : difference(other, own);
  const hunks = found.hunks.map(({ fromA, toA, fromB, toB }) =>
    isOriginal
      ? { from: fromA, to: toA, otherFrom: fromB, otherTo: toB }
      : { from: fromB, to: toB, otherFrom: fromA, otherTo: toA },
  );
  const words = isOriginal ? found.words.a : found.words.b;
  const lines = hunks.flatMap(({ from, to }) =>
    Array.from({ length: to - from }, (_, i) => differs.range(doc.line(from + i + 1).from)),
  );
  return {
    side,
    other,
    actions,
    otherLines: other.split('\n').length,
    hunks,
    words,
    deco: Decoration.set([...lines, ...words.map(([from, to]) => word.range(from, to))], true),
  };
}

export const compared = StateField.define<Compared | undefined>({
  create: () => undefined,
  update(value, tr) {
    let next: Comparison | undefined = value;
    for (const e of tr.effects) if (e.is(compareWith)) next = e.value;
    if (!next || (next === value && !tr.docChanged)) return value;
    return read(tr.state, next);
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v?.deco ?? Decoration.none),
    EditorView.editorAttributes.from(f, (v): Record<string, string> =>
      v ? { class: v.side } : {},
    ),
  ],
});

function wordsIn(el: Element, source: string, start: number, words: Compared['words']): Range[] {
  const nodes: Text[] = [];
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) nodes.push(texts.currentNode as Text);
  const offsets = sourceOffsets(source, nodes.map((n) => n.data).join(''));
  const out: Range[] = [];
  let base = 0;
  for (const node of nodes) {
    const isIn = (i: number) => {
      const at = offsets[base + i];
      return at >= 0 && words.some(([from, to]) => from <= start + at && start + at < to);
    };
    for (let i = 0; i < node.length; i++) {
      if (!isIn(i)) continue;
      const range = document.createRange();
      range.setStart(node, i);
      while (i < node.length && isIn(i)) i++;
      range.setEnd(node, i);
      out.push(range);
    }
    base += node.length;
  }
  return out;
}

export function paintWidgets(view: EditorView, { hunks, words }: Compared): void {
  const { doc } = view.state;
  const isTouched = (from: number, to: number) => {
    const [first, last] = [doc.lineAt(from).number - 1, doc.lineAt(to).number - 1];
    return hunks.some((h) => h.from <= last && h.to > first);
  };
  const isOneSided = (pos: number) => {
    const line = doc.lineAt(pos).number - 1;
    return hunks.some((h) => h.from <= line && line < h.to && h.otherFrom === h.otherTo);
  };
  const ranges: Range[] = [];
  const marked: HTMLTableCellElement[] = [];
  for (const box of view.contentDOM.querySelectorAll<HTMLElement>('.table-box, .drawing')) {
    const at = view.posAtDOM(box);
    const table = tableAt(view.state, at);
    if (!table) {
      const block = view.lineBlockAt(at);
      box.classList.toggle('differs', isTouched(block.from, block.to));
      continue;
    }
    [...box.querySelectorAll('tr')].forEach((tr, r) => {
      const cells = table.rows[r] ?? [];
      const row = cells.map((cell, c) => {
        const touched = isTouched(cell.start, cell.end);
        const near = touched ? words.filter(([a, b]) => a < cell.end && b > cell.start) : [];
        const whole = touched && isOneSided(cell.start);
        const tinted = touched && (cell.rowspan === 1 || whole || near.length > 0);
        tr.cells[c]?.classList.toggle('differs', tinted);
        if (near.length) ranges.push(...wordsIn(tr.cells[c], cell.source, cell.start, near));
        return touched;
      });
      tr.classList.toggle('differs', row.includes(true));
      if (row.includes(true)) marked.push(tr.cells[0]);
    });
  }
  const lefts = marked.map((cell) => {
    const table = cell.closest('table')!;
    return cell.getBoundingClientRect().left - table.getBoundingClientRect().left;
  });
  marked.forEach((cell, i) => cell.style.setProperty('--from-left', `${lefts[i]}px`));
  CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
}

export function goToChange(view: EditorView, forward: boolean): boolean {
  const now = view.state.field(compared);
  if (!now?.hunks.length) return false;
  const { doc, selection } = view.state;
  const line = doc.lineAt(selection.main.head).number - 1;
  const starts = now.hunks.map(({ from }) => Math.min(from, doc.lines - 1));
  const to = forward
    ? (starts.find((s) => s > line) ?? starts[0])
    : (starts.findLast((s) => s < line) ?? starts.at(-1)!);
  const pos = doc.line(to + 1).from;
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'center' }),
  });
  view.focus();
  return true;
}

export const compare: Extension = compared;
