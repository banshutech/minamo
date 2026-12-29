import { posix } from 'node:path';

export interface Place {
  document: string;
  root?: string;
}

export function folderIn(text: string): string | undefined {
  const folder = /!\[[^\]]*\]\(<?(?!https?:|data:|\/)([^)\s<>]*\/)[^)/]*\)/.exec(text)?.[1];
  if (folder === undefined) return undefined;
  try {
    return decodeURIComponent(folder);
  } catch {
    return folder;
  }
}

export function stamp(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

const lowerDrive = (path: string) => path.replace(/^\/[A-Z]:/, (d) => d.toLowerCase());

export function destination(rule: string, place: Place, name: string, now: Date): string {
  const document = lowerDrive(place.document);
  const folder = posix.dirname(document);
  const root = place.root === undefined ? undefined : lowerDrive(place.root);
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
  let path = rule.trim() || '${fileName}';
  if (path.startsWith('/')) path = `\${documentWorkspaceFolder}${path}`;
  if (path.endsWith('/')) path += '${fileName}';
  path = path.replace(
    /\\\$|\$\{(\w+)(?:\/((?:\\\/|[^}/])+)\/((?:\\\/|[^}/])*)\/)?\}/g,
    (all: string, key?: string, pattern?: string, replacement?: string) => {
      if (key === undefined) return '$';
      const value = values[key];
      if (value === undefined || pattern === undefined || replacement === undefined) {
        return value ?? all;
      }
      try {
        return value.replace(
          new RegExp(pattern.replaceAll('\\/', '/')),
          replacement.replaceAll('\\/', '/'),
        );
      } catch {
        return value;
      }
    },
  );
  return posix.relative(folder, posix.resolve(folder, lowerDrive(path))).replaceAll(':', '-');
}

export function numbered(path: string, n: number): string {
  const ext = posix.extname(path);
  return n ? `${path.slice(0, path.length - ext.length)}-${n}${ext}` : path;
}

export function tidy(input: string, extension: string): string {
  const path = posix.normalize(input.trim().replaceAll('\\', '/'));
  const same = /^jpe?g$/i.test(extension) ? /\.jpe?g$/i : undefined;
  return (same ? same.test(path) : path.toLowerCase().endsWith(`.${extension.toLowerCase()}`))
    ? path
    : `${path}.${extension}`;
}

export function problem(input: string): string | undefined {
  const path = input.trim().replaceAll('\\', '/');
  if (/^(\/|[a-z]:)/i.test(path)) {
    return '文書のある場所から見たパスで書いてください（例: assets/図.png）';
  }
  if (/[<>:"|?*\p{Cc}]/u.test(path)) return '使えない文字があります: < > : " | ? *';
  if (
    !path ||
    /(^|\/)\.*$/.test(path) ||
    /(^|\/)\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i.test(path)
  ) {
    return '名前を入れてください';
  }
  return undefined;
}

export const imageLink = (path: string): string =>
  `![](${path.replace(/[%\s()#]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)})`;
