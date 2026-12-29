// 画像の保存先を聞いて、保存する。
import { posix } from "node:path";
import * as vscode from "vscode";
import { destination, imageLink, numbered, problem, stamp, tidy } from "./images";
import type { ToHost } from "./protocol";

/** VS Codeの設定 markdown.copyFiles.destination のうち、この文書に当てはまるもの。 */
function ruleFor(doc: vscode.TextDocument): string | undefined {
  const root = vscode.workspace.getWorkspaceFolder(doc.uri);
  const rules = vscode.workspace.getConfiguration("markdown", doc.uri).get<Record<string, string>>("copyFiles.destination", {});
  const matches = (glob: string) => {
    if (glob.startsWith("/")) return root !== undefined && vscode.languages.match({ pattern: new vscode.RelativePattern(root, glob.slice(1)) }, doc) > 0;
    return vscode.languages.match({ pattern: glob.startsWith("**") ? glob : `**/${glob}` }, doc) > 0;
  };
  return Object.entries(rules).find(([glob]) => matches(glob))?.[1];
}

/** 保存して、文書に入れるMarkdownを返す。取りやめたときは undefined。 */
export async function saveImage(doc: vscode.TextDocument, m: ToHost & { type: "image" }, closed: vscode.CancellationToken): Promise<string | undefined> {
  const at = (path: string) => vscode.Uri.joinPath(doc.uri, "..", path);
  const exists = (path: string) => vscode.workspace.fs.stat(at(path)).then(() => true, () => false);
  const now = new Date();
  const name = m.name ?? `${stamp(now)}.${m.extension}`;
  const rule = ruleFor(doc);
  const first = rule === undefined ? (m.folder ?? "assets/") + name : destination(rule, { document: doc.uri.path, root: vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.path }, name, now);
  let n = 0;
  while (await exists(numbered(first, n))) n++;
  const value = numbered(first, n);

  const input = await vscode.window.showInputBox({
    title: "画像の保存先",
    prompt: "文書のある場所から見たパス。フォルダも書き換えられます。",
    value,
    valueSelection: [value.lastIndexOf("/") + 1, value.length - posix.extname(value).length],
    // 本文を見に行っても、貼った画像が消えないようにする。
    ignoreFocusOut: true,
    validateInput: async (text) => problem(text) ?? ((await exists(tidy(text, m.extension))) ? "同じ名前のファイルがあります" : undefined),
  }, closed);
  if (input === undefined) return undefined;
  const path = tidy(input, m.extension);
  await vscode.workspace.fs.writeFile(at(path), Buffer.from(m.base64, "base64"));
  return imageLink(path);
}
