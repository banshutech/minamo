import { describe, expect, test } from 'bun:test';
import { EditorState } from '@codemirror/state';
import { applyPipeOp, parsePipe } from '../src/pipe';
import { type Op, TableError } from '../src/table';
import { applyWire, Sync, type WireEdit } from '../src/webview/sync';

const T = '| 項目 | PC |\n| --- | :-: |\n| a\\|b |  |\n|広い   | x |';
const run = (op: Op, s = T) => applyPipeOp(s, 0, s.length, op);
const texts = (s: string) => parsePipe(s, 0, s.length).rows.map((r) => r.cells.map((c) => c.text));

describe('Markdownの表', () => {
  test('読み取り', () =>
    expect(texts(T)).toEqual([
      ['項目', 'PC'],
      ['a|b', ''],
      ['広い', 'x'],
    ]));
  test('1セルだけ変わる', () => {
    expect(run({ kind: 'setCell', r: 1, c: 1, html: 'p|q\nr' })).toBe(
      T.replace('|  |', '| p\\|q<br>r |'),
    );
    expect(run({ kind: 'setCell', r: 2, c: 0, html: '狭い' })).toBe(T.replace('広い', '狭い'));
    expect(run({ kind: 'setCell', r: 2, c: 0, html: '広い' })).toBe(T);
  });
  test('行と列を足して消すと元に戻る', () => {
    expect(
      run({ kind: 'deleteRows', r1: 2, r2: 2 }, run({ kind: 'insertRow', r: 1, after: true })),
    ).toBe(T);
    expect(
      run({ kind: 'deleteCols', c1: 1, c2: 1 }, run({ kind: 'insertCol', c: 0, after: true })),
    ).toBe(T);
  });
  test('行と列を移す', () => {
    expect(run({ kind: 'moveRows', first: 2, last: 2, to: 1 })).toBe(
      '| 項目 | PC |\n| --- | :-: |\n|広い   | x |\n| a\\|b |  |',
    );
    const after = run({ kind: 'moveCols', first: 0, last: 0, to: 2 });
    expect(after.split('\n')[1]).toBe('| :-: | --- |');
    expect(run({ kind: 'moveCols', first: 1, last: 1, to: 0 }, after)).toBe(T);
    expect(() => run({ kind: 'moveRows', first: 1, last: 1, to: 0 })).toThrow(TableError);
  });
  test('貼り付けで広がる', () => {
    const s = run({
      kind: 'fill',
      r: 2,
      c: 1,
      data: [
        ['1', '2'],
        ['3', '4'],
      ],
    });
    expect(texts(s)).toEqual([
      ['項目', 'PC', ''],
      ['a|b', '', ''],
      ['広い', '1', '2'],
      ['', '3', '4'],
    ]);
    expect(s.split('\n')[1]).toBe('| --- | :-: | --- |');
  });
  test('外側の | がない表と、セルの足りない行', () => {
    const s = 'a | b\n--- | ---\n1';
    expect(texts(s)).toEqual([['a', 'b'], ['1']]);
    expect(texts(run({ kind: 'setCell', r: 1, c: 1, html: 'z' }, s))).toEqual([
      ['a', 'b'],
      ['1', 'z'],
    ]);
  });
  test('見出し行は消せない', () =>
    expect(() => run({ kind: 'deleteRows', r1: 0, r2: 0 })).toThrow(TableError));
});

test('保存は、送信中と未送信の編集が届いてから行う', () => {
  let state = EditorState.create({ doc: '' });
  const sent: WireEdit[] = [];
  const sync = new Sync(state.doc, 0, (e) => sent.push(e));
  let saved = 0;
  const typeText = (insert: string) => {
    const tr = state.update({ changes: { from: state.doc.length, insert } });
    state = tr.state;
    sync.local(tr.changes);
  };
  typeText('a');
  typeText('b');
  sync.whenSettled(() => saved++);
  expect([sent.length, saved]).toEqual([1, 0]);
  sync.acknowledged(0);
  expect([sent.length, saved]).toEqual([2, 0]);
  sync.acknowledged(0);
  expect([sent.length, saved]).toEqual([2, 1]);
  sync.whenSettled(() => saved++);
  expect(saved).toBe(2);
});

test('同時に編集しても、両方の内容が一致し、どちらの変更も残る', () => {
  for (let seed = 1; seed <= 300; seed++) {
    let x = seed * 104729;
    const rnd = (n: number) => ((x = (x * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
    let host = '0123456789\n'.repeat(3);
    let gen = 0;
    const toHost: WireEdit[] = [];
    const toView: Array<{ ack: number } | { text: string; gen: number }> = [];
    let state = EditorState.create({ doc: host });
    const sync = new Sync(state.doc, 0, (e) => toHost.push(e));
    const typed: string[] = [];
    const hostStep = () => {
      const e = toHost.shift();
      if (!e || e.generation !== gen) return;
      host = applyWire(host, e.changes);
      toView.push({ ack: gen });
    };
    const viewStep = () => {
      const m = toView.shift();
      if (!m) return;
      if ('ack' in m) sync.acknowledged(m.ack);
      else state = state.update({ changes: sync.external(m.text, m.gen) }).state;
    };
    for (let i = 0; i < 40; i++) {
      const k = rnd(5);
      if (k <= 1) {
        const mark = `<v${i}>`;
        typed.push(mark);
        const tr = state.update({ changes: { from: rnd(state.doc.length + 1), insert: mark } });
        state = tr.state;
        sync.local(tr.changes);
      } else if (k === 2) {
        const p = rnd(host.length + 1);
        const mark = `[h${i}]`;
        typed.push(mark);
        host = host.slice(0, p) + mark + host.slice(p);
        gen++;
        toView.push({ text: host, gen });
      } else if (k === 3) hostStep();
      else viewStep();
    }
    while (toHost.length || toView.length) {
      hostStep();
      viewStep();
    }
    expect(state.doc.toString()).toBe(host);
    const left = host.replace(/[^a-z]/g, '').length;
    expect(left).toBe(typed.length);
  }
});
