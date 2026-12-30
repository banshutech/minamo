import { rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
const results = await Promise.all([
  Bun.build({
    entrypoints: ['src/extension.ts'],
    outdir: 'dist',
    target: 'node',
    format: 'cjs',
    external: ['vscode'],
    minify: true,
    metafile: true,
  }),
  Bun.build({
    entrypoints: ['src/webview/main.ts'],
    outdir: 'dist/web',
    target: 'browser',
    format: 'esm',
    splitting: true,
    minify: true,
    metafile: true,
  }),
  Bun.build({
    entrypoints: ['src/print/print.ts'],
    outdir: 'dist/print',
    target: 'browser',
    format: 'iife',
    minify: true,
    metafile: true,
  }),
]);
await Bun.write('dist/print/print.css', Bun.file('src/print/print.css'));
await Bun.write('dist/web/style.css', Bun.file('src/webview/style.css'));
const katex = 'node_modules/katex/dist';
await Bun.write('dist/web/katex/katex.min.css', Bun.file(`${katex}/katex.min.css`));
for (const font of new Bun.Glob('fonts/*.woff2').scanSync(katex)) {
  await Bun.write(`dist/web/katex/${font}`, Bun.file(`${katex}/${font}`));
}
for (const r of results) if (!r.success) throw new AggregateError(r.logs, 'ビルドに失敗しました');

const files = results.flatMap((r) => Object.keys(r.metafile?.inputs ?? {}));
const packages = new Set([
  ...files.flatMap(
    (f) =>
      /.*node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(f)?.[1].replaceAll('\\', '/') ?? [],
  ),
  'katex',
]);
const notices = await Promise.all(
  [...packages].sort().map(async (name) => {
    const [license] = new Bun.Glob('{LICENSE,LICENCE,license}*').scanSync(`node_modules/${name}`);
    if (!license) throw new Error(`${name} のライセンスのファイルが見つかりません`);
    return `${name}\n\n${(await Bun.file(`node_modules/${name}/${license}`).text()).trim()}\n`;
  }),
);
await Bun.write('dist/licenses.txt', notices.join(`\n${'-'.repeat(80)}\n\n`));
