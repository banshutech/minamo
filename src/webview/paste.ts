import { syntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { toMarkdown } from '../html';

export function pasteHtml(view: EditorView, data: DataTransfer | null): boolean {
  const html = data?.getData('text/html');
  if (!html) return false;
  const { state } = view;
  const { from, to } = state.selection.main;
  for (
    let n: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(
      from,
      -1,
    );
    n;
    n = n.parent
  ) {
    if (/Code|Math|HTML/.test(n.name)) return false;
  }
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
