// VS Codeのテーマに合わせた色と、検索欄の日本語。
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

const color = (name: string) => `var(--vscode-${name})`;

export const theme: Extension = [
  EditorView.darkTheme.of(!document.body.matches(".vscode-light, .vscode-high-contrast-light")),
  syntaxHighlighting(HighlightStyle.define([
    { tag: [t.keyword, t.operatorKeyword, t.modifier], color: color("terminal-ansiMagenta") },
    { tag: [t.string, t.special(t.string), t.regexp], color: color("terminal-ansiYellow") },
    { tag: [t.number, t.bool, t.null, t.atom], color: color("terminal-ansiBrightRed") },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: color("terminal-ansiBlue") },
    { tag: [t.typeName, t.className, t.namespace, t.tagName], color: color("terminal-ansiCyan") },
    { tag: [t.propertyName, t.attributeName], color: color("terminal-ansiBrightBlue") },
    { tag: [t.lineComment, t.blockComment, t.docComment], color: color("descriptionForeground"), fontStyle: "italic" },
  ])),
];

export const phrases = EditorState.phrases.of({
  Find: "検索", Replace: "置換", next: "次へ", previous: "前へ", all: "すべて選択", "match case": "大文字小文字を区別", regexp: "正規表現",
  "by word": "単語単位", replace: "置換", "replace all": "すべて置換", close: "閉じる", "current match": "現在の一致", "replaced $ matches": "$件を置換しました",
});
