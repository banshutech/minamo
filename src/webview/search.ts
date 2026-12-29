import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  searchKeymap,
  searchPanelOpen,
  selectMatches,
  setSearchQuery,
} from '@codemirror/search';
import { type EditorState, type Extension, Prec } from '@codemirror/state';
import {
  type EditorView,
  keymap,
  type Panel,
  runScopeHandlers,
  type ViewUpdate,
} from '@codemirror/view';
import { button, type Look } from './button';
import { activeGrid } from './grid';
import { icons } from './icons';
import { enterTable } from './tables';

const MAX_COUNTED = 10_000;
const HIGHLIGHT = 'find';

interface Match {
  from: number;
  to: number;
}

function matchesOf(state: EditorState, query: SearchQuery): Match[] {
  const out: Match[] = [];
  if (!query.valid) return out;
  const cursor = query.getCursor(state);
  for (let m = cursor.next(); !m.done && out.length < MAX_COUNTED; m = cursor.next()) {
    out.push({ from: m.value.from, to: m.value.to });
  }
  return out;
}

function paintCells(view: EditorView, query: SearchQuery | undefined) {
  CSS.highlights.delete(HIGHLIGHT);
  if (!query?.valid) return;
  const source = query.regexp
    ? query.search
    : query.search.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
  const word = '[\\p{L}\\p{N}_]';
  const pattern = new RegExp(
    query.wholeWord ? `(?<!${word})(?:${source})(?!${word})` : source,
    query.caseSensitive ? 'gu' : 'giu',
  );
  const ranges: Range[] = [];
  for (const cell of view.contentDOM.querySelectorAll('.table-box :is(td, th)')) {
    const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      for (const m of node.nodeValue!.matchAll(pattern)) {
        if (!m[0]) continue;
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        ranges.push(range);
      }
    }
  }
  if (ranges.length) CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
}

let replacing = false;
let showReplace = (on: boolean) => void (replacing = on);

function createPanel(view: EditorView): Panel {
  const dom = document.createElement('div');
  dom.className = 'find';
  dom.setAttribute('role', 'search');
  let query = getSearchQuery(view.state);
  let matches: Match[] = [];

  const field = (name: string) => {
    const input = document.createElement('input');
    input.placeholder = name;
    input.setAttribute('aria-label', name);
    input.spellcheck = false;
    const box = document.createElement('div');
    box.className = 'field';
    box.append(input);
    return { input, box };
  };
  const find = field('検索');
  find.input.setAttribute('main-field', 'true');
  const into = field('置換');

  const toggles = (
    [
      ['caseSensitive', { icon: 'caseSensitive', name: '大文字と小文字を区別する', hint: 'Alt+C' }],
      ['wholeWord', { icon: 'wholeWord', name: '単語単位で検索する', hint: 'Alt+W' }],
      ['regexp', { icon: 'regex', name: '正規表現を使用する', hint: 'Alt+R' }],
    ] satisfies Array<[string, Look]>
  ).map(([key, look]) => {
    const b = button(look, () => {
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
      commit();
    });
    return { key, b };
  });
  const [caseSensitive, wholeWord, regexp] = toggles.map(({ b }) => b);
  find.box.append(caseSensitive, wholeWord, regexp);
  const pressed = (b: HTMLElement) => b.getAttribute('aria-pressed') === 'true';

  const count = document.createElement('output');
  const previous = button({ icon: 'up', name: '前の一致項目', hint: 'Shift+Enter' }, () =>
    findPrevious(view),
  );
  const next = button({ icon: 'down', name: '次の一致項目', hint: 'Enter' }, () => findNext(view));
  const one = button({ icon: 'replace', name: '置換', hint: 'Enter' }, () => replaceNext(view));
  const all = button({ icon: 'replaceAll', name: 'すべて置換', hint: 'Ctrl+Alt+Enter' }, () =>
    replaceAll(view),
  );
  const chevron = button({ icon: 'chevronRight', name: '置換の切り替え' }, () =>
    showReplace(!replacing),
  );
  chevron.className = 'chevron';
  const row = (...children: HTMLElement[]) => {
    const div = document.createElement('div');
    div.className = 'row';
    div.append(...children);
    return div;
  };
  const replaceRow = row(into.box, one, all);
  const rows = document.createElement('div');
  rows.append(
    row(
      find.box,
      count,
      previous,
      next,
      button({ icon: 'close', name: '閉じる', hint: 'Escape' }, () => close(view)),
    ),
    replaceRow,
  );
  dom.append(chevron, rows);

  showReplace = (on) => {
    replacing = on;
    replaceRow.hidden = !on;
    chevron.innerHTML = on ? icons.chevronDown : icons.chevronRight;
    chevron.setAttribute('aria-expanded', String(on));
  };
  showReplace(replacing);

  function commit() {
    const now = new SearchQuery({
      search: find.input.value,
      replace: into.input.value,
      caseSensitive: pressed(caseSensitive),
      wholeWord: pressed(wholeWord),
      regexp: pressed(regexp),
      literal: true,
    });
    if (now.eq(query)) return;
    const moved =
      now.search !== query.search ||
      now.caseSensitive !== query.caseSensitive ||
      now.wholeWord !== query.wholeWord ||
      now.regexp !== query.regexp;
    view.dispatch({ effects: setSearchQuery.of(now) });
    if (!moved || matches.length === 0) return;
    const { from } = view.state.selection.main;
    const { from: anchor, to: head } = matches.find((m) => m.from >= from) ?? matches[0];
    view.dispatch({
      selection: { anchor, head },
      scrollIntoView: true,
      userEvent: 'select.search',
    });
  }

  function showCount() {
    const { from, to } = view.state.selection.main;
    const at = matches.findIndex((m) => m.from === from && m.to === to);
    const none = matches.length === 0;
    count.textContent = !query.search
      ? ''
      : !query.valid
        ? '式の誤り'
        : none
          ? '結果はありません'
          : `${at < 0 ? '?' : at + 1} / ${matches.length}${matches.length === MAX_COUNTED ? '+' : ''} 件`;
    count.classList.toggle('none', !!query.search && none);
    for (const b of [previous, next, one, all]) b.disabled = none;
  }

  const repaint = () =>
    view.requestMeasure({ key: dom, read: () => {}, write: () => paintCells(view, query) });
  const recount = () => {
    matches = matchesOf(view.state, query);
    showCount();
    repaint();
  };
  const fill = () => {
    if (find.input.value !== query.search) find.input.value = query.search;
    if (into.input.value !== query.replace) into.input.value = query.replace;
    for (const [b, on] of [
      [caseSensitive, query.caseSensitive],
      [wholeWord, query.wholeWord],
      [regexp, query.regexp],
    ] as const) {
      b.setAttribute('aria-pressed', String(on));
    }
  };
  fill();
  recount();

  for (const { input } of [find, into]) input.addEventListener('input', commit);
  dom.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const key = e.key.toLowerCase();
    const inReplace = e.target === into.input;
    let run: (() => unknown) | undefined;
    if (e.altKey && !e.ctrlKey) {
      run = {
        c: () => caseSensitive.click(),
        w: () => wholeWord.click(),
        r: () => regexp.click(),
        enter: () => selectMatches(view) && view.focus(),
      }[key];
    } else if (key === 'enter' && e.ctrlKey && e.altKey) run = () => replaceAll(view);
    else if (key === 'enter' && e.target instanceof HTMLInputElement) {
      run = () => (inReplace ? replaceNext : e.shiftKey ? findPrevious : findNext)(view);
    } else if (key === 'escape') run = () => close(view);
    if (run) {
      e.preventDefault();
      run();
    } else if (runScopeHandlers(view, e, 'search-panel')) e.preventDefault();
  });

  return {
    dom,
    top: true,
    mount: () => find.input.select(),
    update(u: ViewUpdate) {
      const now = getSearchQuery(u.state);
      const other = !now.eq(query);
      query = now;
      if (other) fill();
      if (other || u.docChanged) recount();
      else {
        if (u.selectionSet) showCount();
        if (u.viewportChanged) repaint();
      }
    },
    destroy() {
      showReplace = (on) => void (replacing = on);
      paintCells(view, undefined);
      for (const el of view.contentDOM.querySelectorAll('.found')) el.classList.remove('found');
    },
  };
}

export function openFind(view: EditorView, withReplace = false): boolean {
  const picked = activeGrid() ? String(getSelection()) : '';
  openSearchPanel(view);
  if (withReplace) showReplace(true);
  if (picked && !picked.includes('\n')) {
    const { replace, caseSensitive, wholeWord, regexp } = getSearchQuery(view.state);
    view.dispatch({
      effects: setSearchQuery.of(
        new SearchQuery({
          search: picked,
          replace,
          caseSensitive,
          wholeWord,
          regexp,
          literal: true,
        }),
      ),
    });
    view.dom.querySelector<HTMLInputElement>('.find [main-field]')?.select();
  }
  return true;
}

function close(view: EditorView) {
  closeSearchPanel(view);
  if (!enterTable(view, view.state.selection.main.from)) view.focus();
  return true;
}

export const findFromCell = (view: EditorView, back: boolean): boolean =>
  searchPanelOpen(view.state) || getSearchQuery(view.state).search
    ? (back ? findPrevious : findNext)(view)
    : openFind(view);

export const finding: Extension = [
  search({ top: true, literal: true, createPanel }),
  Prec.high(
    keymap.of([
      { key: 'Mod-f', run: (v) => openFind(v), scope: 'editor search-panel' },
      { key: 'Mod-h', run: (v) => openFind(v, true), scope: 'editor search-panel' },
      { key: 'Escape', run: (v) => searchPanelOpen(v.state) && close(v) },
    ]),
  ),
  keymap.of(searchKeymap),
];
