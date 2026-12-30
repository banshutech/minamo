import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { moveSection, sectionEnd } from '../sections';
import { isMarked, marks } from './changes';
import { structure } from './tables';

const DRAG_START = 4;

export function outline(nav: HTMLElement): Extension {
  return ViewPlugin.fromClass(
    class {
      private key = '';
      private readonly onScroll = () => this.mark();
      private readonly gap = document.createElement('div');

      constructor(private readonly view: EditorView) {
        this.gap.className = 'gap';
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
              b.addEventListener('mousedown', (e) => {
                e.preventDefault();
                if (e.button === 0) this.hold(i, e);
              });
              b.addEventListener('click', (e) => e.detail === 0 && this.go(i));
              return b;
            }),
          );
        }
        this.mark();
      }

      private readonly buttons = () => [...nav.querySelectorAll<HTMLElement>(':scope > button')];

      private hold(index: number, down: MouseEvent) {
        let dragging = false;
        let before: number | undefined;
        const held = this.buttons()[index];
        const move = (e: MouseEvent) => {
          if (!dragging && Math.abs(e.clientY - down.clientY) < DRAG_START) return;
          dragging = true;
          held.classList.add('held');
          const buttons = this.buttons();
          const at = buttons.findIndex((b) => {
            const { top, bottom } = b.getBoundingClientRect();
            return e.clientY < (top + bottom) / 2;
          });
          before = at === -1 ? buttons.length : at;
          const { headings } = this.view.state.field(structure);
          if (before >= index && before <= sectionEnd(headings, index)) before = undefined;
          this.showGap(before);
        };
        const up = () => {
          window.removeEventListener('mousemove', move, true);
          window.removeEventListener('mouseup', up, true);
          held.classList.remove('held');
          this.showGap(undefined);
          if (!dragging) this.go(index);
          else if (before !== undefined) this.moveTo(index, before);
        };
        window.addEventListener('mousemove', move, true);
        window.addEventListener('mouseup', up, true);
      }

      private showGap(before: number | undefined) {
        if (before === undefined) return this.gap.remove();
        const buttons = this.buttons();
        const below = buttons[before];
        const last = buttons.at(-1)!;
        this.gap.style.top = `${below ? below.offsetTop : last.offsetTop + last.offsetHeight}px`;
        nav.append(this.gap);
      }

      private moveTo(index: number, before: number) {
        const { state } = this.view;
        const { headings } = state.field(structure);
        const move = moveSection(state.doc.toString(), headings, index, before);
        if (!move) return;
        const changes = state.changes([move.remove, { from: move.at, insert: move.insert }]);
        const anchor = changes.mapPos(move.at, -1) + move.headingAt;
        this.view.dispatch({
          changes,
          selection: { anchor },
          effects: EditorView.scrollIntoView(anchor, { y: 'start' }),
          userEvent: 'move',
        });
        this.view.focus();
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
            this.buttons().forEach((b, i) => {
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
