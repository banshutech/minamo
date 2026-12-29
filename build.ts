import { rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
const results = await Promise.all([
  Bun.build({ entrypoints: ["src/extension.ts"], outdir: "dist", target: "node", format: "cjs", external: ["vscode"], minify: true }),
  Bun.build({ entrypoints: ["src/webview/main.ts"], outdir: "dist/web", target: "browser", format: "esm", splitting: true, minify: true }),
]);
await Bun.write("dist/web/style.css", Bun.file("src/webview/style.css"));
// 数式の書体。古いブラウザー向けの形式（woff, ttf）は要らない。
const katex = "node_modules/katex/dist";
await Bun.write("dist/web/katex/katex.min.css", Bun.file(`${katex}/katex.min.css`));
for (const font of new Bun.Glob("fonts/*.woff2").scanSync(katex)) await Bun.write(`dist/web/katex/${font}`, Bun.file(`${katex}/${font}`));
for (const r of results) if (!r.success) throw new AggregateError(r.logs, "ビルドに失敗しました");
