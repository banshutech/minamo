import { expect, test } from 'bun:test';
import { mergeRenames, relink } from '../src/relink';

const apply = (text: string, renames: Array<{ from: string; to: string }>) => {
  let out = text;
  const edits = relink(text, renames, (href) => /^(a\.md)?#/.test(href));
  for (const e of edits.toReversed()) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
};

test('見出しへのリンクを、どの書き方でも直す', () => {
  const renames = [{ from: '設定', to: '準備' }];
  for (const [before, after] of [
    ['[x](#設定)', '[x](#準備)'],
    ['[x](a.md#設定 "題")', '[x](a.md#準備 "題")'],
    ['[x](<a.md#設定>)', '[x](<a.md#準備>)'],
    ['[x]\n\n[x]: a.md#設定\n', '[x]\n\n[x]: a.md#準備\n'],
    [`[x](#${encodeURIComponent('設定')})`, `[x](#${encodeURIComponent('準備')})`],
    ['| a |\n| --- |\n| [x](#設定) |', '| a |\n| --- |\n| [x](#準備) |'],
    [
      '<table><tr><td><a href="a.md#設定">x</a></td></tr></table>',
      '<table><tr><td><a href="a.md#準備">x</a></td></tr></table>',
    ],
  ]) {
    expect(apply(before, renames)).toBe(after);
  }
});

test('ほかの見出し、ほかの文書、コードの中は変えない', () => {
  const text = '[x](#設定2) [x](b.md#設定) [x](a.md) `[x](#設定)`\n\n```\n[x](#設定)\n```\n';
  expect(apply(text, [{ from: '設定', to: '準備' }])).toBe(text);
});

test('番号のずれは、いっぺんに直す', () => {
  const renames = [
    { from: '例', to: '見本' },
    { from: '例-1', to: '例' },
  ];
  expect(apply('[x](#例) [y](#例-1)', renames)).toBe('[x](#見本) [y](#例)');
});

test('答える前にもう一度変えたら、最後の名前にする', () => {
  const first = [{ from: 'a', to: 'b' }];
  expect(mergeRenames(first, [{ from: 'b', to: 'c' }])).toEqual([
    { from: 'a', to: 'c' },
    { from: 'b', to: 'c' },
  ]);
  expect(mergeRenames(first, [{ from: 'b', to: 'a' }])).toEqual([{ from: 'b', to: 'a' }]);
});
