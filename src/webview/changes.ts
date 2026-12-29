import {
  Annotation,
  type EditorState,
  type Extension,
  type Range,
  StateEffect,
  StateField,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { touchedLines } from './diff';
import { tableAt } from './tables';

export const outsideChange = Annotation.define<{ mark: boolean }>();
export const clearMarks = StateEffect.define();

const changed = Decoration.line({ class: 'changed' });
const removed = Decoration.line({ class: 'removed' });

export const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.effects.some((e) => e.is(clearMarks))) return Decoration.none;
    if (!tr.docChanged) return value;
    const outside = tr.annotation(outsideChange);
    const touched = touchedLines(tr.changes, tr.startState.doc, tr.state.doc);
    const kept = value.map(tr.changes).update({ filter: (from) => !touched.changed.has(from) });
    if (!outside?.mark) return kept;
    const add: Array<Range<Decoration>> = [...touched.changed].map((p) => changed.range(p));
    for (const p of touched.removed) {
      if (!touched.changed.has(p) && !isMarkedIn(kept, p, p)) add.push(removed.range(p));
    }
    return kept.update({ add, sort: true });
  },
  provide: (f) => EditorView.decorations.from(f),
});

function isMarkedIn(set: DecorationSet, from: number, to: number): boolean {
  let found = false;
  set.between(from, to, () => {
    found = true;
    return false;
  });
  return found;
}

export const isMarked = (state: EditorState, from: number, to: number): boolean =>
  isMarkedIn(state.field(marks), from, to);

const inWidgets = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      this.draw(view);
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.geometryChanged ||
        u.startState.field(marks) !== u.state.field(marks)
      ) {
        this.draw(u.view);
      }
    }
    private draw(view: EditorView) {
      view.requestMeasure({
        key: this,
        read: () => {},
        write: () => {
          const { state } = view;
          for (const box of view.contentDOM.querySelectorAll<HTMLElement>('.table-box, .drawing')) {
            const at = view.posAtDOM(box);
            const table = tableAt(state, at);
            if (!table) {
              box.classList.toggle('changed', isMarked(state, at, view.lineBlockAt(at).to));
              continue;
            }
            [...box.querySelectorAll('tr')].forEach((tr, r) => {
              const cells = table.rows[r];
              tr.classList.toggle(
                'changed',
                !!cells?.length &&
                  isMarked(
                    state,
                    state.doc.lineAt(cells[0].start).from,
                    cells[cells.length - 1].end,
                  ),
              );
            });
          }
        },
      });
    }
  },
);

export const changes: Extension = [marks, inWidgets];
