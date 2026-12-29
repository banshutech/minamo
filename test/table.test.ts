import { describe, expect, test } from 'bun:test';
import { insertTable, pipeToHtml, scan } from '../src/document';
import {
  applyOp,
  type Cell,
  expandRect,
  minimalReplace,
  newTable,
  type Op,
  parseTable,
  TableError,
} from '../src/table';

const SPANNED = `# 規約

<table>
<tr><th>分類</th><th>規約</th><th>内容</th></tr>
<tr><th rowspan="2">全般</th><td><a href="#a"><code>a</code></a></td><td>一つ目</td></tr>
<tr><td><code>b</code></td><td>二つ目</td></tr>
<tr><th>命名</th><td>c</td><td>三つ目</td></tr>
</table>

終わり
`;
const START = SPANNED.indexOf('<table>');
const run = (op: Op, text = SPANNED, start = START) => applyOp(text, start, op);
const lines = (s: string) => s.split('\n');
const changed = (after: string, before = SPANNED) => {
  const old = new Set(lines(before));
  return lines(after).filter((l) => !old.has(l));
};

function contents(text: string, start: number): string[][] {
  const t = parseTable(text, start);
  return t.grid.map((g) => g.map((c) => (c ? text.slice(c.innerStart, c.innerEnd) : '?')));
}

function assertSound(text: string, start: number) {
  const t = parseTable(text, start);
  const area = new Map<Cell, number>();
  for (const g of t.grid) {
    expect(g.length).toBe(t.width);
    for (let c = 0; c < t.width; c++) {
      if (!g[c]) throw new Error(`穴のある表になった\n${text}`);
      area.set(g[c]!, (area.get(g[c]!) ?? 0) + 1);
    }
  }
  for (const r of t.rows) for (const c of r.cells) expect(area.get(c)).toBe(c.rowspan * c.colspan);
}

describe('1セルの編集', () => {
  test('触った行だけが変わる', () => {
    expect(changed(run({ kind: 'setCell', r: 2, c: 2, html: '変えた' }))).toEqual([
      '<tr><td><code>b</code></td><td>変えた</td></tr>',
    ]);
  });
  test('空行はHTMLブロックを切るので残さない', () => {
    expect(run({ kind: 'setCell', r: 1, c: 2, html: 'a\n\n\nb' })).toContain('<td>a\nb</td>');
  });
  test('セルの前後の空白を保つ', () => {
    const s = '<table>\n  <tr>\n    <td>\n      x\n    </td>\n  </tr>\n</table>';
    expect(applyOp(s, 0, { kind: 'setCell', r: 0, c: 0, html: 'y' })).toBe(s.replace('x', 'y'));
  });
});

describe('行と列', () => {
  test('結合の途中に行を足すと rowspan が伸びる', () => {
    expect(changed(run({ kind: 'insertRow', r: 1, after: true }))).toEqual([
      '<tr><th rowspan="3">全般</th><td><a href="#a"><code>a</code></a></td><td>一つ目</td></tr>',
      '<tr><td></td><td></td></tr>',
    ]);
  });
  test('見出し行の下に足した行は普通のセルになる', () => {
    expect(changed(run({ kind: 'insertRow', r: 0, after: true }))).toEqual([
      '<tr><td></td><td></td><td></td></tr>',
    ]);
  });
  test('結合の先頭の行を消すと、結合セルが次の行に移る', () => {
    const s = run({ kind: 'deleteRows', r1: 1, r2: 1 });
    expect(changed(s)).toEqual(['<tr><th>全般</th><td><code>b</code></td><td>二つ目</td></tr>']);
  });
  test('列を足して消すと元に戻る', () => {
    const s = run({ kind: 'insertCol', c: 1, after: true });
    expect(contents(s, START)[2]).toEqual(['全般', '<code>b</code>', '', '二つ目']);
    expect(run({ kind: 'deleteCols', c1: 2, c2: 2 }, s)).toBe(SPANNED);
  });
  test('行を足して消すと元に戻る', () => {
    for (const r of [0, 1, 2, 3]) {
      const s = run({ kind: 'insertRow', r, after: true });
      expect(run({ kind: 'deleteRows', r1: r + 1, r2: r + 1 }, s)).toBe(SPANNED);
    }
  });
  test('theadの下に足した行はtbodyに入る', () => {
    const s =
      '<table>\n<thead>\n<tr><th>a</th></tr>\n</thead>\n<tbody>\n<tr><td>1</td></tr>\n</tbody>\n</table>';
    expect(applyOp(s, 0, { kind: 'insertRow', r: 0, after: true })).toContain(
      '<tbody>\n<tr><td></td></tr>\n<tr><td>1</td>',
    );
  });
  test('改行とインデントの書き方を引き継ぐ', () => {
    const s = '<table>\r\n  <tr>\r\n    <td>1</td>\r\n    <td>2</td>\r\n  </tr>\r\n</table>';
    expect(applyOp(s, 0, { kind: 'insertRow', r: 0, after: true })).toBe(
      s.replace('</tr>', '</tr>\r\n  <tr>\r\n    <td></td>\r\n    <td></td>\r\n  </tr>'),
    );
  });
  test('最後の行や列は消せない', () => {
    expect(() => run({ kind: 'deleteRows', r1: 0, r2: 3 })).toThrow(TableError);
    expect(() => run({ kind: 'deleteCols', c1: 0, c2: 2 })).toThrow(TableError);
  });
});

describe('結合と分割', () => {
  test('内容をつないで結合し、分割で形が戻る', () => {
    const s = run({ kind: 'merge', rect: { r1: 2, c1: 1, r2: 3, c2: 2 } });
    expect(s).toContain('<td rowspan="2" colspan="2"><code>b</code><br>二つ目<br>c<br>三つ目</td>');
    assertSound(s, START);
    const back = run({ kind: 'split', r: 2, c: 1 }, s);
    assertSound(back, START);
    expect(contents(back, START)[3]).toEqual(['命名', '', '']);
  });
  test('選択範囲は結合セルを丸ごと含むまで広がる', () => {
    expect(expandRect(parseTable(SPANNED, START), { r1: 2, c1: 0, r2: 2, c2: 1 })).toEqual({
      r1: 1,
      c1: 0,
      r2: 2,
      c2: 1,
    });
  });
  test('見出しに切り替えて戻すと元に戻る', () => {
    const op: Op = { kind: 'toggleHeader', rect: { r1: 3, c1: 1, r2: 3, c2: 2 } };
    expect(run(op, run(op))).toBe(SPANNED);
  });
});

test('表計算からの貼り付けは、足りない行と列を足す', () => {
  const s = run({
    kind: 'fill',
    r: 3,
    c: 2,
    data: [
      ['A', 'B'],
      ['C', 'D'],
    ],
  });
  assertSound(s, START);
  expect(
    contents(s, START)
      .slice(3)
      .map((r) => r.slice(2)),
  ).toEqual([
    ['A', 'B'],
    ['C', 'D'],
  ]);
});

test('終了タグを省略した表も編集できる', () => {
  const s = '<table>\n<tr><td>1<td>2\n<tr><td>3<td>4\n</table>';
  expect(contents(s, 0)).toEqual([
    ['1', '2'],
    ['3', '4'],
  ]);
  expect(contents(applyOp(s, 0, { kind: 'insertRow', r: 0, after: true }), 0)).toEqual([
    ['1', '2'],
    ['', ''],
    ['3', '4'],
  ]);
  expect(contents(applyOp(s, 0, { kind: 'deleteCols', c1: 0, c2: 0 }), 0)).toEqual([['2'], ['4']]);
});

describe('ランダムな操作', () => {
  for (const seed of [1, 2, 3, 4]) {
    test(`表が崩れず、関係ない文章が変わらない (${seed})`, () => {
      let x = seed * 7919;
      const rnd = (n: number) => ((x = (x * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
      for (let round = 0; round < 60; round++) {
        let s = SPANNED;
        for (let i = 0; i < 25; i++) {
          const t = parseTable(s, START);
          const h = t.rows.length;
          const w = t.width;
          const r = rnd(h);
          const c = rnd(w);
          const rect = expandRect(t, {
            r1: r,
            c1: c,
            r2: Math.min(h - 1, r + rnd(3)),
            c2: Math.min(w - 1, c + rnd(3)),
          });
          const ops: Op[] = [
            { kind: 'insertRow', r, after: rnd(2) === 0 },
            { kind: 'insertCol', c, after: rnd(2) === 0 },
            { kind: 'deleteRows', r1: r, r2: r },
            { kind: 'deleteCols', c1: c, c2: c },
            { kind: 'merge', rect },
            { kind: 'split', r, c },
            { kind: 'toggleHeader', rect },
            { kind: 'setCell', r, c, html: `v${i}` },
            { kind: 'fill', r, c, data: [['p', 'q'], ['r']] },
          ];
          const op = ops[rnd(ops.length)];
          if (h > 9 && op.kind === 'insertRow') continue;
          const before = contents(s, START);
          let next: string;
          try {
            next = applyOp(s, START, op);
          } catch (e) {
            if (e instanceof TableError && !e.message.includes('内部')) continue;
            throw e;
          }
          assertSound(next, START);
          const after = contents(next, START);
          if (op.kind === 'insertRow') {
            after.splice(op.after ? r + 1 : r, 1);
            expect(after).toEqual(before);
          }
          if (op.kind === 'insertCol') {
            for (const row of after) row.splice(op.after ? c + 1 : c, 1);
            expect(after).toEqual(before);
          }
          if (op.kind === 'deleteRows') {
            before.splice(r, 1);
            expect(after).toEqual(before);
          }
          if (op.kind === 'deleteCols') {
            for (const row of before) row.splice(c, 1);
            expect(after).toEqual(before);
          }
          if (op.kind === 'toggleHeader') expect(after).toEqual(before);
          expect(next.startsWith('# 規約\n\n<table>')).toBe(true);
          expect(next.endsWith('</table>\n\n終わり\n')).toBe(true);
          s = next;
        }
      }
    });
  }
});

describe('文書', () => {
  test('コードブロックの中の表は拾わない', () => {
    const text =
      '# 見出し\n\n```html\n<table><tr><td>x</td></tr></table>\n```\n\n<table>\n<tr><td>y</td></tr>\n</table>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
    const s = scan(text);
    expect(s.headings).toEqual([{ title: '見出し', level: 1, from: 0 }]);
    expect(s.html.map((t) => [t.start, t.error])).toEqual([
      [text.lastIndexOf('<table>'), undefined],
    ]);
    expect(s.pipe.map((t) => t.start)).toEqual([text.indexOf('| a |')]);
  });
  test('入れ子の表は壊さず、理由を返す', () => {
    const s = scan('<table>\n<tr><td><table><tr><td>x</td></tr></table></td></tr>\n</table>\n');
    expect(s.html[0].error).toContain('別の表');
  });
  test('Markdownの表をHTMLにする', () => {
    const s = '前\n\n| 項目 | 値 |\n| --- | --- |\n| `a<b>` | [リンク](日本語.md) |\n\n後\n';
    expect(pipeToHtml(s, scan(s).pipe[0])).toBe(
      '前\n\n<table>\n<tr><th>項目</th><th>値</th></tr>\n<tr><td><code>a&lt;b&gt;</code></td><td><a href="日本語.md">リンク</a></td></tr>\n</table>\n\n後\n',
    );
  });
  test('新しい表の前後に空行が入る', () => {
    expect(insertTable('# a\n本文\n# b\n', 6, 'html').text).toBe(
      `# a\n本文\n\n${newTable(3, 3, '\n')}\n\n# b\n`,
    );
    expect(insertTable('', 0, 'html').text).toBe(`${newTable(3, 3, '\n')}\n`);
    expect(insertTable('x', 1, 'pipe').text).toBe(
      'x\n\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n',
    );
  });
  test('変わった部分だけを置き換える', () => {
    expect(minimalReplace('abcabc', 'abcXabc')).toEqual({ start: 3, end: 3, text: 'X' });
    expect(minimalReplace('aaa', 'aa')).toEqual({ start: 2, end: 3, text: '' });
    expect(minimalReplace('a', 'a')).toBeUndefined();
  });
});

describe('移動', () => {
  const rows = (first: number, last: number, to: number, text = SPANNED, start = START) =>
    run({ kind: 'moveRows', first, last, to }, text, start);
  const cols = (first: number, last: number, to: number, text = SPANNED, start = START) =>
    run({ kind: 'moveCols', first, last, to }, text, start);

  test('分類の中の並べ替えでは、結合したセルが新しい最初の行に移る', () => {
    const after = rows(2, 2, 1);
    expect(changed(after)).toEqual([
      '<tr><th rowspan="2">全般</th><td><code>b</code></td><td>二つ目</td></tr>',
      '<tr><td><a href="#a"><code>a</code></a></td><td>一つ目</td></tr>',
    ]);
    assertSound(after, START);
    expect(rows(1, 1, 3)).toBe(after);
    expect(rows(1, 1, 3, after)).toBe(SPANNED);
  });
  test('分類ごと移す', () => {
    const after = rows(1, 2, 4);
    expect(contents(after, START).map((r) => r[0])).toEqual(['分類', '命名', '全般', '全般']);
    expect(changed(after)).toEqual([]);
    expect(rows(3, 3, 1)).toBe(after);
  });
  test('結合したセルを切る移動は止める', () => {
    expect(() => rows(3, 3, 2)).toThrow(TableError);
    expect(() => rows(1, 1, 4)).toThrow(TableError);
    const head =
      '<table>\n<thead>\n<tr><th>a</th></tr>\n</thead>\n<tbody>\n<tr><td>1</td></tr>\n</tbody>\n</table>';
    expect(() => applyOp(head, 0, { kind: 'moveRows', first: 1, last: 1, to: 0 })).toThrow(
      '見出し部',
    );
  });
  test('列を移す', () => {
    const after = cols(2, 2, 1);
    expect(contents(after, START)[0]).toEqual(['分類', '内容', '規約']);
    expect(contents(after, START)[2].slice(1)).toEqual(['二つ目', '<code>b</code>']);
    assertSound(after, START);
    expect(cols(1, 1, 3, after)).toBe(SPANNED);
    const wide =
      '<table>\n<colgroup><col width="1"><col width="2"></colgroup>\n<tr><td colspan="2">x</td></tr>\n<tr><td>a</td><td>b</td></tr>\n</table>';
    expect(cols(0, 0, 2, wide, 0)).toBe(
      '<table>\n<colgroup><col width="2"><col width="1"></colgroup>\n<tr><td colspan="2">x</td></tr>\n<tr><td>b</td><td>a</td></tr>\n</table>',
    );
  });
  test('でたらめに移しても、表が壊れず、中身が減らない', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const items = (s: string) =>
      [...s.matchAll(/<t[dh][^>]*>[^<]*(?:<br>[^<]*)*/g)].map(String).sort();
    let done = 0;
    for (let i = 0; i < 3000; i++) {
      let n = 0;
      let text = newTable(5, 4, '\n').replace(/><\/t(?=[dh])/g, () => `>${n++}</t`);
      for (let k = 0; k < 2; k++) {
        const r1 = random(5);
        const c1 = random(4);
        const t = parseTable(text, 0);
        const rect = expandRect(t, {
          r1,
          c1,
          r2: Math.min(4, r1 + 1 + random(2)),
          c2: Math.min(3, c1 + random(2)),
        });
        if (
          new Set(
            t.grid.slice(rect.r1, rect.r2 + 1).flatMap((row) => row.slice(rect.c1, rect.c2 + 1)),
          ).size > 1
        ) {
          text = applyOp(text, 0, { kind: 'merge', rect });
        }
      }
      const kind = random(2) ? 'moveRows' : 'moveCols';
      const size = kind === 'moveRows' ? 5 : 4;
      const first = random(size);
      const last = Math.min(size - 1, first + random(2));
      const to = random(size + 1);
      if (to >= first && to <= last + 1) continue;
      try {
        const after = applyOp(text, 0, { kind, first, last, to });
        assertSound(after, 0);
        expect(items(after)).toEqual(items(text));
        done++;
      } catch (e) {
        if (!(e instanceof TableError) || e.message.startsWith('内部')) throw e;
      }
    }
    expect(done).toBeGreaterThan(300);
  });
});
