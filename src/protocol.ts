import type { Colors } from './colors';
import type { WireEdit } from './webview/sync';

export type Side = 'original' | 'modified';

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
  | { type: 'imagesChanged' }
  | { type: 'compare'; side: Side; other: string }
  | { type: 'colors'; colors: Colors };

export type ToHost =
  | BetweenPanes
  | { type: 'ready'; theme: string }
  | { type: 'theme'; theme: string }
  | { type: 'files' }
  | { type: 'outline'; open: boolean }
  | ({ type: 'edit' } & WireEdit)
  | { type: 'save' }
  | { type: 'line'; line: number }
  | { type: 'link'; href: string }
  | {
      type: 'image';
      siblingFolder?: string;
      originalName?: string;
      extension: string;
      base64: string;
    };
