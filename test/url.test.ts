import { expect, test } from 'bun:test';
import { pastedUrl } from '../src/url';

test('URLだけを受け付け、リンクや表を壊す文字を置き換える', () => {
  expect(pastedUrl(' https://example.com/a?b=1#c\n')).toBe('https://example.com/a?b=1#c');
  expect(pastedUrl('mailto:a@example.com')).toBe('mailto:a@example.com');
  expect(pastedUrl('https://example.com/a_(b)|c')).toBe('https://example.com/a_%28b%29%7Cc');
  for (const text of [
    '文字',
    'https://a.com と文',
    'https://a.com\nhttps://b.com',
    'file:///c:/a',
    'javascript:x',
  ]) {
    expect(pastedUrl(text)).toBeUndefined();
  }
});
