import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { type Point, sleep, type VSCode } from '../vscode-driver/vscode';

const SCALE = 1.6;
const SCREEN = { width: 1120, height: 630 };
const VIDEO = { width: SCREEN.width * SCALE, height: SCREEN.height * SCALE };
export const SHARP = `--force-device-scale-factor=${SCALE}`;
const LAST_FRAME_SECONDS = 0.8;
const CURSOR = `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="30" viewBox="0 0 26 30"><path d="M2 2v22l6-5 4 9 5-2-4-9h8z" fill="white" stroke="black" stroke-width="2" stroke-linejoin="round"/></svg>`;

const OVERLAY = `(() => {
  const add = (id, style) => {
    const e = document.createElement("div");
    e.id = id;
    e.style.cssText = "position:fixed;z-index:99999;pointer-events:none;" + style;
    document.body.append(e);
  };
  add("demo-cursor", ${JSON.stringify(`left:560px;top:350px;width:26px;height:30px;background:url('data:image/svg+xml,${encodeURIComponent(CURSOR)}');transition:left .4s ease,top .4s ease;`)});
  add("demo-caption", "left:50%;bottom:44px;transform:translateX(-50%);max-width:1000px;background:rgba(0,0,0,.86);color:#fff;font:600 22px 'Yu Gothic UI','Noto Sans CJK JP',sans-serif;padding:10px 24px;border-radius:8px;white-space:nowrap;visibility:hidden;");
  const aboveToasts = document.createElement("style");
  aboveToasts.textContent = "body:has(.notifications-toasts .notification-list-item) #demo-caption { bottom: 150px !important; }";
  document.head.append(aboveToasts);
})()`;

export async function ffmpeg(dir: string, ...args: string[]): Promise<void> {
  const run = Bun.spawn(['ffmpeg', '-y', '-loglevel', 'error', ...args], {
    cwd: dir,
    stderr: 'pipe',
  });
  if (await run.exited) throw new Error(`ffmpegに失敗: ${await new Response(run.stderr).text()}`);
}

export class Recorder {
  private readonly frames: Array<{ time: number; file: string }> = [];
  private readonly writes: Array<Promise<number>> = [];
  private stopFrames: () => Promise<void> = async () => {};
  private at: Point = { x: 0, y: 0 };

  private constructor(
    private readonly code: VSCode,
    private readonly dir: string,
  ) {}

  static async start(code: VSCode, dir: string): Promise<Recorder> {
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const recorder = new Recorder(code, dir);
    await code.eval(OVERLAY);
    code.showPointer = (point, pressed) => recorder.movePointer(point, pressed);
    recorder.stopFrames = await code.screencast(SCREEN, (time, jpeg) => {
      const file = `${String(recorder.frames.length).padStart(5, '0')}.jpg`;
      recorder.frames.push({ time, file });
      recorder.writes.push(Bun.write(join(dir, file), jpeg));
    });
    return recorder;
  }

  async say(text: string): Promise<void> {
    await this.code.eval(
      `(() => { const c = document.getElementById("demo-caption"); c.textContent = ${JSON.stringify(text)}; c.style.visibility = "visible"; })()`,
    );
    await sleep(700 + text.length * 45);
  }

  async write(text: string): Promise<void> {
    for (const letter of text) await this.code.type(letter);
  }

  async finish(clip: string): Promise<void> {
    await sleep(1000);
    await this.stopFrames();
    await Promise.all(this.writes);
    const { frames } = this;
    const lines = frames.map(({ time, file }, i) => {
      const seconds = i + 1 < frames.length ? frames[i + 1].time - time : LAST_FRAME_SECONDS;
      return `file '${file}'\nduration ${Math.max(seconds, 0.001).toFixed(4)}\n`;
    });
    await Bun.write(
      join(this.dir, 'frames.txt'),
      `${lines.join('')}file '${frames.at(-1)?.file}'\n`,
    );
    const { width, height } = VIDEO;
    const filter = `fps=30,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:-1:-1,format=yuv420p`;
    const input = ['-f', 'concat', '-i', 'frames.txt'];
    await ffmpeg(this.dir, ...input, '-vf', filter, '-c:v', 'libx264', '-crf', '22', clip);
  }

  private async movePointer({ x, y }: Point, pressed: boolean) {
    const moved = Math.hypot(x - this.at.x, y - this.at.y) > 1;
    this.at = { x, y };
    await this.code.eval(
      `(() => { const c = document.getElementById("demo-cursor"); c.style.left = "${x}px"; c.style.top = "${y}px"; if (${pressed}) c.animate([{ scale: 1 }, { scale: 0.7 }, { scale: 1 }], 220); })()`,
    );
    if (moved) await sleep(450);
  }
}
