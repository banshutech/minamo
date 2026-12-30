import { type EditorState, type Extension, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import type { BetweenPanes } from '../protocol';
import { compared, paintWidgets } from './compare';
import { along, type Knot, partnerOf } from './diff';
import { post } from './host';
import { gutterWidth, HunkButtons } from './hunkbuttons';
import { tableAt, tableBox } from './tables';

const LINES_ABOVE_FIRST = 3;
const DOCUMENT_TOP = -1;
const LEAST_SPACE = 1;
const SAME_HEIGHT = 0.05;
const TAKES_LEAD = ['wheel', 'pointerdown', 'keydown'];

type Target = Omit<BetweenPanes & { type: 'scroll' }, 'type'>;
type Spaces = ReadonlyMap<number, number>;

interface Edge {
  line: number;
  top: number;
  withoutSpaces: number;
}

class Space extends WidgetType {
  constructor(readonly height: number) {
    super();
  }
  eq(o: Space) {
    return o.height === this.height;
  }
  toDOM() {
    const el = document.createElement('div');
    el.className = 'space';
    this.updateDOM(el);
    return el;
  }
  updateDOM(el: HTMLElement) {
    el.style.height = `${this.height}px`;
    return true;
  }
  get estimatedHeight() {
    return this.height;
  }
}

const setSpaces = StateEffect.define<Spaces>();

function drawSpaces(state: EditorState, above: Spaces): DecorationSet {
  const { doc } = state;
  return Decoration.set(
    [...above].flatMap(([line, height]) => {
      const widget = new Space(height);
      if (line >= doc.lines) {
        return [Decoration.widget({ widget, block: true, side: 1 }).range(doc.length)];
      }
      const { from } = doc.line(line + 1);
      const table = tableAt(state, from);
      if (table && table.from !== from) return [];
      return [Decoration.widget({ widget, block: true, side: -1 }).range(from)];
    }),
    true,
  );
}

const spaces = StateField.define<{ above: Spaces; deco: DecorationSet }>({
  create: () => ({ above: new Map(), deco: Decoration.none }),
  update(value, tr) {
    let { above } = value;
    if (tr.docChanged) {
      const { doc } = tr.startState;
      const moved = (line: number) =>
        line >= doc.lines
          ? tr.state.doc.lines
          : tr.state.doc.lineAt(tr.changes.mapPos(doc.line(line + 1).from)).number - 1;
      above = new Map([...above].map(([line, height]) => [moved(line), height]));
    }
    for (const e of tr.effects) if (e.is(setSpaces)) above = e.value;
    return above === value.above ? value : { above, deco: drawSpaces(tr.state, above) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

const lineOf = (view: EditorView, pos: number) => view.state.doc.lineAt(pos).number - 1;
const visibleTop = (view: EditorView) =>
  view.scrollDOM.getBoundingClientRect().top - view.documentTop;

interface Row {
  tr: HTMLTableRowElement;
  line: number;
  top: number;
}

function rowsAt(view: EditorView, pos: number): Row[] {
  const table = tableAt(view.state, pos);
  const box = table && tableBox(view, table);
  return [...(box?.querySelectorAll('tr') ?? [])].flatMap((tr, r) => {
    const first = table?.rows[r]?.[0];
    if (!first) return [];
    const top = tr.getBoundingClientRect().top - view.documentTop;
    return [{ tr, line: lineOf(view, first.start), top }];
  });
}

const spaceIn = ({ tr }: Row) => Number(tr.dataset.space ?? 0);

function edges(view: EditorView): Edge[] {
  const { above } = view.state.field(spaces);
  const { doc } = view.state;
  const out: Edge[] = [];
  let total = 0;
  const add = (line: number, top: number, space: number) => {
    total += space;
    out.push({ line, top, withoutSpaces: top - total });
  };
  if (view.viewport.from === 0) add(DOCUMENT_TOP, 0, 0);
  for (const block of view.viewportLineBlocks) {
    const line = lineOf(view, block.from);
    const space = above.get(line) ?? 0;
    add(line, block.top + space, space);
    const rows = rowsAt(view, block.from);
    for (let r = 1; r < rows.length; r++) add(rows[r].line, rows[r].top, spaceIn(rows[r - 1]));
    if (block.to === doc.length) add(doc.lines, block.bottom, above.get(doc.lines) ?? 0);
  }
  return out;
}

function topOf(view: EditorView, line: number): number {
  const { doc } = view.state;
  if (line < 0) return 0;
  if (line >= doc.lines) return view.lineBlockAt(doc.length).bottom;
  const block = view.lineBlockAt(doc.line(line + 1).from);
  const first = lineOf(view, block.from);
  const top = block.top + (view.state.field(spaces).above.get(first) ?? 0);
  const knots: Knot[] = [
    [first, top],
    ...rowsAt(view, block.from).map((row): Knot => [row.line, row.top]),
    [lineOf(view, block.to) + 1, block.bottom],
  ];
  return along(knots, line);
}

const pane = ViewPlugin.fromClass(
  class {
    private readonly rail = document.createElement('div');
    private readonly buttons: HunkButtons;
    private target: Target | undefined;
    private frame = 0;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private own: Edge[] = [];
    private sent = '';
    private theirs = new Map<number, number>();

    constructor(private readonly view: EditorView) {
      this.rail.id = 'rail';
      view.dom.append(this.rail);
      this.buttons = new HunkButtons(view);
      view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
      for (const type of TAKES_LEAD) {
        window.addEventListener(type, this.lead, { capture: true, passive: true });
      }
    }

    destroy() {
      cancelAnimationFrame(this.frame);
      clearTimeout(this.timer);
      this.rail.remove();
      this.buttons.destroy();
      this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
      for (const type of TAKES_LEAD) {
        window.removeEventListener(type, this.lead, { capture: true });
      }
    }

    update(u: ViewUpdate) {
      const before = u.startState.field(compared);
      const now = u.state.field(compared);
      if (!now) return;
      if (!before) {
        const line = (now.hunks[0]?.from ?? 0) - LINES_ABOVE_FIRST;
        const { top } = u.view.documentPadding;
        this.follow(
          line > 0 ? { line, offset: 0, left: 0 } : { line: DOCUMENT_TOP, offset: -top, left: 0 },
        );
      } else if (u.geometryChanged) this.settle();
      if (
        before !== now ||
        u.geometryChanged ||
        u.viewportChanged ||
        u.startState.field(spaces) !== u.state.field(spaces)
      ) {
        this.draw();
      }
    }

    receive(m: BetweenPanes) {
      if (m.type === 'scroll') return this.follow(m);
      this.theirs = new Map(m.heights);
      this.fill();
    }

    private follow(target: Target) {
      this.target = target;
      this.settle();
    }

    private readonly lead = () => (this.target = undefined);

    private readonly onScroll = () => {
      if (this.target || this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        const { view } = this;
        const now = view.state.field(compared);
        if (!now || this.target) return;
        const y = visibleTop(view);
        const start = { line: DOCUMENT_TOP, partner: DOCUMENT_TOP, top: 0 };
        const { partner, top } =
          edges(view)
            .filter((e) => e.top <= y)
            .flatMap((e) => {
              const line = this.partner(e.line);
              return line === undefined ? [] : [{ partner: line, top: e.top }];
            })
            .at(-1) ?? start;
        const { scrollLeft } = view.scrollDOM;
        post({ type: 'scroll', line: partner, offset: y - top, left: scrollLeft });
      });
    };

    private partner(line: number): number | undefined {
      const { state } = this.view;
      const now = state.field(compared);
      if (!now || line === DOCUMENT_TOP) return line;
      return line === state.doc.lines ? now.otherLines : partnerOf(now.hunks, line);
    }

    private settle() {
      if (!this.target) return;
      this.view.requestMeasure({
        key: this.onScroll,
        read: (view) =>
          this.target && topOf(view, this.target.line) + this.target.offset - visibleTop(view),
        write: (off, view) => {
          if (off === undefined || !this.target) return;
          if (Math.abs(off) >= 0.5) view.scrollDOM.scrollTop += off;
          view.scrollDOM.scrollLeft = this.target.left;
        },
      });
    }

    private fill() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const { above } = this.view.state.field(spaces);
        const next = new Map(above);
        const set = (line: number, height: number) => {
          if (Math.abs((above.get(line) ?? 0) - height) < SAME_HEIGHT) return;
          if (height) next.set(line, height);
          else next.delete(line);
        };
        let last: { own: number; theirs: number } | undefined;
        let carried = 0;
        let between: number[] = [];
        for (const { line, withoutSpaces } of this.own) {
          const partner = this.partner(line);
          const theirs = partner === undefined ? undefined : this.theirs.get(partner);
          if (theirs === undefined) {
            between.push(line);
            continue;
          }
          if (last) {
            const lack = theirs - last.theirs - (withoutSpaces - last.own) + carried;
            carried = Math.abs(lack) < LEAST_SPACE ? lack : 0;
            for (const l of between) set(l, 0);
            set(line, lack >= LEAST_SPACE ? lack : 0);
          }
          last = { own: withoutSpaces, theirs };
          between = [];
        }
        const same = next.size === above.size && [...next].every(([l, h]) => above.get(l) === h);
        if (!same) this.view.dispatch({ effects: setSpaces.of(next) });
      });
    }

    private draw() {
      this.view.requestMeasure({
        key: this,
        read: (view) => {
          const now = view.state.field(compared)!;
          const all = view.scrollDOM.scrollHeight;
          const at = (line: number) => ((topOf(view, line) + view.documentPadding.top) / all) * 100;
          const { above } = view.state.field(spaces);
          const { from, to } = view.viewport;
          const [first, last] = [lineOf(view, from), lineOf(view, to) + 1];
          const seen = now.hunks.filter((h) => h.from <= last && h.to >= first);
          return {
            boxes: seen.map((hunk) => {
              const top = topOf(view, hunk.from) + view.documentPadding.top;
              const bottom = topOf(view, hunk.to) + view.documentPadding.top;
              return { hunk, top: top - (above.get(hunk.from) ?? 0), bottom };
            }),
            own: edges(view),
            marks: now.hunks.map((h) => ({
              from: at(h.from),
              to: at(h.to),
              gap: h.from === h.to,
            })),
          };
        },
        write: ({ boxes, own, marks }, view) => {
          this.buttons.draw(view.state.field(compared)!, boxes);
          this.rail.replaceChildren(
            ...marks.map((m) => {
              const el = document.createElement('i');
              el.classList.toggle('gap', m.gap);
              el.style.top = `${m.from}%`;
              el.style.height = `${m.to - m.from}%`;
              return el;
            }),
          );
          paintWidgets(view, view.state.field(compared)!);
          if (this.spaceRows()) return this.draw();
          this.own = own;
          const base = own[0]?.withoutSpaces ?? 0;
          const heights = own.map(({ line, withoutSpaces }): [number, number] => [
            line,
            Math.round((withoutSpaces - base) * 100) / 100,
          ]);
          const key = JSON.stringify(heights);
          if (key !== this.sent) {
            this.sent = key;
            post({ type: 'heights', heights });
          }
          this.fill();
          this.settle();
        },
      });
    }

    private spaceRows(): boolean {
      const { above } = this.view.state.field(spaces);
      let changed = false;
      for (const block of this.view.viewportLineBlocks) {
        const rows = rowsAt(this.view, block.from);
        rows.forEach((row, r) => {
          const next = rows[r + 1];
          const height = (next && above.get(next.line)) ?? 0;
          if (spaceIn(row) === height) return;
          changed = true;
          row.tr.dataset.space = String(height);
          row.tr.classList.toggle('spaced', height > 0);
          row.tr.style.setProperty('--space', `${height}px`);
        });
      }
      return changed;
    }
  },
);

export const fromPartner = (view: EditorView, m: BetweenPanes): void =>
  view.plugin(pane)?.receive(m);

export const align: Extension = [spaces, pane, gutterWidth];
