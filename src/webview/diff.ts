import { diff, presentableDiff } from '@codemirror/merge';
import type { ChangeDesc, Text } from '@codemirror/state';
import { minimalReplace } from '../table';

interface Change {
  from: number;
  to: number;
  insert: string;
}

const FIRST_SURROGATE = 0xd800;
const SURROGATES = 0x800;
const MAX_LINES = 0xffff - SURROGATES;

export interface Hunk {
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
}

const split = (s: string) => s.split('\n').map((l) => `${l}\n`);

function lineHunks(a: string[], b: string[]): readonly Hunk[] | undefined {
  const ids = new Map<string, number>();
  const encode = (lines: string[]) =>
    lines
      .map((l) => {
        const id = ids.get(l) ?? ids.size;
        ids.set(l, id);
        return String.fromCharCode(id < FIRST_SURROGATE ? id : id + SURROGATES);
      })
      .join('');
  const [x, y] = [encode(a), encode(b)];
  return ids.size > MAX_LINES ? undefined : diff(x, y, { timeout: 200 });
}

export function lineChanges(before: string, after: string): Change[] {
  if (before === after) return [];
  const [a, b] = [split(before), split(after)];
  const hunks = lineHunks(a, b);
  if (!hunks) {
    const all = minimalReplace(before, after)!;
    return [{ from: all.start, to: all.end, insert: all.text }];
  }
  const starts = [0];
  for (const l of a) starts.push(starts[starts.length - 1] + l.length);

  const out: Change[] = [];
  for (const h of hunks) {
    if (h.toA - h.fromA === h.toB - h.fromB) {
      for (let i = 0; i < h.toA - h.fromA; i++) {
        const e = minimalReplace(a[h.fromA + i], b[h.fromB + i]);
        const from = starts[h.fromA + i];
        if (e) out.push({ from: from + e.start, to: from + e.end, insert: e.text });
      }
      continue;
    }
    const insert = b.slice(h.fromB, h.toB).join('');
    const [from, to] = [starts[h.fromA], starts[h.toA]];
    if (to <= before.length) out.push({ from, to, insert });
    else if (from === 0) out.push({ from, to: before.length, insert: insert.slice(0, -1) });
    else {
      out.push({ from: from - 1, to: before.length, insert: insert && `\n${insert.slice(0, -1)}` });
    }
  }
  return out;
}

export function touchedLines(
  changes: ChangeDesc,
  before: Text,
  after: Text,
): { changed: Set<number>; removed: Set<number> } {
  const changed = new Set<number>();
  const removed = new Set<number>();
  changes.iterChangedRanges((fromA, toA, from, to) => {
    const first = after.lineAt(from);
    if (from === to) {
      const whole = before.lineAt(fromA).number < before.lineAt(toA).number;
      (whole ? removed : changed).add(first.from);
      return;
    }
    let p = from === first.to ? from + 1 : first.from;
    do {
      changed.add(p);
      p = after.lineAt(p).to + 1;
    } while (p < to);
  });
  return { changed, removed };
}

export interface Difference {
  hunks: readonly Hunk[];
  words: { a: Array<[number, number]>; b: Array<[number, number]> };
}

export function difference(before: string, after: string): Difference {
  const [a, b] = [split(before), split(after)];
  const hunks =
    before === after
      ? []
      : (lineHunks(a, b) ?? [{ fromA: 0, toA: a.length, fromB: 0, toB: b.length }]);
  const words: Difference['words'] = { a: [], b: [] };
  const starts = (lines: string[]) => {
    const out = [0];
    for (const l of lines) out.push(out[out.length - 1] + l.length);
    return out;
  };
  const [startsA, startsB] = [starts(a), starts(b)];
  for (const h of hunks) {
    if (h.fromA === h.toA || h.fromB === h.toB) continue;
    const [x, y] = [a.slice(h.fromA, h.toA).join(''), b.slice(h.fromB, h.toB).join('')];
    const add = (to: Array<[number, number]>, start: number, end: number, limit: number) => {
      if (start < Math.min(end, limit)) to.push([start, Math.min(end, limit)]);
    };
    for (const c of presentableDiff(x, y, { timeout: 200 })) {
      add(words.a, startsA[h.fromA] + c.fromA, startsA[h.fromA] + c.toA, before.length);
      add(words.b, startsB[h.fromB] + c.fromB, startsB[h.fromB] + c.toB, after.length);
    }
  }
  return { hunks, words };
}

export type Knot = [from: number, to: number];

export function along(knots: readonly Knot[], x: number): number {
  const i = knots.findIndex(([at]) => at >= x);
  if (i < 0) {
    const [at, value] = knots[knots.length - 1];
    return value + x - at;
  }
  const [x1, y1] = knots[i];
  if (i === 0) return y1 + x - x1;
  const [x0, y0] = knots[i - 1];
  return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
}

export interface OwnHunk {
  from: number;
  to: number;
  otherFrom: number;
  otherTo: number;
}

export function takeHunks(own: string, other: string, hunks: readonly OwnHunk[]): string {
  const [lines, others] = [own.split('\n'), other.split('\n')];
  for (const { from, to, otherFrom, otherTo } of hunks.toReversed()) {
    lines.splice(from, to - from, ...others.slice(otherFrom, otherTo));
  }
  return lines.join('\n');
}

export function partnerOf(hunks: readonly OwnHunk[], line: number): number | undefined {
  let shift = 0;
  for (const { from, to, otherFrom, otherTo } of hunks) {
    if (line < from) break;
    if (line < to) {
      const sameSize = to - from === otherTo - otherFrom;
      const firstOfBoth = line === from && otherFrom < otherTo;
      return sameSize || firstOfBoth ? otherFrom + line - from : undefined;
    }
    shift = otherTo - to;
  }
  return line + shift;
}

const TOKEN = /<[^>]*>|\]\([^)]*\)|&(?:#\d+|#x[\da-f]+|\w+);|[\s\S]/giy;
const HIDDEN = /^(?:<[^>]+>|\]\(.*\))$/s;
const MARKS_BETWEEN_LETTERS = 6;

export function sourceOffsets(source: string, shown: string): number[] {
  const tokens = [...source.matchAll(TOKEN)].filter(([t]) => !HIDDEN.test(t));
  let next = 0;
  return Array.from({ length: shown.length }, (_, i) => {
    for (let k = next; k < Math.min(tokens.length, next + MARKS_BETWEEN_LETTERS); k++) {
      const [text] = tokens[k];
      const entity = text.length > 1;
      if (text !== shown[i] && !entity) continue;
      next = k + 1;
      return tokens[k].index;
    }
    return -1;
  });
}
