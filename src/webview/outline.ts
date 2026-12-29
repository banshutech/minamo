import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { isMarked, marks } from './changes';
import { structure } from './tables';

export function outline(nav: HTMLElement): Extension {
  return ViewPlugin.fromClass(
    class {
      private key = '';
      private readonly onScroll = () => this.mark();

      constructor(private readonly view: EditorView) {
        this.build();
        view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
      }

      update(u: ViewUpdate) {
        if (u.docChanged) this.build();
        else if (u.geometryChanged || u.startState.field(marks) !== u.state.field(marks)) {
          this.mark();
        }
      }

      destroy() {
        this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
      }

      private build() {
        const { headings } = this.view.state.field(structure);
        const key = JSON.stringify(headings.map((h) => [h.level, h.title]));
        if (key !== this.key) {
          this.key = key;
          const top = Math.min(...headings.map((h) => h.level));
          nav.replaceChildren(
            ...headings.map((h, i) => {
              const b = document.createElement('button');
              b.textContent = h.title.replace(/[`*]/g, '') || '（空の見出し）';
              b.title = b.textContent;
              b.style.paddingLeft = `${10 + (h.level - top) * 12}px`;
              b.addEventListener('mousedown', (e) => e.preventDefault());
              b.addEventListener('click', () => this.go(i));
              return b;
            }),
          );
        }
        this.mark();
      }

      private go(i: number) {
        const { state } = this.view;
        const line = state.doc.lineAt(state.field(structure).headings[i].from);
        this.view.dispatch({
          selection: { anchor: line.to },
          effects: EditorView.scrollIntoView(line.from, { y: 'start' }),
        });
        this.view.focus();
      }

      private mark() {
        this.view.requestMeasure({
          key: this,
          read: (view) => {
            const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop + 40);
            return view.state.field(structure).headings.findLastIndex((h) => h.from <= block.from);
          },
          write: (now) => {
            const { state } = this.view;
            const { headings } = state.field(structure);
            [...nav.children].forEach((b, i) => {
              const end = i + 1 < headings.length ? headings[i + 1].from - 1 : state.doc.length;
              b.classList.toggle('changed', isMarked(state, i === 0 ? 0 : headings[i].from, end));
              const on = i === Math.max(0, now);
              if (on && !b.hasAttribute('aria-current')) b.scrollIntoView({ block: 'nearest' });
              b.toggleAttribute('aria-current', on);
            });
          },
        });
      }
    },
  );
}
