import * as vscode from 'vscode';
import type { Rename } from './anchor';
import { IGNORED, isSameFile, resolve } from './links';
import { position } from './position';
import { mergeRenames, relink } from './relink';
import { lf } from './text';

const waiting = new Map<string, Rename[]>();

const editsIn = (uri: vscode.Uri, text: string, target: vscode.Uri, renames: Rename[]) =>
  relink(text, renames, (href) => {
    const to = resolve(uri, href);
    return !!to && isSameFile(to.uri, target);
  });

async function countInOthers(target: vscode.Uri, renames: Rename[]) {
  const uris = await vscode.workspace.findFiles('**/*.{md,markdown}', IGNORED);
  const opened = new Map(vscode.workspace.textDocuments.map((d) => [d.uri.toString(), d]));
  const counts = await Promise.all(
    uris
      .filter((uri) => !isSameFile(uri, target))
      .map(async (uri) => {
        const text =
          opened.get(uri.toString())?.getText() ??
          (await vscode.workspace.fs.readFile(uri).then(
            (b) => new TextDecoder().decode(b),
            () => '',
          ));
        const mayLink = /\.(md|markdown)#/i.test(text);
        return { uri, count: mayLink ? editsIn(uri, lf(text), target, renames).length : 0 };
      }),
  );
  return counts.filter(({ count }) => count > 0);
}

async function rewrite(uris: vscode.Uri[], target: vscode.Uri, renames: Rename[]) {
  const docs = await Promise.all(uris.map((uri) => vscode.workspace.openTextDocument(uri)));
  const toSave = docs.filter((d) => !d.isDirty && !isSameFile(d.uri, target));
  const edit = new vscode.WorkspaceEdit();
  for (const d of docs) {
    const { uri } = d;
    const text = lf(d.getText());
    for (const e of editsIn(uri, text, target, renames)) {
      edit.replace(uri, new vscode.Range(position(text, e.start), position(text, e.end)), e.text);
    }
  }
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('リンクを直せませんでした。');
  const saved = await Promise.all(toSave.map((d) => d.save()));
  if (saved.includes(false)) {
    throw new Error('リンクを直しましたが、保存できないファイルがあります。');
  }
}

export async function offerRelink(
  doc: vscode.TextDocument,
  title: string,
  latest: Rename[],
): Promise<void> {
  const key = doc.uri.toString();
  const renames = mergeRenames(waiting.get(key) ?? [], latest);
  waiting.set(key, renames);
  const here = editsIn(doc.uri, lf(doc.getText()), doc.uri, renames).length;
  const others = await countInOthers(doc.uri, renames);
  if (waiting.get(key) !== renames) return;
  if (!here && !others.length) {
    waiting.delete(key);
    return;
  }
  const places = [
    ...(here ? [`このファイルに${here}か所`] : []),
    ...(others.length
      ? [`ほかの${others.length}ファイルに${others.reduce((n, o) => n + o.count, 0)}か所`]
      : []),
  ];
  const all = here && others.length ? 'すべて直す' : '直す';
  const onlyHere = 'このファイルだけ';
  const answer = await vscode.window.showInformationMessage(
    `見出しを「${title}」に変えました。この見出しへのリンクが、${places.join('、')}あります。直しますか？`,
    all,
    ...(here && others.length ? [onlyHere] : []),
    '直さない',
  );
  const now = waiting.get(key);
  if (answer !== all && answer !== onlyHere) {
    if (now === renames) waiting.delete(key);
    return;
  }
  if (!now) return;
  waiting.delete(key);
  const found = answer === all ? await countInOthers(doc.uri, now) : [];
  await rewrite([doc.uri, ...found.map(({ uri }) => uri)], doc.uri, now);
}
