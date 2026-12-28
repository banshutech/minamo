import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from "@codemirror/commands";
import { commonmarkLanguage, markdown, markdownKeymap } from "@codemirror/lang-markdown";
import { indentUnit } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Annotation, EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import { findAnchor } from "../anchor";
import { extensions } from "../markdown";
import type { FromHost } from "../protocol";
import { notice, notify } from "./dialogs";
import { files, post, receiveFiles } from "./host";
import { addImage } from "./images";
import { linkCompletion } from "./links";
import { live } from "./live";
import { outline } from "./outline";
import { Sync } from "./sync";
import { structure, tables } from "./tables";
import { phrases, theme } from "./theme";
import { addLink, toggleMark, toolbar } from "./toolbar";

const nav = document.createElement("nav");
nav.setAttribute("aria-label", "見出し");
const root = document.createElement("div");
root.id = "root";
const main = document.createElement("div");
main.id = "main";
main.append(nav, root);

let view: EditorView | undefined;
let sync: Sync | undefined;

const { bar, showOutline } = toolbar(() => view, () => {
  setOutline(!!nav.hidden);
  post({ type: "outline", open: !nav.hidden });
});
function setOutline(open: boolean) {
  nav.hidden = !open;
  showOutline(open);
}
document.body.append(bar, notice, main);

/** 外部から届いた変更。送り返さない。 */
const Remote = Annotation.define<boolean>();

const does = (run: (view: EditorView) => void) => (v: EditorView) => {
  run(v);
  return true;
};

const editing: Extension = [
  history(),
  drawSelection(),
  EditorView.lineWrapping,
  indentUnit.of("  "),
  markdown({ base: commonmarkLanguage, extensions, codeLanguages: languages }),
  search({ top: true }),
  phrases,
  theme,
  tables,
  live,
  linkCompletion((state) => state.field(structure).headings, files),
  outline(nav),
  keymap.of([
    { key: "Mod-b", run: does((v) => toggleMark(v, "strong")) },
    { key: "Mod-e", run: does((v) => toggleMark(v, "code")) },
    { key: "Mod-k", run: does(addLink) },
    ...markdownKeymap, ...searchKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab,
  ]),
  EditorView.domEventHandlers({
    paste: (e, v) => addImage(v, e.clipboardData),
    drop(e, v) {
      const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
      if (!addImage(v, e.dataTransfer)) return false;
      if (pos !== null) v.dispatch({ selection: { anchor: pos } });
      return true;
    },
  }),
  EditorView.updateListener.of((u) => {
    if (u.docChanged && !u.transactions.some((t) => t.annotation(Remote))) sync?.local(u.changes);
  }),
];

function open(m: FromHost & { type: "open" }) {
  setOutline(m.outline);
  const state = EditorState.create({ doc: m.text, extensions: editing });
  sync = new Sync(state.doc, m.generation, (e) => post({ type: "edit", ...e }));
  view?.destroy();
  view = new EditorView({ parent: root, state });
  view.scrollDOM.addEventListener("scroll", reportLine, { passive: true });
  view.focus();
  if (m.line) settleAt(view, state.doc.line(Math.min(m.line + 1, state.doc.lines)).from);
}

const toTop = (pos: number) => EditorView.scrollIntoView(pos, { y: "start" });

/** 開いた直後は行の高さが見積もりで、あとから変わる。落ち着くか、操作が始まるまで位置を合わせ直す。 */
function settleAt(v: EditorView, pos: number) {
  const end = performance.now() + 1500;
  let stopped = false;
  const stop = () => (stopped = true);
  for (const type of ["wheel", "pointerdown", "keydown"]) window.addEventListener(type, stop, { once: true, capture: true });
  let height = -1;
  const step = () => {
    if (stopped || v !== view || performance.now() > end) return;
    if (v.contentHeight !== height) {
      height = v.contentHeight;
      v.dispatch({ effects: toTop(pos) });
    }
    requestAnimationFrame(step);
  };
  step();
}

let lineTimer: ReturnType<typeof setTimeout> | undefined;
function reportLine() {
  clearTimeout(lineTimer);
  lineTimer = setTimeout(() => {
    if (!view) return;
    const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
    post({ type: "line", line: view.state.doc.lineAt(block.from).number - 1 });
  }, 100);
}

function jump(id: string) {
  if (!view) return;
  const pos = findAnchor(view.state.doc.toString(), view.state.field(structure).headings, id);
  if (pos === undefined) notify(`「${id}」が見つかりません。`);
  else view.dispatch({ selection: { anchor: pos }, effects: toTop(pos) });
}

window.addEventListener("message", ({ data: m }: MessageEvent<FromHost>) => {
  switch (m.type) {
    case "open":
      return open(m);
    case "ack":
      return sync?.acknowledged(m.generation);
    case "external":
      return view?.dispatch({ changes: sync?.external(m.text, m.generation), annotations: Remote.of(true) });
    case "image":
      return view?.dispatch(view.state.replaceSelection(m.markdown), { userEvent: "input.paste" });
    case "files":
      return receiveFiles(m.files);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.defaultPrevented && view) {
    // 表のセルや検索欄にいるときも、文書全体への操作として扱う。
    const inCell = e.target instanceof Element && !!e.target.closest(".table-box");
    let done = true;
    if (key === "s" && !e.shiftKey) sync?.whenSettled(() => post({ type: "save" }));
    else if (inCell && key === "z") (e.shiftKey ? redo : undo)(view);
    else if (inCell && key === "y") redo(view);
    else if (inCell && key === "f") openSearchPanel(view);
    else done = false;
    if (done) e.preventDefault();
  }
  // ここで処理したキーを、VS Code側のショートカットとしても実行させない。
  if (e.defaultPrevented) e.stopPropagation();
});

// リンクはCtrl+クリックで開く。ただのクリックは、編集のためのもの。
window.addEventListener("click", (e) => {
  const link = e.target instanceof Element ? e.target.closest<HTMLElement>("a[href], [data-href]") : null;
  if (!link) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const href = link.dataset.href ?? link.getAttribute("href");
  if (!(e.ctrlKey || e.metaKey) || !href) return;
  if (href.startsWith("#")) jump(decodeURIComponent(href.slice(1)));
  else post({ type: "link", href });
}, true);

post({ type: "ready" });
