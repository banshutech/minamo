import { posix } from "node:path";
import * as vscode from "vscode";
import type { FromHost, ToHost } from "./protocol";
import { minimalReplace } from "./table";
import { applyWire } from "./webview/sync";

const EDITOR = "mdEditor.editor";
const RENDERED_DIFF = "vscode.markdown.preview.editor";

/** エディタとソースを切り替えたときに、読んでいた場所を引き継ぐ。 */
const topLines = new Map<string, number>();

export function activate(context: vscode.ExtensionContext) {
  const reopen = (id: string) => vscode.commands.executeCommand("reopenActiveEditorWith", id);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(EDITOR, new Provider(context.extensionUri, context.globalState), { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand("mdEditor.showSource", async () => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      const line = input instanceof vscode.TabInputCustom ? topLines.get(input.uri.toString()) : undefined;
      await reopen("default");
      const editor = vscode.window.activeTextEditor;
      if (editor && line !== undefined) {
        const at = new vscode.Position(Math.min(line, editor.document.lineCount - 1), 0);
        editor.selection = new vscode.Selection(at, at);
        editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.AtTop);
      }
    }),
    vscode.commands.registerCommand("mdEditor.showEditor", async () => {
      const editor = vscode.window.activeTextEditor;
      const line = editor?.visibleRanges[0]?.start.line;
      if (editor && line !== undefined) {
        const key = editor.document.uri.toString();
        const last = topLines.get(key);
        // ソース側は少し上から表示される。動かしていなければ、往復しても元の場所に戻す。
        if (last === undefined || last < line || last > line + 10) topLines.set(key, line);
      }
      await reopen(EDITOR);
    }),
    vscode.commands.registerCommand("mdEditor.showRenderedDiff", () => reopen(RENDERED_DIFF)),
  );
}

const lf = (s: string) => s.replace(/\r\n/g, "\n");

class Provider implements vscode.CustomTextEditorProvider {
  constructor(private readonly root: vscode.Uri, private readonly settings: vscode.Memento) {}

  resolveCustomTextEditor(doc: vscode.TextDocument, panel: vscode.WebviewPanel) {
    const dist = vscode.Uri.joinPath(this.root, "dist");
    const folder = vscode.Uri.joinPath(doc.uri, "..");
    const key = doc.uri.toString();
    const web = panel.webview;
    web.options = { enableScripts: true, localResourceRoots: [dist, folder, ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)] };
    web.html = page(web, dist, folder);

    let known = lf(doc.getText());
    let generation = 0;
    let applying = false;
    let queue: Promise<unknown> = Promise.resolve();
    const post = (m: FromHost) => void web.postMessage(m);
    const pullExternal = () => {
      const text = lf(doc.getText());
      if (text === known) return;
      known = text;
      post({ type: "external", text, generation: ++generation });
    };

    const handle = async (m: ToHost) => {
      switch (m.type) {
        case "ready":
          known = lf(doc.getText());
          return post({ type: "open", text: known, generation, line: topLines.get(key), outline: this.settings.get("outline", true) });
        case "outline":
          await this.settings.update("outline", m.open);
          return;
        case "files":
          return post({ type: "files", files: await listFiles(doc.uri) });
        case "line":
          topLines.set(key, m.line);
          return;
        case "save":
          await doc.save();
          return;
        case "link":
          return openLink(doc.uri, m.href);
        case "image": {
          const target = vscode.Uri.joinPath(folder, m.folder, m.name);
          await vscode.workspace.fs.writeFile(target, Buffer.from(m.base64, "base64"));
          return post({ type: "image", markdown: `![](${m.folder}${m.name})` });
        }
        case "edit": {
          pullExternal();
          // 外部の変更より前の内容への編集は捨てる。画面側が、取り込んだあとに送り直す。
          if (m.generation !== generation) return;
          const next = applyWire(known, m.changes);
          const change = minimalReplace(known, next);
          if (change) {
            const edit = new vscode.WorkspaceEdit();
            edit.replace(doc.uri, new vscode.Range(position(known, change.start), position(known, change.end)), change.text);
            applying = true;
            try {
              if (!(await vscode.workspace.applyEdit(edit))) {
                void vscode.window.showErrorMessage("このファイルには書き込めません。");
                known = next;
                return pullExternalAfterAck();
              }
            } finally {
              applying = false;
            }
            known = next;
          }
          return pullExternalAfterAck();
        }
      }
    };
    const pullExternalAfterAck = () => {
      post({ type: "ack", generation });
      pullExternal();
    };

    const subscriptions = [
      web.onDidReceiveMessage((m: ToHost) => {
        queue = queue.then(() => handle(m)).catch((e: unknown) => {
          console.error(e);
          void vscode.window.showErrorMessage(`Markdownエディタ: ${e instanceof Error ? e.message : String(e)}`);
        });
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === doc && !applying) pullExternal();
      }),
    ];
    panel.onDidDispose(() => {
      for (const s of subscriptions) s.dispose();
    });
  }
}

function position(text: string, offset: number): vscode.Position {
  let line = 0;
  let start = 0;
  for (let i = text.indexOf("\n"); i >= 0 && i < offset; i = text.indexOf("\n", i + 1)) {
    line++;
    start = i + 1;
  }
  return new vscode.Position(line, offset - start);
}

/** 文書から見た相対パス。近いファイルから順に並べる。 */
async function listFiles(from: vscode.Uri): Promise<string[]> {
  const root = vscode.workspace.getWorkspaceFolder(from);
  if (!root) return [];
  const found = await vscode.workspace.findFiles(new vscode.RelativePattern(root, "**/*"), "**/{node_modules,target,dist,.git}/**", 5000);
  // 同じ場所でも、ドライブ文字の大文字と小文字が違うことがある。
  const pathOf = (u: vscode.Uri) => u.path.replace(/^\/[A-Z]:/, (d) => d.toLowerCase());
  const self = pathOf(from);
  return found
    .map(pathOf)
    .filter((p) => p !== self)
    .map((p) => posix.relative(posix.dirname(self), p))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
}

async function openLink(from: vscode.Uri, href: string) {
  if (/^(https?|mailto):/i.test(href)) {
    await vscode.env.openExternal(vscode.Uri.parse(href));
    return;
  }
  const path = decodeURIComponent(href.split("#")[0]);
  const folder = vscode.workspace.getWorkspaceFolder(from)?.uri;
  const target = path.startsWith("/") && folder ? vscode.Uri.joinPath(folder, path) : vscode.Uri.joinPath(from, "..", path);
  try {
    const { type } = await vscode.workspace.fs.stat(target);
    await vscode.commands.executeCommand(type & vscode.FileType.Directory ? "revealInExplorer" : "vscode.open", target);
  } catch {
    void vscode.window.showWarningMessage(`リンク先が見つかりません: ${path}`);
  }
}

function page(web: vscode.Webview, dist: vscode.Uri, folder: vscode.Uri): string {
  const src = (f: string) => web.asWebviewUri(vscode.Uri.joinPath(dist, f)).toString();
  const csp = `default-src 'none'; script-src ${web.cspSource}; style-src ${web.cspSource} 'unsafe-inline'; img-src ${web.cspSource} https: data:; font-src ${web.cspSource}; form-action 'none'; base-uri ${web.cspSource}`;
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<base href="${web.asWebviewUri(folder)}/">
<link rel="stylesheet" href="${src("web/style.css")}">
</head><body><script type="module" src="${src("web/main.js")}"></script></body></html>`;
}
