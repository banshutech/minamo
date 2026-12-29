import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import type { Colors } from '../colors';

const color = (name: keyof Colors, other: string) => `var(--md-${name}, var(--vscode-${other}))`;

const colors = document.createElement('style');
document.head.append(colors);
export function setColors(all: Colors): void {
  colors.textContent = `:root { ${Object.entries(all)
    .map(([name, value]) => `--md-${name}: ${value};`)
    .join(' ')} }`;
}

export const themeId = (): string => document.body.dataset.vscodeThemeId ?? '';
export const onThemeChange = (run: () => void): void =>
  new MutationObserver(run).observe(document.body, { attributeFilter: ['data-vscode-theme-id'] });

export const theme: Extension = [
  EditorView.darkTheme.of(!document.body.matches('.vscode-light, .vscode-high-contrast-light')),
  syntaxHighlighting(
    HighlightStyle.define([
      {
        tag: [t.keyword, t.operatorKeyword, t.modifier],
        color: color('keyword', 'terminal-ansiMagenta'),
      },
      {
        tag: [t.string, t.special(t.string), t.regexp],
        color: color('string', 'terminal-ansiYellow'),
      },
      { tag: [t.number, t.bool, t.null, t.atom], color: color('number', 'terminal-ansiBrightRed') },
      {
        tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName],
        color: color('function', 'terminal-ansiBlue'),
      },
      {
        tag: [t.typeName, t.className, t.namespace, t.tagName],
        color: color('type', 'terminal-ansiCyan'),
      },
      {
        tag: [t.propertyName, t.attributeName],
        color: color('property', 'terminal-ansiBrightBlue'),
      },
      { tag: t.comment, color: color('comment', 'descriptionForeground') },
    ]),
  ),
];
