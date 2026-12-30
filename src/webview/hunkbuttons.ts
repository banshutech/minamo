import { EditorView } from '@codemirror/view';
import type { HunkAction } from '../protocol';
import { minimalReplace } from '../table';
import { button, group, type Look } from './button';
import { type Compared, compared } from './compare';
import { type OwnHunk, takeHunks } from './diff';
import { post } from './host';

const BUTTON_HEIGHT = 18;

const LOOKS: Record<HunkAction, Look> = {
  stage: { icon: 'plus', name: 'この変更をステージする' },
  unstage: { icon: 'minus', name: 'この変更をステージから外す' },
  revert: { icon: 'right', name: 'この変更を取り消す' },
};

interface Box {
  hunk: OwnHunk;
  top: number;
  bottom: number;
}

interface Place {
  hunks: OwnHunk[];
  top: number;
  bottom: number;
}

function withoutOverlap(boxes: Box[], height: number): Place[] {
  const out: Place[] = [];
  const middle = (at: { top: number; bottom: number }) => (at.top + at.bottom) / 2;
  for (const { hunk, top, bottom } of boxes) {
    const last = out.at(-1);
    if (last && middle({ top, bottom }) - middle(last) < height) {
      last.hunks.push(hunk);
      last.bottom = Math.max(last.bottom, bottom);
    } else out.push({ hunks: [hunk], top, bottom });
  }
  return out;
}

const flip = ({ from, to, otherFrom, otherTo }: OwnHunk): OwnHunk => ({
  from: otherFrom,
  to: otherTo,
  otherFrom: from,
  otherTo: to,
});

export class HunkButtons {
  private readonly layer = document.createElement('div');
  private shown: Compared | undefined;
  private drawn = '';
  private pointer: number | undefined;
  private readonly stop = new AbortController();

  constructor(private readonly view: EditorView) {
    this.layer.id = 'hunks';
    view.scrollDOM.append(this.layer);
    const on = { signal: this.stop.signal, passive: true };
    view.scrollDOM.addEventListener('mousemove', (e) => this.showNear(e.clientY), on);
    view.scrollDOM.addEventListener('mouseleave', () => this.showNear(undefined), on);
    view.scrollDOM.addEventListener('scroll', () => this.showNear(this.pointer), on);
  }

  private showNear(y: number | undefined) {
    this.pointer = y;
    for (const row of this.layer.children) {
      const near =
        y !== undefined &&
        [row, row.firstElementChild!]
          .map((el) => el.getBoundingClientRect())
          .some(({ top, bottom }) => y >= top && y <= bottom);
      row.classList.toggle('near', near);
    }
  }

  destroy(): void {
    this.stop.abort();
    this.layer.remove();
  }

  draw(now: Compared, boxes: Box[]): void {
    const places = now.actions.length
      ? withoutOverlap(boxes, now.actions.length * BUTTON_HEIGHT)
      : [];
    const key = JSON.stringify(places);
    if (now === this.shown && key === this.drawn) return;
    this.shown = now;
    this.drawn = key;
    this.layer.replaceChildren(
      ...places.map(({ hunks, top, bottom }) => {
        const el = document.createElement('div');
        el.style.top = `${top}px`;
        el.style.height = `${bottom - top}px`;
        el.append(
          group(...now.actions.map((a) => button(LOOKS[a], () => this.run(a, now, hunks)))),
        );
        return el;
      }),
    );
    this.showNear(this.pointer);
  }

  private run(action: HunkAction, { other }: Compared, hunks: OwnHunk[]) {
    const own = this.view.state.doc.toString();
    if (action === 'stage') {
      return this.writeIndex(other, takeHunks(other, own, hunks.map(flip)));
    }
    const text = takeHunks(own, other, hunks);
    if (action === 'unstage') return this.writeIndex(own, text);
    const change = minimalReplace(own, text);
    if (!change) return;
    const { start: from, end: to, text: insert } = change;
    const undoReturnsHere = { anchor: from };
    this.view.dispatch({ selection: undoReturnsHere });
    this.view.dispatch({ changes: { from, to, insert }, userEvent: 'input' });
    this.view.focus();
  }

  private writeIndex(was: string, text: string) {
    for (const b of this.layer.querySelectorAll('button')) b.disabled = true;
    post({ type: 'index', was, text });
  }
}

export const gutterWidth = EditorView.editorAttributes.compute([compared], (state) => {
  const shown = !!state.field(compared)?.actions.length;
  const attributes: Record<string, string> = shown ? { class: 'with-buttons' } : {};
  return attributes;
});
