import type { Heading } from './document';

export const slug = (title: string): string =>
  title
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, '')
    .replace(/\s/g, '-');

export interface Rename {
  from: string;
  to: string;
}

export function anchors(headings: readonly Heading[]): string[] {
  const seen = new Map<string, number>();
  return headings.map((h) => {
    const name = slug(h.title);
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    return n === 0 ? name : `${name}-${n}`;
  });
}

export function findAnchor(text: string, headings: Heading[], id: string): number | undefined {
  const heading = headings[anchors(headings).indexOf(id.toLowerCase())];
  if (heading) return heading.from;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`<[a-z][^>]*\\s(?:id|name)=["']?${escaped}["'\\s>]`, 'i').exec(text);
  return m ? m.index : undefined;
}
