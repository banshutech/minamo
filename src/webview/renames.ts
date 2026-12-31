import type { EditorState } from '@codemirror/state';
import type { ViewUpdate } from '@codemirror/view';
import { anchors, type Rename } from '../anchor';
import { outsideChange } from './changes';
import { structure } from './tables';

interface Tracked {
  anchor: string;
  pos: number;
  touched: boolean;
}

const lineOf = (state: EditorState, pos: number) => state.doc.lineAt(pos).from;

function track(state: EditorState): Tracked[] {
  const { headings } = state.field(structure);
  const names = anchors(headings);
  return headings.map((h, i) => ({ anchor: names[i], pos: h.from, touched: false }));
}

export class Renames {
  private tracked: Tracked[] | undefined;

  constructor(private readonly report: (title: string, renames: Rename[]) => void) {}

  update(u: ViewUpdate): void {
    if (u.transactions.some((t) => t.isUserEvent('move'))) return this.settle(u.startState);
    if (u.docChanged) this.follow(u);
    const caret = lineOf(u.state, u.state.selection.main.head);
    const inHeading = this.tracked?.some((h) => h.touched && lineOf(u.state, h.pos) === caret);
    const leftForCell = u.focusChanged && !u.view.hasFocus && document.hasFocus();
    if (!inHeading || leftForCell) this.settle(u.state);
  }

  settle(state: EditorState): void {
    const { tracked } = this;
    this.tracked = undefined;
    if (!tracked) return;
    const { headings } = state.field(structure);
    const names = anchors(headings);
    const lines = tracked.map((h) => lineOf(state, h.pos));
    let title: string | undefined;
    const renames: Rename[] = [];
    tracked.forEach(({ anchor, touched }, i) => {
      if (lines.indexOf(lines[i]) !== lines.lastIndexOf(lines[i])) return;
      const now = headings.findIndex((h) => h.from === lines[i]);
      if (!anchor || !names[now] || names[now] === anchor) return;
      renames.push({ from: anchor, to: names[now] });
      if (touched) title ??= headings[now].title.replace(/[`*]/g, '');
    });
    if (title !== undefined) this.report(title, renames);
  }

  private follow({ changes, startState, transactions }: ViewUpdate) {
    if (!transactions.some((t) => t.annotation(outsideChange))) {
      const touches = (pos: number) =>
        !!changes.touchesRange(lineOf(startState, pos), startState.doc.lineAt(pos).to);
      const { headings } = startState.field(structure);
      if (!this.tracked && headings.some((h) => touches(h.from))) this.tracked = track(startState);
      for (const h of this.tracked ?? []) h.touched ||= touches(h.pos);
    }
    for (const h of this.tracked ?? []) h.pos = changes.mapPos(h.pos, 1);
  }
}
