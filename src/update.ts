import * as vscode from 'vscode';
import { findInstalled, type Installed, isReplaced } from './installed';

const RELOAD = '再読み込み';

export function offerReload({ extension }: vscode.ExtensionContext): vscode.Disposable {
  const folder = vscode.Uri.joinPath(extension.extensionUri, '..');
  const list = vscode.Uri.joinPath(folder, 'extensions.json');
  const { version } = extension.packageJSON as { version: string };
  let running: Installed = { version, installedAt: undefined };
  let asking = false;

  const check = async () => {
    const bytes = await vscode.workspace.fs.readFile(list).then(
      (found) => found,
      () => undefined,
    );
    const now = bytes && findInstalled(new TextDecoder().decode(bytes), extension.id);
    if (!now || asking) return;
    if (!isReplaced(running, now)) {
      running = now;
      return;
    }
    asking = true;
    const answer = await vscode.window.showInformationMessage(
      `Minamo ${now.version} が入りました。再読み込みすると切り替わります。`,
      RELOAD,
    );
    asking = false;
    running = now;
    if (answer === RELOAD) await vscode.commands.executeCommand('workbench.action.reloadWindow');
  };

  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(folder, 'extensions.json'),
  );
  watcher.onDidChange(check);
  watcher.onDidCreate(check);
  void check();
  return watcher;
}
