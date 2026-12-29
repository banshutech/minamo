import type { Heading } from './document';

export const slug = (title: string): string =>
  title
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, '')
    .replace(/\s/g, '-');

export function findAnchor(text: string, headings: Heading[], id: string): number | undefined {
  const wanted = id.toLowerCase();
  const seen = new Map<string, number>();
  for (const h of headings) {
    const name = slug(h.title);
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    if ((n === 0 ? name : `${name}-${n}`) === wanted) return h.from;
  }
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`<[a-z][^>]*\\s(?:id|name)=["']?${escaped}["'\\s>]`, 'i').exec(text);
  return m ? m.index : undefined;
}
