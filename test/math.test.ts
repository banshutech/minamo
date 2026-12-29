import { expect, test } from 'bun:test';
import { pipeToHtml, scan } from '../src/document';
import { parse, renderCell } from '../src/markdown';

function maths(text: string): string[] {
  const out: string[] = [];
  parse(text).iterate({
    enter: (n) => {
      if (/^(Block|Inline)Math$/.test(n.name)) out.push(`${n.name[0]}:${text.slice(n.from, n.to)}`);
    },
  });
  return out;
}

test('文中の数式', () => {
  expect(maths('素数$p$は $2^{521}-1$、$$x$$ も')).toEqual(['I:$p$', 'I:$2^{521}-1$', 'I:$$x$$']);
  expect(maths('$a_1$ と $b_1$ は強調にならない')).toEqual(['I:$a_1$', 'I:$b_1$']);
  expect(maths('$\\$5$')).toEqual(['I:$\\$5$']);
});

test('金額やシェルの変数は数式にしない', () => {
  for (const text of [
    '約$0.8、声 約$0.3',
    '$500/$1,000',
    '`$a` と `$b`',
    '費用は $5 と `x$` です',
    '$ a $',
    '\\$a$',
    'US$ と AU$',
    '$$mulI を呼ぶ',
    '$$',
  ]) {
    expect(maths(text)).toEqual([]);
  }
});

test('独立した数式は、中の記号に左右されない', () => {
  expect(maths('前\n$$\nx\n=\n- y\n$$\n後')).toEqual(['B:$$\nx\n=\n- y\n$$']);
  expect(maths('$$x^2$$')).toEqual(['B:$$x^2$$']);
  expect(maths('1. 項目\n\n   $$\n   x\n   $$\n\n次')).toEqual(['B:$$\n   x\n   $$']);
  expect(scan('$$\na\n=\n$$\n\n# 見出し').headings.map((h) => h.title)).toEqual(['見出し']);
});

test('書きかけの $$ は、後ろの文書を飲み込まない', () => {
  const found = scan('$$\nx **y**\n\n# 見出し\n\n| a |\n| --- |\n');
  expect([found.headings.length, found.pipe.length, found.drawings.length]).toEqual([1, 1, 0]);
});

test('絵にするもの', () => {
  const text =
    '$$\nx\n$$\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```math\ny\n```\n\n```text\nz\n```\n\n> $$\n> q\n> $$\n\n```mermaid\n閉じていない';
  expect(scan(text).drawings.map((d) => [d.kind, d.source.trim()])).toEqual([
    ['math', 'x'],
    ['mermaid', 'flowchart LR\n  A --> B'],
    ['math', 'y'],
  ]);
});

test('表の中の数式は、HTML表に変えても書かれたとおりに残る', () => {
  expect(renderCell('**a** $x<y$', (s) => `[${s}]`)).toBe('<strong>a</strong> [$x<y$]');
  const text = '| $a_1$ と $b_1$ |\n| --- |\n';
  expect(pipeToHtml(text, { start: 0, end: text.length - 1 })).toContain('<th>$a_1$ と $b_1$</th>');
});
