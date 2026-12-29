import { startCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { type Block, setHeading, toggleBlock } from '../blocks';
import { insertTable } from '../document';
import { minimalReplace } from '../table';
import { activeGrid } from './grid';
import { focusTable, tableAt } from './tables';

export type Mark = 'strong' | 'em' | 'del' | 'code';
const MARKS: Record<Mark, { sign: string; node: string }> = {
  strong: { sign: '**', node: 'StrongEmphasis' },
  em: { sign: '*', node: 'Emphasis' },
  del: { sign: '~~', node: 'Strikethrough' },
  code: { sign: '`', node: 'InlineCode' },
};

function* around(state: EditorState, from: number, to: number): Generator<SyntaxNode> {
  for (const side of [1, -1] as const) {
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(from, side); n; n = n.parent) {
      if (n.from <= from && n.to >= to) yield n;
    }
  }
}

export function formatAt(state: EditorState): {
  heading: number;
  has: (name: Mark | Block) => boolean;
} {
  const { from, to } = state.selection.main;
  const names = new Set<string>();
  for (const n of around(state, from, to)) {
    names.add(
      n.name === 'ListItem' && n.getChild('Task')
        ? 'task'
        : n.name === 'ListItem'
          ? n.parent?.name === 'OrderedList'
            ? 'ordered'
            : 'bullet'
          : n.name === 'Blockquote'
            ? 'quote'
            : n.name,
    );
  }
  const heading = [...names].map((n) => /^(?:ATX|Setext)Heading(\d)$/.exec(n)?.[1]).find(Boolean);
  return {
    heading: Number(heading ?? 0),
    has: (name: Mark | Block): boolean =>
      names.has(name in MARKS ? MARKS[name as Mark].node : name),
  };
}

export function toggleMark(view: EditorView, mark: Mark): void {
  const grid = activeGrid();
  if (grid) return grid.wrap(mark);
  const { sign, node } = MARKS[mark];
  const n = sign.length;
  const { state } = view;
  view.dispatch(
    state.changeByRange((range) => {
      for (const found of around(state, range.from, range.to)) {
        const signs = found.name === node ? [found.firstChild!, found.lastChild!] : [];
        if (signs.length === 0) continue;
        const changes = signs.map(({ from, to }) => ({ from, to }));
        const map = state.changes(changes);
        return {
          changes,
          range: EditorSelection.range(map.mapPos(range.from), map.mapPos(range.to)),
        };
      }
      const text = state.sliceDoc(range.from, range.to);
      const from = range.from + (text.trim() ? /^\s*/.exec(text)![0].length : 0);
      const to = range.to - (text.trim() ? /\s*$/.exec(text)![0].length : 0);
      if (
        range.empty &&
        state.sliceDoc(from - n - 1, from + n + 1).replace(/^[^*~`]|[^*~`]$/g, '') === sign + sign
      ) {
        return {
          changes: { from: from - n, to: from + n },
          range: EditorSelection.cursor(from - n),
        };
      }
      return {
        changes: [
          { from, insert: sign },
          { from: to, insert: sign },
        ],
        range: EditorSelection.range(from + n, to + n),
      };
    }),
    { userEvent: 'input' },
  );
  view.focus();
}

export function addLink(view: EditorView): void {
  const grid = activeGrid();
  if (grid) return grid.wrap('a');
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);
  view.dispatch({
    changes: { from, to, insert: `[${text}]()` },
    selection: { anchor: text ? to + 3 : from + 1 },
    userEvent: 'input',
  });
  view.focus();
  if (text) startCompletion(view);
}

function editLines(view: EditorView, edit: (lines: string[]) => string[]) {
  const { doc, selection } = view.state;
  const { from, to, head } = selection.main;
  const [first, last] = [doc.lineAt(from), doc.lineAt(to)];
  const before = doc.sliceString(first.from, last.to).split('\n');
  const after = edit(before);
  let pos = first.from;
  const changes = before.flatMap((old, i) => {
    const change = minimalReplace(old, after[i]);
    const at = pos;
    pos += old.length + 1;
    return change ? [{ from: at + change.start, to: at + change.end, insert: change.text }] : [];
  });
  const map = view.state.changes(changes);
  view.dispatch({
    changes: map,
    selection:
      from === to
        ? { anchor: map.mapPos(head, 1) }
        : { anchor: map.mapPos(from, -1), head: map.mapPos(to, 1) },
    userEvent: 'input',
    scrollIntoView: true,
  });
  view.focus();
}

export const heading = (view: EditorView, level: number): void => {
  const { from, to } = view.state.selection.main;
  const setext = [...around(view.state, from, to)].find((n) => n.name.startsWith('Setext'));
  const line = setext?.getChild('HeaderMark');
  if (line) view.dispatch({ changes: { from: line.from - 1, to: line.to }, userEvent: 'input' });
  editLines(view, (lines) => setHeading(lines, level));
};

export const block = (view: EditorView, kind: Block): void =>
  editLines(view, (lines) => toggleBlock(lines, kind));

export function addFence(view: EditorView): void {
  const { doc, selection } = view.state;
  const [first, last] = [doc.lineAt(selection.main.from), doc.lineAt(selection.main.to)];
  const text = doc.sliceString(first.from, last.to);
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const sign = '`'.repeat(longest + 1);
  view.dispatch({
    changes: [
      { from: first.from, insert: `${sign}\n` },
      { from: last.to, insert: `\n${sign}` },
    ],
    selection: { anchor: text ? first.from + sign.length : first.from + sign.length + 1 },
    userEvent: 'input',
    scrollIntoView: true,
  });
  view.focus();
}

export function addTable(view: EditorView, kind: 'html' | 'pipe'): void {
  const { doc, selection } = view.state;
  const line = doc.lineAt(tableAt(view.state, selection.main.head)?.to ?? selection.main.head);
  const text = doc.toString();
  const made = insertTable(text, line.length === 0 ? line.from : line.to, kind);
  const edit = minimalReplace(text, made.text);
  if (!edit) return;
  view.dispatch({
    changes: { from: edit.start, to: edit.end, insert: edit.text },
    selection: { anchor: made.start },
    userEvent: 'input.table',
  });
  focusTable(view, made.start, (grid) => grid.focus(0, 0));
}
