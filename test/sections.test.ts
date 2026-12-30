import { expect, test } from 'bun:test';
import type { Heading } from '../src/document';
import { moveSection } from '../src/sections';

const headingsIn = (text: string): Heading[] =>
  [...text.matchAll(/^(#+) (.*)$/gm)].map((m) => ({
    title: m[2],
    level: m[1].length,
    from: m.index,
  }));

const moved = (text: string, index: number, before: number) => {
  const m = moveSection(text, headingsIn(text), index, before);
  if (!m) return undefined;
  const { remove, at, insert } = m;
  const put = text.slice(0, at) + insert + text.slice(at);
  const shift = at <= remove.from ? insert.length : 0;
  return put.slice(0, remove.from + shift) + put.slice(remove.to + shift);
};

const DOC = '前書き\n\n# 一\n\n本文一\n\n## 一の下\n\n下\n\n# 二\n\n本文二\n\n# 三\n\n本文三\n';

test('節は、下の見出しごと移る', () => {
  expect(moved(DOC, 0, 3)).toBe(
    '前書き\n\n# 二\n\n本文二\n\n# 一\n\n本文一\n\n## 一の下\n\n下\n\n# 三\n\n本文三\n',
  );
  expect(moved(DOC, 2, 0)).toBe(
    '前書き\n\n# 二\n\n本文二\n\n# 一\n\n本文一\n\n## 一の下\n\n下\n\n# 三\n\n本文三\n',
  );
});

test('最後の節は、空行を足して前へ移り、最後へ移すときも空行で区切る', () => {
  expect(moved(DOC, 3, 0)).toBe(
    '前書き\n\n# 三\n\n本文三\n\n# 一\n\n本文一\n\n## 一の下\n\n下\n\n# 二\n\n本文二\n',
  );
  expect(moved('# 一\n\n本文一\n\n# 二\n\n本文二', 0, 2)).toBe(
    '# 二\n\n本文二\n\n# 一\n\n本文一\n',
  );
});

test('自分の中や、すぐ前後へは移さない', () => {
  for (const before of [0, 1, 2]) expect(moved(DOC, 0, before)).toBeUndefined();
  expect(moved(DOC, 1, 2)).toBeUndefined();
});
