import { expect, test } from 'bun:test';
import { toMarkdown } from '../src/html';

test('Webページの書式', () => {
  expect(
    toMarkdown(
      '<h2>見出し</h2><p>本文の<strong>太字</strong>と<a href="https://example.com/a">リンク</a>、<code>x</code>。</p>',
    ),
  ).toBe('## 見出し\n\n本文の**太字**と[リンク](https://example.com/a)、`x`。');
  expect(toMarkdown('<ul><li>一</li><li>二<ol><li>い</li><li>ろ</li></ol></li></ul>')).toBe(
    '- 一\n- 二\n  1. い\n  2. ろ',
  );
  expect(toMarkdown('<pre><code class="language-ts">a\nb</code></pre>')).toBe('```ts\na\nb\n```');
});

test('表', () => {
  expect(
    toMarkdown(
      '<style>td{}</style><table><tr><td>a|b</td><td>c</td></tr><tr><td><b>1</b></td><td>2<br>3</td></tr></table>',
    ),
  ).toBe('| a\\|b | c |\n| --- | --- |\n| **1** | 2<br>3 |');
  expect(
    toMarkdown('<table><tr><th colspan=2>x</th></tr><tr><td>1</td><td>2</td></tr></table>'),
  ).toBe('| x |  |\n| --- | --- |\n| 1 | 2 |');
});

test('書式のない内容と、危ないものは変えない', () => {
  expect(
    toMarkdown(
      '<meta charset="utf-8"><div style="color:#fff;white-space:pre">const <span style="color:red">a</span></div>',
    ),
  ).toBeUndefined();
  expect(toMarkdown('<b style="font-weight:normal"><p>文</p></b>')).toBe('文');
  expect(
    toMarkdown(
      '<p><a href="javascript:x()">押す</a><img src="data:image/png;base64,AA"><script>1</script></p>',
    ),
  ).toBe('押す');
});
