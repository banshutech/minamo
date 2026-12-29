import { expect, test } from 'bun:test';
import { renderCell } from '../src/markdown';
import { encodeCell } from '../src/pipe';

const cell = (s: string) => renderCell(encodeCell(s));

test('表のセルをHTMLにする', () => {
  expect(cell('**太字** と *斜体* と ~~消す~~')).toBe(
    '<strong>太字</strong> と <em>斜体</em> と <s>消す</s>',
  );
  expect(cell('`Option<&str>` と `a|b`')).toBe(
    '<code>Option&lt;&amp;str&gt;</code> と <code>a|b</code>',
  );
  expect(cell('[**太字**の`x`](../a.md#見出し "題")')).toBe(
    '<a href="../a.md#見出し" title="題"><strong>太字</strong>の<code>x</code></a>',
  );
  expect(cell('![図](a.svg)<br>次')).toBe('<img src="a.svg" alt="図"><br>次');
  expect(cell('https://example.com と <https://example.com>')).toBe(
    '<a href="https://example.com">https://example.com</a> と <a href="https://example.com">https://example.com</a>',
  );
});

test('行頭で意味を持つ記号も、セルの中ではただの文字', () => {
  for (const s of ['# a', '- a', '1. a', '+', '---', '[ ] a', 'a < b & c', '']) {
    expect(cell(s)).toBe(s.replace('&', '&amp;').replace('<', '&lt;'));
  }
  expect(cell('> a')).toBe('&gt; a');
  expect(cell('\\*a\\*')).toBe('*a*');
});
