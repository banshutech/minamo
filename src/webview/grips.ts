// 表の行と列をつかんで動かす、つまみ。
import type { Grid } from "./grid";

type Kind = "moveRows" | "moveCols";

const SIZE = 10;

export function addGrips(box: HTMLElement, grid: Grid) {
  const make = (className: string) => {
    const el = document.createElement("div");
    el.className = className;
    el.hidden = true;
    box.append(el);
    return el;
  };
  const drop = make("drop");
  const grips = { moveRows: make("grip"), moveCols: make("grip") };
  let held: Kind | undefined;
  /** つまみが指す行と列。 */
  let at = { r1: 0, c1: 0, r2: 0, c2: 0 };

  const place = (el: HTMLElement, left: number, top: number, width: number, height: number) => {
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    el.hidden = false;
  };
  /** 画面の座標を、box の中の座標にする。 */
  const origin = () => {
    const b = box.getBoundingClientRect();
    return { x: b.left - box.scrollLeft, y: b.top - box.scrollTop };
  };

  box.addEventListener("mouseover", (e) => {
    const cell = grid.cellOf(e.target);
    if (!cell || held) return;
    at = grid.rectOf(cell);
    const o = origin();
    const c = cell.getBoundingClientRect();
    const t = grid.dom.getBoundingClientRect();
    place(grips.moveRows, t.left - o.x - SIZE - 3, c.top - o.y + 2, SIZE, c.height - 4);
    place(grips.moveCols, c.left - o.x + 2, t.top - o.y - SIZE - 2, c.width - 4, SIZE);
  });
  box.addEventListener("mouseleave", () => {
    if (!held) for (const g of Object.values(grips)) g.hidden = true;
  });

  /** 行（列）の境目の、画面での位置。 */
  const edges = (kind: Kind): number[] => {
    const out: number[] = [];
    for (const el of grid.dom.querySelectorAll<HTMLTableCellElement>("td, th")) {
      const { r1, r2, c1, c2 } = grid.rectOf(el);
      const b = el.getBoundingClientRect();
      if (kind === "moveRows") [out[r1], out[r2 + 1]] = [b.top, b.bottom];
      else [out[c1], out[c2 + 1]] = [b.left, b.right];
    }
    return out;
  };

  const hold = (kind: Kind) => (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const grip = grips[kind];
    const [first, last] = kind === "moveRows" ? [at.r1, at.r2] : [at.c1, at.c2];
    const scroller = box.closest<HTMLElement>(".cm-scroller")!;
    const from = { x: e.clientX, y: e.clientY };
    let pointer = from;
    let to: number | undefined;
    held = kind;
    grip.classList.add("held");
    grip.setPointerCapture(e.pointerId);
    grid.pickLine(kind, at);

    const aim = () => {
      const lines = edges(kind);
      const where = kind === "moveRows" ? pointer.y : pointer.x;
      const allowed = [...lines.keys()].filter((i) => lines[i] !== undefined && (i === first || grid.canMove(kind, first, last, i)));
      const near = allowed.reduce((a, b) => (Math.abs(lines[b] - where) < Math.abs(lines[a] - where) ? b : a), first);
      to = near < first || near > last + 1 ? near : undefined;
      if (to === undefined) return void (drop.hidden = true);
      const o = origin();
      const t = grid.dom.getBoundingClientRect();
      if (kind === "moveRows") place(drop, t.left - o.x, lines[to] - o.y - 1, t.width, 3);
      else place(drop, lines[to] - o.x - 1, t.top - o.y, 3, t.height);
    };
    // 画面の端まで動かしたら、その先へスクロールする。
    const scroll = () => {
      if (held !== kind) return;
      const view = scroller.getBoundingClientRect();
      const step = pointer.y < view.top + 30 ? -12 : pointer.y > view.bottom - 30 ? 12 : 0;
      if (step && kind === "moveRows" && to !== undefined) {
        scroller.scrollBy(0, step);
        aim();
      }
      requestAnimationFrame(scroll);
    };
    const move = (m: PointerEvent) => {
      pointer = { x: m.clientX, y: m.clientY };
      if (Math.hypot(pointer.x - from.x, pointer.y - from.y) > 4 || to !== undefined) aim();
    };
    const finish = (up: Event) => {
      held = undefined;
      grip.classList.remove("held");
      drop.hidden = true;
      grip.removeEventListener("pointermove", move);
      for (const type of ["pointerup", "pointercancel"]) grip.removeEventListener(type, finish);
      if (up.type === "pointerup" && to !== undefined) grid.move(kind, first, last, to);
    };
    grip.addEventListener("pointermove", move);
    for (const type of ["pointerup", "pointercancel"]) grip.addEventListener(type, finish);
    requestAnimationFrame(scroll);
  };
  for (const kind of ["moveRows", "moveCols"] as const) {
    grips[kind].title = "ドラッグで移動、クリックで選択";
    grips[kind].addEventListener("pointerdown", hold(kind));
    // 本文のカーソルを動かさない。
    grips[kind].addEventListener("mousedown", (e) => e.preventDefault());
  }
}
