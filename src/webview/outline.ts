import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { tablesField } from "./tables";

/** 見出しの一覧。今読んでいる見出しに印を付け、押すとそこへ移る。 */
export function outline(nav: HTMLElement) {
  return ViewPlugin.fromClass(
    class {
      private key = "";
      private readonly onScroll = () => this.mark();

      constructor(private readonly view: EditorView) {
        this.build();
        view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
      }

      update(u: ViewUpdate) {
        if (u.docChanged) this.build();
        else if (u.geometryChanged) this.mark();
      }

      destroy() {
        this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
      }

      private build() {
        const { headings } = this.view.state.field(tablesField);
        const key = JSON.stringify(headings.map((h) => [h.level, h.title]));
        if (key !== this.key) {
          this.key = key;
          const top = Math.min(...headings.map((h) => h.level));
          nav.replaceChildren(
            ...headings.map((h, i) => {
              const b = document.createElement("button");
              b.textContent = h.title.replace(/[`*]/g, "") || "（空の見出し）";
              b.title = b.textContent;
              b.style.paddingLeft = `${10 + (h.level - top) * 12}px`;
              b.addEventListener("mousedown", (e) => e.preventDefault());
              b.addEventListener("click", () => this.go(i));
              return b;
            }),
          );
        }
        this.mark();
      }

      private go(i: number) {
        const { state } = this.view;
        const line = state.doc.line(state.field(tablesField).headings[i].line + 1);
        this.view.dispatch({ selection: { anchor: line.to }, effects: EditorView.scrollIntoView(line.from, { y: "start" }) });
        this.view.focus();
      }

      private mark() {
        this.view.requestMeasure({
          key: this,
          read: (view) => {
            const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop + 40);
            const line = view.state.doc.lineAt(block.from).number - 1;
            return view.state.field(tablesField).headings.findLastIndex((h) => h.line <= line);
          },
          write: (now) => {
            [...nav.children].forEach((b, i) => {
              const on = i === Math.max(0, now);
              if (on && !b.hasAttribute("aria-current")) b.scrollIntoView({ block: "nearest" });
              b.toggleAttribute("aria-current", on);
            });
          },
        });
      }
    },
  );
}
