// 数式(KaTeX)と図(mermaid)を描く。どちらも大きいので、使う文書を開いたときだけ読み込む。
import { escapeHtml } from "../markdown";
import { texOf } from "../math";

type Katex = typeof import("katex").default;
export type Kind = "math" | "inline" | "mermaid";

let katex: Katex | undefined;
let loadingKatex: Promise<Katex> | undefined;

function loadKatex(): Promise<Katex> {
  return (loadingKatex ??= new Promise<void>((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = new URL("./katex/katex.min.css", import.meta.url).href;
    css.onload = () => resolve();
    css.onerror = reject;
    document.head.append(css);
  }).then(async () => (katex = (await import("katex")).default)));
}

const tex = (k: Katex, source: string, displayMode: boolean) => k.renderToString(source, { displayMode, throwOnError: false, strict: "ignore", errorColor: "var(--vscode-errorForeground)" });

const isDark = () => !document.body.matches(".vscode-light, .vscode-high-contrast-light");

let diagrams = 0;
async function diagram(source: string): Promise<string> {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    theme: isDark() ? "dark" : "default",
    fontFamily: getComputedStyle(document.body).fontFamily,
  });
  // 大きさを測るため、見えない場所で一度描く。
  const stage = document.createElement("div");
  stage.className = "stage";
  document.body.append(stage);
  try {
    return (await mermaid.render(`diagram-${++diagrams}`, source, stage)).svg;
  } finally {
    stage.remove();
  }
}

/** 図は描くのに時間がかかるので、一度描いたものを覚えておく。 */
const drawn = new Map<string, string>();

/** すぐに描けるときのHTML。 */
function ready(kind: Kind, source: string): string | undefined {
  if (kind === "mermaid") return drawn.get(source);
  return katex && tex(katex, source, kind === "math");
}

async function prepare(kind: Kind, source: string) {
  if (kind === "mermaid") drawn.set(source, await diagram(source));
  else await loadKatex();
}

/** box の中に描く。準備を待つあいだは、元の文字を見せる。 */
export function draw(box: HTMLElement, kind: Kind, source: string, done: () => void = () => {}) {
  if (kind === "mermaid") box.dataset.mermaid = source;
  const html = ready(kind, source);
  if (html !== undefined) {
    box.innerHTML = html;
    return;
  }
  box.textContent = source;
  void prepare(kind, source)
    .then(() => (box.innerHTML = ready(kind, source)!))
    .catch((e: unknown) => {
      // 2行目からは、上に見せている元の文字の繰り返し。
      const why = (e instanceof Error ? e.message : String(e)).split("\n")[0];
      box.innerHTML = `<pre>${escapeHtml(source)}</pre><p class="error">描けません: ${escapeHtml(why)}</p>`;
    })
    .then(done);
}

/** テーマが変わったら、図の色を合わせ直す。数式の色は文字と同じなので、何もしなくてよい。 */
let dark = isDark();
new MutationObserver(() => {
  if (dark === isDark()) return;
  dark = isDark();
  drawn.clear();
  for (const box of document.querySelectorAll<HTMLElement>("[data-mermaid]")) draw(box, "mermaid", box.dataset.mermaid!);
}).observe(document.body, { attributeFilter: ["class"] });

/** 表のセルの中の数式。source は $ を含む。 */
export const formula = (source: string) => `<span class="formula">${escapeHtml(source)}</span>`;

export function drawFormulas(cell: HTMLElement) {
  for (const el of cell.querySelectorAll<HTMLElement>(".formula")) {
    const source = el.textContent!;
    el.dataset.source = source;
    draw(el, source.startsWith("$$") ? "math" : "inline", texOf(source));
  }
}

/** コピーするときに、描いた数式を元の文字に戻した写しを作る。 */
export function undrawn(cell: HTMLElement): HTMLElement {
  if (!cell.querySelector(".formula")) return cell;
  const copy = cell.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll<HTMLElement>(".formula")) el.replaceWith(el.dataset.source!);
  // 画面にない要素の innerText は、改行を無視して文字をつなげてしまう。
  for (const br of copy.querySelectorAll("br")) br.after(" ");
  return copy;
}
