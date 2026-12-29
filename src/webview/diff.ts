// 外で書き換えられた文書を、行ごとに比べる。
import { diff } from "@codemirror/merge";
import type { ChangeDesc, Text } from "@codemirror/state";
import { minimalReplace } from "../table";

interface Change {
  from: number;
  to: number;
  insert: string;
}

/** 行を1文字に置き換えて比べる。サロゲートの範囲は、文字として扱われないので避ける。 */
const MAX_LINES = 0xffff - 0x800;

export function lineChanges(before: string, after: string): Change[] {
  if (before === after) return [];
  const split = (s: string) => s.split("\n").map((l) => `${l}\n`);
  const [a, b] = [split(before), split(after)];
  const ids = new Map<string, number>();
  const encode = (lines: string[]) => lines.map((l) => {
    const id = ids.get(l) ?? ids.size;
    ids.set(l, id);
    return String.fromCharCode(id < 0xd800 ? id : id + 0x800);
  }).join("");
  const [x, y] = [encode(a), encode(b)];
  if (ids.size > MAX_LINES) {
    const all = minimalReplace(before, after)!;
    return [{ from: all.start, to: all.end, insert: all.text }];
  }
  const starts = [0];
  for (const l of a) starts.push(starts[starts.length - 1] + l.length);

  const out: Change[] = [];
  for (const h of diff(x, y, { timeout: 200 })) {
    if (h.toA - h.fromA === h.toB - h.fromB) {
      // 行数が同じなら、行の中の変わった所だけを直す。書いている途中のカーソルが動きにくい。
      for (let i = 0; i < h.toA - h.fromA; i++) {
        const e = minimalReplace(a[h.fromA + i], b[h.fromB + i]);
        const from = starts[h.fromA + i];
        if (e) out.push({ from: from + e.start, to: from + e.end, insert: e.text });
      }
      continue;
    }
    const insert = b.slice(h.fromB, h.toB).join("");
    const [from, to] = [starts[h.fromA], starts[h.toA]];
    // 最後の行に足した改行は、文書にはない。その分、手前にずらす。
    if (to <= before.length) out.push({ from, to, insert });
    else if (from === 0) out.push({ from, to: before.length, insert: insert.slice(0, -1) });
    else out.push({ from: from - 1, to: before.length, insert: insert && `\n${insert.slice(0, -1)}` });
  }
  return out;
}

/** 変わった行と、すぐ上の行が消えた行。どちらも行の先頭の位置。 */
export function touchedLines(changes: ChangeDesc, before: Text, after: Text): { changed: Set<number>; removed: Set<number> } {
  const changed = new Set<number>();
  const removed = new Set<number>();
  changes.iterChangedRanges((fromA, toA, from, to) => {
    const first = after.lineAt(from);
    if (from === to) {
      const whole = before.lineAt(fromA).number < before.lineAt(toA).number;
      (whole ? removed : changed).add(first.from);
      return;
    }
    // 行の終わりから始まるのは、次の行からの追加。
    let p = from === first.to ? from + 1 : first.from;
    do {
      changed.add(p);
      p = after.lineAt(p).to + 1;
    } while (p < to);
  });
  return { changed, removed };
}
