import { pipeToHtml } from '../document';
import { escapeHtml, renderCell } from '../markdown';
import { applyPipeOp, encodeCell, needsHtml } from '../pipe';
import { applyOp, type Op } from '../table';
import { formula } from './draw';
import { asWritten } from './pictures';

export type Tag = 'strong' | 'em' | 'del' | 'code' | 'a';

export interface Place {
  start: number;
  end: number;
}

export interface Format {
  view(source: string): string;
  edit(source: string): string;
  read(cell: HTMLElement): string;
  encode(text: string): string;
  lineBreak(): Node;
  marks?: Record<Tag, [string, string]>;
  apply(text: string, place: Place, op: Op): string;
}

const same = (s: string) => s;

export const formats: Record<'html' | 'pipe', Format> = {
  html: {
    view: same,
    edit: same,
    read: (cell) =>
      asWritten(cell)
        .innerHTML.replace(/^(\s|<br>)+$/, '')
        .replace(/<br>$/, '')
        .trim(),
    encode: escapeHtml,
    lineBreak: () => document.createElement('br'),
    apply: (text, { start }, op) => applyOp(text, start, op),
  },
  pipe: {
    view: (source) => renderCell(encodeCell(source), formula),
    edit: escapeHtml,
    read: (cell) => cell.innerText.trim().replace(/\n/g, '<br>'),
    encode: same,
    lineBreak: () => document.createTextNode('<br>'),
    marks: {
      strong: ['**', '**'],
      em: ['*', '*'],
      del: ['~~', '~~'],
      code: ['`', '`'],
      a: ['[', '](url)'],
    },
    apply(text, place, op) {
      if (!needsHtml(op)) return applyPipeOp(text, place.start, place.end, op);
      const html = pipeToHtml(text, place);
      return applyOp(html, html.indexOf('<table>', place.start), op);
    },
  },
};
