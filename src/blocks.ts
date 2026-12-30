export type Block = 'bullet' | 'ordered' | 'task' | 'quote';

const HEADING = /^(\s*)#{1,6}(?:\s+|$)/;
const LIST = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const QUOTE = /^(\s*)>\s?/;
const IS: Record<Block, RegExp> = {
  bullet: /^\s*[-*+]\s+(?!\[[ xX]\]\s)/,
  ordered: /^\s*\d+[.)]\s+/,
  task: /^\s*[-*+]\s+\[[ xX]\]\s+/,
  quote: QUOTE,
};

export function codeOf(fence: string, body: string[]): string {
  const width = Math.max(0, fence.search(/[`~]{3}/));
  return body.map((l) => l.replace(new RegExp(`^[\\s>]{0,${width}}`), '')).join('\n');
}

const plain = (line: string) => line.replace(HEADING, '$1').replace(LIST, '$1');
const blank = (line: string) => !line.trim();

export function setHeading(lines: string[], level: number): string[] {
  return lines.map((l) =>
    blank(l) && lines.length > 1
      ? l
      : (level ? `${'#'.repeat(level)} ` : '') + plain(l).trimStart(),
  );
}

export function toggleBlock(lines: string[], kind: Block): string[] {
  const skip = (l: string) => blank(l) && lines.length > 1;
  const on = lines.every((l) => skip(l) || IS[kind].test(l));
  if (kind === 'quote') {
    return lines.map((l) =>
      on ? l.replace(QUOTE, '$1') : `> ${l}`.trimEnd() + (blank(l) ? ' ' : ''),
    );
  }
  let number = 0;
  return lines.map((l) => {
    if (skip(l)) return l;
    if (on) return plain(l);
    const [indent] = /^\s*/.exec(l)!;
    const mark = kind === 'bullet' ? '-' : kind === 'task' ? '- [ ]' : `${++number}.`;
    return `${indent}${mark} ${plain(l).trimStart()}`;
  });
}
