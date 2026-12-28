// 画面と、VS Codeが持つ文書を一致させる。画面の編集を送っている間に、外部（gitやほかのエディタ）が
// 文書を変えても、どちらの変更も失わない。
import { ChangeSet, Text } from "@codemirror/state";
import { minimalReplace } from "../table";

export interface WireEdit {
  /** この編集が前提にする、外部変更の回数。 */
  generation: number;
  changes: { start: number; end: number; text: string }[];
}

export class Sync {
  private inflight: ChangeSet | undefined;
  private unsent: ChangeSet | undefined;
  private waiting: (() => void)[] = [];

  /** confirmed: VS Code側と一致していることが分かっている最後の内容。 */
  constructor(private confirmed: Text, private generation: number, private readonly send: (e: WireEdit) => void) {}

  local(changes: ChangeSet) {
    this.unsent = this.unsent ? this.unsent.compose(changes) : changes;
    this.flush();
  }

  acknowledged(generation: number) {
    if (generation !== this.generation || !this.inflight) return;
    this.confirmed = this.inflight.apply(this.confirmed);
    this.inflight = undefined;
    this.flush();
  }

  /** ここまでの編集がすべてVS Codeに届いてから実行する。 */
  whenSettled(run: () => void) {
    this.waiting.push(run);
    this.flush();
  }

  /** 外部で変わった内容を取り込む。返り値は画面に適用する変更。 */
  external(text: string, generation: number): ChangeSet {
    const diff = minimalReplace(this.confirmed.toString(), text);
    let theirs = ChangeSet.of(diff ? [{ from: diff.start, to: diff.end, insert: diff.text }] : [], this.confirmed.length);
    this.confirmed = theirs.apply(this.confirmed);
    this.generation = generation;
    let pending: ChangeSet | undefined;
    for (const mine of [this.inflight, this.unsent]) {
      if (!mine) continue;
      const moved = mine.map(theirs);
      theirs = theirs.map(mine, true);
      pending = pending ? pending.compose(moved) : moved;
    }
    this.inflight = undefined;
    this.unsent = pending;
    this.flush();
    return theirs;
  }

  private flush() {
    if (this.unsent?.empty) this.unsent = undefined;
    if (this.inflight) return;
    if (!this.unsent) {
      for (const run of this.waiting.splice(0)) run();
      return;
    }
    this.inflight = this.unsent;
    this.unsent = undefined;
    const changes: WireEdit["changes"] = [];
    this.inflight.iterChanges((start, end, _a, _b, insert) => changes.push({ start, end, text: insert.toString() }));
    this.send({ generation: this.generation, changes });
  }
}

export function applyWire(text: string, changes: WireEdit["changes"]): string {
  let out = "";
  let pos = 0;
  for (const c of changes) {
    out += text.slice(pos, c.start) + c.text;
    pos = c.end;
  }
  return out + text.slice(pos);
}
