import type { Rename } from './anchor';
import type { Colors } from './colors';
import type { WireEdit } from './webview/sync';

export interface Point {
  line: number;
  character: number;
}

export interface Selected {
  from: Point;
  to: Point;
}

export type Side = 'original' | 'modified';

export type HunkAction = 'stage' | 'unstage' | 'revert';

export type BetweenPanes =
  | { type: 'scroll'; line: number; offset: number; left: number }
  | { type: 'heights'; heights: Array<[line: number, y: number]> };

export type FromHost =
  | BetweenPanes
  | {
      type: 'open';
      text: string;
      generation: number;
      line?: number;
      anchor?: string;
      outline: boolean;
      colors: Colors;
    }
  | { type: 'external'; text: string; generation: number; foreign: boolean }
  | { type: 'ack'; generation: number }
  | { type: 'image'; markdown: string }
  | { type: 'files'; files: string[] }
  | { type: 'jump'; id: string }
  | { type: 'missingLinks'; links: string[] }
  | { type: 'left' }
  | { type: 'picture'; href: string; data: string }
  | { type: 'imagesChanged' }
  | { type: 'compare'; side: Side; other: string; actions: HunkAction[] }
  | { type: 'colors'; colors: Colors };

export type ToHost =
  | BetweenPanes
  | { type: 'ready'; theme: string }
  | { type: 'theme'; theme: string }
  | { type: 'files' }
  | { type: 'outline'; open: boolean }
  | ({ type: 'edit' } & WireEdit)
  | { type: 'save' }
  | ({ type: 'menu' } & Selected)
  | { type: 'index'; was: string; text: string }
  | { type: 'line'; line: number }
  | { type: 'renamed'; title: string; renames: Rename[] }
  | { type: 'picture'; href: string }
  | { type: 'link'; href: string }
  | { type: 'copy'; text: string }
  | {
      type: 'image';
      siblingFolder?: string;
      originalName?: string;
      extension: string;
      base64: string;
    };
