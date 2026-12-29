// 外から変わった行（Claudeやgitなど、この画面の外での書き換え）に、横線の印を付ける。
import { Annotation, type EditorState, type Extension, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { touchedLines } from "./diff";
import { tableAt } from "./tables";

/** 外から届いた変更。mark は、印を付けるか。 */
export const Remote = Annotation.define<{ mark: boolean }>();
/** 確かめ終わったので、印を消す。 */
export const clearMarks = StateEffect.define();

const changed = Decoration.line({ class: "changed" });
/** この行のすぐ上で、行が消えた。 */
const removed = Decoration.line({ class: "removed" });

export const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.effects.some((e) => e.is(clearMarks))) return Decoration.none;
    if (!tr.docChanged) return value;
    const remote = tr.annotation(Remote);
    const touched = touchedLines(tr.changes, tr.startState.doc, tr.state.doc);
    const kept = value.map(tr.changes).update({ filter: (from) => !touched.changed.has(from) });
    // 自分で直した行は、もう確かめたものとして扱う。
    if (!remote?.mark) return kept;
    const add: Range<Decoration>[] = [...touched.changed].map((p) => changed.range(p));
    for (const p of touched.removed) if (!touched.changed.has(p) && !isMarkedIn(kept, p, p)) add.push(removed.range(p));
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

/** from から to までに、印のある行があるか。 */
export const isMarked = (state: EditorState, from: number, to: number) => isMarkedIn(state.field(marks), from, to);

/** 表や図に置き換わった行には、本文の印が出ない。代わりに、表の行や図そのものに付ける。 */
const inWidgets = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      this.draw(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.geometryChanged || u.startState.field(marks) !== u.state.field(marks)) this.draw(u.view);
    }
    private draw(view: EditorView) {
      view.requestMeasure({
        key: this,
        read: () => {},
        write: () => {
          const { state } = view;
          for (const box of view.contentDOM.querySelectorAll<HTMLElement>(".table-box, .drawing")) {
            const at = view.posAtDOM(box);
            const table = tableAt(state, at);
            if (!table) {
              box.classList.toggle("changed", isMarked(state, at, view.lineBlockAt(at).to));
              continue;
            }
            [...box.querySelectorAll("tr")].forEach((tr, r) => {
              const cells = table.rows[r];
              tr.classList.toggle("changed", !!cells?.length && isMarked(state, state.doc.lineAt(cells[0].start).from, cells[cells.length - 1].end));
            });
          }
        },
      });
    }
  },
);

export const changes: Extension = [marks, inWidgets];
