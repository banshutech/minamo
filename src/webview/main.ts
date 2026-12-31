import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  undo,
} from '@codemirror/commands';
import { commonmarkLanguage, markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { indentUnit } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { EditorState, type Extension } from '@codemirror/state';
import { drawSelection, EditorView, keymap } from '@codemirror/view';
import { findAnchor } from '../anchor';
import { extensions } from '../markdown';
import type { FromHost } from '../protocol';
import { changes, clearMarks, outsideChange } from './changes';
import { addLink, toggleMark } from './commands';
import { align, fromPartner } from './align';
import { compare, compareWith, goToChange } from './compare';
import { notice, notify } from './dialogs';
import { drawingView } from './drawings';
import { folding } from './folding';
import { files, post, receiveFiles } from './host';
import { addImage } from './images';
import { linkCompletion } from './links';
import { live, reloadImages } from './live';
import { outline } from './outline';
import { askForUnreadable, reloadCells, showPicture, writtenSrc } from './pictures';
import { Renames } from './renames';
import { keepFocus } from './refocus';
import { pasteHtml, pasteUrl } from './paste';
import { findFromCell, finding, openFind } from './search';
import { selectedAt } from './selected';
import { Sync } from './sync';
import { structure, tables } from './tables';
import { tableBar } from './tablebar';
import { onThemeChange, setColors, theme, themeId } from './theme';
import { toolbar } from './toolbar';

const nav = document.createElement('nav');
nav.setAttribute('aria-label', '見出し');
const root = document.createElement('div');
root.id = 'root';
const main = document.createElement('div');
main.id = 'main';
main.append(nav, root);

let view: EditorView | undefined;
let sync: Sync | undefined;
let renames: Renames | undefined;

const { bar, refresh, showOutline } = toolbar(
  () => view,
  () => {
    setOutline(!!nav.hidden);
    post({ type: 'outline', open: !nav.hidden });
  },
);
function setOutline(open: boolean) {
  nav.hidden = !open;
  showOutline(open);
}
const missing = document.createElement('style');
function markMissing(links: string[]) {
  const quoted = links.map((l) => `"${l.replace(/[\\"]/g, '\\$&').replace(/\n/g, ' ')}"`);
  missing.textContent = quoted.length
    ? `${quoted.flatMap((q) => [`a[href=${q}]`, `[data-href=${q}]`]).join(', ')} { text-decoration: underline wavy var(--vscode-editorWarning-foreground); }`
    : '';
}
document.head.append(missing);
document.body.append(bar, notice, main);

const does = (run: (view: EditorView) => void) => (v: EditorView) => {
  run(v);
  return true;
};

const editing: Extension = [
  history(),
  drawSelection(),
  EditorView.lineWrapping,
  indentUnit.of('  '),
  markdown({
    base: commonmarkLanguage,
    extensions,
    codeLanguages: languages,
    pasteURLAsLink: false,
  }),
  finding,
  theme,
  tables,
  drawingView,
  changes,
  compare,
  align,
  live,
  folding,
  linkCompletion((state) => state.field(structure).headings, files),
  outline(nav),
  tableBar(root),
  keymap.of([
    { key: 'Mod-b', run: does((v) => toggleMark(v, 'strong')) },
    { key: 'Mod-i', run: does((v) => toggleMark(v, 'em')) },
    { key: 'Mod-e', run: does((v) => toggleMark(v, 'code')) },
    { key: 'Mod-k', run: does(addLink) },
    ...markdownKeymap,
    ...historyKeymap,
    ...defaultKeymap,
    indentWithTab,
  ]),
  EditorView.domEventHandlers({
    paste: (e, v) =>
      pasteUrl(v, e.clipboardData) || pasteHtml(v, e.clipboardData) || addImage(v, e.clipboardData),
    drop(e, v) {
      const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
      if (!addImage(v, e.dataTransfer)) return false;
      if (pos !== null) v.dispatch({ selection: { anchor: pos } });
      return true;
    },
  }),
  EditorView.updateListener.of((u) => {
    if (u.docChanged && !u.transactions.some((t) => t.annotation(outsideChange))) {
      sync?.local(u.changes);
    }
    renames?.update(u);
    if (u.docChanged || u.selectionSet) refresh();
  }),
];

function open(m: FromHost & { type: 'open' }) {
  setOutline(m.outline);
  setColors(m.colors);
  const state = EditorState.create({ doc: m.text, extensions: editing });
  sync = new Sync(state.doc, m.generation, (e) => post({ type: 'edit', ...e }));
  renames = new Renames((title, found) =>
    sync?.whenSettled(() => post({ type: 'renamed', title, renames: found })),
  );
  view?.destroy();
  view = new EditorView({ parent: root, state });
  view.scrollDOM.addEventListener('scroll', reportLine, { passive: true });
  view.focus();
  const anchor =
    m.anchor === undefined
      ? undefined
      : findAnchor(m.text, state.field(structure).headings, m.anchor);
  if (anchor !== undefined) settleAt(view, anchor);
  else if (m.line) settleAt(view, state.doc.line(Math.min(m.line + 1, state.doc.lines)).from);
}

const toTop = (pos: number) => EditorView.scrollIntoView(pos, { y: 'start' });

let stopSettling = () => {};

function settleAt(v: EditorView, pos: number) {
  const end = performance.now() + 1500;
  let stopped = false;
  const stop = () => (stopped = true);
  stopSettling = stop;
  for (const type of ['wheel', 'pointerdown', 'keydown']) {
    window.addEventListener(type, stop, { once: true, capture: true });
  }
  let height = -1;
  const step = () => {
    if (stopped || v !== view || performance.now() > end) return;
    if (v.contentHeight !== height) {
      height = v.contentHeight;
      v.dispatch({ effects: toTop(pos) });
    }
    requestAnimationFrame(step);
  };
  step();
}

let lineTimer: ReturnType<typeof setTimeout> | undefined;
function reportLine() {
  clearTimeout(lineTimer);
  lineTimer = setTimeout(() => {
    if (!view) return;
    const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
    post({ type: 'line', line: view.state.doc.lineAt(block.from).number - 1 });
  }, 100);
}

function jump(id: string) {
  if (!view) return;
  const pos = findAnchor(view.state.doc.toString(), view.state.field(structure).headings, id);
  if (pos === undefined) notify(`「${id}」が見つかりません。`);
  else view.dispatch({ selection: { anchor: pos }, effects: toTop(pos) });
}

window.addEventListener('message', ({ data: m }: MessageEvent<FromHost>) => {
  switch (m.type) {
    case 'open':
      return open(m);
    case 'ack':
      return sync?.acknowledged(m.generation);
    case 'external':
      return view?.dispatch({
        changes: sync?.external(m.text, m.generation),
        annotations: outsideChange.of({ mark: m.foreign }),
      });
    case 'image':
      return view?.dispatch(view.state.replaceSelection(m.markdown), { userEvent: 'input.paste' });
    case 'files':
      return receiveFiles(m.files);
    case 'jump':
      return jump(m.id);
    case 'left':
      return view && renames?.settle(view.state);
    case 'picture':
      return showPicture(m.href, m.data);
    case 'missingLinks':
      return markMissing(m.links);
    case 'colors':
      return setColors(m.colors);
    case 'compare':
      stopSettling();
      return view?.dispatch({ effects: compareWith.of(m) });
    case 'scroll':
    case 'heights':
      return view && fromPartner(view, m);
    case 'imagesChanged':
      reloadCells();
      return view?.dispatch({ effects: reloadImages.of(null) });
    default:
      return m satisfies never;
  }
});

const hideFromHostShortcuts = (e: KeyboardEvent) => e.stopPropagation();

document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.defaultPrevented && view) {
    const inCell = e.target instanceof Element && !!e.target.closest('.table-box');
    let done = true;
    if (key === 's' && !e.shiftKey) {
      view.dispatch({ effects: clearMarks.of(null) });
      sync?.whenSettled(() => post({ type: 'save' }));
    } else if (inCell && key === 'z') (e.shiftKey ? redo : undo)(view);
    else if (inCell && key === 'y') redo(view);
    else if (inCell && (key === 'f' || key === 'h')) openFind(view, key === 'h');
    else done = false;
    if (done) e.preventDefault();
  } else if (e.key === 'F3' && view && !e.defaultPrevented) {
    findFromCell(view, e.shiftKey);
    e.preventDefault();
  } else if (e.key === 'F5' && e.altKey && !e.ctrlKey && view && goToChange(view, !e.shiftKey)) {
    e.preventDefault();
  }
  if (e.defaultPrevented) hideFromHostShortcuts(e);
});

window.addEventListener(
  'contextmenu',
  (e) => {
    if (!view) return;
    const selected = selectedAt(view, e.target);
    const { from, to } = selected;
    const minamoSelected = from.line !== to.line || from.character !== to.character;
    root.dataset.vscodeContext = JSON.stringify({ minamoSelected });
    post({ type: 'menu', ...selected });
  },
  true,
);

const linkAt = (e: MouseEvent) =>
  e.target instanceof Element
    ? e.target.closest<HTMLElement>('a[href], [data-href], td img, th img')
    : null;

function keepCaretOffOpenedLink(e: MouseEvent) {
  if (!(e.ctrlKey || e.metaKey) || !linkAt(e)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}
window.addEventListener('mousedown', keepCaretOffOpenedLink, true);

window.addEventListener(
  'click',
  (e) => {
    const link = linkAt(e);
    if (!link) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const href =
      link instanceof HTMLImageElement
        ? writtenSrc(link)
        : (link.dataset.href ?? link.getAttribute('href'));
    if (!(e.ctrlKey || e.metaKey) || !href) return;
    if (href.startsWith('#')) jump(decodeURIComponent(href.slice(1)));
    else post({ type: 'link', href });
  },
  true,
);

askForUnreadable();
keepFocus(() => view?.contentDOM);
onThemeChange(() => post({ type: 'theme', theme: themeId() }));
post({ type: 'ready', theme: themeId() });
