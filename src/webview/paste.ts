// Webページや表計算ソフトから貼り付けたHTMLを、Markdownにする。
import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { toMarkdown } from "../html";

/** 書式のある内容なら、Markdownにして貼り付け、true を返す。 */
export function pasteHtml(view: EditorView, data: DataTransfer | null): boolean {
  const html = data?.getData("text/html");
  if (!html) return false;
  const { state } = view;
  const { from, to } = state.selection.main;
  // コードや数式の中では、文字のまま貼り付ける。
  for (let n: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(from, -1); n; n = n.parent) if (/Code|Math|HTML/.test(n.name)) return false;
  const markdown = toMarkdown(html);
  if (!markdown) return false;
  let insert = markdown;
  if (markdown.includes("\n") || /^(#|- |\d+\. |> |\|)/.test(markdown)) {
    // 段落の途中なら、前後に空行を挟む。
    const before = state.sliceDoc(state.doc.lineAt(from).from, from).trim();
    const after = state.sliceDoc(to, state.doc.lineAt(to).to).trim();
    insert = (before ? "\n\n" : "") + markdown + (after ? "\n\n" : "");
  }
  view.dispatch(state.replaceSelection(insert), { userEvent: "input.paste", scrollIntoView: true });
  return true;
}
