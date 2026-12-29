// 画像の保存先と、文書に入れるリンクを決める。パスは、どれも文書のある場所から見た「/」区切り。
import { posix } from "node:path";

export interface Place {
  /** 文書のパス。 */
  document: string;
  /** ワークスペースのパス。 */
  root?: string;
}

/** 文書の中の、最初の画像のフォルダ。 */
export function folderIn(text: string): string | undefined {
  const folder = /!\[[^\]]*\]\(<?(?!https?:|data:|\/)([^)\s<>]*\/)[^)/]*\)/.exec(text)?.[1];
  if (folder === undefined) return undefined;
  try {
    return decodeURIComponent(folder);
  } catch {
    return folder;
  }
}

/** 日時の名前。拡張子は付けない。 */
export function stamp(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

// 同じ場所でも、ドライブ文字の大文字と小文字が違うことがある。
const drive = (path: string) => path.replace(/^\/[A-Z]:/, (d) => d.toLowerCase());

/** VS Codeの設定 markdown.copyFiles.destination に書かれた行き先を、パスにする。決まりはVS Code本体と同じ。 */
export function destination(rule: string, place: Place, name: string, now: Date): string {
  const document = drive(place.document);
  const folder = posix.dirname(document);
  const root = place.root === undefined ? undefined : drive(place.root);
  const { base, name: stem, ext } = posix.parse(document);
  const values: Record<string, string> = {
    documentDirName: folder,
    documentRelativeDirName: root === undefined ? folder : posix.relative(root, folder),
    documentFileName: base,
    documentBaseName: stem,
    documentExtName: ext.slice(1),
    documentFilePath: document,
    documentRelativeFilePath: root === undefined ? document : posix.relative(root, document),
    documentWorkspaceFolder: root ?? folder,
    fileName: name,
    fileExtName: posix.extname(name).slice(1),
    unixTime: String(now.getTime()),
    isoTime: now.toISOString(),
  };
  let path = rule.trim() || "${fileName}";
  if (path.startsWith("/")) path = `\${documentWorkspaceFolder}${path}`;
  if (path.endsWith("/")) path += "${fileName}";
  path = path.replace(/\\\$|\$\{(\w+)(?:\/((?:\\\/|[^}/])+)\/((?:\\\/|[^}/])*)\/)?\}/g, (all: string, key?: string, pattern?: string, replacement?: string) => {
    if (key === undefined) return "$";
    const value = values[key];
    if (value === undefined || pattern === undefined || replacement === undefined) return value ?? all;
    try {
      return value.replace(new RegExp(pattern.replaceAll("\\/", "/")), replacement.replaceAll("\\/", "/"));
    } catch {
      return value;
    }
  });
  // 時刻の「:」は、Windowsではファイル名に使えない。
  return posix.relative(folder, posix.resolve(folder, drive(path))).replaceAll(":", "-");
}

/** 名前の後ろに番号を付ける。 */
export function numbered(path: string, n: number): string {
  const ext = posix.extname(path);
  return n ? `${path.slice(0, path.length - ext.length)}-${n}${ext}` : path;
}

/** 入力された保存先を整える。拡張子がなければ、元の画像のものを付ける。 */
export function tidy(input: string, extension: string): string {
  const path = posix.normalize(input.trim().replaceAll("\\", "/"));
  const same = /^jpe?g$/i.test(extension) ? /\.jpe?g$/i : undefined;
  return (same ? same.test(path) : path.toLowerCase().endsWith(`.${extension.toLowerCase()}`)) ? path : `${path}.${extension}`;
}

/** 保存先として使えないときの、その理由。 */
export function problem(input: string): string | undefined {
  const path = input.trim().replaceAll("\\", "/");
  if (/^(\/|[a-z]:)/i.test(path)) return "文書のある場所から見たパスで書いてください（例: assets/図.png）";
  if (/[<>:"|?*\p{Cc}]/u.test(path)) return "使えない文字があります: < > : \" | ? *";
  // 拡張子だけを残して消したときも、名前がないとみなす。
  if (!path || /(^|\/)\.*$/.test(path) || /(^|\/)\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i.test(path)) return "名前を入れてください";
  return undefined;
}

/** 画像を表示するMarkdown。リンクの区切りになる文字だけを置き換え、日本語はそのまま残す。 */
export const imageLink = (path: string) => `![](${path.replace(/[%\s()#]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)})`;
