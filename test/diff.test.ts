import { expect, test } from 'bun:test';
import { ChangeSet, Text } from '@codemirror/state';
import {
  along,
  difference,
  type Knot,
  lineChanges,
  partnerOf,
  sourceOffsets,
  takeHunks,
  touchedLines,
} from '../src/webview/diff';

function compare(before: string, after: string) {
  const changes = ChangeSet.of(lineChanges(before, after), before.length);
  const old = Text.of(before.split('\n'));
  const now = changes.apply(old);
  expect(now.toString()).toBe(after);
  const { changed, removed } = touchedLines(changes, old, now);
  const numbers = (s: Set<number>) =>
    [...s].map((p) => {
      expect(now.lineAt(p).from).toBe(p);
      return now.lineAt(p).number;
    });
  return [numbers(changed), numbers(removed)];
}

test('変わった行だけに印が付く', () => {
  expect(compare('a\nb\nc', 'a\nB\nc')).toEqual([[2], []]);
  expect(compare('a\nb\nc\nd\ne', 'a1\nb\nc\nd\nex')).toEqual([[1, 5], []]);
  expect(compare('a\n\nc', 'a\n\nb\n\nc')).toEqual([[3, 4], []]);
  expect(compare('a', 'a\nb')).toEqual([[2], []]);
  expect(compare('a\n', 'a\nb\n')).toEqual([[2], []]);
  expect(compare('', 'a\nb')).toEqual([[1, 2], []]);
});

test('消えた行は、その下の行に印が付く', () => {
  expect(compare('a\nb\nc', 'a\nc')).toEqual([[], [2]]);
  expect(compare('a\nb', 'a')).toEqual([[], [1]]);
  expect(compare('a\nb', '')).toEqual([[], [1]]);
});

test('でたらめな書き換えでも、同じ内容になる', () => {
  let seed = 3;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const text = () =>
    Array.from({ length: random(9) }, () => 'ab\u3042c'.slice(random(4), 1 + random(4))).join('\n');
  for (let i = 0; i < 5000; i++) compare(text(), text());
});

test('片方にしかない行には、言葉の印を付けない', () => {
  const { hunks, words } = difference('a\nb\nd', 'a\nb\nc\nd');
  expect(hunks).toMatchObject([{ fromA: 2, toA: 2, fromB: 2, toB: 3 }]);
  expect(words).toEqual({ a: [], b: [] });
  expect(difference('a', 'a').hunks).toEqual([]);
});

test('変わった行の中の、変わった言葉に印を付ける', () => {
  const [before, after] = ['x\n| 起点 | old |', 'x\n| 起点 | new |'];
  const { words } = difference(before, after);
  expect(words.a.map(([from, to]) => before.slice(from, to))).toEqual(['old']);
  expect(words.b.map(([from, to]) => after.slice(from, to))).toEqual(['new']);
});

test('変更を1つずつ、もう片方に入れられる', () => {
  const take = (before: string, after: string, pick: (i: number) => boolean) => {
    const hunks = difference(before, after).hunks.map((h) => ({
      from: h.fromA,
      to: h.toA,
      otherFrom: h.fromB,
      otherTo: h.toB,
    }));
    return takeHunks(
      before,
      after,
      hunks.filter((_, i) => pick(i)),
    );
  };
  const [before, after] = ['a\nb\nc\nd\ne', 'A\nb\nd\ne\nf\n'];
  expect(take(before, after, (i) => i === 0)).toBe('A\nb\nc\nd\ne');
  expect(take(before, after, (i) => i === 1)).toBe('a\nb\nd\ne');
  expect(take(before, after, (i) => i === 2)).toBe('a\nb\nc\nd\ne\nf\n');
  expect(take(before, after, () => true)).toBe(after);
  expect(take('a\n', '', () => true)).toBe('');
  expect(take('', 'a\n', () => true)).toBe('a\n');
});

test('行の対応を、途中の位置まで求める', () => {
  const knots: Knot[] = [
    [0, 0],
    [2, 2],
    [2, 5],
    [4, 7],
    [6, 8],
  ];
  expect([0, 1.5, 2, 3, 5, 7].map((x) => along(knots, x))).toEqual([0, 1.5, 2, 6, 7.5, 9]);
});

test('そろえる相手の行を求める', () => {
  const hunks = [
    { from: 2, to: 2, otherFrom: 2, otherTo: 4 },
    { from: 5, to: 7, otherFrom: 7, otherTo: 9 },
    { from: 9, to: 11, otherFrom: 11, otherTo: 12 },
    { from: 13, to: 14, otherFrom: 14, otherTo: 14 },
  ];
  const partners = Array.from({ length: 15 }, (_, i) => partnerOf(hunks, i));
  const none = undefined;
  expect(partners).toEqual([0, 1, 4, 5, 6, 7, 8, 9, 10, 11, none, 12, 13, none, 14]);
});

test('見えている文字が、元の文字のどこにあたるか', () => {
  const find = (source: string, shown: string) =>
    sourceOffsets(source, shown)
      .map((at) => source[at] ?? '?')
      .join('');
  expect(find('<code>code</code>、<b>b</b>', 'code、b')).toBe('code、b');
  expect(sourceOffsets('<code>code</code>', 'code')).toEqual([6, 7, 8, 9]);
  expect(find('a &lt; b', 'a < b')).toBe('a & b');
  expect(find('**太字** と [文字](url) と `c`', '太字 と 文字 と c')).toBe('太字 と 文字 と c');
});
