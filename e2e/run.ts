// bun run e2e [シナリオ名の一部]  … 1シナリオに1つの窓を使い、並列で実行する。
import { join } from "node:path";
import { tmpdir } from "node:os";
import { scenarios } from "./scenarios";
import { VSCode } from "./vscode";

const filter = process.argv[2] ?? "";
const PARALLEL = 3;
const queue = Object.entries(scenarios).filter(([name]) => name.includes(filter));
let port = 9400;
let failed = 0;

async function worker() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, s] = next;
    const log: string[] = [];
    let code: VSCode | undefined;
    try {
      code = await VSCode.launch(port++, s.files, s.args);
      await s.run(code, (step) => log.push(step));
      console.log(`成功  ${name}\n${log.map((l) => `        ${l}`).join("\n")}`);
    } catch (e) {
      failed++;
      const shot = join(tmpdir(), `md-editor-e2e-${name}.png`);
      await code?.screenshot(shot).catch(() => {});
      console.log(`失敗  ${name}: ${log.at(-1) ?? "起動"}\n${e instanceof Error ? e.message : String(e)}\n画面: ${shot}`);
    } finally {
      await code?.close().catch((e) => console.log(`終了処理に失敗: ${e}`));
    }
  }
}

await Promise.all(Array.from({ length: PARALLEL }, worker));
process.exit(failed ? 1 : 0);
