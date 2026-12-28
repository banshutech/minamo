import { autocompletion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import { tablesField } from "./tables";

const encodePath = (p: string) => p.replace(/[ ()]/g, (c) => encodeURIComponent(c).replace("(", "%28").replace(")", "%29"));

export const slug = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

/** リンク先の候補。この文書の見出しと、ワークスペースのファイル。 */
export async function targets(state: EditorState, files: () => Promise<string[]>): Promise<{ label: string; detail: string }[]> {
  const headings = state.field(tablesField).headings.map((h) => ({ label: `#${slug(h.title)}`, detail: "見出し" }));
  return [...headings, ...(await files()).map((f) => ({ label: encodePath(f), detail: "ファイル" }))];
}

export function linkCompletion(files: () => Promise<string[]>) {
  const source = async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const m = ctx.matchBefore(/\]\([^)\s]*/);
    if (!m) return null;
    const image = /!\[[^\]]*$/.test(ctx.state.sliceDoc(ctx.state.doc.lineAt(m.from).from, m.from));
    const all = await targets(ctx.state, files);
    const options = image ? all.filter((o) => /\.(png|jpe?g|gif|svg|webp|avif)$/i.test(o.label)) : all;
    return { from: m.from + 2, options, validFor: /^[^)\s]*$/ };
  };
  return autocompletion({ override: [source], icons: false });
}
