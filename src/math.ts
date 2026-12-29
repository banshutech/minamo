// 数式（$…$ と $$…$$）の構文。書き方の決まりは、VS Codeのプレビューに合わせている。
import type { BlockContext, Element, InlineContext, Line, MarkdownConfig } from "@lezer/markdown";

const DOLLAR = 36;
const word = /[A-Za-z0-9_]/;

/** 段落の中の数式。「$5 と $10」のような金額を数式にしないよう、$ の前後の文字を見る。 */
function inline(cx: InlineContext, next: number, pos: number): number {
  if (next !== DOLLAR) return -1;
  const mark = cx.char(pos + 1) === DOLLAR ? "$$" : "$";
  const start = pos + mark.length;
  const before = pos > cx.offset ? cx.slice(pos - 1, pos) : "";
  if (word.test(before) || before === "$" || cx.char(start) === DOLLAR) return -1;
  const text = cx.slice(start, cx.end);
  if (mark === "$" && /^\s/.test(text)) return -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\") i++;
    // コードの始まり。数式の中では使わない。
    else if (text[i] === "`") return -1;
    else if (text.startsWith(mark, i)) {
      const after = text[i + mark.length] ?? "";
      if (!text.slice(0, i).trim() || word.test(after) || after === "$" || (mark === "$" && /\s/.test(text[i - 1]))) return -1;
      const end = start + i;
      return cx.addElement(cx.elt("InlineMath", pos, end + mark.length, [cx.elt("MathMark", pos, start), cx.elt("MathMark", end, end + mark.length)]));
    }
  }
  return -1;
}

/** 行の先頭の $$ から始まる数式の、始まり方。 */
function opens(line: Line): "line" | "block" | undefined {
  const text = line.text.slice(line.pos).trimEnd();
  if (!text.startsWith("$$") || line.indent - line.baseIndent >= 4) return undefined;
  const close = text.indexOf("$$", 2);
  if (close < 0) return "block";
  return close === text.length - 2 && text.slice(2, close).trim() ? "line" : undefined;
}

function block(cx: BlockContext, line: Line): boolean {
  const kind = opens(line);
  if (!kind) return false;
  const from = cx.lineStart + line.pos;
  const marks: Element[] = [cx.elt("MathMark", from, from + 2)];
  let source = line.text.slice(line.pos);
  let to = from + source.trimEnd().length;
  let closed = kind === "line";
  // line.depth は型定義にないが、標準の構文（FencedCode）も、囲みの外に出たかをこれで見ている。
  while (cx.nextLine() && !closed && (line as Line & { depth: number }).depth >= cx.depth && line.text.slice(line.basePos).trim()) {
    const text = line.text.trimEnd();
    marks.push(...line.markers);
    source += `\n${line.text}`;
    to = cx.lineStart + text.length;
    closed = text.endsWith("$$");
  }
  if (closed) cx.addElement(cx.elt("BlockMath", from, to, [...marks, cx.elt("MathMark", to - 2, to)]));
  // 閉じていないとき、書きかけの $$ が後ろの文書を飲み込まないよう、空行までの段落として扱う。
  else cx.addElement(cx.elt("Paragraph", from, to, cx.parser.parseInline(source.slice(0, to - from), from)));
  return true;
}

export const math: MarkdownConfig = {
  defineNodes: [{ name: "BlockMath", block: true }, "InlineMath", "MathMark"],
  parseInline: [{ name: "InlineMath", parse: inline, after: "InlineCode" }],
  parseBlock: [{ name: "BlockMath", parse: block, before: "FencedCode", endLeaf: (_, line) => opens(line) !== undefined }],
};

/** 数式の中身。前後の $ と $$ を除く。 */
export const texOf = (source: string) => {
  const size = source.startsWith("$$") ? 2 : 1;
  return source.slice(size, -size);
};
