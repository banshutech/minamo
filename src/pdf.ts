import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as vscode from 'vscode';
import { escapeHtml } from './markdown';

const RENDER_BUDGET_MS = 20_000;
const BROWSER_TIMEOUT_MS = 90_000;
const REASON_LENGTH = 400;

const BROWSERS: Partial<Record<NodeJS.Platform, string[]>> = {
  win32: ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].flatMap(
    (path) =>
      [
        process.env['ProgramFiles(x86)'],
        process.env.ProgramFiles,
        process.env.LOCALAPPDATA,
      ].flatMap((root) => (root ? [join(root, path)] : [])),
  ),
  darwin: [
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  linux: [
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ],
};

const browsers = () => (BROWSERS[process.platform] ?? []).filter((path) => existsSync(path));

function activeMarkdown(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText
    ? input.uri
    : undefined;
}

function page(doc: vscode.TextDocument, body: string, extension: vscode.Uri): string {
  const file = (...path: string[]) => vscode.Uri.joinPath(extension, ...path).toString(true);
  const base =
    doc.uri.scheme === 'file'
      ? `<base href="${pathToFileURL(dirname(doc.uri.fsPath)).href}/">`
      : '';
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
${base}
<title>${escapeHtml(basename(doc.uri.path))}</title>
<link rel="stylesheet" href="${file('dist', 'web', 'katex', 'katex.min.css')}">
<link rel="stylesheet" href="${file('dist', 'print', 'print.css')}">
</head>
<body>
${body}
<script src="${file('dist', 'print', 'print.js')}"></script>
</body>
</html>
`;
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let said = '';
    child.stderr.on('data', (chunk: Buffer) => {
      said = (said + chunk.toString()).slice(-REASON_LENGTH);
    });
    const timer = setTimeout(() => child.kill(), BROWSER_TIMEOUT_MS);
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      resolve(`${said.trim()}（終了: ${signal ?? code}）`);
    });
  });
}

async function print(doc: vscode.TextDocument, out: vscode.Uri, extension: vscode.Uri) {
  const found = browsers();
  if (!found.length) throw new Error('Microsoft EdgeかGoogle Chromeが要ります。');
  const body = await vscode.commands.executeCommand<string>('markdown.api.render', doc);
  const work = await mkdtemp(join(tmpdir(), 'minamo-pdf-'));
  try {
    const html = join(work, 'page.html');
    await writeFile(html, page(doc, body, extension));
    const reasons: string[] = [];
    for (const [i, command] of found.entries()) {
      await rm(out.fsPath, { force: true });
      const said = await run(command, [
        '--headless',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${join(work, `profile-${i}`)}`,
        '--no-pdf-header-footer',
        `--virtual-time-budget=${RENDER_BUDGET_MS}`,
        `--print-to-pdf=${out.fsPath}`,
        pathToFileURL(html).href,
      ]);
      const made = await stat(out.fsPath).catch(() => undefined);
      if (made?.size) return;
      reasons.push(`${basename(command)}: ${said}`);
    }
    throw new Error(reasons.join('\n'));
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

export function exportPdf(extension: vscode.Uri): vscode.Disposable {
  return vscode.commands.registerCommand('minamo.exportPdf', async (clicked?: vscode.Uri) => {
    const uri = clicked instanceof vscode.Uri ? clicked : activeMarkdown();
    if (!uri) return;
    const doc = await vscode.workspace.openTextDocument(uri);
    const out = await vscode.window.showSaveDialog({
      defaultUri: uri.with({ path: uri.path.replace(/(\.(md|markdown))?$/i, '.pdf') }),
      filters: { PDF: ['pdf'] },
    });
    if (!out) return;
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'PDFを作っています' },
        () => print(doc, out, extension),
      );
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      void vscode.window.showErrorMessage(`PDFを作れませんでした。${why}`);
      return;
    }
    const open = await vscode.window.showInformationMessage(
      `${basename(out.fsPath)} を保存しました。`,
      '開く',
    );
    if (open) await vscode.env.openExternal(out);
  });
}
