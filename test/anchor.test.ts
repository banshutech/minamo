import { expect, test } from 'bun:test';
import { findAnchor, slug } from '../src/anchor';
import { scan } from '../src/document';

test('見出しの名前', () => {
  expect(slug('`Instant` の種類（PC）')).toBe('instant-の種類pc');
  expect(slug('[リンク](a.md) と snake_case - x')).toBe('リンク-と-snake_case---x');
});

test('見出しと、HTMLの id の場所', () => {
  const text = '# 時刻\n\n## 例\n\n```\n# 例\n```\n\n## 例\n\n<a id="rule.1"></a>\n';
  const at = (id: string) => findAnchor(text, scan(text).headings, id);
  expect(at('時刻')).toBe(0);
  expect(at('例')).toBe(text.indexOf('## 例'));
  expect(at('例-1')).toBe(text.lastIndexOf('## 例'));
  expect(at('rule.1')).toBe(text.indexOf('<a id'));
  expect(at('ない')).toBeUndefined();
});
