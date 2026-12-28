import { rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
const results = await Promise.all([
  Bun.build({ entrypoints: ["src/extension.ts"], outdir: "dist", target: "node", format: "cjs", external: ["vscode"], minify: true }),
  Bun.build({ entrypoints: ["src/webview/main.ts"], outdir: "dist/web", target: "browser", format: "esm", splitting: true, minify: true }),
]);
await Bun.write("dist/web/style.css", Bun.file("src/webview/style.css"));
for (const r of results) if (!r.success) throw new AggregateError(r.logs, "ビルドに失敗しました");
