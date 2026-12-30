import * as vscode from 'vscode';
import type { Selected } from './protocol';

interface Chat {
  command: string;
  runs: string;
  extension?: string;
}

const CHATS: Chat[] = [
  {
    command: 'minamo.addToClaude',
    runs: 'claude-vscode.insertAtMention',
    extension: 'anthropic.claude-code',
  },
  { command: 'minamo.addToCodex', runs: 'chatgpt.addToThread', extension: 'openai.chatgpt' },
  { command: 'minamo.addToChat', runs: 'workbench.action.chat.attachSelection' },
];

const EDITOR_WAIT_MS = 2000;

interface Place {
  doc: vscode.TextDocument;
  column: vscode.ViewColumn | undefined;
  selected: Selected;
}

let clicked: Place | undefined;

export const rememberSelected = (place: Place): void => void (clicked = place);

export function chats(): vscode.Disposable {
  const showInstalled = () => {
    for (const { command, extension } of CHATS) {
      if (!extension) continue;
      const installed = vscode.extensions.getExtension(extension) !== undefined;
      void vscode.commands.executeCommand('setContext', `${command}.installed`, installed);
    }
  };
  showInstalled();
  return vscode.Disposable.from(
    vscode.extensions.onDidChange(showInstalled),
    ...CHATS.map(({ command, runs }) =>
      vscode.commands.registerCommand(command, () => clicked && runOnTextSelection(clicked, runs)),
    ),
  );
}

async function runOnTextSelection({ doc, column, selected: { from, to } }: Place, command: string) {
  const selection = new vscode.Range(from.line, from.character, to.line, to.character);
  const before = new Set(textTabs(doc));
  const editor = await vscode.window.showTextDocument(doc, {
    viewColumn: column,
    preview: false,
    selection,
  });
  try {
    await becomesActive(editor);
    await vscode.commands.executeCommand(command);
  } finally {
    const opened = textTabs(doc).filter((tab) => !before.has(tab));
    if (opened.length) await vscode.window.tabGroups.close(opened, true);
  }
}

const textTabs = (doc: vscode.TextDocument) =>
  vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(
      ({ input }) =>
        input instanceof vscode.TabInputText && input.uri.toString() === doc.uri.toString(),
    );

function becomesActive(editor: vscode.TextEditor): Promise<void> {
  if (vscode.window.activeTextEditor === editor) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      watching.dispose();
      resolve();
    };
    const timer = setTimeout(finish, EDITOR_WAIT_MS);
    const watching = vscode.window.onDidChangeActiveTextEditor((e) => e === editor && finish());
  });
}
