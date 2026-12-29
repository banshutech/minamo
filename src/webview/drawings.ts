// 独立した数式とmermaidの図を、絵にして見せる。カーソルが中にあるときは、元の文字を見せる。
import { type EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import type { Drawing } from "../document";
import { draw, type Kind } from "./draw";
import { structure } from "./tables";

/** 描いたあとの高さ。画面の外にあるものの高さの見積もりに使う。 */
const heights = new Map<string, number>();

class DrawingWidget extends WidgetType {
  constructor(readonly kind: Kind, readonly source: string) { super(); }
  eq(o: DrawingWidget) { return o.kind === this.kind && o.source === this.source; }
  toDOM(view: EditorView) {
    const box = document.createElement("div");
    box.className = `drawing ${this.kind}`;
    draw(box, this.kind, this.source, () => {
      heights.set(this.source, box.offsetHeight);
      view.requestMeasure();
    });
    return box;
  }
  get estimatedHeight() { return heights.get(this.source) ?? (this.kind === "math" ? 70 : 300); }
  ignoreEvent() { return false; }
}

/** カーソルが本文にあるか。表のセルに移ったら、本文のカーソルが残っている図も、絵に戻す。 */
const inText = StateEffect.define<boolean>();

interface Shown {
  inText: boolean;
  list: Drawing[];
  deco: DecorationSet;
}

function show(state: EditorState, inText: boolean): Shown {
  const { ranges } = state.selection;
  const list = state.field(structure).drawings.filter((d) => !inText || !ranges.some((r) => r.from <= d.to && r.to >= d.from));
  const deco = Decoration.set(list.map((d) => Decoration.replace({ widget: new DrawingWidget(d.kind, d.source), block: true }).range(d.from, d.to)));
  return { inText, list, deco };
}

/** いま絵にして見せているもの。 */
export const drawings = StateField.define<Shown>({
  create: (state) => show(state, true),
  update(value, tr) {
    const here = tr.effects.reduce((v, e) => (e.is(inText) ? e.value : v), value.inText);
    return tr.docChanged || tr.selection || here !== value.inText ? show(tr.state, here) : value;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

/** 上下キーで絵を飛び越えず、中に入る。 */
const step = (direction: 1 | -1) => (view: EditorView) => {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return false;
  const next = view.moveVertically(main, direction === 1);
  const [from, to] = direction === 1 ? [main.head, next.head] : [next.head, main.head];
  const passed = state.field(drawings).list.filter((d) => d.from <= to && d.to >= from);
  const d = direction === 1 ? passed[0] : passed.at(-1);
  if (!d) return false;
  view.dispatch({ selection: { anchor: direction === 1 ? d.from : state.doc.lineAt(d.to).from }, scrollIntoView: true, userEvent: "select" });
  return true;
};

export const drawingView: Extension = [
  drawings,
  EditorView.focusChangeEffect.of((_, focusing) => inText.of(focusing || !document.activeElement?.closest(".table-box"))),
  keymap.of([{ key: "ArrowDown", run: step(1) }, { key: "ArrowUp", run: step(-1) }]),
];
