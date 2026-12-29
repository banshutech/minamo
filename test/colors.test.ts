import { expect, test } from 'bun:test';
import { pickColors, readRules } from '../src/colors';

test('内側のスコープ、詳しいセレクター、あとの指定の順に強い', () => {
  const rules = [
    { scope: 'markup.heading', settings: { foreground: '#111111' } },
    { scope: ['entity.name.section', 'string'], settings: { foreground: '#222222' } },
    { scope: 'markup.inline.raw, markup.quote', settings: { foreground: '#333333' } },
    { scope: 'markup.quote', settings: { foreground: '#444444' } },
    { scope: 'comment.block', settings: { foreground: '#555555' } },
    { scope: 'text.html keyword', settings: { foreground: '#666666' } },
  ];
  expect(pickColors(rules)).toEqual({
    heading: '#222222',
    code: '#333333',
    quote: '#444444',
    string: '#222222',
  });
});

test('親のスコープを書いたセレクターも読む', () => {
  expect(
    pickColors([
      { scope: 'entity.name.section', settings: { foreground: '#111' } },
      { scope: 'markup.heading entity.name.section', settings: { foreground: '#222' } },
    ]),
  ).toEqual({ heading: '#222' });
});

test('CSSに入れられない色は使わない', () => {
  expect(
    pickColors([{ scope: 'comment', settings: { foreground: 'red; } body { display: none' } }]),
  ).toEqual({});
});

test('コメント付きのファイルと、取り込んでいるファイルを読む', async () => {
  const files: Record<string, string> = {
    'themes/a b.json':
      '{ // 説明\n "include": "./base/x.json", "tokenColors": [{ "scope": "comment", "settings": { "foreground": "#222" } },] }',
    'themes/base/x.json':
      '{ "tokenColors": [{ "scope": "comment", "settings": { "foreground": "#111" } }] }',
  };
  const rules = await readRules('themes/a b.json', (p) => Promise.resolve(files[p]));
  expect(rules.map((r) => r.settings?.foreground)).toEqual(['#111', '#222']);
});
