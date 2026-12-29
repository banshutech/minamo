// Markdownの構文解析。本文の装飾も、表や見出しの検出も、同じパーサーの結果を使う。
import type { SyntaxNode, Tree } from "@lezer/common";
import { GFM, type MarkdownExtension, parser } from "@lezer/markdown";
import { math } from "./math";

export const extensions: MarkdownExtension = [GFM, math];
const markdown = parser.configure(extensions);

export const parse = (text: string): Tree => markdown.parse(text);

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (s: string) => escapeHtml(s).replace(/"/g, "&quot;");

export const isMark = (name: string) => name.endsWith("Mark");

/** リンクや画像の行き先。 */
export function urlOf(text: string, node: SyntaxNode): string | undefined {
  const url = node.name === "URL" ? node : node.getChild("URL");
  return url ? text.slice(url.from, url.to).replace(/^<|>$/g, "") : undefined;
}

/** 行の中のMarkdownをHTMLにする。数式は、formula を渡さなければ書かれたとおりに残す。 */
export function renderInline(text: string, node: SyntaxNode, formula = escapeHtml): string {
  const inside = (from = node.from, to = node.to) => {
    let out = "";
    let pos = from;
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.from < from || c.to > to) continue;
      out += escapeHtml(text.slice(pos, c.from)) + renderInline(text, c, formula);
      pos = c.to;
    }
    return out + escapeHtml(text.slice(pos, to));
  };
  switch (node.name) {
    case "Emphasis":
      return `<em>${inside()}</em>`;
    case "StrongEmphasis":
      return `<strong>${inside()}</strong>`;
    case "Strikethrough":
      return `<s>${inside()}</s>`;
    case "InlineCode": {
      const marks = node.getChildren("CodeMark");
      const code = text.slice(marks[0].to, marks[marks.length - 1].from).replace(/\\\|/g, "|");
      return `<code>${escapeHtml(/^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code)}</code>`;
    }
    case "Link":
    case "Image": {
      const url = urlOf(text, node);
      const [open, close] = node.getChildren("LinkMark");
      if (url === undefined || !close) return escapeHtml(text.slice(node.from, node.to));
      const title = node.getChild("LinkTitle");
      const hint = title ? ` title="${escapeAttribute(text.slice(title.from + 1, title.to - 1))}"` : "";
      if (node.name === "Image") return `<img src="${escapeAttribute(url)}" alt="${escapeAttribute(text.slice(open.to, close.from))}"${hint}>`;
      return `<a href="${escapeAttribute(url)}"${hint}>${inside(open.to, close.from)}</a>`;
    }
    case "Autolink":
    case "URL": {
      const url = urlOf(text, node) ?? "";
      const href = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : url.includes("@") ? `mailto:${url}` : `http://${url}`;
      return `<a href="${escapeAttribute(href)}">${escapeHtml(url)}</a>`;
    }
    case "HTMLTag":
    case "Comment":
    case "Entity":
      return text.slice(node.from, node.to);
    case "Escape":
      return escapeHtml(text.slice(node.from + 1, node.to));
    case "InlineMath":
      return formula(text.slice(node.from, node.to).replace(/\\\|/g, "|"));
    case "HardBreak":
      return "<br>";
    default:
      return isMark(node.name) ? "" : inside();
  }
}

/** Markdownの表のセルをHTMLにする。cell は | をエスケープした、文書に書かれるとおりの文字列。 */
export function renderCell(cell: string, formula?: (source: string) => string): string {
  const text = `| ${cell} |\n| --- |`;
  const node = parse(text).topNode.getChild("Table")?.getChild("TableHeader")?.getChild("TableCell");
  return node ? renderInline(text, node, formula) : escapeHtml(cell);
}
