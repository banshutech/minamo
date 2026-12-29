import { moved, type Op, TableError } from './table';

export interface PipeCell {
  start: number;
  end: number;
  text: string;
}

export interface PipeRow {
  start: number;
  end: number;
  indent: string;
  cells: PipeCell[];
}

export interface Pipe {
  start: number;
  end: number;
  rows: PipeRow[];
  delimiter: PipeRow;
  width: number;
}

function parseLine(line: string, start: number): PipeRow {
  const indent = /^\s*/.exec(line)![0];
  const bars: number[] = [];
  for (let i = indent.length; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '|') bars.push(i);
  }
  const edges = [...bars];
  if (bars[0] !== indent.length) edges.unshift(indent.length - 1);
  if (bars.at(-1) !== line.trimEnd().length - 1) edges.push(line.trimEnd().length);
  const cells = edges.slice(1).map((to, i) => {
    const from = edges[i] + 1;
    return {
      start: start + from,
      end: start + to,
      text: line.slice(from, to).trim().replace(/\\\|/g, '|'),
    };
  });
  return { start, end: start + line.length, indent, cells };
}

export function parsePipe(text: string, start: number, end: number): Pipe {
  const rows: PipeRow[] = [];
  let pos = start;
  for (const line of text.slice(start, end).split('\n')) {
    const body = line.replace(/\r$/, '');
    if (/^\s*>/.test(body)) throw new TableError('引用の中の表です');
    rows.push(parseLine(body, pos));
    pos += line.length + 1;
  }
  const [delimiter] = rows.splice(1, 1);
  if (!delimiter || !delimiter.cells.every((c) => /^:?-+:?$/.test(c.text))) {
    throw new TableError('表の形ではありません');
  }
  return { start, end, rows, delimiter, width: rows[0].cells.length };
}

export const encodeCell = (s: string): string =>
  s.trim().replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|');

export function newPipe(rows: number, cols: number, nl: string): string {
  const line = (cell: string) => `|${Array.from({ length: cols }, () => cell).join('|')}|`;
  return [line('  '), line(' --- '), ...Array.from({ length: rows - 1 }, () => line('  '))].join(
    nl,
  );
}

function rebuild(
  text: string,
  row: PipeRow,
  width: number,
  change: (cells: string[]) => void,
): string {
  const cells = row.cells.map((c) => text.slice(c.start, c.end));
  while (cells.length < width) cells.push('  ');
  change(cells);
  return `${row.indent}|${cells.join('|')}|`;
}

const pad = (s: string) => ` ${encodeCell(s)} `;

export const needsHtml = (op: Op): boolean => op.kind === 'merge' || op.kind === 'toggleHeader';

export function applyPipeOp(text: string, start: number, end: number, op: Op): string {
  const t = parsePipe(text, start, end);
  const out = new Map<PipeRow, string>();
  const line = (row: PipeRow) => out.get(row) ?? text.slice(row.start, row.end);
  let rows = [...t.rows];
  let delimiter = text.slice(t.delimiter.start, t.delimiter.end);
  const nl = text.slice(start, end).includes('\r\n') ? '\r\n' : '\n';

  const blank = (ref: PipeRow, width = t.width): PipeRow => {
    const row = { ...ref, cells: [] };
    out.set(row, `${ref.indent}|${Array.from({ length: width }, () => '  ').join('|')}|`);
    return row;
  };
  const set = (row: PipeRow, c: number, value: string) => {
    const cell = row.cells[c];
    if (cell && cell.text === value) return;
    out.set(
      row,
      rebuild(text, row, t.width, (cells) => {
        const old = cells[c];
        const lead = old.trim() ? /^\s*/.exec(old)![0] : ' ';
        const tail = old.trim() ? /\s*$/.exec(old)![0] : ' ';
        cells[c] = lead + encodeCell(value) + tail;
      }),
    );
  };
  const columns = (change: (cells: string[], empty: string) => void) => {
    for (const row of rows) {
      out.set(
        row,
        rebuild(text, row, t.width, (cells) => change(cells, '  ')),
      );
    }
    delimiter = rebuild(text, t.delimiter, t.width, (cells) => change(cells, ' --- '));
  };

  switch (op.kind) {
    case 'setCell':
      if (!rows[op.r]) throw new TableError('セルがありません');
      set(rows[op.r], op.c, op.html);
      break;
    case 'clear':
      for (let r = op.rect.r1; r <= op.rect.r2; r++) {
        out.set(
          rows[r],
          rebuild(text, rows[r], t.width, (cells) => cells.fill('  ', op.rect.c1, op.rect.c2 + 1)),
        );
      }
      break;
    case 'insertRow':
      if (op.r === 0 && !op.after) throw new TableError('見出し行の上には追加できません');
      rows.splice(op.after ? op.r + 1 : op.r, 0, blank(rows[op.r]));
      break;
    case 'deleteRows':
      if (op.r1 === 0) throw new TableError('見出し行は削除できません');
      rows.splice(op.r1, op.r2 - op.r1 + 1);
      break;
    case 'insertCol':
      columns((cells, empty) => cells.splice(op.after ? op.c + 1 : op.c, 0, empty));
      break;
    case 'deleteCols':
      if (op.c2 - op.c1 + 1 >= t.width) throw new TableError('すべての列は削除できません');
      columns((cells) => cells.splice(op.c1, op.c2 - op.c1 + 1));
      break;
    case 'moveRows': {
      if (op.first === 0 || op.to === 0) {
        throw new TableError('Markdownの表では、見出し行を動かせません');
      }
      const { low, order } = moved(rows, op);
      rows.splice(low, order.length, ...order);
      break;
    }
    case 'moveCols':
      columns((cells) => {
        const { low, order } = moved(cells, op);
        cells.splice(low, order.length, ...order);
      });
      break;
    case 'fill': {
      const width = Math.max(t.width, op.c + Math.max(0, ...op.data.map((d) => d.length)));
      while (rows.length < op.r + op.data.length) rows.push(blank(rows.at(-1)!, 0));
      const grow = (row: PipeRow, empty: string, change: (cells: string[]) => void = () => {}) =>
        rebuild(text, row, width, (cells) => {
          for (let i = Math.max(row.cells.length, t.width); i < width; i++) cells[i] = empty;
          change(cells);
        });
      rows.forEach((row, r) => {
        const data = op.data[r - op.r];
        if (width > t.width || data) {
          out.set(
            row,
            grow(row, '  ', (cells) => data?.forEach((v, i) => (cells[op.c + i] = pad(v)))),
          );
        }
      });
      if (width > t.width) delimiter = grow(t.delimiter, ' --- ');
      break;
    }
    case 'split':
      throw new TableError('結合されたセルではありません');
    case 'merge':
    case 'toggleHeader':
      throw new TableError('HTML表に変換してから操作してください');
    default:
      return op satisfies never;
  }
  rows = rows.filter(Boolean);
  const [head, ...body] = rows;
  return (
    text.slice(0, start) + [line(head), delimiter, ...body.map(line)].join(nl) + text.slice(end)
  );
}
