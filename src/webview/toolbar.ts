// 画面上部のボタンと、その操作。カーソルが表の中にあるときは、表に任せる。
import { startCompletion } from "@codemirror/autocomplete";
import { openSearchPanel } from "@codemirror/search";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { insertTable } from "../document";
import { minimalReplace } from "../table";
import { active, onActiveChange } from "./grid";
import { focusTable, tableAt } from "./tables";

/** 選んだ文字を記号で囲む。すでに囲まれていれば外す。 */
export function toggleMark(view: EditorView, tag: "strong" | "code") {
  if (active) return active.wrap(tag);
  const mark = tag === "code" ? "`" : "**";
  const n = mark.length;
  const { state } = view;
  view.dispatch(state.changeByRange(({ from, to }) => {
    const wrapped = state.sliceDoc(from - n, from) === mark && state.sliceDoc(to, to + n) === mark;
    return wrapped
      ? { changes: [{ from: from - n, to: from }, { from: to, to: to + n }], range: EditorSelection.range(from - n, to - n) }
      : { changes: [{ from, insert: mark }, { from: to, insert: mark }], range: EditorSelection.range(from + n, to + n) };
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

function addTable(view: EditorView, kind: "html" | "pipe") {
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

function button(label: string, run: () => void, hint = "") {
  const b = document.createElement("button");
  b.textContent = label;
  b.title = hint;
  // 押したときに、選択とカーソルを失わないようにする。
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", run);
  return b;
}

function group(...children: (HTMLElement | string)[]) {
  const div = document.createElement("div");
  div.className = "group";
  div.append(...children.map((c) => (typeof c === "string" ? Object.assign(document.createElement("span"), { textContent: c }) : c)));
  return div;
}

export function toolbar(getView: () => EditorView | undefined, toggleOutline: () => void) {
  const on = (run: (view: EditorView) => void) => () => {
    const view = getView();
    if (view) run(view);
  };
  const outline = button("見出し一覧", toggleOutline);
  const merge = button("結合", () => active?.merge(), "ドラッグかShift+クリックで選んだセルを結合。Markdownの表はHTML表に変わります");
  const split = button("結合解除", () => active?.split());
  const tableTools = [
    group("行", button("↑追加", () => active?.addRow(false), "行を上に追加 (Ctrl+Shift+Enter)"), button("↓追加", () => active?.addRow(true), "行を下に追加 (Ctrl+Enter)"), button("削除", () => active?.deleteRows(), "選んでいる行を削除")),
    group("列", button("←追加", () => active?.addCol(false), "列を左に追加"), button("→追加", () => active?.addCol(true), "列を右に追加"), button("削除", () => active?.deleteCols(), "選んでいる列を削除")),
    group("セル", merge, split, button("見出し", () => active?.toggleHeader(), "見出しと普通のセルを切り替え")),
  ];
  const bar = document.createElement("div");
  bar.id = "bar";
  bar.append(
    group(outline),
    group(button("太字", on((v) => toggleMark(v, "strong")), "Ctrl+B"), button("コード", on((v) => toggleMark(v, "code")), "Ctrl+E"), button("リンク", on(addLink), "Ctrl+K")),
    group(button("＋Markdown表", on((v) => addTable(v, "pipe"))), button("＋HTML表", on((v) => addTable(v, "html")), "セルを結合できる表")),
    group(button("検索", on(openSearchPanel), "Ctrl+F")),
    ...tableTools,
  );

  const refresh = () => {
    const usable = !!active?.target;
    // 隠すと、表に入るたびに画面がずれる。押せなくするだけにする。
    for (const g of tableTools) {
      g.classList.toggle("off", !usable);
      for (const b of g.querySelectorAll("button")) b.disabled = !usable;
    }
    merge.disabled = !active?.canMerge;
    split.disabled = !active?.canSplit;
  };
  onActiveChange(refresh);
  refresh();
  return { bar, showOutline: (open: boolean) => outline.setAttribute("aria-pressed", String(open)) };
}
