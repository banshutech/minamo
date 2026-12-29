// 文書の中から、表と見出しを探す。
import type { SyntaxNode, Tree } from "@lezer/common";
import { isMark, parse, renderCell, urlOf } from "./markdown";
import { texOf } from "./math";
import { encodeCell, newPipe, parsePipe } from "./pipe";
import { newTable, parseTable, type Table, TableError } from "./table";

interface HtmlTable {
  start: number;
  table?: Table;
  error?: string;
}

interface PipeTable {
  start: number;
  end: number;
}

export interface Heading {
  title: string;
  level: number;
  /** 見出しの行の先頭。 */
  from: number;
}

/** 絵にして見せるもの。独立した数式と、mermaidの図。 */
export interface Drawing {
  kind: "math" | "mermaid";
  source: string;
  /** 行の先頭から末尾まで。 */
  from: number;
  to: number;
}

export interface Scan {
  html: HtmlTable[];
  pipe: PipeTable[];
  headings: Heading[];
  drawings: Drawing[];
}

const lineStart = (text: string, pos: number) => text.lastIndexOf("\n", pos - 1) + 1;

export function scan(text: string, tree: Tree = parse(text)): Scan {
  const result: Scan = { html: [], pipe: [], headings: [], drawings: [] };
  let done = 0;
  tree.iterate({
    enter(node) {
      const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(node.name);
      if (heading) {
        let title = "";
        let pos = node.from;
        for (let c = node.node.firstChild; c; c = c.nextSibling) {
          if (!isMark(c.name)) continue;
          title += text.slice(pos, c.from);
          pos = c.to;
        }
        title += text.slice(pos, node.to);
        result.headings.push({ title: title.trim(), level: Number(heading[1]), from: lineStart(text, node.from) });
        return false;
      }
      if (node.name === "Table") {
        result.pipe.push({ start: lineStart(text, node.from), end: node.to });
        return false;
      }
      if (node.name === "HTMLBlock") {
        done = scanHtml(text, Math.max(node.from, done), node.to, result.html);
        return false;
      }
      if (node.name === "BlockMath" || node.name === "FencedCode") {
        const drawing = readDrawing(text, node.node);
        if (drawing) result.drawings.push(drawing);
        return false;
      }
      // 中に表や見出しを持てるのは、これらだけ。
      return /^(Document|Blockquote|BulletList|OrderedList|ListItem)$/.test(node.name);
    },
  });
  return result;
}

function readDrawing(text: string, node: SyntaxNode): Drawing | undefined {
  const from = lineStart(text, node.from);
  // 同じ行にほかの文字（引用の > など）があるときは、それを隠さないよう、ソースのまま見せる。
  if (text.slice(from, node.from).trim()) return undefined;
  if (node.name === "BlockMath") return { kind: "math", source: texOf(text.slice(node.from, node.to)), from, to: node.to };
  const info = node.getChild("CodeInfo");
  const language = info && text.slice(info.from, info.to).split(/\s/)[0].toLowerCase();
  if ((language !== "mermaid" && language !== "math") || node.getChildren("CodeMark").length < 2) return undefined;
  const source = node.getChildren("CodeText").map((c) => text.slice(c.from, c.to)).join("");
  return source.trim() ? { kind: language, source, from, to: node.to } : undefined;
}

function scanHtml(text: string, from: number, to: number, out: HtmlTable[]): number {
  const re = /<!--[\s\S]*?-->|<table(?=[\s>])/gi;
  let done = from;
  re.lastIndex = from;
  for (let m = re.exec(text); m && m.index < to; m = re.exec(text)) {
    if (m[0].startsWith("<!--")) continue;
    const start = m.index;
    try {
      const table = parseTable(text, start);
      if (table.rows.length === 0) throw new TableError("行のない表です");
      out.push({ start, table });
      done = table.end;
    } catch (e) {
      if (!(e instanceof TableError)) throw e;
      out.push({ start, error: e.message });
      const close = text.toLowerCase().indexOf("</table>", start);
      done = close < 0 ? text.length : close + 8;
    }
    re.lastIndex = done;
  }
  return done;
}

/** 文書の中のリンクと画像の行き先。 */
export function linksIn(text: string): Set<string> {
  const out = new Set<string>();
  parse(text).iterate({
    enter(node) {
      if (node.name === "Link" || node.name === "Image") {
        const url = urlOf(text, node.node);
        if (url) out.add(url);
      } else if (node.name === "HTMLBlock" || node.name === "HTMLTag") {
        for (const m of text.slice(node.from, node.to).matchAll(/<(?:a|img)\b[^>]*?\s(?:href|src)=(?:"([^"]+)"|'([^']+)')/gi)) out.add(unescapeHtml(m[1] ?? m[2]));
      }
    },
  });
  return out;
}

const unescapeHtml = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const newline = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");

/** Markdownの表をHTML表に置き換える。1行を1つの <tr> にまとめて、差分を読みやすくする。 */
export function pipeToHtml(text: string, { start, end }: PipeTable): string {
  const table = parsePipe(text, start, end);
  const align = table.delimiter.cells.map(({ text: d }) => {
    const side = d.startsWith(":") ? (d.endsWith(":") ? "center" : "left") : d.endsWith(":") ? "right" : "";
    return side && ` style="text-align:${side}"`;
  });
  const rows = table.rows.map((row, r) => {
    const tag = r === 0 ? "th" : "td";
    const cells = align.map((a, c) => `<${tag}${a}>${renderCell(encodeCell(row.cells[c]?.text ?? ""))}</${tag}>`);
    return `<tr>${cells.join("")}</tr>`;
  });
  return text.slice(0, start) + ["<table>", ...rows, "</table>"].join(newline(text)) + text.slice(end);
}

/** pos に空の表を入れる。前後に空行を確保する。 */
export function insertTable(text: string, pos: number, kind: "html" | "pipe"): { text: string; start: number } {
  const nl = newline(text);
  const head = text.slice(0, pos).trimEnd();
  const tail = text.slice(pos).replace(/^(?:[ \t]*\r?\n)+/, "");
  const lead = head === "" ? "" : head + nl + nl;
  return { text: `${lead}${kind === "html" ? newTable(3, 3, nl) : newPipe(3, 3, nl)}${nl}${tail === "" ? "" : nl + tail}`, start: lead.length };
}
