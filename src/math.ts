import type { BlockContext, Element, InlineContext, Line, MarkdownConfig } from '@lezer/markdown';

const DOLLAR = 36;
const word = /[A-Za-z0-9_]/;

function inline(cx: InlineContext, next: number, pos: number): number {
  if (next !== DOLLAR) return -1;
  const mark = cx.char(pos + 1) === DOLLAR ? '$$' : '$';
  const start = pos + mark.length;
  const before = pos > cx.offset ? cx.slice(pos - 1, pos) : '';
  if (word.test(before) || before === '$' || cx.char(start) === DOLLAR) return -1;
  const text = cx.slice(start, cx.end);
  if (mark === '$' && /^\s/.test(text)) return -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '`') return -1;
    else if (text.startsWith(mark, i)) {
      const after = text[i + mark.length] ?? '';
      if (
        !text.slice(0, i).trim() ||
        word.test(after) ||
        after === '$' ||
        (mark === '$' && /\s/.test(text[i - 1]))
      ) {
        return -1;
      }
      const end = start + i;
      return cx.addElement(
        cx.elt('InlineMath', pos, end + mark.length, [
          cx.elt('MathMark', pos, start),
          cx.elt('MathMark', end, end + mark.length),
        ]),
      );
    }
  }
  return -1;
}

function opens(line: Line): 'line' | 'block' | undefined {
  const text = line.text.slice(line.pos).trimEnd();
  if (!text.startsWith('$$') || line.indent - line.baseIndent >= 4) return undefined;
  const close = text.indexOf('$$', 2);
  if (close < 0) return 'block';
  return close === text.length - 2 && text.slice(2, close).trim() ? 'line' : undefined;
}

type LineInContainer = Line & { depth: number };

function block(cx: BlockContext, line: Line): boolean {
  const kind = opens(line);
  if (!kind) return false;
  const from = cx.lineStart + line.pos;
  const marks: Element[] = [cx.elt('MathMark', from, from + 2)];
  let source = line.text.slice(line.pos);
  let to = from + source.trimEnd().length;
  let closed = kind === 'line';
  while (
    cx.nextLine() &&
    !closed &&
    (line as LineInContainer).depth >= cx.depth &&
    line.text.slice(line.basePos).trim()
  ) {
    const text = line.text.trimEnd();
    marks.push(...line.markers);
    source += `\n${line.text}`;
    to = cx.lineStart + text.length;
    closed = text.endsWith('$$');
  }
  if (closed) {
    cx.addElement(cx.elt('BlockMath', from, to, [...marks, cx.elt('MathMark', to - 2, to)]));
  } else {
    cx.addElement(
      cx.elt('Paragraph', from, to, cx.parser.parseInline(source.slice(0, to - from), from)),
    );
  }
  return true;
}

export const math: MarkdownConfig = {
  defineNodes: [{ name: 'BlockMath', block: true }, 'InlineMath', 'MathMark'],
  parseInline: [{ name: 'InlineMath', parse: inline, after: 'InlineCode' }],
  parseBlock: [
    {
      name: 'BlockMath',
      parse: block,
      before: 'FencedCode',
      endLeaf: (_, line) => opens(line) !== undefined,
    },
  ],
};

export const texOf = (source: string): string => {
  const size = source.startsWith('$$') ? 2 : 1;
  return source.slice(size, -size);
};
