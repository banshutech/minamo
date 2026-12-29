export interface Cell {
  tag: 'td' | 'th';
  start: number;
  openEnd: number;
  innerStart: number;
  innerEnd: number;
  closeStart: number;
  end: number;
  row: number;
  col: number;
  rowspan: number;
  colspan: number;
}

export interface Row {
  start: number;
  openEnd: number;
  closeStart: number;
  end: number;
  section: number;
  isHead: boolean;
  cells: Cell[];
}

export interface Table {
  start: number;
  end: number;
  rows: Row[];
  width: number;
  grid: Array<Array<Cell | undefined>>;
  cols: Array<{ start: number; end: number }>;
}

export interface Rect {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface Move {
  kind: 'moveRows' | 'moveCols';
  first: number;
  last: number;
  to: number;
}

export type Op =
  | { kind: 'setCell'; r: number; c: number; html: string }
  | { kind: 'fill'; r: number; c: number; data: string[][] }
  | { kind: 'clear'; rect: Rect }
  | { kind: 'insertRow'; r: number; after: boolean }
  | { kind: 'deleteRows'; r1: number; r2: number }
  | { kind: 'insertCol'; c: number; after: boolean }
  | { kind: 'deleteCols'; c1: number; c2: number }
  | Move
  | { kind: 'merge'; rect: Rect }
  | { kind: 'split'; r: number; c: number }
  | { kind: 'toggleHeader'; rect: Rect };

export class TableError extends Error {}

interface Slot {
  start: number;
  end: number;
}

interface Edit extends Slot {
  text: string;
}

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;

function spanOf(attrs: string, name: string): number {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']?\\s*(\\d+)`, 'i').exec(attrs);
  return m ? Math.min(Number(m[1]), 1000) : 1;
}

export function parseTable(text: string, start: number): Table {
  const re = new RegExp(TOKEN);
  re.lastIndex = start;
  const rows: Row[] = [];
  const cols: Table['cols'] = [];
  let row: Row | undefined;
  let cell: Cell | undefined;
  let section = 0;
  let isHead = false;
  let opened = false;

  const closeCell = (at: number, end: number) => {
    if (!cell) return;
    cell.closeStart = at;
    cell.end = end;
    const inner = text.slice(cell.openEnd, at);
    const lead = inner.length - inner.trimStart().length;
    cell.innerStart = cell.openEnd + lead;
    cell.innerEnd = Math.max(cell.innerStart, cell.openEnd + inner.trimEnd().length);
    if (at === end) cell.closeStart = cell.end = cell.innerEnd;
    cell = undefined;
  };
  const closeRow = (at: number, end: number) => {
    closeCell(at, at);
    if (!row) return;
    if (at === end) at = end = text.slice(0, at).trimEnd().length;
    row.closeStart = at;
    row.end = end;
    row = undefined;
  };

  for (let m = re.exec(text); m; m = re.exec(text)) {
    const at = m.index;
    const end = re.lastIndex;
    if (m[2] === undefined) continue;
    const closing = m[1] === '/';
    const attrs = m[3] ?? '';
    switch (m[2].toLowerCase()) {
      case 'table':
        if (!opened) {
          opened = true;
          break;
        }
        if (!closing) throw new TableError('表の中に別の表があるため編集できません');
        closeRow(at, at);
        return layout({ start, end, rows, cols, width: 0, grid: [] });
      case 'thead':
      case 'tbody':
      case 'tfoot':
        closeRow(at, at);
        section++;
        isHead = !closing && m[2].toLowerCase() === 'thead';
        break;
      case 'col':
        if (!closing) cols.push({ start: at, end });
        break;
      case 'tr':
        if (closing) {
          closeCell(at, at);
          closeRow(at, end);
        } else {
          closeRow(at, at);
          row = { start: at, openEnd: end, closeStart: end, end, section, isHead, cells: [] };
          rows.push(row);
        }
        break;
      case 'td':
      case 'th':
        if (closing) {
          closeCell(at, end);
        } else {
          closeCell(at, at);
          if (!row) throw new TableError('<tr> の外にセルがあるため編集できません');
          cell = {
            tag: m[2].toLowerCase() as Cell['tag'],
            start: at,
            openEnd: end,
            innerStart: end,
            innerEnd: end,
            closeStart: end,
            end,
            row: rows.length - 1,
            col: 0,
            rowspan: spanOf(attrs, 'rowspan'),
            colspan: Math.max(1, spanOf(attrs, 'colspan')),
          };
          row.cells.push(cell);
        }
        break;
      default:
        break;
    }
  }
  throw new TableError('</table> が見つかりません');
}

function layout(t: Table): Table {
  t.grid = t.rows.map(() => []);
  t.rows.forEach((row, r) => {
    let last = r;
    while (last + 1 < t.rows.length && t.rows[last + 1].section === row.section) last++;
    let c = 0;
    for (const cell of row.cells) {
      while (t.grid[r][c]) c++;
      cell.col = c;
      const max = last - r + 1;
      cell.rowspan = cell.rowspan === 0 ? max : Math.min(cell.rowspan, max);
      for (let y = r; y < r + cell.rowspan; y++) {
        for (let x = c; x < c + cell.colspan; x++) t.grid[y][x] ??= cell;
      }
      c += cell.colspan;
    }
  });
  t.width = Math.max(0, ...t.grid.map((g) => g.length));
  return t;
}

function applyEdits(text: string, edits: Edit[]): string {
  const sorted = edits
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.start - b.e.start || a.e.end - b.e.end || a.i - b.i);
  let out = '';
  let pos = 0;
  for (const { e } of sorted) {
    if (e.start < pos) throw new TableError('内部エラー: 編集範囲が重なりました');
    out += text.slice(pos, e.start) + e.text;
    pos = e.end;
  }
  return out + text.slice(pos);
}

function spanEdit(
  text: string,
  cell: Cell,
  spans: { rowspan?: number; colspan?: number },
  tag = cell.tag,
): Edit {
  let open = text.slice(cell.start, cell.openEnd);
  open = open.replace(/^<[a-zA-Z]+/, (s) => (s.slice(1).toLowerCase() === tag ? s : `<${tag}`));
  for (const name of ['rowspan', 'colspan'] as const) {
    const value = spans[name];
    if (value === undefined) continue;
    const re = new RegExp(`\\s+${name}(\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s>]+)`, 'i');
    if (value <= 1) open = open.replace(re, '');
    else if (re.test(open)) open = open.replace(re, ` ${name}="${value}"`);
    else open = open.replace(/\s*\/?>$/, ` ${name}="${value}">`);
  }
  return { start: cell.start, end: cell.openEnd, text: open };
}

const emptyCell = (tag: string) => `<${tag}></${tag}>`;

const newlineOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

function cellGap(text: string, row: Row): string {
  const [a, b] = row.cells;
  const gap = b ? text.slice(a.end, b.start) : a ? text.slice(row.openEnd, a.start) : '';
  return gap.trim() === '' ? gap : '';
}

function isHeaderRow(row: Row): boolean {
  return row.cells.length > 0 && row.cells.every((c) => c.tag === 'th');
}

function insertCellEdit(text: string, row: Row, c: number, html: string): Edit {
  const gap = cellGap(text, row);
  const next = row.cells.find((x) => x.col >= c);
  if (next) return { start: next.start, end: next.start, text: html + gap };
  const last = row.cells.at(-1);
  return last
    ? { start: last.end, end: last.end, text: gap + html }
    : { start: row.openEnd, end: row.openEnd, text: html };
}

function removeCellEdit(text: string, row: Row, cell: Cell): Edit {
  const i = row.cells.indexOf(cell);
  const prevEnd = i > 0 ? row.cells[i - 1].end : row.openEnd;
  const blank = (a: number, b: number) => text.slice(a, b).trim() === '';
  if (i > 0 && blank(prevEnd, cell.start)) return { start: prevEnd, end: cell.end, text: '' };
  const next = row.cells[i + 1];
  if (next && blank(cell.end, next.start)) return { start: cell.start, end: next.start, text: '' };
  return { start: cell.start, end: cell.end, text: '' };
}

function setInner(cell: Cell, html: string): Edit {
  const clean = html.trim().replace(/(\r?\n)[ \t]*(?:\r?\n[ \t]*)+/g, '$1');
  return { start: cell.innerStart, end: cell.innerEnd, text: clean };
}

function insertRow(text: string, t: Table, r: number, after: boolean): string {
  const ref = t.rows[r];
  if (!ref) throw new TableError('行がありません');
  let anchor = ref;
  let below = after;
  if (after && ref.isHead && t.rows[r + 1] && t.rows[r + 1].section !== ref.section) {
    anchor = t.rows[r + 1];
    below = false;
  }
  const at = after ? r + 1 : r;
  const edits: Edit[] = [];
  const cells: string[] = [];
  const headerRow = isHeaderRow(ref);
  const seen = new Set<Cell>();
  for (let c = 0; c < t.width; c++) {
    const upper = t.grid[at - 1]?.[c];
    if (upper && upper === t.grid[at]?.[c]) {
      if (!seen.has(upper)) edits.push(spanEdit(text, upper, { rowspan: upper.rowspan + 1 }));
      seen.add(upper);
      continue;
    }
    const near = t.grid[r][c];
    cells.push(emptyCell(near?.tag === 'th' && !headerRow ? 'th' : 'td'));
  }
  const first = ref.cells[0];
  const last = ref.cells.at(-1);
  const blank = (s: string) => (s.trim() === '' ? s : '');
  const lead = first ? blank(text.slice(ref.openEnd, first.start)) : '';
  const tail = last ? blank(text.slice(last.end, ref.closeStart)) : '';
  const row = `<tr>${lead}${cells.join(cellGap(text, ref))}${tail}</tr>`;
  const lineStart = text.lastIndexOf('\n', anchor.start - 1) + 1;
  const indent = text.slice(lineStart, anchor.start);
  const sep = newlineOf(text) + (indent.trim() === '' ? indent : '');
  edits.push(
    below
      ? { start: anchor.end, end: anchor.end, text: sep + row }
      : { start: anchor.start, end: anchor.start, text: row + sep },
  );
  return applyEdits(text, edits);
}

function deleteRow(text: string, t: Table, r: number): string {
  const row = t.rows[r];
  if (!row) throw new TableError('行がありません');
  if (t.rows.length === 1) throw new TableError('最後の1行は削除できません');
  const edits: Edit[] = [];
  const seen = new Set<Cell>();
  for (const cell of t.grid[r]) {
    if (!cell || seen.has(cell) || cell.rowspan === 1) continue;
    seen.add(cell);
    if (cell.row < r) {
      edits.push(spanEdit(text, cell, { rowspan: cell.rowspan - 1 }));
    } else {
      const open = spanEdit(text, cell, { rowspan: cell.rowspan - 1 }).text;
      const next = t.rows[r + 1];
      edits.push(insertCellEdit(text, next, cell.col, open + text.slice(cell.openEnd, cell.end)));
    }
  }
  const before = text.slice(0, row.start);
  const gap = before.length - before.trimEnd().length;
  edits.push({ start: row.start - gap, end: row.end, text: '' });
  return applyEdits(text, edits);
}

function insertCol(text: string, t: Table, c: number, after: boolean): string {
  const at = after ? c + 1 : c;
  const edits: Edit[] = [];
  const seen = new Set<Cell>();
  t.rows.forEach((row, r) => {
    const left = t.grid[r][at - 1];
    if (left && left === t.grid[r][at]) {
      if (!seen.has(left)) edits.push(spanEdit(text, left, { colspan: left.colspan + 1 }));
      seen.add(left);
      return;
    }
    edits.push(insertCellEdit(text, row, at, emptyCell(isHeaderRow(row) ? 'th' : 'td')));
  });
  if (t.cols.length === t.width && t.width > 0) {
    const col = t.cols[Math.min(at, t.width - 1)];
    const pos = at < t.width ? col.start : col.end;
    edits.push({ start: pos, end: pos, text: '<col>' });
  }
  return applyEdits(text, edits);
}

function deleteCol(text: string, t: Table, c: number): string {
  if (t.width === 1) throw new TableError('最後の1列は削除できません');
  const edits: Edit[] = [];
  const seen = new Set<Cell>();
  t.rows.forEach((_, r) => {
    const cell = t.grid[r][c];
    if (!cell || seen.has(cell)) return;
    seen.add(cell);
    if (cell.colspan > 1) edits.push(spanEdit(text, cell, { colspan: cell.colspan - 1 }));
    else edits.push(removeCellEdit(text, t.rows[cell.row], cell));
  });
  if (t.cols.length === t.width) edits.push({ ...t.cols[c], text: '' });
  return applyEdits(text, edits);
}

export function canMove(
  spans: Array<[number, number]>,
  { first, last, to }: Pick<Move, 'first' | 'last' | 'to'>,
): boolean {
  const low = Math.min(first, to);
  const high = Math.max(last, to - 1);
  const [passedFrom, passedTo] = to <= first ? [to, first - 1] : [last + 1, to - 1];
  return spans.every(
    ([a, b]) =>
      b < low ||
      a > high ||
      (a >= first && b <= last) ||
      (a >= passedFrom && b <= passedTo) ||
      (a <= low && b >= high),
  );
}

export function moved<T>(items: T[], { first, last, to }: Move): { low: number; order: T[] } {
  const block = items.slice(first, last + 1);
  return to <= first
    ? { low: to, order: [...block, ...items.slice(to, first)] }
    : { low: first, order: [...items.slice(last + 1, to), ...block] };
}

const cutsSpan = () => new TableError('結合したセルの途中には移せません');

function moveRows(text: string, t: Table, move: Move): string {
  const { low, order } = moved(t.rows, move);
  if (order.some((row) => row.section !== t.rows[low].section)) {
    throw new TableError('見出し部と本体をまたいで移せません');
  }
  const cells = t.rows.flatMap((row) => row.cells);
  if (
    !canMove(
      cells.map((c) => [c.row, c.row + c.rowspan - 1]),
      move,
    )
  ) {
    throw cutsSpan();
  }
  const [head] = order;
  const staying =
    head === t.rows[low]
      ? []
      : t.rows[low].cells.filter((c) => c.rowspan >= order.length && order.length > 1);
  return applyEdits(
    text,
    order.map((row, i) => {
      const slot = t.rows[low + i];
      const edits =
        row === head
          ? staying.map((c) => insertCellEdit(text, row, c.col, text.slice(c.start, c.end)))
          : [];
      if (row === t.rows[low]) {
        for (const c of staying) {
          edits.push({
            start: c.start,
            end: row.cells[row.cells.indexOf(c) + 1]?.start ?? c.end,
            text: '',
          });
        }
      }
      const own = edits.map((e) => ({ ...e, start: e.start - row.start, end: e.end - row.start }));
      return {
        start: slot.start,
        end: slot.end,
        text: applyEdits(text.slice(row.start, row.end), own),
      };
    }),
  );
}

function moveCols(text: string, t: Table, move: Move): string {
  const cells = t.rows.flatMap((row) => row.cells);
  if (
    !canMove(
      cells.map((c) => [c.col, c.col + c.colspan - 1]),
      move,
    )
  ) {
    throw cutsSpan();
  }
  const all = Array.from({ length: t.width }, (_, c) => c);
  if (t.grid.some((row) => all.some((c) => !row[c]))) {
    throw new TableError('セルの足りない行があるので、列を移せません');
  }
  const { low, order } = moved(all, move);
  const swap = (slots: Slot[], from: Slot[]) =>
    slots.map((s, i) => ({
      start: s.start,
      end: s.end,
      text: text.slice(from[i].start, from[i].end),
    }));
  const edits = t.rows.flatMap((row) => {
    const own = row.cells.filter((c) => order.includes(c.col));
    return swap(
      own,
      order.flatMap((c) => own.filter((cell) => cell.col === c)),
    );
  });
  if (t.cols.length === t.width) {
    edits.push(
      ...swap(
        t.cols.slice(low, low + order.length),
        order.map((c) => t.cols[c]),
      ),
    );
  }
  return applyEdits(text, edits);
}

function cellsIn(t: Table, rect: Rect): Cell[] {
  const out = new Set<Cell>();
  for (let r = rect.r1; r <= rect.r2; r++) {
    for (let c = rect.c1; c <= rect.c2; c++) {
      const cell = t.grid[r]?.[c];
      if (cell) out.add(cell);
    }
  }
  return [...out];
}

export function expandRect(t: Pick<Table, 'grid'>, rect: Rect): Rect {
  let cur = rect;
  for (;;) {
    const next = { ...cur };
    for (const c of cellsIn(t as Table, cur)) {
      next.r1 = Math.min(next.r1, c.row);
      next.c1 = Math.min(next.c1, c.col);
      next.r2 = Math.max(next.r2, c.row + c.rowspan - 1);
      next.c2 = Math.max(next.c2, c.col + c.colspan - 1);
    }
    if (next.r1 === cur.r1 && next.c1 === cur.c1 && next.r2 === cur.r2 && next.c2 === cur.c2) {
      return cur;
    }
    cur = next;
  }
}

function merge(text: string, t: Table, area: Rect): string {
  const rect = expandRect(t, area);
  const cells = cellsIn(t, rect);
  const keep = t.grid[rect.r1][rect.c1];
  if (!keep || cells.length < 2) throw new TableError('結合するセルを2つ以上選んでください');
  if (t.rows[rect.r1].section !== t.rows[rect.r2].section) {
    throw new TableError('見出し部と本体をまたいで結合できません');
  }
  const contents = cells.map((c) => text.slice(c.innerStart, c.innerEnd)).filter((s) => s !== '');
  const edits: Edit[] = [
    spanEdit(text, keep, { rowspan: rect.r2 - rect.r1 + 1, colspan: rect.c2 - rect.c1 + 1 }),
  ];
  edits.push(setInner(keep, contents.join('<br>')));
  for (const cell of cells) {
    if (cell === keep) continue;
    const row = t.rows[cell.row];
    const i = row.cells.indexOf(cell);
    const from = i > 0 ? row.cells[i - 1].end : cell.start;
    const gap = text.slice(from, cell.start).trim() === '' ? from : cell.start;
    edits.push({ start: gap, end: cell.end, text: '' });
  }
  return applyEdits(text, edits);
}

function split(text: string, t: Table, r: number, c: number): string {
  const cell = t.grid[r]?.[c];
  if (!cell || (cell.rowspan === 1 && cell.colspan === 1)) {
    throw new TableError('結合されたセルではありません');
  }
  const edits: Edit[] = [spanEdit(text, cell, { rowspan: 1, colspan: 1 })];
  for (let y = cell.row; y < cell.row + cell.rowspan; y++) {
    const row = t.rows[y];
    const own = y === cell.row;
    const count = cell.colspan - (own ? 1 : 0);
    if (count === 0) continue;
    const gap = cellGap(text, row);
    const html = Array.from({ length: count }, () => emptyCell(cell.tag)).join(gap);
    edits.push(
      own
        ? { start: cell.end, end: cell.end, text: gap + html }
        : insertCellEdit(text, row, cell.col, html),
    );
  }
  return applyEdits(text, edits);
}

function toggleHeader(text: string, t: Table, rect: Rect): string {
  const cells = cellsIn(t, rect);
  const tag = cells.every((c) => c.tag === 'th') ? 'td' : 'th';
  const edits: Edit[] = [];
  for (const c of cells) {
    if (c.tag === tag) continue;
    edits.push(spanEdit(text, c, {}, tag));
    if (c.end > c.closeStart) edits.push({ start: c.closeStart, end: c.end, text: `</${tag}>` });
  }
  return applyEdits(text, edits);
}

function fill(text: string, start: number, r: number, c: number, data: string[][]): string {
  const height = data.length;
  const width = Math.max(0, ...data.map((d) => d.length));
  let t = parseTable(text, start);
  while (t.rows.length < r + height) {
    text = insertRow(text, t, t.rows.length - 1, true);
    t = parseTable(text, start);
  }
  while (t.width < c + width) {
    text = insertCol(text, t, t.width - 1, true);
    t = parseTable(text, start);
  }
  const edits = new Map<Cell, Edit>();
  data.forEach((line, y) =>
    line.forEach((html, x) => {
      const cell = t.grid[r + y][c + x];
      if (cell && !edits.has(cell)) edits.set(cell, setInner(cell, html));
    }),
  );
  return applyEdits(text, [...edits.values()]);
}

export function applyOp(text: string, start: number, op: Op): string {
  const t = parseTable(text, start);
  switch (op.kind) {
    case 'setCell': {
      const cell = t.grid[op.r]?.[op.c];
      if (!cell) throw new TableError('セルがありません');
      return applyEdits(text, [setInner(cell, op.html)]);
    }
    case 'fill':
      return fill(text, start, op.r, op.c, op.data);
    case 'clear':
      return applyEdits(
        text,
        cellsIn(t, op.rect).map((c) => setInner(c, '')),
      );
    case 'insertRow':
      return insertRow(text, t, op.r, op.after);
    case 'deleteRows':
      if (op.r2 - op.r1 + 1 >= t.rows.length) throw new TableError('すべての行は削除できません');
      for (let r = op.r2; r >= op.r1; r--) text = deleteRow(text, parseTable(text, start), r);
      return text;
    case 'insertCol':
      return insertCol(text, t, op.c, op.after);
    case 'deleteCols':
      if (op.c2 - op.c1 + 1 >= t.width) throw new TableError('すべての列は削除できません');
      for (let c = op.c2; c >= op.c1; c--) text = deleteCol(text, parseTable(text, start), c);
      return text;
    case 'moveRows':
      return moveRows(text, t, op);
    case 'moveCols':
      return moveCols(text, t, op);
    case 'merge':
      return merge(text, t, op.rect);
    case 'split':
      return split(text, t, op.r, op.c);
    case 'toggleHeader':
      return toggleHeader(text, t, op.rect);
    default:
      return op satisfies never;
  }
}

export function newTable(rows: number, cols: number, nl: string): string {
  const line = (tag: string) => `<tr>${emptyCell(tag).repeat(cols)}</tr>`;
  return [
    '<table>',
    line('th'),
    ...Array.from({ length: rows - 1 }, () => line('td')),
    '</table>',
  ].join(nl);
}

export function minimalReplace(before: string, after: string): Edit | undefined {
  if (before === after) return undefined;
  const max = Math.min(before.length, after.length);
  let a = 0;
  while (a < max && before[a] === after[a]) a++;
  let b = 0;
  while (b < max - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++;
  return { start: a, end: before.length - b, text: after.slice(a, after.length - b) };
}
