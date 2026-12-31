import type { Rename } from './anchor';
import { linkPlaces } from './document';
import { decode } from './url';

interface Edit {
  start: number;
  end: number;
  text: string;
}

export function relink(
  text: string,
  renames: readonly Rename[],
  isTarget: (href: string) => boolean,
): Edit[] {
  const names = new Map(renames.map(({ from, to }) => [from, to]));
  const edits: Edit[] = [];
  for (const { href, from, to } of linkPlaces(text)) {
    const [, fragment, ...rest] = href.split('#');
    if (!fragment || rest.length) continue;
    const name = names.get(decode(fragment).toLowerCase());
    if (name === undefined || !isTarget(href)) continue;
    const start = text.lastIndexOf('#', to - 1) + 1;
    if (start <= from) continue;
    edits.push({ start, end: to, text: fragment.includes('%') ? encodeURIComponent(name) : name });
  }
  return edits;
}

export function mergeRenames(earlier: readonly Rename[], later: readonly Rename[]): Rename[] {
  const next = new Map(later.map(({ from, to }) => [from, to]));
  const known = new Set(earlier.map(({ from }) => from));
  return [
    ...earlier.map(({ from, to }) => ({ from, to: next.get(to) ?? to })),
    ...later.filter(({ from }) => !known.has(from)),
  ].filter(({ from, to }) => from !== to);
}
