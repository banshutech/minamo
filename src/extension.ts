import * as vscode from 'vscode';
import { chats, rememberSelected } from './chats';
import { type Colors, pickColors, readRules } from './colors';
import { listFiles, missingLinks, openLink, readPicture } from './links';
import { Pairs, type Pane } from './pairs';
import { exportPdf } from './pdf';
import { position } from './position';
import type { FromHost, ToHost } from './protocol';
import { offerRelink } from './renames';
import { saveImage } from './saveimage';
import { minimalReplace } from './table';
import { lf } from './text';
import { offerReload } from './update';
import { applyWire } from './webview/sync';

const EDITOR = 'minamo.editor';
const SOURCE_SCROLL_MARGIN = 10;

const topLines = new Map<string, number>();
const editors = new Map<string, (m: FromHost) => void>();
const pairs = new Pairs();
let pendingJump: { key: string; id: string } | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const reopen = (id: string) => vscode.commands.executeCommand('reopenActiveEditorWith', id);
  const images = vscode.workspace.createFileSystemWatcher(
    '**/*.{png,jpg,jpeg,gif,svg,webp,avif}',
    false,
    false,
    true,
  );
  let reloading: ReturnType<typeof setTimeout> | undefined;
  const reloadImages = () => {
    clearTimeout(reloading);
    reloading = setTimeout(() => {
      for (const post of editors.values()) post({ type: 'imagesChanged' });
    }, 100);
  };
  context.subscriptions.push(
    pairs,
    chats(),
    exportPdf(context.extensionUri),
    offerReload(context),
    images,
    images.onDidChange(reloadImages),
    images.onDidCreate(reloadImages),
    vscode.window.registerCustomEditorProvider(
      EDITOR,
      new Provider(context.extensionUri, context.globalState),
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
    vscode.commands.registerCommand('minamo.showSource', async () => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      const line =
        input instanceof vscode.TabInputCustom ? topLines.get(input.uri.toString()) : undefined;
      await reopen('default');
      const editor = vscode.window.activeTextEditor;
      if (editor && line !== undefined) {
        const at = new vscode.Position(Math.min(line, editor.document.lineCount - 1), 0);
        editor.selection = new vscode.Selection(at, at);
        editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.AtTop);
      }
    }),
    vscode.commands.registerCommand('minamo.showEditor', async () => {
      const editor = vscode.window.activeTextEditor;
      const line = editor?.visibleRanges[0]?.start.line;
      if (editor && line !== undefined) {
        const key = editor.document.uri.toString();
        const last = topLines.get(key);
        if (last === undefined || last < line || last > line + SOURCE_SCROLL_MARGIN) {
          topLines.set(key, line);
        }
      }
      await reopen(EDITOR);
    }),
    vscode.commands.registerCommand('minamo.showRenderedDiff', () => reopen(EDITOR)),
  );
}

async function themeColors(id: string): Promise<Colors> {
  interface Theme {
    id?: string;
    label: string;
    path: string;
  }
  for (const { extensionUri, packageJSON } of vscode.extensions.all) {
    const { contributes } = packageJSON as { contributes?: { themes?: Theme[] } };
    const theme = contributes?.themes?.find((t) => (t.id ?? t.label) === id);
    if (!theme) continue;
    try {
      const read = async (path: string) =>
        new TextDecoder().decode(
          await vscode.workspace.fs.readFile(vscode.Uri.joinPath(extensionUri, path)),
        );
      return pickColors(await readRules(theme.path.replace(/^\.\//, ''), read));
    } catch (e) {
      console.error(e);
    }
  }
  return {};
}

class Provider implements vscode.CustomTextEditorProvider {
  constructor(
    private readonly root: vscode.Uri,
    private readonly settings: vscode.Memento,
  ) {}

  resolveCustomTextEditor(doc: vscode.TextDocument, panel: vscode.WebviewPanel) {
    const dist = vscode.Uri.joinPath(this.root, 'dist');
    const folder = vscode.Uri.joinPath(doc.uri, '..');
    const key = doc.uri.toString();
    const web = panel.webview;
    web.options = {
      enableScripts: true,
      localResourceRoots: [
        dist,
        folder,
        ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri),
      ],
    };
    web.html = page(web, dist, doc.uri);

    const post = (m: FromHost) => void web.postMessage(m);
    const document = new SharedDocument(doc, post);
    const pane: Pane = { doc, panel, post };
    pairs.add(pane);
    let checking: ReturnType<typeof setTimeout> | undefined;
    const showMissing = async () =>
      post({ type: 'missingLinks', links: await missingLinks(doc.uri, lf(doc.getText())) });
    const checkLinks = (delay: number) => {
      clearTimeout(checking);
      checking = setTimeout(
        () => void showMissing().catch((e: unknown) => console.error(e)),
        delay,
      );
    };

    const closed = new vscode.CancellationTokenSource();
    const report = (e: unknown) => {
      console.error(e);
      void vscode.window.showErrorMessage(`Minamo: ${e instanceof Error ? e.message : String(e)}`);
    };
    const handle = async (m: ToHost) => {
      switch (m.type) {
        case 'ready': {
          const anchor = pendingJump?.key === key ? pendingJump.id : undefined;
          pendingJump = undefined;
          post({
            type: 'open',
            ...document.reset(),
            line: topLines.get(key),
            anchor,
            outline: this.settings.get('outline', true),
            colors: await themeColors(m.theme),
          });
          pairs.ready(pane);
          return checkLinks(0);
        }
        case 'theme':
          return post({ type: 'colors', colors: await themeColors(m.theme) });
        case 'edit':
          return document.edit(m);
        case 'save':
          return document.save();
        case 'menu':
          return rememberSelected({ doc, column: panel.viewColumn, selected: m });
        case 'index':
          void pairs.writeIndex(pane, m).catch(report);
          return;
        case 'line':
          topLines.set(key, m.line);
          return;
        case 'scroll':
        case 'heights':
          return pairs.relay(pane, m);
        case 'outline':
          return this.settings.update('outline', m.open);
        case 'files':
          return post({ type: 'files', files: await listFiles(doc.uri) });
        case 'renamed':
          void offerRelink(doc, m.title, m.renames).catch(report);
          return;
        case 'picture':
          void readPicture(doc.uri, m.href).then(
            (data) => data && post({ type: 'picture', href: m.href, data }),
            report,
          );
          return;
        case 'link':
          return openLink(
            doc.uri,
            panel.viewColumn ?? vscode.ViewColumn.One,
            m.href,
            (target, id) => {
              const opened = editors.get(target.toString());
              if (opened) opened({ type: 'jump', id });
              else pendingJump = { key: target.toString(), id };
            },
          );
        case 'copy':
          return vscode.env.clipboard.writeText(m.text);
        case 'image':
          void saveImage(doc, m, closed.token).then(
            (markdown) => markdown !== undefined && post({ type: 'image', markdown }),
            report,
          );
          return;
        default:
          return m satisfies never;
      }
    };

    editors.set(key, post);
    let queue: Promise<unknown> = Promise.resolve();
    const subscriptions = [
      web.onDidReceiveMessage((m: ToHost) => {
        queue = queue.then(() => handle(m)).catch(report);
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document !== doc || e.contentChanges.length === 0) return;
        document.changed();
        checkLinks(800);
      }),
      panel.onDidChangeViewState(() => {
        if (panel.active) checkLinks(0);
        else post({ type: 'left' });
      }),
    ];
    panel.onDidDispose(() => {
      clearTimeout(checking);
      closed.cancel();
      closed.dispose();
      pairs.remove(pane);
      if (editors.get(key) === post) editors.delete(key);
      for (const s of subscriptions) s.dispose();
    });
  }
}

class SharedDocument {
  private known = '';
  private generation = 0;
  private applying = false;
  private saving = false;

  constructor(
    private readonly doc: vscode.TextDocument,
    private readonly post: (m: FromHost) => void,
  ) {}

  reset() {
    this.known = lf(this.doc.getText());
    return { text: this.known, generation: this.generation };
  }

  changed() {
    if (this.applying) return;
    const text = lf(this.doc.getText());
    if (text === this.known) return;
    this.known = text;
    const foreign = !this.saving && this.doc.uri.scheme !== 'git';
    this.post({ type: 'external', text, generation: ++this.generation, foreign });
  }

  async save() {
    this.saving = true;
    try {
      await this.doc.save();
    } finally {
      this.saving = false;
    }
  }

  async edit(m: ToHost & { type: 'edit' }) {
    this.changed();
    if (m.generation !== this.generation) return;
    const next = applyWire(this.known, m.changes);
    const change = minimalReplace(this.known, next);
    if (change) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        this.doc.uri,
        new vscode.Range(position(this.known, change.start), position(this.known, change.end)),
        change.text,
      );
      this.applying = true;
      try {
        if (!(await vscode.workspace.applyEdit(edit))) {
          void vscode.window.showErrorMessage('このファイルには書き込めません。');
        }
      } finally {
        this.applying = false;
      }
      this.known = next;
    }
    this.post({ type: 'ack', generation: this.generation });
    this.changed();
  }
}

function page(web: vscode.Webview, dist: vscode.Uri, file: vscode.Uri): string {
  const folder = vscode.Uri.joinPath(file, '..');
  const src = (f: string) => web.asWebviewUri(vscode.Uri.joinPath(dist, f)).toString();
  const csp = `default-src 'none'; script-src ${web.cspSource}; style-src ${web.cspSource} 'unsafe-inline'; img-src ${web.cspSource} https: data:; font-src ${web.cspSource}; form-action 'none'; base-uri ${web.cspSource}`;
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<base href="${web.asWebviewUri(folder).toString()}/">
<link rel="stylesheet" href="${src('web/style.css')}">
</head><body data-vscode-context='{"minamoFile":${file.scheme === 'file'}}'><script type="module" src="${src('web/main.js')}"></script></body></html>`;
}
