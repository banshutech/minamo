import { expect, test } from 'bun:test';
import { ChangeSet, Text } from '@codemirror/state';
import { lineChanges, touchedLines } from '../src/webview/diff';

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
