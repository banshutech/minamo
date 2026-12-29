import type { EditorView } from '@codemirror/view';
import type { Block } from '../blocks';
import { button, group, type Look, menu } from './button';
import {
  addFence,
  addLink,
  addTable,
  block,
  formatAt,
  heading,
  type Mark,
  toggleMark,
} from './commands';
import { activeGrid, onActiveChange } from './grid';

const MARKS: Array<[Mark, Look]> = [
  ['strong', { icon: 'bold', name: '太字', hint: 'Ctrl+B' }],
  ['em', { icon: 'italic', name: '斜体', hint: 'Ctrl+I' }],
  ['del', { icon: 'strike', name: '取り消し線' }],
  ['code', { icon: 'code', name: 'インラインコード', hint: '`…`  Ctrl+E' }],
];
const BLOCKS: Array<[Block, Look]> = [
  ['bullet', { icon: 'bullet', name: '箇条書き' }],
  ['ordered', { icon: 'ordered', name: '番号付きの箇条書き' }],
  ['task', { icon: 'checklist', name: 'チェックリスト' }],
  ['quote', { icon: 'quote', name: '引用' }],
];

export function toolbar(
  getView: () => EditorView | undefined,
  toggleOutline: () => void,
): { bar: HTMLDivElement; refresh: () => void; showOutline: (open: boolean) => void } {
  const on = (run: (view: EditorView) => void) => () => {
    const view = getView();
    if (view) run(view);
  };
  const outline = button({ icon: 'outline', name: '見出し一覧' }, toggleOutline);
  const marks = MARKS.map(
    ([mark, look]) =>
      [
        mark,
        button(
          look,
          on((v) => toggleMark(v, mark)),
        ),
      ] as const,
  );
  const blocks = BLOCKS.map(
    ([kind, look]) =>
      [
        kind,
        button(
          look,
          on((v) => block(v, kind)),
        ),
      ] as const,
  );
  const levels = menu({ text: '本文', name: '見出しの大きさ' }, [
    { name: '本文', hint: '', run: on((v) => heading(v, 0)) },
    ...[1, 2, 3, 4].map((n) => ({
      name: `見出し${n}`,
      hint: '#'.repeat(n),
      run: on((v) => heading(v, n)),
    })),
  ]);
  const level = levels.opener.firstChild!;
  const fence = button({ icon: 'fence', name: 'コードブロック', hint: '```' }, on(addFence));
  const tables = menu({ icon: 'table', name: '表を入れる' }, [
    { name: '表', hint: 'Markdown', run: on((v) => addTable(v, 'pipe')) },
    { name: 'セルを結合できる表', hint: 'HTML', run: on((v) => addTable(v, 'html')) },
  ]);

  const bar = document.createElement('div');
  bar.id = 'bar';
  bar.setAttribute('role', 'toolbar');
  const buttons = <T>(all: ReadonlyArray<readonly [T, HTMLButtonElement]>) => all.map(([, b]) => b);
  const link = button({ icon: 'link', name: 'リンク', hint: 'Ctrl+K' }, on(addLink));
  const [bullet, ordered, task, quote] = buttons(blocks);
  bar.append(
    group(outline),
    group(levels.box, ...buttons(marks), link),
    group(quote, fence),
    group(bullet, ordered, task),
    group(tables.box),
  );

  const refresh = () => {
    const view = getView();
    if (!view) return;
    const inTable = !!activeGrid();
    const now = formatAt(view.state);
    for (const [name, b] of [...marks, ...blocks]) {
      b.setAttribute('aria-pressed', String(!inTable && now.has(name)));
    }
    for (const b of [...blocks.map(([, b]) => b), fence, levels.opener]) b.disabled = inTable;
    level.textContent = !inTable && now.heading ? `見出し${now.heading}` : '本文';
  };
  onActiveChange(refresh);
  return {
    bar,
    refresh,
    showOutline: (open: boolean): void => outline.setAttribute('aria-pressed', String(open)),
  };
}
