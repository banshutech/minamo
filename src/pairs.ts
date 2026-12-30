import * as vscode from 'vscode';
import type { BetweenPanes, FromHost, HunkAction, ToHost } from './protocol';
import { lf } from './text';

export interface Pane {
  doc: vscode.TextDocument;
  panel: vscode.WebviewPanel;
  post: (m: FromHost) => void;
}

interface Pair {
  original: Pane;
  modified: Pane;
}

const INDEX_WAIT_MS = 5000;

export class Pairs implements vscode.Disposable {
  private readonly panes: Pane[] = [];
  private readonly loaded = new Set<Pane>();
  private readonly pairs = new Map<Pane, Promise<Pair>>();
  private readonly writing = new Set<Pair>();
  private readonly timers = new Map<Pane, ReturnType<typeof setTimeout>>();
  private readonly subscriptions = [
    vscode.window.tabGroups.onDidChangeTabs(() => this.match()),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.contentChanges.length === 0) return;
      for (const pane of this.pairs.keys()) if (pane.doc === e.document) this.changed(pane);
    }),
  ];

  add(pane: Pane): void {
    this.panes.push(pane);
    pane.panel.onDidChangeViewState(() => this.match());
  }

  ready(pane: Pane): void {
    this.loaded.add(pane);
    if (this.pairs.has(pane)) this.send(pane);
    else this.match();
  }

  remove(pane: Pane): void {
    clearTimeout(this.timers.get(pane));
    this.timers.delete(pane);
    this.loaded.delete(pane);
    this.panes.splice(this.panes.indexOf(pane), 1);
    const pair = this.pairs.get(pane);
    for (const [other, p] of this.pairs) if (p === pair) this.pairs.delete(other);
  }

  relay(pane: Pane, m: BetweenPanes): void {
    this.withPartner(pane, (partner) => partner.post(m));
  }

  async writeIndex(pane: Pane, { was, text }: ToHost & { type: 'index' }): Promise<void> {
    const pair = await this.pairs.get(pane);
    const index = pair && indexIn(pair);
    if (!index || this.writing.has(pair)) return;
    const { doc, file } = index;
    this.writing.add(pair);
    try {
      if (lf(doc.getText()) !== was) return;
      const contents = doc.eol === vscode.EndOfLine.CRLF ? text.replace(/\n/g, '\r\n') : text;
      await vscode.commands.executeCommand('git.diff.stageHunk', {
        modifiedUri: file,
        originalWithModifiedChanges: contents,
      });
      if (!(await becomes(doc, text))) throw new Error('ステージの内容を変えられませんでした。');
    } finally {
      this.writing.delete(pair);
      this.send(pane);
    }
  }

  dispose(): void {
    for (const s of this.subscriptions) s.dispose();
    for (const t of this.timers.values()) clearTimeout(t);
  }

  private match() {
    for (const { viewColumn, activeTab } of vscode.window.tabGroups.all) {
      if (!activeTab || activeTab.input instanceof vscode.TabInputCustom) continue;
      const alone = this.panes.filter(
        (p) => p.panel.visible && p.panel.viewColumn === viewColumn && !this.pairs.has(p),
      );
      if (alone.length !== 2 || !alone.every((p) => this.loaded.has(p))) continue;
      const [a, b] = alone;
      if (a.doc === b.doc) continue;
      const pair = inOrder(a, b, activeTab.label);
      for (const pane of alone) {
        this.pairs.set(pane, pair);
        this.send(pane);
      }
    }
  }

  private changed(pane: Pane) {
    clearTimeout(this.timers.get(pane));
    this.timers.set(
      pane,
      setTimeout(() => this.withPartner(pane, (partner) => this.send(partner)), 100),
    );
  }

  private send(pane: Pane) {
    this.withPartner(pane, (partner, side) => {
      const actions = side === 'modified' ? actionsFor({ original: partner, modified: pane }) : [];
      pane.post({ type: 'compare', side, other: lf(partner.doc.getText()), actions });
    });
  }

  private withPartner(pane: Pane, run: (partner: Pane, side: keyof Pair) => void) {
    const pair = this.pairs.get(pane);
    void pair?.then(({ original, modified }) => {
      if (this.pairs.get(pane) !== pair) return;
      if (pane === original) run(modified, 'original');
      else run(original, 'modified');
    });
  }
}

async function inOrder(a: Pane, b: Pane, label: string): Promise<Pair> {
  const older = await isOlder(a.doc.uri, b.doc.uri, label).catch((e: unknown) => {
    console.error(e);
    return true;
  });
  return older ? { original: a, modified: b } : { original: b, modified: a };
}

interface GitExtension {
  getAPI(version: 1): {
    getRepository(
      uri: vscode.Uri,
    ): { log(options: { range: string; maxEntries: number }): Promise<unknown[]> } | null;
  };
}

const nameOf = (uri: vscode.Uri) => uri.path.slice(uri.path.lastIndexOf('/') + 1);
const INDEX = '~';
const NEWEST = '';

const isEditable = (uri: vscode.Uri) =>
  vscode.workspace.fs.isWritableFileSystem(uri.scheme) === true;
const readGit = (uri: vscode.Uri) => JSON.parse(uri.query) as { path: string; ref: string };
const refOf = (uri: vscode.Uri) => (uri.scheme === 'git' ? readGit(uri).ref : undefined);

function indexIn({ original, modified }: Pair) {
  const [before, after] = [original.doc.uri, modified.doc.uri];
  if (refOf(before) === INDEX && after.scheme === 'file') {
    return { doc: original.doc, file: after, action: 'stage' as const };
  }
  if (refOf(before) === 'HEAD' && refOf(after) === NEWEST) {
    const file = vscode.Uri.file(readGit(after).path);
    return { doc: modified.doc, file, action: 'unstage' as const };
  }
  return undefined;
}

function actionsFor(pair: Pair): HunkAction[] {
  const index = indexIn(pair);
  return [
    ...(isEditable(pair.modified.doc.uri) ? (['revert'] as const) : []),
    ...(index ? [index.action] : []),
  ];
}

function becomes(doc: vscode.TextDocument, text: string): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (done: boolean) => {
      clearTimeout(timer);
      changes.dispose();
      resolve(done);
    };
    const check = () => {
      if (lf(doc.getText()) === text) finish(true);
    };
    const timer = setTimeout(() => finish(false), INDEX_WAIT_MS);
    const changes = vscode.workspace.onDidChangeTextDocument((e) => e.document === doc && check());
    check();
  });
}

async function isOlder(a: vscode.Uri, b: vscode.Uri, label: string): Promise<boolean> {
  if (isEditable(a) !== isEditable(b)) return isEditable(b);
  if (a.scheme !== 'git' || b.scheme !== 'git') return !label.startsWith(nameOf(b));
  const [x, y] = [readGit(a), readGit(b)];
  const age = (ref: string) => [NEWEST, INDEX].indexOf(ref) + 1 || Infinity;
  if (age(x.ref) !== age(y.ref)) return age(x.ref) > age(y.ref);
  const repository = vscode.extensions
    .getExtension<GitExtension>('vscode.git')
    ?.exports.getAPI(1)
    .getRepository(vscode.Uri.file(x.path));
  if (!repository) return true;
  const added = await repository.log({ range: `${x.ref}..${y.ref}`, maxEntries: 1 });
  return added.length > 0;
}
