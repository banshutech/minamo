// HTML表とMarkdownの表で違うところ。表の画面(grid.ts)は、この違いを知らずに済む。
import { pipeToHtml } from "../document";
import { escapeHtml, renderCell } from "../markdown";
import { applyPipeOp, encodeCell, needsHtml } from "../pipe";
import { applyOp, type Op } from "../table";
import { formula } from "./draw";

export type Tag = "strong" | "em" | "del" | "code" | "a";

/** 文書の中の、表の範囲。 */
export interface Place {
  start: number;
  end: number;
}

export interface Format {
  /** セルを表示するときのHTML。数式は、あとから drawFormulas で描く。 */
  view(source: string): string;
  /** セルを編集するときのHTML。 */
  edit(source: string): string;
  /** 編集中のセルの内容を、文書に書く形にする。 */
  read(cell: HTMLElement): string;
  /** 貼り付けた文字を、文書に書く形にする。 */
  encode(text: string): string;
  lineBreak(): Node;
  /** 選んだ文字に書式を付ける前後の記号。画面の要素で囲む形式では undefined。 */
  marks?: Record<Tag, [string, string]>;
  apply(text: string, place: Place, op: Op): string;
}

const same = (s: string) => s;

export const formats: Record<"html" | "pipe", Format> = {
  html: {
    view: same,
    edit: same,
    // 末尾の <br> は、改行を見せるために画面で足したもの。
    read: (cell) => cell.innerHTML.replace(/^(\s|<br>)+$/, "").replace(/<br>$/, "").trim(),
    encode: escapeHtml,
    lineBreak: () => document.createElement("br"),
    apply: (text, { start }, op) => applyOp(text, start, op),
  },
  pipe: {
    view: (source) => renderCell(encodeCell(source), formula),
    edit: escapeHtml,
    read: (cell) => cell.innerText.trim().replace(/\n/g, "<br>"),
    encode: same,
    lineBreak: () => document.createTextNode("<br>"),
    marks: { strong: ["**", "**"], em: ["*", "*"], del: ["~~", "~~"], code: ["`", "`"], a: ["[", "](url)"] },
    apply(text, place, op) {
      if (!needsHtml(op)) return applyPipeOp(text, place.start, place.end, op);
      const html = pipeToHtml(text, place);
      return applyOp(html, html.indexOf("<table>", place.start), op);
    },
  },
};
