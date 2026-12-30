import {
  codeFolding,
  foldable,
  foldedRanges,
  foldEffect,
  syntaxTree,
  unfoldEffect,
} from '@codemirror/language';
import type { EditorState, Extension, Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { compared } from './compare';
import { icons } from './icons';

interface Section {
  from: number;
  to: number;
}

function foldedAt(state: EditorState, from: number): Section | undefined {
  let found: Section | undefined;
  foldedRanges(state).between(from, from, (a, b) => {
    if (a === from) found = { from: a, to: b };
  });
  return found;
}

class Toggle extends WidgetType {
  constructor(
    readonly line: number,
    readonly folded: boolean,
  ) {
    super();
  }
  eq(o: Toggle) {
    return o.line === this.line && o.folded === this.folded;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span');
    el.className = this.folded ? 'fold folded' : 'fold';
    el.title = this.folded ? '開く' : '畳む';
    el.innerHTML = this.folded ? icons.chevronRight : icons.chevronDown;
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      toggleSection(view, view.state.doc.lineAt(view.posAtDOM(el)).number);
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

function toggleSection(view: EditorView, number: number) {
  const { state } = view;
  const line = state.doc.line(number);
  const folded = foldedAt(state, line.to);
  if (folded) return view.dispatch({ effects: unfoldEffect.of(folded) });
  const range = foldable(state, line.from, line.to);
  if (range) view.dispatch({ effects: foldEffect.of(range) });
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  if (state.field(compared)) return Decoration.none;
  const out: Array<Range<Decoration>> = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        if (!/^(ATX|Setext)Heading/.test(node.name)) return;
        const line = state.doc.lineAt(node.from);
        if (!foldable(state, line.from, line.to)) return false;
        const folded = !!foldedAt(state, line.to);
        out.push(
          Decoration.widget({ widget: new Toggle(line.number, folded), side: -1 }).range(line.from),
        );
        return false;
      },
    });
  }
  return Decoration.set(out, true);
}

const toggles = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        foldedRanges(u.startState) !== foldedRanges(u.state) ||
        u.startState.field(compared) !== u.state.field(compared) ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      ) {
        this.decorations = build(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

export const folding: Extension = [codeFolding({ placeholderText: '…' }), toggles];
