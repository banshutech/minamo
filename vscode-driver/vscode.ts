import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EXE =
  process.env.VSCODE_PATH ??
  join(process.env.LOCALAPPDATA ?? '', 'Programs/Microsoft VS Code Insiders/Code - Insiders.exe');
const PROJECT = join(import.meta.dir, '..');
export const CTRL = 2;
export const SHIFT = 8;
export const ALT = 1;
const KEYS: Record<string, number> = {
  Enter: 13,
  Tab: 9,
  Escape: 27,
  End: 35,
  Home: 36,
  ArrowUp: 38,
  ArrowDown: 40,
  Backspace: 8,
  Delete: 46,
  F5: 116,
};

export function git(dir: string, ...args: string[]): string {
  const { success, stdout, stderr } = Bun.spawnSync(
    ['git', '-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', ...args],
    { cwd: dir },
  );
  if (!success) throw new Error(stderr.toString());
  return stdout.toString();
}

export const sleep = (ms: number): Promise<unknown> => new Promise((r) => setTimeout(r, ms));

export async function until<T>(
  what: string,
  get: () => Promise<T | undefined | false | null>,
  ms = 10_000,
): Promise<T> {
  const end = performance.now() + ms;
  for (;;) {
    const v = await get().catch(() => undefined);
    if (v) return v;
    if (performance.now() > end) throw new Error(`時間内に起きなかった: ${what}`);
    await sleep(50);
  }
}

interface Frame {
  data: string;
  sessionId: number;
  metadata: { timestamp: number };
}

interface Reply {
  id: number;
  method?: string;
  params?: unknown;
  result?: {
    data?: string;
    result?: { value?: unknown };
    exceptionDetails?: { exception?: { description?: string } };
  };
}

interface Page {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

export interface Point {
  x: number;
  y: number;
}

class Target {
  private id = 0;
  private readonly waiting = new Map<number, (m: Reply) => void>();
  onEvent: (method: string, params: unknown) => void = () => {};
  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as Reply;
      if (m.method) this.onEvent(m.method, m.params);
      this.waiting.get(m.id)?.(m);
      this.waiting.delete(m.id);
    };
  }
  static async connect(url: string) {
    const ws = new WebSocket(url);
    await new Promise((ok, ng) => {
      ws.onopen = ok;
      ws.onerror = ng;
    });
    return new Target(ws);
  }
  send(method: string, params: object = {}) {
    return new Promise<Reply>((r) => {
      this.waiting.set(++this.id, r);
      this.ws.send(JSON.stringify({ id: this.id, method, params }));
    });
  }
  async eval<T>(expression: string): Promise<T> {
    const { result } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result?.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'evalに失敗');
    }
    return result?.result?.value as T;
  }
  close() {
    this.ws.close();
  }
}

const PRELUDE = `
const d = document.querySelector("iframe").contentDocument, w = d.defaultView;
const has = (s) => [...d.querySelectorAll(s)];
const cell = (t) => has("td, th").find((e) => e.textContent.trim() === t);
const line = (t) => has(".cm-line").find((e) => e.textContent.includes(t));
const button = (t) => has("#bar button, #table-bar button, .find button").find((e) => e.getAttribute("aria-label") === t);
const heading = (t) => has("nav button").find((e) => e.textContent.includes(t));
`;

export class Editor {
  constructor(
    private readonly code: VSCode,
    private readonly target: Target,
    private readonly id: string,
  ) {}
  eval<T>(body: string): Promise<T> {
    return this.target.eval<T>(`(async () => { ${PRELUDE} ${body} })()`);
  }
  until(what: string, expression: string): Promise<unknown> {
    return until(what, () => this.eval(`return ${expression}`));
  }
  async locate(expression: string): Promise<Point> {
    const box = await until(`要素がある: ${expression}`, () =>
      this.eval<Point | null>(
        `const e = ${expression}; if (!e) return null; e.scrollIntoView({ block: "nearest" }); await new Promise((r) => setTimeout(r, 50)); const b = e.getBoundingClientRect(); return { x: b.x + Math.min(b.width / 2, 200), y: b.y + b.height / 2 }`,
      ),
    );
    const frame = await this.code.eval<Point>(
      `(() => { const b = [...document.querySelectorAll("iframe")].find((f) => f.src.includes(${JSON.stringify(this.id)})).getBoundingClientRect(); return { x: b.x, y: b.y } })()`,
    );
    return { x: frame.x + box.x, y: frame.y + box.y };
  }
  async click(expression: string, modifiers = 0): Promise<void> {
    const { x, y } = await this.locate(expression);
    await this.code.click(x, y, modifiers);
  }
  async dragGrip(
    cell: string,
    kind: 'row' | 'column',
    target: string,
    after: boolean,
  ): Promise<void> {
    const over = await this.locate(cell);
    await this.code.mouse('mouseMoved', over.x, over.y);
    const grip = await this.locate(
      `has(".grip").filter((g) => !g.hidden)[${kind === 'row' ? 0 : 1}]`,
    );
    const to = await this.eval<{ w: number; h: number }>(
      `const b = (${target}).getBoundingClientRect(); return { w: b.width, h: b.height }`,
    );
    const at = await this.locate(target);
    await this.code.mouse('mouseMoved', grip.x, grip.y);
    await this.code.mouse('mousePressed', grip.x, grip.y);
    const shift = after ? 0.4 : -0.4;
    const end =
      kind === 'row'
        ? { x: grip.x, y: at.y + to.h * shift }
        : { x: at.x + to.w * shift, y: grip.y };
    for (let i = 1; i <= 4; i++) {
      await this.code.mouse(
        'mouseMoved',
        grip.x + ((end.x - grip.x) * i) / 4,
        grip.y + ((end.y - grip.y) * i) / 4,
        1,
      );
    }
    await sleep(60);
    await this.code.mouse('mouseReleased', end.x, end.y);
    await sleep(120);
  }
  paste(build: string): Promise<unknown> {
    return this.eval(
      `const t = new w.DataTransfer(); ${build}; d.activeElement.dispatchEvent(new w.ClipboardEvent("paste", { clipboardData: t, bubbles: true, cancelable: true }))`,
    );
  }
}

const keepFocused = (target: Target) =>
  target.send('Emulation.setFocusEmulationEnabled', { enabled: true });

const toastButton = (label: string) =>
  `[...document.querySelectorAll(".notifications-toasts .monaco-button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)})`;

export class VSCode {
  showPointer: (point: Point, pressed: boolean) => Promise<void> = async () => {};

  private constructor(
    readonly dir: string,
    private readonly port: number,
    private readonly page: Target,
  ) {}

  static async launch(
    port: number,
    files: Record<string, string>,
    args: (dir: string) => string[] = () => [],
  ): Promise<VSCode> {
    const dir = await mkdtemp(join(tmpdir(), 'minamo-e2e-'));
    await mkdir(join(dir, 'user/User'), { recursive: true });
    await Bun.write(
      join(dir, 'user/User/settings.json'),
      JSON.stringify({
        'workbench.startupEditor': 'none',
        'security.workspace.trust.enabled': false,
        'update.mode': 'none',
        'telemetry.telemetryLevel': 'off',
        'workbench.secondarySideBar.defaultVisibility': 'hidden',
        'chat.disableAIFeatures': true,
        'window.restoreWindows': 'none',
        'workbench.hover.delay': 600_000,
        'files.simpleDialog.enable': true,
      }),
    );
    for (const [name, text] of Object.entries(files)) await Bun.write(join(dir, 'ws', name), text);
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !/^(VSCODE|ELECTRON)/.test(k)),
    );
    Bun.spawn(
      [
        EXE,
        '--user-data-dir',
        join(dir, 'user'),
        '--extensions-dir',
        join(dir, 'ext'),
        `--extensionDevelopmentPath=${PROJECT}`,
        `--remote-debugging-port=${port}`,
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        '--new-window',
        '--skip-welcome',
        '--skip-release-notes',
        join(dir, 'ws'),
        ...args(join(dir, 'ws')),
      ],
      { env, stdout: 'ignore', stderr: 'ignore' },
    );
    const found = await until(
      'VS Codeの起動',
      async () => (await list(port)).find((t) => t.type === 'page' && /workbench/.test(t.url)),
      40_000,
    );
    const page = await Target.connect(found.webSocketDebuggerUrl);
    await keepFocused(page);
    const code = new VSCode(dir, port, page);
    await until(
      'ファイル一覧の表示',
      () => page.eval(`!!document.querySelector(".explorer-folders-view .monaco-list-row")`),
      40_000,
    );
    return code;
  }

  eval<T>(expression: string): Promise<T> {
    return this.page.eval<T>(expression);
  }

  async open(name: string, text: string): Promise<Editor> {
    const label = JSON.stringify(name.split('/').at(-1));
    const shows = (action: string) =>
      this.eval(
        `[...document.querySelectorAll(".editor-actions .action-label")].some((e) => e.getAttribute("aria-label")?.includes(${JSON.stringify(action)}))`,
      );
    await until(
      `${name} をエディタで開く`,
      async () => {
        if (
          !(await this.eval(
            `document.querySelector(".tab.active")?.textContent.includes(${label})`,
          ))
        ) {
          const box = await this.eval<Point | undefined>(
            `(() => { const b = [...document.querySelectorAll(".explorer-folders-view .monaco-list-row")].find((e) => e.textContent.trim().startsWith(${label}))?.getBoundingClientRect(); return b && { x: b.x + 80, y: b.y + b.height / 2 } })()`,
          );
          if (box) await this.click(box.x, box.y);
        } else if (await shows('ソースを表示')) return true;
        else if (await shows('エディタで表示')) await this.action('エディタで表示');
        await sleep(400);
        return false;
      },
      30_000,
    );
    return this.editor(text);
  }

  editor(text: string, content = '.cm-content'): Promise<Editor> {
    return until(
      `エディタに「${text}」が出る`,
      async () => {
        for (const t of (await list(this.port)).filter(
          (t) => t.type === 'iframe' && /extensionId=banshutech\.minamo/.test(t.url),
        )) {
          const target = await Target.connect(t.webSocketDebuggerUrl);
          const e = new Editor(this, target, new URL(t.url).searchParams.get('id')!);
          const ok = await e
            .eval(
              `return d.visibilityState === "visible" && !!d.querySelector(${JSON.stringify(content)})?.innerText.includes(${JSON.stringify(text)})`,
            )
            .catch(() => false);
          if (ok) {
            await keepFocused(target);
            return e;
          }
          target.close();
        }
        return undefined;
      },
      20_000,
    );
  }

  async mouse(
    type: 'mouseMoved' | 'mousePressed' | 'mouseReleased',
    x: number,
    y: number,
    buttons = 0,
  ): Promise<Reply> {
    await this.showPointer({ x, y }, type === 'mousePressed');
    return this.page.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      buttons,
      button: type === 'mouseMoved' && !buttons ? 'none' : 'left',
      clickCount: type === 'mouseMoved' ? 0 : 1,
    });
  }
  async click(x: number, y: number, modifiers = 0): Promise<void> {
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      const idle = type === 'mouseMoved';
      await this.showPointer({ x, y }, type === 'mousePressed');
      await this.page.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        modifiers,
        button: idle ? 'none' : 'left',
        clickCount: idle ? 0 : 1,
      });
    }
    await sleep(120);
  }
  async rightClick(x: number, y: number): Promise<void> {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.page.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: 'right',
        clickCount: 1,
      });
    }
    await sleep(120);
  }
  async key(key: string, modifiers = 0): Promise<void> {
    const letter = /^[a-z]$/i.test(key);
    for (const type of ['rawKeyDown', 'keyUp']) {
      await this.page.send('Input.dispatchKeyEvent', {
        type,
        key,
        code: letter ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key,
        windowsVirtualKeyCode: KEYS[key] ?? key.toUpperCase().charCodeAt(0),
        modifiers,
      });
    }
    await sleep(80);
  }
  async type(text: string): Promise<void> {
    await this.page.send('Input.insertText', { text });
    await sleep(50);
  }
  async compose(parts: string[], result: string): Promise<void> {
    for (const text of parts) {
      await this.page.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });
      await sleep(60);
    }
    await this.type(result);
  }
  read(name: string): Promise<string> {
    return Bun.file(join(this.dir, 'ws', name)).text();
  }
  write(name: string, text: string): Promise<number> {
    return Bun.write(join(this.dir, 'ws', name), text);
  }
  async saved(what: string, name: string, ok: (text: string) => boolean): Promise<void> {
    await this.key('s', CTRL);
    let last = '';
    await until(what, async () => ok((last = await this.read(name))), 4_000).catch(() => {
      throw new Error(`${what}\n--- ${name} ---\n${last.slice(-1500)}`);
    });
  }
  async openChange(name: string, nth = 0): Promise<void> {
    await this.extensionsReady();
    await this.key('g', CTRL | SHIFT);
    await this.key('g');
    const file = `[...document.querySelectorAll(".scm-view .monaco-list-row")].filter((e) => e.textContent.includes(${JSON.stringify(name)}))[${nth}]`;
    const at = await until(
      '変更の一覧に出る',
      () =>
        this.eval<Point | null>(
          `(() => { const b = ${file}?.getBoundingClientRect(); return b ? { x: b.x + 60, y: b.y + b.height / 2 } : null })()`,
        ),
      30_000,
    );
    await this.click(at.x, at.y);
  }

  async action(label: string): Promise<void> {
    let last = '';
    const box = await until(`右上に「${label}」がある`, async () => {
      const now = await this.eval<Point | null>(
        `(() => { const e = [...document.querySelectorAll(".editor-actions .action-label")].find((e) => e.getAttribute("aria-label")?.includes(${JSON.stringify(label)})); const b = e?.getBoundingClientRect(); return b?.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null })()`,
      );
      const settled = now && JSON.stringify(now) === last;
      last = JSON.stringify(now);
      if (!settled) await sleep(250);
      return settled && now;
    });
    await this.click(box.x, box.y);
  }
  asks(label: string): Promise<boolean> {
    return this.eval(`!!${toastButton(label)}`);
  }
  async answer(label: string, pause = 0): Promise<void> {
    let last = '';
    const { x, y } = await until(`「${label}」を聞かれる`, async () => {
      const now = await this.eval<Point | null>(
        `(() => { const b = ${toastButton(label)}?.getBoundingClientRect(); return b?.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null })()`,
      );
      const settled = now && JSON.stringify(now) === last;
      last = JSON.stringify(now);
      if (!settled) await sleep(250);
      return settled && now;
    });
    await sleep(pause);
    await this.click(x, y);
    await until('聞き終わる', async () => !(await this.asks(label)), 3000);
  }
  extensionsReady(): Promise<unknown> {
    const logs = new Bun.Glob('user/logs/**/exthost.log');
    return until(
      '拡張機能の準備',
      async () => {
        for (const log of logs.scanSync(this.dir)) {
          const text = await Bun.file(join(this.dir, log)).text();
          if (text.includes('Eager extensions activated')) return true;
        }
        return false;
      },
      40_000,
    );
  }

  async screencast(
    size: { width: number; height: number },
    onFrame: (seconds: number, jpeg: Buffer) => void,
  ): Promise<() => Promise<void>> {
    await this.page.send('Emulation.setDeviceMetricsOverride', {
      ...size,
      deviceScaleFactor: 0,
      mobile: false,
    });
    this.page.onEvent = (method, params) => {
      if (method !== 'Page.screencastFrame') return;
      const { data, sessionId, metadata } = params as Frame;
      void this.page.send('Page.screencastFrameAck', { sessionId });
      onFrame(metadata.timestamp, Buffer.from(data, 'base64'));
    };
    await this.page.send('Page.startScreencast', { format: 'jpeg', quality: 90 });
    return async () => {
      await this.page.send('Page.stopScreencast');
    };
  }
  async pixel({ x, y }: Point): Promise<string> {
    const { result } = await this.page.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x, y, width: 1, height: 1, scale: 1 },
    });
    return result?.data ?? '';
  }
  async screenshot(path: string): Promise<void> {
    const { result } = await this.page.send('Page.captureScreenshot', { format: 'png' });
    await Bun.write(path, Buffer.from(result?.data ?? '', 'base64'));
  }
  async close(): Promise<void> {
    const version = (await (
      await fetch(`http://127.0.0.1:${this.port}/json/version`)
    ).json()) as Page;
    const browser = await Target.connect(version.webSocketDebuggerUrl);
    void browser.send('Browser.close');
    await until('VS Codeの終了', async () =>
      fetch(`http://127.0.0.1:${this.port}/json`).then(
        () => false,
        () => true,
      ),
    );
    for (let i = 0; i < 20; i++) {
      try {
        return await rm(this.dir, { recursive: true, force: true });
      } catch {
        await sleep(250);
      }
    }
  }
}

async function list(port: number): Promise<Page[]> {
  return (await fetch(`http://127.0.0.1:${port}/json`)).json() as Promise<Page[]>;
}
