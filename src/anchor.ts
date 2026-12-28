// 見出しへのリンク（#見出し）の行き先。
import type { Heading } from "./document";

/** GitHubと同じ規則で、見出しをリンク用の名前にする。 */
export const slug = (title: string) =>
  title
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, "")
    .replace(/\s/g, "-");

/** id の指す場所。見出しの名前か、HTMLの id / name で探す。 */
export function findAnchor(text: string, headings: Heading[], id: string): number | undefined {
  const wanted = id.toLowerCase();
  const seen = new Map<string, number>();
  for (const h of headings) {
    const name = slug(h.title);
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    // 同じ名前の見出しは、2つ目から -1, -2 と付く。
    if ((n === 0 ? name : `${name}-${n}`) === wanted) return h.from;
  }
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`<[a-z][^>]*\\s(?:id|name)=["']?${escaped}["'\\s>]`, "i").exec(text);
  return m ? m.index : undefined;
}
