// 本文の書式の操作。カーソルが表の中にあるときは、表に任せる。
import { startCompletion } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { type Block, setHeading, toggleBlock } from "../blocks";
import { insertTable } from "../document";
import { minimalReplace } from "../table";
import { active } from "./grid";
import { focusTable, tableAt } from "./tables";

export type Mark = "strong" | "em" | "del" | "code";
const MARKS: Record<Mark, { sign: string; node: string }> = {
  strong: { sign: "**", node: "StrongEmphasis" },
  em: { sign: "*", node: "Emphasis" },
  del: { sign: "~~", node: "Strikethrough" },
  code: { sign: "`", node: "InlineCode" },
};

/** from から to までを含む構文を、内側から順に。 */
function* around(state: EditorState, from: number, to: number): Generator<SyntaxNode> {
  for (const side of [1, -1] as const) {
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(from, side); n; n = n.parent) if (n.from <= from && n.to >= to) yield n;
  }
}

/** カーソルのある所に付いている書式。ボタンを押された見た目にするために使う。 */
export function formatAt(state: EditorState) {
  const { from, to } = state.selection.main;
  const names = new Set<string>();
  for (const n of around(state, from, to)) {
    names.add(n.name === "ListItem" && n.getChild("Task") ? "task" : n.name === "ListItem" ? (n.parent?.name === "OrderedList" ? "ordered" : "bullet") : n.name === "Blockquote" ? "quote" : n.name);
  }
  const heading = [...names].map((n) => /^(?:ATX|Setext)Heading(\d)$/.exec(n)?.[1]).find(Boolean);
  return { heading: Number(heading ?? 0), has: (name: Mark | Block) => names.has(name in MARKS ? MARKS[name as Mark].node : name) };
}

/** 選んだ文字に書式を付ける。すでに付いていれば外す。 */
export function toggleMark(view: EditorView, mark: Mark) {
  if (active) return active.wrap(mark);
  const { sign, node } = MARKS[mark];
  const n = sign.length;
  const { state } = view;
  view.dispatch(state.changeByRange((range) => {
    for (const found of around(state, range.from, range.to)) {
      const signs = found.name === node ? [found.firstChild!, found.lastChild!] : [];
      if (signs.length === 0) continue;
      const changes = signs.map(({ from, to }) => ({ from, to }));
      const map = state.changes(changes);
      return { changes, range: EditorSelection.range(map.mapPos(range.from), map.mapPos(range.to)) };
    }
    // 両端の空白を含めると、書式にならない。
    const text = state.sliceDoc(range.from, range.to);
    const from = range.from + (text.trim() ? /^\s*/.exec(text)![0].length : 0);
    const to = range.to - (text.trim() ? /\s*$/.exec(text)![0].length : 0);
    // 付けただけで何も書いていない記号は、もう一度押したときに外す。
    if (range.empty && state.sliceDoc(from - n - 1, from + n + 1).replace(/^[^*~`]|[^*~`]$/g, "") === sign + sign) {
      return { changes: { from: from - n, to: from + n }, range: EditorSelection.cursor(from - n) };
    }
    return { changes: [{ from, insert: sign }, { from: to, insert: sign }], range: EditorSelection.range(from + n, to + n) };
  }), { userEvent: "input" });
  view.focus();
}

export function addLink(view: EditorView) {
  if (active) return active.wrap("a");
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);
  // 文字を選んでいればリンク先から、いなければ文字から書き始める。
  view.dispatch({ changes: { from, to, insert: `[${text}]()` }, selection: { anchor: text ? to + 3 : from + 1 }, userEvent: "input" });
  view.focus();
  if (text) startCompletion(view);
}

/** 選んでいる行を書き換える。 */
function editLines(view: EditorView, edit: (lines: string[]) => string[]) {
  const { doc, selection } = view.state;
  const { from, to, head } = selection.main;
  const [first, last] = [doc.lineAt(from), doc.lineAt(to)];
  const before = doc.sliceString(first.from, last.to).split("\n");
  const after = edit(before);
  let pos = first.from;
  const changes = before.flatMap((old, i) => {
    const change = minimalReplace(old, after[i]);
    const at = pos;
    pos += old.length + 1;
    return change ? [{ from: at + change.start, to: at + change.end, insert: change.text }] : [];
  });
  const map = view.state.changes(changes);
  view.dispatch({ changes: map, selection: from === to ? { anchor: map.mapPos(head, 1) } : { anchor: map.mapPos(from, -1), head: map.mapPos(to, 1) }, userEvent: "input", scrollIntoView: true });
  view.focus();
}

export const heading = (view: EditorView, level: number) => {
  // 下線で書いた見出しは、下線を消してから付け直す。
  const { from, to } = view.state.selection.main;
  const setext = [...around(view.state, from, to)].find((n) => n.name.startsWith("Setext"));
  const line = setext?.getChild("HeaderMark");
  if (line) view.dispatch({ changes: { from: line.from - 1, to: line.to }, userEvent: "input" });
  editLines(view, (lines) => setHeading(lines, level));
};

export const block = (view: EditorView, kind: Block) => editLines(view, (lines) => toggleBlock(lines, kind));

/** 選んでいる行を ``` で囲む。 */
export function addFence(view: EditorView) {
  const { doc, selection } = view.state;
  const [first, last] = [doc.lineAt(selection.main.from), doc.lineAt(selection.main.to)];
  const text = doc.sliceString(first.from, last.to);
  // 中に ``` があっても閉じないよう、それより長くする。
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const sign = "`".repeat(longest + 1);
  view.dispatch({
    changes: [{ from: first.from, insert: `${sign}\n` }, { from: last.to, insert: `\n${sign}` }],
    selection: { anchor: text ? first.from + sign.length : first.from + sign.length + 1 },
    userEvent: "input",
    scrollIntoView: true,
  });
  view.focus();
}

export function addTable(view: EditorView, kind: "html" | "pipe") {
  const { doc, selection } = view.state;
  // 表の編集中は、本文のカーソルがその表の先頭にある。
  const line = doc.lineAt(tableAt(view.state, selection.main.head)?.to ?? selection.main.head);
  const text = doc.toString();
  // 空行ならそこに、文や表の中ならその下に入れる。
  const made = insertTable(text, line.length === 0 ? line.from : line.to, kind);
  const edit = minimalReplace(text, made.text);
  if (!edit) return;
  view.dispatch({ changes: { from: edit.start, to: edit.end, insert: edit.text }, selection: { anchor: made.start }, userEvent: "input.table" });
  focusTable(view, made.start, (grid) => grid.focus(0, 0));
}
