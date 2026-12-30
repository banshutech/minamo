import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { type Extension, type Range, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { codeOf } from '../blocks';
import { texOf } from '../math';
import { draw } from './draw';
import { drawings } from './drawings';
import { post } from './host';
import { icons } from './icons';
import { structure } from './tables';

class Checkbox extends WidgetType {
  constructor(readonly on: boolean) {
    super();
  }
  eq(o: Checkbox) {
    return o.on === this.on;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('input');
    el.type = 'checkbox';
    el.checked = this.on;
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const from = view.posAtDOM(el);
      view.dispatch({
        changes: { from, to: from + 3, insert: this.on ? '[ ]' : '[x]' },
        userEvent: 'input',
      });
    });
    el.addEventListener('click', (e) => e.preventDefault());
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

class Picture extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly version: number,
  ) {
    super();
  }
  eq(o: Picture) {
    return o.src === this.src && o.alt === this.alt && o.version === this.version;
  }
  toDOM(view: EditorView) {
    const img = document.createElement('img');
    img.alt = this.alt;
    img.title = `${this.alt || this.src}（Ctrl+クリックで開く）`;
    img.dataset.href = this.src;
    img.addEventListener('load', () => view.requestMeasure());
    img.src =
      this.version && !/^(https?|data):/i.test(this.src) ? `${this.src}?${this.version}` : this.src;
    return img;
  }
  ignoreEvent() {
    return false;
  }
}

class Formula extends WidgetType {
  constructor(readonly source: string) {
    super();
  }
  eq(o: Formula) {
    return o.source === this.source;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span');
    el.className = 'formula';
    draw(el, this.source.startsWith('$$') ? 'math' : 'inline', texOf(this.source), () =>
      view.requestMeasure(),
    );
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

class CopyButton extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(o: CopyButton) {
    return o.text === this.text;
  }
  toDOM() {
    const el = document.createElement('button');
    el.className = 'copy';
    el.setAttribute('aria-label', 'コードをコピー');
    el.dataset.tip = 'コピー';
    el.innerHTML = icons.copy;
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', () => {
      post({ type: 'copy', text: this.text });
      el.innerHTML = icons.check;
      el.classList.add('done');
      setTimeout(() => {
        el.innerHTML = icons.copy;
        el.classList.remove('done');
      }, 1500);
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

const ALERTS = {
  note: ['Note', icons.info],
  tip: ['Tip', icons.lightbulb],
  important: ['Important', icons.report],
  warning: ['Warning', icons.warning],
  caution: ['Caution', icons.caution],
} as const;
type Alert = keyof typeof ALERTS;
const alertOf = (line: string) =>
  /^\s*>\s*\[!(note|tip|important|warning|caution)\]\s*$/i.exec(line)?.[1].toLowerCase() as
    | Alert
    | undefined;

class AlertTitle extends WidgetType {
  constructor(readonly kind: Alert) {
    super();
  }
  eq(o: AlertTitle) {
    return o.kind === this.kind;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'alert-title';
    const [name, icon] = ALERTS[this.kind];
    el.innerHTML = icon;
    el.append(name);
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

export const reloadImages = StateEffect.define();
const imageVersion = StateField.define<number>({
  create: () => 0,
  update: (v, tr) => (tr.effects.some((e) => e.is(reloadImages)) ? v + 1 : v),
});

const hide = Decoration.replace({});
const lineClass = (name: string) => Decoration.line({ class: name });
const mark = (name: string, attributes?: Record<string, string>) =>
  Decoration.mark({ class: name, attributes });

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const { doc, selection } = state;
  const out: Array<Range<Decoration>> = [];
  const focused = view.hasFocus;
  const touches = (from: number, to: number) =>
    focused && selection.ranges.some((r) => r.from <= to && r.to >= from);
  const touchesLine = (pos: number) => {
    const l = doc.lineAt(pos);
    return touches(l.from, l.to);
  };
  const replaced = [...state.field(structure).tables, ...state.field(drawings).list].filter(
    (t) => t.from <= view.viewport.to && t.to >= view.viewport.from,
  );
  const isReplaced = (from: number, to: number) =>
    replaced.some((t) => from >= t.from && to <= t.to);

  const listed = new Map<number, { width: number; body: number }>();

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== 'Document' && isReplaced(node.from, node.to)) return false;
        const { name } = node;
        const parent = node.node.parent;
        if (/^(ATX|Setext)Heading/.test(name)) {
          for (let p = node.from; p <= node.to; p = doc.lineAt(p).to + 1) {
            out.push(lineClass(`h h${name.slice(-1)}`).range(doc.lineAt(p).from));
          }
        } else if (name === 'HeaderMark') {
          if (touchesLine(node.from)) return;
          if (parent?.name.startsWith('ATX') && node.from === parent.from) {
            out.push(hide.range(node.from, Math.min(node.to + 1, parent.to)));
          } else out.push(hide.range(node.from, node.to));
        } else if (
          name === 'EmphasisMark' ||
          name === 'StrikethroughMark' ||
          (name === 'CodeMark' && parent?.name === 'InlineCode')
        ) {
          if (parent && !touches(parent.from, parent.to)) out.push(hide.range(node.from, node.to));
        } else if (name === 'StrongEmphasis') out.push(mark('strong').range(node.from, node.to));
        else if (name === 'Emphasis') out.push(mark('em').range(node.from, node.to));
        else if (name === 'Strikethrough') {
          const [open, close] = node.node.getChildren('StrikethroughMark');
          if (close && open.to < close.from) out.push(mark('del').range(open.to, close.from));
        } else if (name === 'InlineCode') {
          out.push(mark('code').range(node.from, node.to));
          for (const picked of selection.ranges) {
            const start = Math.max(picked.from, node.from);
            const end = Math.min(picked.to, node.to);
            if (start < end) out.push(mark('selected').range(start, end));
          }
        } else if (name === 'Image') {
          const url = node.node.getChild('URL');
          if (url && !touches(node.from, node.to)) {
            const src = doc.sliceString(url.from, url.to).replace(/^<|>$/g, '');
            const alt = /^!\[([^\]]*)/.exec(doc.sliceString(node.from, node.to))?.[1] ?? '';
            out.push(
              Decoration.replace({
                widget: new Picture(src, alt, state.field(imageVersion)),
              }).range(node.from, node.to),
            );
          }
          return false;
        } else if (name === 'Link') {
          const url = node.node.getChild('URL');
          if (!url) return;
          const marks = node.node.getChildren('LinkMark');
          out.push(
            mark('link', {
              'data-href': doc.sliceString(url.from, url.to),
              title: `${doc.sliceString(url.from, url.to)}（Ctrl+クリックで開く）`,
            }).range(node.from, node.to),
          );
          if (!touches(node.from, node.to) && marks.length >= 2 && marks[1].from > marks[0].to) {
            out.push(hide.range(marks[0].from, marks[0].to), hide.range(marks[1].from, node.to));
          }
        } else if (
          name === 'URL' &&
          (parent?.name === 'Paragraph' || parent?.name === 'Autolink')
        ) {
          out.push(
            mark('link', { 'data-href': doc.sliceString(node.from, node.to) }).range(
              node.from,
              node.to,
            ),
          );
        } else if (name === 'InlineMath' || name === 'BlockMath') {
          const source = doc.sliceString(node.from, node.to);
          if (!source.includes('\n') && !touches(node.from, node.to)) {
            out.push(Decoration.replace({ widget: new Formula(source) }).range(node.from, node.to));
          } else if (name === 'InlineMath') out.push(mark('code').range(node.from, node.to));
          else {
            for (let p = node.from; p <= node.to; p = doc.lineAt(p).to + 1) {
              out.push(lineClass('block').range(doc.lineAt(p).from));
            }
          }
          return false;
        } else if (name === 'Blockquote') {
          const first = doc.lineAt(node.from);
          const alert = alertOf(first.text);
          for (let p = node.from; p <= node.to; p = doc.lineAt(p).to + 1) {
            out.push(lineClass(alert ? `quote alert ${alert}` : 'quote').range(doc.lineAt(p).from));
          }
          if (alert && !touchesLine(first.from)) {
            out.push(
              Decoration.replace({ widget: new AlertTitle(alert) }).range(
                first.from + first.text.indexOf('['),
                first.from + first.text.indexOf(']') + 1,
              ),
            );
          }
        } else if (name === 'QuoteMark') {
          if (!touchesLine(node.from)) out.push(hide.range(node.from, node.to));
        } else if (name === 'ListItem') {
          let width = 0;
          for (let p: SyntaxNode | null = node.node; p; p = p.parent) {
            if (p.name === 'ListItem') {
              width += p.parent?.name === 'OrderedList' ? 1.8 : p.getChild('Task') ? 1.7 : 1.2;
            }
          }
          const marker =
            node.node.getChild('Task')?.getChild('TaskMarker') ?? node.node.getChild('ListMark');
          for (let p = node.from; p <= node.to; p = doc.lineAt(p).to + 1) {
            const l = doc.lineAt(p);
            const start = p === node.from && marker ? marker.to : l.from;
            listed.set(l.from, {
              width,
              body: start + /^\s*/.exec(doc.sliceString(start, l.to))![0].length,
            });
          }
        } else if (name === 'ListMark') {
          const bullet = parent?.parent?.name === 'BulletList';
          const task = parent?.getChild('Task');
          const look = touchesLine(node.from) ? '' : task ? ' none' : bullet ? ' dot' : '';
          out.push(mark(`marker${look}`).range(node.from, task ? task.from : node.to));
        } else if (name === 'TaskMarker') {
          const on = /x/i.test(doc.sliceString(node.from, node.to));
          out.push(Decoration.replace({ widget: new Checkbox(on) }).range(node.from, node.to));
        } else if (name === 'HorizontalRule') {
          out.push(lineClass('rule').range(doc.lineAt(node.from).from));
          if (!touchesLine(node.from)) out.push(hide.range(node.from, node.to));
        } else if (name === 'FencedCode') {
          const first = doc.lineAt(node.from);
          const last = doc.lineAt(node.to);
          const closed = last.number > first.number && /^\s*[`~]{3,}\s*$/.test(last.text);
          const raw = touches(first.from, last.to);
          for (
            let n = Math.max(first.number, doc.lineAt(from).number);
            n <= Math.min(last.number, doc.lineAt(to).number);
            n++
          ) {
            const l = doc.line(n);
            const edge =
              n === first.number
                ? ' fence first'
                : closed && n === last.number
                  ? ' fence last'
                  : '';
            const inList = listed.get(l.from);
            listed.delete(l.from);
            out.push(
              Decoration.line({
                class: `block${edge}`,
                attributes: inList ? { style: `margin-left: ${inList.width}em` } : {},
              }).range(l.from),
            );
          }
          if (first.from >= from) {
            const body = [];
            for (let n = first.number + 1; n < (closed ? last.number : last.number + 1); n++) {
              body.push(doc.line(n).text);
            }
            out.push(
              Decoration.widget({
                widget: new CopyButton(codeOf(first.text, body)),
                side: 1,
              }).range(first.to),
            );
          }
          if (!raw) {
            const open = /^\s*[`~]{3,}/.exec(first.text)![0].length;
            out.push(hide.range(first.from, first.from + open));
            if (closed && last.length) out.push(hide.range(last.from, last.to));
          }
        } else if (name === 'CodeBlock') {
          for (let p = node.from; p <= node.to; p = doc.lineAt(p).to + 1) {
            out.push(lineClass('block').range(doc.lineAt(p).from));
          }
        } else if (
          name === 'HTMLBlock' ||
          name === 'HTMLTag' ||
          name === 'CommentBlock' ||
          name === 'Comment'
        ) {
          out.push(mark('html').range(node.from, node.to));
        }
        return;
      },
    });
  }
  for (const [from, { width, body }] of listed) {
    if (isReplaced(from, from)) continue;
    out.push(
      Decoration.line({
        attributes: { style: `padding-left: ${width}em; text-indent: -${width}em` },
      }).range(from),
    );
    if (body > from) {
      out.push(
        Decoration.mark({ class: 'indent', attributes: { style: `width: ${width}em` } }).range(
          from,
          body,
        ),
      );
    }
  }
  return Decoration.set(out, true);
}

const decorate = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (
        u.startState.field(imageVersion) !== u.state.field(imageVersion) ||
        u.startState.field(drawings) !== u.state.field(drawings) ||
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        u.focusChanged ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      ) {
        this.decorations = build(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

export const live: Extension = [imageVersion, decorate];
