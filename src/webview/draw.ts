import type katexModule from 'katex';
import { escapeHtml } from '../markdown';
import { texOf } from '../math';

type Katex = typeof katexModule;
export type Kind = 'math' | 'inline' | 'mermaid';

let katex: Katex | undefined;
let loadingKatex: Promise<Katex> | undefined;

function loadKatex(): Promise<Katex> {
  return (loadingKatex ??= new Promise<void>((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('./katex/katex.min.css', import.meta.url).href;
    css.onload = () => resolve();
    css.onerror = reject;
    document.head.append(css);
  }).then(async () => (katex = (await import('katex')).default)));
}

const tex = (k: Katex, source: string, displayMode: boolean) =>
  k.renderToString(source, {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
    errorColor: 'var(--vscode-errorForeground)',
  });

const isDark = () => !document.body.matches('.vscode-light, .vscode-high-contrast-light');

let diagrams = 0;
async function diagram(source: string): Promise<string> {
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: isDark() ? 'dark' : 'default',
    fontFamily: getComputedStyle(document.body).fontFamily,
  });
  const stage = document.createElement('div');
  stage.className = 'stage';
  document.body.append(stage);
  try {
    return (await mermaid.render(`diagram-${++diagrams}`, source, stage)).svg;
  } finally {
    stage.remove();
  }
}

const drawn = new Map<string, string>();

function ready(kind: Kind, source: string): string | undefined {
  if (kind === 'mermaid') return drawn.get(source);
  return katex && tex(katex, source, kind === 'math');
}

async function prepare(kind: Kind, source: string) {
  if (kind === 'mermaid') drawn.set(source, await diagram(source));
  else await loadKatex();
}

export function draw(
  box: HTMLElement,
  kind: Kind,
  source: string,
  done: () => void = () => {},
): void {
  if (kind === 'mermaid') box.dataset.mermaid = source;
  const html = ready(kind, source);
  if (html !== undefined) {
    box.innerHTML = html;
    return;
  }
  box.textContent = source;
  void prepare(kind, source)
    .then(() => (box.innerHTML = ready(kind, source)!))
    .catch((e: unknown) => {
      const why = (e instanceof Error ? e.message : String(e)).split('\n')[0];
      box.innerHTML = `<pre>${escapeHtml(source)}</pre><p class="error">描けません: ${escapeHtml(why)}</p>`;
    })
    .then(done);
}

let dark = isDark();
new MutationObserver(() => {
  if (dark === isDark()) return;
  dark = isDark();
  drawn.clear();
  for (const box of document.querySelectorAll<HTMLElement>('[data-mermaid]')) {
    draw(box, 'mermaid', box.dataset.mermaid!);
  }
}).observe(document.body, { attributeFilter: ['class'] });

export const formula = (source: string): string =>
  `<span class="formula">${escapeHtml(source)}</span>`;

export function drawFormulas(cell: HTMLElement): void {
  for (const el of cell.querySelectorAll<HTMLElement>('.formula')) {
    const source = el.textContent!;
    el.dataset.source = source;
    draw(el, source.startsWith('$$') ? 'math' : 'inline', texOf(source));
  }
}

export function undrawn(cell: HTMLElement): HTMLElement {
  if (!cell.querySelector('.formula')) return cell;
  const copy = cell.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll<HTMLElement>('.formula')) {
    el.replaceWith(el.dataset.source!);
  }
  keepLinesApartInInnerText(copy);
  return copy;
}

function keepLinesApartInInnerText(detached: HTMLElement) {
  for (const br of detached.querySelectorAll('br')) br.after(' ');
}
