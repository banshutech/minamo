import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VSCode } from './vscode';

export interface Job {
  name: string;
  files: Record<string, string>;
  args?: (dir: string) => string[];
  run: (code: VSCode, step: (name: string) => void) => Promise<void>;
}

export async function countFailures(
  jobs: Job[],
  firstPort: number,
  parallel: number,
): Promise<number> {
  let port = firstPort;

  async function succeeds({ name, files, args, run }: Job): Promise<boolean> {
    const log: string[] = [];
    let code: VSCode | undefined;
    try {
      code = await VSCode.launch(port++, files, args);
      await run(code, (step) => log.push(step));
      console.log([`成功  ${name}`, ...log.map((step) => `        ${step}`)].join('\n'));
      return true;
    } catch (e) {
      const shot = join(tmpdir(), `minamo-e2e-${name}.png`);
      await code?.screenshot(shot).catch(() => {});
      console.log(
        `失敗  ${name}: ${log.at(-1) ?? '起動'}\n${e instanceof Error ? e.message : String(e)}\n画面: ${shot}`,
      );
      return false;
    } finally {
      await code?.close().catch((e) => console.log(`終了処理に失敗: ${e}`));
    }
  }

  const queue = [...jobs];
  const disturbed: Job[] = [];
  async function worker() {
    for (let job = queue.shift(); job; job = queue.shift()) {
      if (!(await succeeds(job))) disturbed.push(job);
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));

  let failed = 0;
  for (const job of disturbed) {
    console.log(`やり直し  ${job.name}（ほかの窓がない状態で）`);
    if (!(await succeeds(job))) failed++;
  }
  return failed;
}
