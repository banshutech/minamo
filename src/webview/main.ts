import { startCompletion } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Annotation, EditorSelection, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { insertTable } from "../document";
import type { FromHost, ToHost } from "../protocol";
import { minimalReplace } from "../table";
import { linkCompletion, slug, targets } from "./links";
import { live } from "./live";
import { outline } from "./outline";
import { Sync } from "./sync";
import { active, focusTableAt, onActiveChange, setDialogs, tables } from "./tables";

declare function acquireVsCodeApi(): { postMessage(m: ToHost): void };
const host = acquireVsCodeApi();
const Remote = Annotation.define<boolean>();

const color = (name: string, fallback = "inherit") => `var(--vscode-${name}, ${fallback})`;
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: color("terminal-ansiMagenta") },
  { tag: [t.string, t.special(t.string), t.regexp], color: color("terminal-ansiYellow") },
  { tag: [t.number, t.bool, t.null, t.atom], color: color("terminal-ansiBrightRed") },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: color("terminal-ansiBlue") },
  { tag: [t.typeName, t.className, t.namespace, t.tagName], color: color("terminal-ansiCyan") },
  { tag: [t.propertyName, t.attributeName], color: color("terminal-ansiBrightBlue") },
  { tag: [t.lineComment, t.blockComment, t.docComment], color: color("descriptionForeground"), fontStyle: "italic" },
]);

const bar = document.createElement("div");
bar.id = "bar";
const notice = document.createElement("div");
notice.id = "notice";
notice.setAttribute("role", "status");
const root = document.createElement("div");
root.id = "root";
const nav = document.createElement("nav");
nav.setAttribute("aria-label", "見出し");
const main = document.createElement("div");
main.id = "main";
main.append(nav, root);
document.body.append(bar, notice, main);

let view: EditorView | undefined;
let sync: Sync | undefined;
let settle: (() => void) | undefined;

// --- お知らせと入力 ---

let noticeTimer: ReturnType<typeof setTimeout> | undefined;
function notify(message: string) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  noticeTimer = setTimeout(() => (notice.textContent = ""), 5000);
}
function ask(label: string, value: string, done: (v: string | undefined) => void) {
  clearTimeout(noticeTimer);
  const input = document.createElement("input");
  input.value = value;
  input.setAttribute("aria-label", label);
  const choices = document.createElement("datalist");
  choices.id = "targets";
  input.setAttribute("list", choices.id);
  if (view) void targets(view.state, files).then((all) => choices.append(...all.map((o) => new Option(o.detail, o.label))));
  notice.replaceChildren(`${label} `, input, choices);
  let finished = false;
  const finish = (v: string | undefined) => {
    if (finished) return;
    finished = true;
    notice.replaceChildren();
    done(v);
  };
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") finish(input.value.trim());
    if (e.key === "Escape") finish(undefined);
  });
  input.addEventListener("blur", () => finish(input.value.trim()));
  input.focus();
  input.select();
}
setDialogs(notify, ask);

// --- リンク先の候補 ---

let fileList: Promise<string[]> | undefined;
let gotFiles: (files: string[]) => void = () => {};
function files(): Promise<string[]> {
  fileList ??= new Promise((resolve) => {
    gotFiles = resolve;
    host.postMessage({ type: "files" });
    // 増えたファイルも候補に出すため、しばらくしたら取り直す。
    setTimeout(() => (fileList = undefined), 30_000);
  });
  return fileList;
}

// --- 本文の操作 ---

function wrapText(before: string, after: string) {
  if (!view) return;
  view.dispatch(view.state.changeByRange((r) => {
    const s = view!.state.sliceDoc(r.from, r.to);
    const outer = view!.state.sliceDoc(r.from - before.length, r.from) === before && view!.state.sliceDoc(r.to, r.to + after.length) === after;
    if (outer) {
      return { changes: [{ from: r.from - before.length, to: r.from }, { from: r.to, to: r.to + after.length }], range: EditorSelection.range(r.from - before.length, r.to - before.length) };
    }
    return { changes: { from: r.from, to: r.to, insert: before + s + after }, range: EditorSelection.range(r.from + before.length, r.to + before.length) };
  }), { userEvent: "input" });
  view.focus();
}

const style = (tag: "strong" | "code" | "a") => () => {
  if (active) active.wrap(tag);
  else if (tag === "a") {
    wrapText("[", "]()");
    if (view) {
      const { head } = view.state.selection.main;
      const at = view.state.sliceDoc(head, head + 3) === "]()" ? head + 2 : head;
      if (!view.state.selection.main.empty) view.dispatch({ selection: { anchor: at } });
      if (at !== head) startCompletion(view);
    }
  }
  else wrapText(tag === "code" ? "`" : "**", tag === "code" ? "`" : "**");
  return true;
};

function addTable(kind: "html" | "pipe") {
  if (!view) return;
  const { state } = view;
  const after = active?.target() ? view.posAtDOM(active.dom) : state.selection.main.head;
  const table = state.doc.lineAt(after);
  const text = state.doc.toString();
  const end = active ? text.indexOf("\n\n", after) : -1;
  const line = active && end >= 0 ? state.doc.lineAt(end).number : table.number;
  const made = insertTable(text, table.text.trim() === "" && !active ? line - 1 : line);
  let next = made.text;
  if (kind === "pipe") {
    const close = next.indexOf("</table>", made.start) + 8;
    next = `${next.slice(0, made.start)}|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |${next.slice(close)}`;
  }
  const edit = minimalReplace(text, next);
  if (!edit) return;
  view.dispatch({ changes: { from: edit.start, to: edit.end, insert: edit.text }, selection: { anchor: made.start }, userEvent: "input.table" });
  focusTableAt(view, made.start, 0, 0);
}

/** 表の中で元に戻すときは、表の位置へ勝手にスクロールしない。 */
const travel = (command: typeof undo) => () => {
  if (!view) return false;
  command(view);
  return true;
};

// --- ツールバー ---

function button(label: string, run: () => unknown, hint = ""): HTMLButtonElement {
  const b = document.createElement("button");
  b.textContent = label;
  b.title = hint;
  // 押したときに、選択とカーソルを失わないようにする。
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", () => void run());
  return b;
}
function group(...buttons: HTMLElement[]) {
  const div = document.createElement("div");
  div.className = "group";
  div.append(...buttons);
  return div;
}

const strip = () => active?.target();
const onTable = (run: (a: NonNullable<ReturnType<typeof strip>>) => void) => () => {
  const a = strip();
  if (a) run(a);
};
const mergeButton = button("結合", onTable((a) => active!.run({ kind: "merge", rect: a }, { r: a.r1, c: a.c1 })), "ドラッグかShift+クリックで選んだセルを結合。Markdownの表はHTML表に変わります");
const splitButton = button("結合解除", onTable((a) => active!.run({ kind: "split", r: a.r1, c: a.c1 }, { r: a.r1, c: a.c1 })));
const headerButton = button("見出し", onTable((a) => active!.run({ kind: "toggleHeader", rect: a }, { r: a.r1, c: a.c1 })), "見出しと普通のセルを切り替え");
const label = (text: string) => Object.assign(document.createElement("span"), { textContent: text });
const tableTools = [
  group(
    label("行"),
    button("↑追加", () => active?.addRow(false), "行を上に追加 (Ctrl+Shift+Enter)"),
    button("↓追加", () => active?.addRow(true), "行を下に追加 (Ctrl+Enter)"),
    button("削除", onTable((a) => active!.run({ kind: "deleteRows", r1: a.r1, r2: a.r2 }, { r: Math.max(0, a.r1 - 1), c: a.c1 })), "選んでいる行を削除"),
  ),
  group(
    label("列"),
    button("←追加", () => active?.addCol(false), "列を左に追加"),
    button("→追加", () => active?.addCol(true), "列を右に追加"),
    button("削除", onTable((a) => active!.run({ kind: "deleteCols", c1: a.c1, c2: a.c2 }, { r: a.r1, c: Math.max(0, a.c1 - 1) })), "選んでいる列を削除"),
  ),
  group(label("セル"), mergeButton, splitButton, headerButton),
];
const outlineButton = button("見出し一覧", () => {
  nav.hidden = !nav.hidden;
  outlineButton.setAttribute("aria-pressed", String(!nav.hidden));
  host.postMessage({ type: "outline", open: !nav.hidden });
});
bar.append(
  group(outlineButton),
  group(button("太字", style("strong"), "Ctrl+B"), button("コード", style("code"), "Ctrl+E"), button("リンク", style("a"), "Ctrl+K")),
  group(button("＋Markdown表", () => addTable("pipe")), button("＋HTML表", () => addTable("html"), "セルを結合できる表")),
  group(button("検索", () => view && openSearchPanel(view), "Ctrl+F")),
  ...tableTools,
);
function refreshBar() {
  const a = strip();
  // 隠すと、表に入るたびに画面がずれる。押せなくするだけにする。
  for (const g of tableTools) {
    g.classList.toggle("off", !a);
    for (const b of g.querySelectorAll("button")) b.disabled = !a;
  }
  if (!a || !active) return;
  const cells = active.cellsIn(a);
  mergeButton.disabled = cells.length < 2;
  splitButton.disabled = cells.length !== 1 || (cells[0].rowSpan === 1 && cells[0].colSpan === 1);
}
onActiveChange(refreshBar);
refreshBar();

// --- 画像の貼り付け ---

function addImage(e: Event, data: DataTransfer | null): boolean {
  const file = [...(data?.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (!file || !view) return false;
  e.preventDefault();
  const reader = new FileReader();
  reader.onload = () => {
    const now = new Date();
    const two = (n: number) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
    // 文書の中の画像と同じフォルダに置く。
    const used = /!\[[^\]]*\]\((?!https?:|data:|\/)([^)\s]*\/)[^)/]*\)/.exec(view!.state.doc.toString())?.[1];
    host.postMessage({ type: "image", name: `${stamp}.${file.type.slice(6).replace("jpeg", "jpg").replace("svg+xml", "svg")}`, base64: String(reader.result).split(",")[1], folder: used ?? "assets/" });
  };
  reader.readAsDataURL(file);
  return true;
}

// --- 起動 ---

const save = () => sync?.whenSettled(() => host.postMessage({ type: "save" }));

function open(text: string, generation: number, line?: number) {
  const doc = EditorState.create({ doc: text }).doc;
  sync = new Sync(doc, generation, (e) => host.postMessage({ type: "edit", ...e }));
  view?.destroy();
  view = new EditorView({
    parent: root,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        EditorView.darkTheme.of(!document.body.matches(".vscode-light, .vscode-high-contrast-light")),
        drawSelection(),
        EditorView.lineWrapping,
        indentUnit.of("  "),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        syntaxHighlighting(highlight),
        search({ top: true }),
        EditorState.phrases.of({
          Find: "検索", Replace: "置換", next: "次へ", previous: "前へ", all: "すべて選択", "match case": "大文字小文字を区別", regexp: "正規表現",
          "by word": "単語単位", replace: "置換", "replace all": "すべて置換", close: "閉じる", "current match": "現在の一致", "replaced $ matches": "$件を置換しました",
        }),
        tables,
        live,
        keymap.of([
          { key: "Mod-b", run: style("strong") },
          { key: "Mod-e", run: style("code") },
          { key: "Mod-k", run: style("a") },
          ...markdownKeymap, ...searchKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab,
        ]),
        linkCompletion(files),
        outline(nav),
        EditorView.domEventHandlers({
          paste: (e) => addImage(e, e.clipboardData),
          drop: (e, v) => {
            const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
            if (!addImage(e, e.dataTransfer)) return false;
            if (pos !== null) v.dispatch({ selection: { anchor: pos } });
            return true;
          },
        }),
        EditorView.updateListener.of((u) => {
          if (u.geometryChanged) settle?.();
          if (u.docChanged && !u.transactions.some((x) => x.annotation(Remote))) sync!.local(u.changes);
        }),
      ],
    }),
  });
  view.scrollDOM.addEventListener("scroll", reportLine, { passive: true });
  if (line) {
    const { from } = view.state.doc.line(Math.min(line + 1, view.state.doc.lines));
    const go = () => view!.dispatch({ effects: EditorView.scrollIntoView(from, { y: "start" }) });
    go();
    // 開いた直後は行の高さが見積もりで、あとから変わる。落ち着くか、操作が始まるまで合わせ直す。
    settle = () => requestAnimationFrame(() => settle && go());
    const stop = () => (settle = undefined);
    for (const type of ["wheel", "pointerdown", "keydown"]) window.addEventListener(type, stop, { once: true, capture: true });
    setTimeout(stop, 1500);
  }
  view.focus();
}

let lineTimer: ReturnType<typeof setTimeout> | undefined;
function reportLine() {
  clearTimeout(lineTimer);
  lineTimer = setTimeout(() => {
    if (!view) return;
    const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
    host.postMessage({ type: "line", line: view.state.doc.lineAt(block.from).number - 1 });
  }, 100);
}

window.addEventListener("message", (e: MessageEvent<FromHost>) => {
  const m = e.data;
  if (m?.type === "open") {
    nav.hidden = !m.outline;
    outlineButton.setAttribute("aria-pressed", String(m.outline));
    open(m.text, m.generation, m.line);
  }
  if (m?.type === "files") gotFiles(m.files);
  if (!view || !sync) return;
  if (m?.type === "ack") sync.acknowledged(m.generation);
  if (m?.type === "external") view.dispatch({ changes: sync.external(m.text, m.generation), annotations: [Remote.of(true)] });
  if (m?.type === "image") view.dispatch(view.state.replaceSelection(m.markdown), { userEvent: "input.paste" });
});

document.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  const inCell = e.target instanceof Element && e.target.closest(".table-box");
  if (mod && !e.altKey && key === "s" && !e.shiftKey) {
    e.preventDefault();
    save();
  } else if (mod && inCell && (key === "z" || key === "y")) {
    e.preventDefault();
    travel(key === "y" || e.shiftKey ? redo : undo)();
  } else if (mod && inCell && key === "f" && view) {
    e.preventDefault();
    openSearchPanel(view);
  }
  // ここで処理したキーを、VS Code側のショートカットとしても実行させない。
  if (e.defaultPrevented) e.stopPropagation();
});

window.addEventListener("click", (e) => {
  const el = e.target instanceof Element ? e.target.closest<HTMLElement>("a[href], [data-href]") : null;
  if (!el) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const href = el.dataset.href ?? el.getAttribute("href") ?? "";
  if (!(e.ctrlKey || e.metaKey) || !href) return;
  if (href.startsWith("#") && view) jump(decodeURIComponent(href.slice(1)));
  else host.postMessage({ type: "link", href });
}, true);

/** 見出し、または id / name の付いた場所へ移る。 */
function jump(id: string) {
  const { doc } = view!.state;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line.text);
    if ((heading && slug(heading[1]) === id.toLowerCase()) || line.text.includes(`id="${id}"`) || line.text.includes(`name="${id}"`)) {
      view!.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: "start" }) });
      return;
    }
  }
  notify(`「${id}」の見出しが見つかりません。`);
}

host.postMessage({ type: "ready" });
