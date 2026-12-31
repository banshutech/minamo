import { posix } from 'node:path';
import * as vscode from 'vscode';
import { findAnchor } from './anchor';
import { linksIn, scan } from './document';
import { lf } from './text';
import { decode } from './url';

export const IGNORED = '**/{node_modules,target,dist,.git}/**';

interface Target {
  uri: vscode.Uri;
  fragment: string;
}

export function resolve(from: vscode.Uri, href: string): Target | undefined {
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return undefined;
  const [path, fragment = ''] = href.split('#').map(decode);
  const root = vscode.workspace.getWorkspaceFolder(from)?.uri;
  if (!path) return { uri: from, fragment };
  const uri =
    path.startsWith('/') && root
      ? vscode.Uri.joinPath(root, path)
      : vscode.Uri.joinPath(from, '..', path);
  return { uri: from.scheme === 'git' ? inSameCommit(from, uri) : uri, fragment };
}

function inSameCommit(from: vscode.Uri, { path }: vscode.Uri): vscode.Uri {
  const file = vscode.Uri.file(path).fsPath;
  return from.with({ path, query: JSON.stringify({ ...JSON.parse(from.query), path: file }) });
}

export async function readPicture(from: vscode.Uri, href: string): Promise<string | undefined> {
  const uri = from.scheme === 'git' && resolve(from, href)?.uri;
  if (!uri) return undefined;
  const bytes = await vscode.workspace.fs.readFile(uri).then(
    (b) => b,
    () => undefined,
  );
  if (!bytes?.length) return undefined;
  const extension = posix.extname(uri.path).slice(1).toLowerCase();
  const type = { svg: 'svg+xml', jpg: 'jpeg' }[extension] ?? extension;
  return `data:image/${type};base64,${Buffer.from(bytes).toString('base64')}`;
}

export const isSameFile = (a: vscode.Uri, b: vscode.Uri): boolean => {
  const [x, y] = [a.toString(), b.toString()];
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

export const isMarkdown = (uri: vscode.Uri): boolean => /\.(md|markdown)$/i.test(uri.path);

const exists = (uri: vscode.Uri) =>
  vscode.workspace.fs.stat(uri).then(
    (s) => s,
    () => undefined,
  );

export async function readText(uri: vscode.Uri): Promise<string> {
  const opened = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  return lf(opened?.getText() ?? new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
}

export async function missingLinks(from: vscode.Uri, text: string): Promise<string[]> {
  const texts = new Map([[from.toString(), Promise.resolve(text)]]);
  const read = (uri: vscode.Uri) => {
    const key = uri.toString();
    const known = texts.get(key) ?? readText(uri);
    texts.set(key, known);
    return known;
  };
  const isMissing = async (href: string) => {
    const target = resolve(from, href);
    if (!target) return false;
    if (!(await exists(target.uri))) return true;
    if (!target.fragment || !isMarkdown(target.uri)) return false;
    const content = await read(target.uri);
    return findAnchor(content, scan(content).headings, target.fragment) === undefined;
  };
  const links = [...linksIn(text)];
  const missing = await Promise.all(links.map(isMissing));
  return links.filter((_, i) => missing[i]);
}

function columnBeside(uri: vscode.Uri, column: vscode.ViewColumn): vscode.ViewColumn {
  const { all } = vscode.window.tabGroups;
  const others = all.filter((g) => g.viewColumn !== column);
  const shows = (t: vscode.Tab) =>
    (t.input instanceof vscode.TabInputCustom || t.input instanceof vscode.TabInputText) &&
    t.input.uri.toString() === uri.toString();
  const opened = others.find((g) => g.tabs.some(shows));
  if (opened) return opened.viewColumn;
  return others.length && column === all.length ? column - 1 : column + 1;
}

export async function openLink(
  from: vscode.Uri,
  column: vscode.ViewColumn,
  href: string,
  jump: (target: vscode.Uri, anchor: string) => void,
): Promise<void> {
  const target = resolve(from, href);
  if (!target) {
    await vscode.env.openExternal(vscode.Uri.parse(href));
    return;
  }
  const { uri, fragment } = target;
  const stat = await exists(uri);
  if (!stat) void vscode.window.showWarningMessage(`リンク先が見つかりません: ${href}`);
  else if (stat.type & vscode.FileType.Directory) {
    await vscode.commands.executeCommand('revealInExplorer', uri);
  } else if (fragment && isMarkdown(uri)) {
    jump(uri, fragment);
    await vscode.commands.executeCommand('vscode.open', uri, { viewColumn: column });
  } else if (/\.(drawio|dio)(\.(svg|png))?$/i.test(uri.path)) {
    await vscode.commands.executeCommand('vscode.open', uri, {
      viewColumn: columnBeside(uri, column),
    });
  } else {
    await vscode.commands.executeCommand('vscode.open', fragment ? uri.with({ fragment }) : uri, {
      viewColumn: column,
    });
  }
}

export async function listFiles(from: vscode.Uri): Promise<string[]> {
  const root = vscode.workspace.getWorkspaceFolder(from);
  if (!root) return [];
  const found = await vscode.workspace.findFiles(
    new vscode.RelativePattern(root, '**/*'),
    IGNORED,
    5000,
  );
  const lowerDrive = (u: vscode.Uri) => u.path.replace(/^\/[A-Z]:/, (d) => d.toLowerCase());
  const self = lowerDrive(from);
  return found
    .map(lowerDrive)
    .filter((p) => p !== self)
    .map((p) => posix.relative(posix.dirname(self), p))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
}
