import { expect, test } from 'bun:test';
import { codeOf, setHeading, toggleBlock } from '../src/blocks';

test('見出しは、ほかの見出しや箇条書きから付け替える', () => {
  expect(setHeading(['本文'], 2)).toEqual(['## 本文']);
  expect(setHeading(['### 題'], 1)).toEqual(['# 題']);
  expect(setHeading(['- 項目'], 3)).toEqual(['### 項目']);
  expect(setHeading(['## 題'], 0)).toEqual(['題']);
  expect(setHeading([''], 1)).toEqual(['# ']);
  expect(setHeading(['#タグ'], 1)).toEqual(['# #タグ']);
});

test('箇条書きは、種類を変えるか外す', () => {
  expect(toggleBlock(['一', '', '  二'], 'bullet')).toEqual(['- 一', '', '  - 二']);
  expect(toggleBlock(['- 一', '', '  - 二'], 'bullet')).toEqual(['一', '', '  二']);
  expect(toggleBlock(['- 一', '二'], 'ordered')).toEqual(['1. 一', '2. 二']);
  expect(toggleBlock(['1. 一'], 'task')).toEqual(['- [ ] 一']);
  expect(toggleBlock(['- [x] 一'], 'bullet')).toEqual(['- 一']);
  expect(toggleBlock(['- [x] 一'], 'task')).toEqual(['一']);
  expect(toggleBlock([''], 'bullet')).toEqual(['- ']);
});

test('引用は、空行にも付けて1つにつなげる', () => {
  expect(toggleBlock(['一', '', '- 二'], 'quote')).toEqual(['> 一', '> ', '> - 二']);
  expect(toggleBlock(['> 一', '> ', '> - 二'], 'quote')).toEqual(['一', '', '- 二']);
});

test('コードブロックの中身は、囲いの字下げと引用の記号を除いてコピーする', () => {
  expect(codeOf('```sh', ['bun install', '  bun test'])).toBe('bun install\n  bun test');
  expect(codeOf('  ```', ['  a', '    b', 'c'])).toBe('a\n  b\nc');
  expect(codeOf('> ```', ['> a', '>   b'])).toBe('a\n  b');
  expect(codeOf('- ```sh', ['  a', '    b'])).toBe('a\n  b');
  expect(codeOf('1. ~~~', ['   a'])).toBe('a');
  expect(codeOf('```', [])).toBe('');
});
