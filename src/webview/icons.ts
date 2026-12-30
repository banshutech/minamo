import bold from '@vscode/codicons/src/icons/bold.svg' with { type: 'text' };
import caseSensitive from '@vscode/codicons/src/icons/case-sensitive.svg' with { type: 'text' };
import checklist from '@vscode/codicons/src/icons/checklist.svg' with { type: 'text' };
import chevronDown from '@vscode/codicons/src/icons/chevron-down.svg' with { type: 'text' };
import chevronRight from '@vscode/codicons/src/icons/chevron-right.svg' with { type: 'text' };
import check from '@vscode/codicons/src/icons/check.svg' with { type: 'text' };
import close from '@vscode/codicons/src/icons/close.svg' with { type: 'text' };
import code from '@vscode/codicons/src/icons/code.svg' with { type: 'text' };
import copy from '@vscode/codicons/src/icons/copy.svg' with { type: 'text' };
import down from '@vscode/codicons/src/icons/arrow-down.svg' with { type: 'text' };
import fence from '@vscode/codicons/src/icons/json.svg' with { type: 'text' };
import info from '@vscode/codicons/src/icons/info.svg' with { type: 'text' };
import italic from '@vscode/codicons/src/icons/italic.svg' with { type: 'text' };
import lightbulb from '@vscode/codicons/src/icons/lightbulb.svg' with { type: 'text' };
import link from '@vscode/codicons/src/icons/link.svg' with { type: 'text' };
import ordered from '@vscode/codicons/src/icons/list-ordered.svg' with { type: 'text' };
import outline from '@vscode/codicons/src/icons/list-tree.svg' with { type: 'text' };
import quote from '@vscode/codicons/src/icons/quote.svg' with { type: 'text' };
import plus from '@vscode/codicons/src/icons/add.svg' with { type: 'text' };
import regex from '@vscode/codicons/src/icons/regex.svg' with { type: 'text' };
import report from '@vscode/codicons/src/icons/report.svg' with { type: 'text' };
import replace from '@vscode/codicons/src/icons/replace.svg' with { type: 'text' };
import replaceAll from '@vscode/codicons/src/icons/replace-all.svg' with { type: 'text' };
import minus from '@vscode/codicons/src/icons/remove.svg' with { type: 'text' };
import right from '@vscode/codicons/src/icons/arrow-right.svg' with { type: 'text' };
import caution from '@vscode/codicons/src/icons/stop-circle.svg' with { type: 'text' };
import strike from '@vscode/codicons/src/icons/strikethrough.svg' with { type: 'text' };
import table from '@vscode/codicons/src/icons/table.svg' with { type: 'text' };
import trash from '@vscode/codicons/src/icons/trash.svg' with { type: 'text' };
import bullet from '@vscode/codicons/src/icons/list-unordered.svg' with { type: 'text' };
import up from '@vscode/codicons/src/icons/arrow-up.svg' with { type: 'text' };
import warning from '@vscode/codicons/src/icons/warning.svg' with { type: 'text' };
import wholeWord from '@vscode/codicons/src/icons/whole-word.svg' with { type: 'text' };

const add = (turn: number) =>
  `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"><g transform="rotate(${turn} 8 8)"><path d="M8 1.5v6M5 4.5h6"/><rect x="1.5" y="10.5" width="13" height="4" rx="1" fill="currentColor" fill-opacity=".25"/></g></svg>`;

export const icons = {
  bold,
  italic,
  strike,
  code,
  fence,
  link,
  bullet,
  ordered,
  checklist,
  quote,
  table,
  outline,
  trash,
  chevronDown,
  chevronRight,
  caseSensitive,
  wholeWord,
  regex,
  up,
  down,
  right,
  plus,
  minus,
  close,
  replace,
  replaceAll,
  info,
  lightbulb,
  report,
  warning,
  caution,
  copy,
  check,
  addAbove: add(180),
  addRight: add(270),
  addBelow: add(0),
  addLeft: add(90),
};
