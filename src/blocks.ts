// 行の先頭の記号（見出し、箇条書き、引用）を付け外しする。行の中身は変えない。

export type Block = "bullet" | "ordered" | "task" | "quote";

const HEADING = /^(\s*)#{1,6}(?:\s+|$)/;
const LIST = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const QUOTE = /^(\s*)>\s?/;
const IS: Record<Block, RegExp> = {
  bullet: /^\s*[-*+]\s+(?!\[[ xX]\]\s)/,
  ordered: /^\s*\d+[.)]\s+/,
  task: /^\s*[-*+]\s+\[[ xX]\]\s+/,
  quote: QUOTE,
};

const plain = (line: string) => line.replace(HEADING, "$1").replace(LIST, "$1");
const blank = (line: string) => !line.trim();

/** 見出しにする。0 は本文に戻す。 */
export function setHeading(lines: string[], level: number): string[] {
  return lines.map((l) => (blank(l) && lines.length > 1 ? l : (level ? `${"#".repeat(level)} ` : "") + plain(l).trimStart()));
}

/** すべての行がすでにその形なら外し、そうでなければその形にする。 */
export function toggleBlock(lines: string[], kind: Block): string[] {
  const skip = (l: string) => blank(l) && lines.length > 1;
  const on = lines.every((l) => skip(l) || IS[kind].test(l));
  if (kind === "quote") return lines.map((l) => (on ? l.replace(QUOTE, "$1") : `> ${l}`.trimEnd() + (blank(l) ? " " : "")));
  let number = 0;
  return lines.map((l) => {
    if (skip(l)) return l;
    if (on) return plain(l);
    const [indent] = /^\s*/.exec(l)!;
    const mark = kind === "bullet" ? "-" : kind === "task" ? "- [ ]" : `${++number}.`;
    return `${indent}${mark} ${plain(l).trimStart()}`;
  });
}
