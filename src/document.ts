import MarkdownIt from "markdown-it";
import { newTable, parseTable, type Table, TableError } from "./table";

const md = new MarkdownIt({ html: true });
md.normalizeLink = (url: string) => url;
md.validateLink = () => true;

export interface HtmlTable {
  start: number;
  line: number;
  heading: string;
  table?: Table;
  error?: string;
}

export interface PipeTable {
  start: number;
  end: number;
  line: number;
  heading: string;
}

export interface Heading {
  title: string;
  level: number;
  line: number;
}

export interface Scan {
  html: HtmlTable[];
  pipe: PipeTable[];
  headings: Heading[];
}

function lineStarts(text: string): number[] {
  const out = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) out.push(i + 1);
  return out;
}

/** 文書中の表と見出しを探す。コードブロックの中は対象にならない。 */
export function scan(text: string): Scan {
  const starts = lineStarts(text);
  const at = (line: number) => starts[line] ?? text.length;
  const result: Scan = { html: [], pipe: [], headings: [] };
  let heading = "";
  let done = 0;
  const tokens = md.parse(text, {});
  tokens.forEach((token, i) => {
    if (!token.map) return;
    const [from, to] = token.map;
    if (token.type === "heading_open") {
      heading = tokens[i + 1].content;
      result.headings.push({ title: heading, level: Number(token.tag.slice(1)), line: from });
    } else if (token.type === "table_open") {
      const end = text.slice(0, at(to)).trimEnd().length;
      result.pipe.push({ start: at(from), end, line: from, heading });
    } else if (token.type === "html_block") {
      const re = /<!--[\s\S]*?-->|<table(?=[\s>])/gi;
      re.lastIndex = Math.max(at(from), done);
      for (let m = re.exec(text); m && m.index < at(to); m = re.exec(text)) {
        if (m[0].startsWith("<!--")) continue;
        const start = m.index;
        const line = starts.findLastIndex((s) => s <= start);
        try {
          const table = parseTable(text, start);
          if (table.rows.length === 0) throw new TableError("行のない表です");
          result.html.push({ start, line, heading, table });
          done = table.end;
        } catch (e) {
          if (!(e instanceof TableError)) throw e;
          result.html.push({ start, line, heading, error: e.message });
          const close = text.toLowerCase().indexOf("</table>", start);
          done = close < 0 ? text.length : close + 8;
        }
        re.lastIndex = done;
      }
    }
  });
  return result;
}

const newline = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");

/** Markdownの表をHTML表に置き換える。1行を1つの <tr> にまとめて、差分を読みやすくする。 */
export function pipeToHtml(text: string, table: PipeTable): string {
  const nl = newline(text);
  const html = md
    .render(text.slice(table.start, table.end))
    .replace(/<\/?(?:thead|tbody)>\n?/g, "")
    .replace(/<tr>\n/g, "<tr>")
    .replace(/(<\/t[dh]>)\n/g, "$1")
    .trim()
    .replace(/\n/g, nl);
  if (!html.startsWith("<table>")) throw new TableError("リストや引用の中の表は変換できません");
  return text.slice(0, table.start) + html + text.slice(table.end);
}

/** 指定した行の前に空の表を入れる。前後に空行を確保する。 */
export function insertTable(text: string, line: number, rows = 3, cols = 3): { text: string; start: number } {
  const nl = newline(text);
  const pos = lineStarts(text)[line] ?? text.length;
  const head = text.slice(0, pos).trimEnd();
  const tail = text.slice(pos).replace(/^(?:[ \t]*\r?\n)+/, "");
  const lead = head === "" ? "" : head + nl + nl;
  return { text: `${lead}${newTable(rows, cols, nl)}${nl}${tail === "" ? "" : nl + tail}`, start: lead.length };
}
