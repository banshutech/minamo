interface Place {
  element: HTMLElement;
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

function restore(place: Place | undefined) {
  if (!place?.element.isConnected) return;
  if (!document.hasFocus() || document.activeElement !== document.body) return;
  place.element.focus({ preventScroll: true });
  if (place.offset !== undefined) putCaret(place.element, place.offset);
}

export function keepFocus(content: () => HTMLElement | undefined): void {
  document.addEventListener(
    'focusout',
    ({ target }) => {
      if (target instanceof HTMLElement) {
        left = { element: target, offset: target === content() ? undefined : caretIn(target) };
      }
    },
    true,
  );
  document.addEventListener('focusin', () => (left = undefined), true);
  window.addEventListener('blur', () => (resume = left));
  window.addEventListener('focus', () => {
    const place = resume;
    resume = undefined;
    const afterFocusSettlesOrImeBreaks = () => restore(place);
    setTimeout(afterFocusSettlesOrImeBreaks);
  });
}
