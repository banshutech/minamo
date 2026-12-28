// 別の窓やVS Codeのほかの場所から戻ったときに、書いていた場所へカーソルを戻す。
// 画面の外にフォーカスが移ると、ブラウザーはカーソルのあった要素を忘れるため。

interface Place {
  element: HTMLElement;
  /** 要素の先頭から数えた、カーソルまでの文字数。 */
  offset: number | undefined;
}

let left: Place | undefined;
let resume: Place | undefined;

function caretIn(element: HTMLElement): number | undefined {
  const s = getSelection();
  if (!s?.rangeCount || !element.contains(s.focusNode)) return undefined;
  const range = document.createRange();
  range.setStart(element, 0);
  range.setEnd(s.focusNode!, s.focusOffset);
  return range.toString().length;
}

function putCaret(element: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let rest = offset;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (rest <= node.length) {
      getSelection()?.collapse(node, rest);
      return;
    }
    rest -= node.length;
  }
}

/** content は本文。本文のカーソルはエディタが自分で覚えているので、フォーカスだけを戻す。 */
export function keepFocus(content: () => HTMLElement | undefined) {
  document.addEventListener("focusout", ({ target }) => {
    if (target instanceof HTMLElement) left = { element: target, offset: target === content() ? undefined : caretIn(target) };
  }, true);
  document.addEventListener("focusin", () => (left = undefined), true);
  // 画面の外へ移ったときだけ、focusout のすぐあとに起きる。
  window.addEventListener("blur", () => (resume = left));
  window.addEventListener("focus", () => {
    const place = resume;
    resume = undefined;
    if (!place?.element.isConnected || document.activeElement !== document.body) return;
    place.element.focus({ preventScroll: true });
    if (place.offset !== undefined) putCaret(place.element, place.offset);
  });
}
