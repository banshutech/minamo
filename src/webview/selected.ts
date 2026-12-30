import type { EditorView } from '@codemirror/view';
import type { Point, Selected } from '../protocol';
import { tableAt } from './tables';

function cellsAt(view: EditorView, target: Element): { from: number; to: number } | undefined {
  const box = target.closest('.table-box');
  const table = box && tableAt(view.state, view.posAtDOM(box));
  if (!table) return undefined;
  const rows = [...box.querySelectorAll('tr')];
  const picked = [...box.querySelectorAll<HTMLTableCellElement>('.picked')];
  const clicked = target.closest<HTMLTableCellElement>('td, th');
  const cells = (picked.length || !clicked ? picked : [clicked]).flatMap((el) => {
    const cell = table.rows[rows.indexOf(el.closest('tr')!)]?.[el.cellIndex];
    return cell ? [cell] : [];
  });
  if (!cells.length) return undefined;
  return {
    from: Math.min(...cells.map((c) => c.start)),
    to: Math.max(...cells.map((c) => c.end)),
  };
}

export function selectedAt(view: EditorView, target: EventTarget | null): Selected {
  const { doc, selection } = view.state;
  const { main } = selection;
  const cells = target instanceof Element ? cellsAt(view, target) : undefined;
  const apart = cells && (main.to <= cells.from || main.from >= cells.to);
  const { from, to } = cells && (main.empty || apart) ? cells : main;
  const point = (pos: number): Point => {
    const line = doc.lineAt(pos);
    return { line: line.number - 1, character: pos - line.from };
  };
  return { from: point(from), to: point(to) };
}
