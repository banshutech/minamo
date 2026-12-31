import * as vscode from 'vscode';

export function position(text: string, offset: number): vscode.Position {
  const before = text.slice(0, offset);
  return new vscode.Position(
    before.split('\n').length - 1,
    offset - (before.lastIndexOf('\n') + 1),
  );
}
