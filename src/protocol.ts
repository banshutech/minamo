import type { Colors } from "./colors";
import type { WireEdit } from "./webview/sync";

export type FromHost =
  | { type: "open"; text: string; generation: number; line?: number; anchor?: string; outline: boolean; colors: Colors }
  | { type: "external"; text: string; generation: number; /** 保存時の整形など、自分の操作による変更ではない。 */ foreign: boolean }
  | { type: "ack"; generation: number }
  | { type: "image"; markdown: string }
  | { type: "files"; files: string[] }
  | { type: "jump"; id: string }
  | { type: "missingLinks"; links: string[] }
  | { type: "imagesChanged" }
  | { type: "colors"; colors: Colors };

export type ToHost =
  | { type: "ready"; theme: string }
  | { type: "theme"; theme: string }
  | { type: "files" }
  | { type: "outline"; open: boolean }
  | ({ type: "edit" } & WireEdit)
  | { type: "save" }
  | { type: "line"; line: number }
  | { type: "link"; href: string }
  | { type: "image"; /** 文書の中の、ほかの画像のフォルダ。 */ folder?: string; /** 元のファイル名。 */ name?: string; extension: string; base64: string };
