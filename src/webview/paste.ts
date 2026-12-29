import { syntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import type { EditorState } from '@codemirror/state';
import { toMarkdown } from '../html';
import { pastedUrl } from '../url';

function isInside(state: EditorState, pos: number, side: -1 | 1, kinds: RegExp): boolean {
  type Node = ReturnType<typeof syntaxTree>['topNode'];
  for (let n: Node | null = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) {
    if (kinds.test(n.name)) return true;
  }
  return false;
}

export function pasteUrl(view: EditorView, data: DataTransfer | null): boolean {
  const url = pastedUrl(data?.getData('text/plain') ?? '');
  const { state } = view;
  const { from, to } = state.selection.main;
  const text = state.sliceDoc(from, to);
  if (!url || !text.trim() || /[[\]\n]/.test(text) || pastedUrl(text)) return false;
  const literal = /Code|Math|HTML|Link|Image|URL/;
  if (isInside(state, from, 1, literal) || isInside(state, to, -1, literal)) return false;
  view.dispatch(state.replaceSelection(`[${text}](${url})`), {
    userEvent: 'input.paste',
    scrollIntoView: true,
  });
  return true;
}

export function pasteHtml(view: EditorView, data: DataTransfer | null): boolean {
  const html = data?.getData('text/html');
  if (!html) return false;
  const { state } = view;
  const { from, to } = state.selection.main;
  if (isInside(state, from, -1, /Code|Math|HTML/)) return false;
  const markdown = toMarkdown(html);
  if (!markdown) return false;
  let insert = markdown;
  if (markdown.includes('\n') || /^(#|- |\d+\. |> |\|)/.test(markdown)) {
    const before = state.sliceDoc(state.doc.lineAt(from).from, from).trim();
    const after = state.sliceDoc(to, state.doc.lineAt(to).to).trim();
    insert = (before ? '\n\n' : '') + markdown + (after ? '\n\n' : '');
  }
  view.dispatch(state.replaceSelection(insert), { userEvent: 'input.paste', scrollIntoView: true });
  return true;
}
