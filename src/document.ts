import type { SyntaxNode, Tree } from '@lezer/common';
import { isMark, parse, renderCell, urlOf } from './markdown';
import { texOf } from './math';
import { encodeCell, newPipe, parsePipe } from './pipe';
import { newTable, parseTable, type Table, TableError } from './table';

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
  from: number;
}

export interface Drawing {
  kind: 'math' | 'mermaid';
  source: string;
  from: number;
  to: number;
}

export interface Scan {
  html: HtmlTable[];
  pipe: PipeTable[];
  headings: Heading[];
  drawings: Drawing[];
}

const lineStart = (text: string, pos: number) => text.lastIndexOf('\n', pos - 1) + 1;

export function scan(text: string, tree: Tree = parse(text)): Scan {
  const result: Scan = { html: [], pipe: [], headings: [], drawings: [] };
  let done = 0;
  tree.iterate({
    enter(node) {
      const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(node.name);
      if (heading) {
        let title = '';
        let pos = node.from;
        for (let c = node.node.firstChild; c; c = c.nextSibling) {
          if (!isMark(c.name)) continue;
          title += text.slice(pos, c.from);
          pos = c.to;
        }
        title += text.slice(pos, node.to);
        result.headings.push({
          title: title.trim(),
          level: Number(heading[1]),
          from: lineStart(text, node.from),
        });
        return false;
      }
      if (node.name === 'Table') {
        result.pipe.push({ start: lineStart(text, node.from), end: node.to });
        return false;
      }
      if (node.name === 'HTMLBlock') {
        done = scanHtml(text, Math.max(node.from, done), node.to, result.html);
        return false;
      }
      if (node.name === 'BlockMath' || node.name === 'FencedCode') {
        const drawing = readDrawing(text, node.node);
        if (drawing) result.drawings.push(drawing);
        return false;
      }
      return /^(Document|Blockquote|BulletList|OrderedList|ListItem)$/.test(node.name);
    },
  });
  return result;
}

function readDrawing(text: string, node: SyntaxNode): Drawing | undefined {
  const from = lineStart(text, node.from);
  if (text.slice(from, node.from).trim()) return undefined;
  if (node.name === 'BlockMath') {
    return { kind: 'math', source: texOf(text.slice(node.from, node.to)), from, to: node.to };
  }
  const info = node.getChild('CodeInfo');
  const language = info && text.slice(info.from, info.to).split(/\s/)[0].toLowerCase();
  if ((language !== 'mermaid' && language !== 'math') || node.getChildren('CodeMark').length < 2) {
    return undefined;
  }
  const source = node
    .getChildren('CodeText')
    .map((c) => text.slice(c.from, c.to))
    .join('');
  return source.trim() ? { kind: language, source, from, to: node.to } : undefined;
}

function scanHtml(text: string, from: number, to: number, out: HtmlTable[]): number {
  const re = /<!--[\s\S]*?-->|<table(?=[\s>])/gi;
  let done = from;
  re.lastIndex = from;
  for (let m = re.exec(text); m && m.index < to; m = re.exec(text)) {
    if (m[0].startsWith('<!--')) continue;
    const start = m.index;
    try {
      const table = parseTable(text, start);
      if (table.rows.length === 0) throw new TableError('行のない表です');
      out.push({ start, table });
      done = table.end;
    } catch (e) {
      if (!(e instanceof TableError)) throw e;
      out.push({ start, error: e.message });
      const close = text.toLowerCase().indexOf('</table>', start);
      done = close < 0 ? text.length : close + 8;
    }
    re.lastIndex = done;
  }
  return done;
}

interface LinkPlace {
  href: string;
  from: number;
  to: number;
}

export function linkPlaces(text: string): LinkPlace[] {
  const out: LinkPlace[] = [];
  parse(text).iterate({
    enter(node) {
      if (/^(Link|Image|LinkReference)$/.test(node.name)) {
        const href = urlOf(text, node.node);
        const url = node.node.getChild('URL');
        if (!href || !url) return;
        const from = url.from + (text[url.from] === '<' ? 1 : 0);
        out.push({ href, from, to: from + href.length });
      } else if (node.name === 'HTMLBlock' || node.name === 'HTMLTag') {
        for (const m of text
          .slice(node.from, node.to)
          .matchAll(/<(?:a|img)\b[^>]*?\s(?:href|src)=(?:"([^"]+)"|'([^']+)')/gi)) {
          const value = m[1] ?? m[2];
          const to = node.from + m.index + m[0].length - 1;
          out.push({ href: unescapeHtml(value), from: to - value.length, to });
        }
      }
    },
  });
  return out;
}

export const linksIn = (text: string): Set<string> =>
  new Set(linkPlaces(text).map(({ href }) => href));

const unescapeHtml = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const newline = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

export function pipeToHtml(text: string, { start, end }: PipeTable): string {
  const table = parsePipe(text, start, end);
  const align = table.delimiter.cells.map(({ text: d }) => {
    const side = d.startsWith(':')
      ? d.endsWith(':')
        ? 'center'
        : 'left'
      : d.endsWith(':')
        ? 'right'
        : '';
    return side && ` style="text-align:${side}"`;
  });
  const rows = table.rows.map((row, r) => {
    const tag = r === 0 ? 'th' : 'td';
    const cells = align.map(
      (a, c) => `<${tag}${a}>${renderCell(encodeCell(row.cells[c]?.text ?? ''))}</${tag}>`,
    );
    return `<tr>${cells.join('')}</tr>`;
  });
  return (
    text.slice(0, start) + ['<table>', ...rows, '</table>'].join(newline(text)) + text.slice(end)
  );
}

export function insertTable(
  text: string,
  pos: number,
  kind: 'html' | 'pipe',
): { text: string; start: number } {
  const nl = newline(text);
  const head = text.slice(0, pos).trimEnd();
  const tail = text.slice(pos).replace(/^(?:[ \t]*\r?\n)+/, '');
  const lead = head === '' ? '' : head + nl + nl;
  return {
    text: `${lead}${kind === 'html' ? newTable(3, 3, nl) : newPipe(3, 3, nl)}${nl}${tail === '' ? '' : nl + tail}`,
    start: lead.length,
  };
}
