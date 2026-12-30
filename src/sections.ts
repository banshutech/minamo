import type { Heading } from './document';

export interface Move {
  remove: { from: number; to: number };
  at: number;
  insert: string;
  headingAt: number;
}

const lineStart = (text: string, pos: number) => text.lastIndexOf('\n', pos - 1) + 1;

export function sectionEnd(headings: readonly Heading[], index: number): number {
  const { level } = headings[index];
  const next = headings.findIndex((h, i) => i > index && h.level <= level);
  return next === -1 ? headings.length : next;
}

export function moveSection(
  text: string,
  headings: readonly Heading[],
  index: number,
  before: number,
): Move | undefined {
  const last = sectionEnd(headings, index);
  if (before >= index && before <= last) return undefined;
  const start = (i: number) =>
    i < headings.length ? lineStart(text, headings[i].from) : text.length;
  const from = start(index);
  const to = start(last);
  const body = text.slice(from, to).replace(/\n*$/, '\n');
  if (before < headings.length) {
    let cut = from;
    const atEnd = to === text.length;
    while (atEnd && cut >= 2 && text[cut - 1] === '\n' && text[cut - 2] === '\n') {
      cut--;
    }
    return { remove: { from: cut, to }, at: start(before), insert: `${body}\n`, headingAt: 0 };
  }
  const rest = text.slice(0, from) + text.slice(to);
  const gap = rest.endsWith('\n\n') || rest === '' ? '' : rest.endsWith('\n') ? '\n' : '\n\n';
  return { remove: { from, to }, at: text.length, insert: gap + body, headingAt: gap.length };
}
