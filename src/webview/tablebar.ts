// 表の操作のボタン。表の中にいるあいだだけ、表のすぐ上に浮かべる。
import { EditorView } from "@codemirror/view";
import { button, group } from "./button";
import { active, onActiveChange } from "./grid";

/** 表との間。列のつまみが入る。 */
const GAP = 13;

export function tableBar(root: HTMLElement) {
  const bar = document.createElement("div");
  bar.id = "table-bar";
  bar.hidden = true;
  bar.setAttribute("role", "toolbar");
  const merge = button({ text: "結合", name: "セルを結合", hint: "ドラッグかShift+クリックで選んだセル" }, () => (active?.canSplit ? active.split() : active?.merge()));
  bar.append(
    group("行",
      button({ icon: "addAbove", name: "行を上に追加", hint: "Ctrl+Shift+Enter" }, () => active?.addRow(false)),
      button({ icon: "addBelow", name: "行を下に追加", hint: "Ctrl+Enter" }, () => active?.addRow(true)),
      button({ icon: "trash", name: "行を削除" }, () => active?.deleteRows())),
    group("列",
      button({ icon: "addLeft", name: "列を左に追加" }, () => active?.addCol(false)),
      button({ icon: "addRight", name: "列を右に追加" }, () => active?.addCol(true)),
      button({ icon: "trash", name: "列を削除" }, () => active?.deleteCols())),
    group(merge, button({ text: "見出し", name: "見出しのセルにする", hint: "もう一度押すと戻る" }, () => active?.toggleHeader())),
  );
  root.append(bar);

  const place = () => {
    const cell = active?.cell;
    bar.hidden = !active || !cell;
    if (!active || !cell) return;
    const split = active.canSplit;
    merge.textContent = split ? "結合を解除" : "結合";
    merge.setAttribute("aria-label", split ? "セルの結合を解除" : "セルを結合");
    merge.disabled = !split && !active.canMerge;

    const view = root.getBoundingClientRect();
    const table = active.dom.getBoundingClientRect();
    const at = cell.getBoundingClientRect();
    const height = bar.offsetHeight;
    // 表の上が画面の外なら、画面の上端に留める。書いているセルに重なるときは、下に回す。
    let top = Math.max(table.top - GAP - height, view.top + 4);
    if (top + height > at.top && top > table.top - GAP - height) top = Math.min(table.bottom + 8, view.bottom - height - 8);
    const left = Math.max(view.left + 8, Math.min(table.left, view.right - bar.offsetWidth - 20));
    Object.assign(bar.style, { left: `${Math.round(left - view.left)}px`, top: `${Math.round(top - view.top)}px` });
    bar.classList.toggle("away", table.bottom < view.top || table.top > view.bottom);
  };
  onActiveChange(place);
  new ResizeObserver(place).observe(root);
  return [
    EditorView.domEventObservers({ scroll: place }),
    EditorView.updateListener.of((u) => {
      if (active && (u.geometryChanged || u.docChanged)) u.view.requestMeasure({ key: bar, read: place });
    }),
  ];
}
