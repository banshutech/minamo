import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { ALT, CTRL, type Editor, git, SHIFT, sleep, until, VSCode } from '../vscode-driver/vscode';

const SAMPLE = `# サンプル

本文の **太字** と \`code\` です。

\`\`\`text
PC ──EtherCAT──> nucleo
\`\`\`

| 項目 | PC | nucleo |
| --- | --- | --- |
| 起点 | OSが決める | スケジューラの開始 |

<table>
<tr><th rowspan="2">全般</th><td><code>syntax-error</code></td><td>構文エラーのない状態にする。</td></tr>
<tr><td><code>unused</code></td><td>使わないものは消す。</td></tr>
</table>

終わり。
`;

const RAW = `# 書き方

<table>
<tr><td>一<br/>二</td><td>&quot;引用&quot; > 記号</td></tr>
<tr><td align=center>終わりの空白 </td><td><IMG src=a.png></td></tr>
</table>

| a | b |
|:--|---|
| \`x\` と **y** |c|

最後の行
`;

const LONG = 'とても長い文章なので画面の右端で折り返す。'.repeat(6);
const LOOK = `# 見た目

- 長い項目${LONG}
  - 入れ子の項目${LONG}

  続きの段落${LONG}
- [x] 完了の項目${LONG}

1. 番号の項目${LONG}

\`\`\`powershell
# 説明
Get-ChildItem
\`\`\`

| 見出し |
| --- |
| 値 |

> [!WARNING]
> 気をつける

最後
`;

const LARGE = (() => {
  const ids = Array.from({ length: 79 }, (_, i) => `rule-${String(i + 1).padStart(2, '0')}`);
  const row = (id: string, i: number) =>
    `<tr>${i % 10 === 0 ? `<th rowspan="${Math.min(10, 79 - i)}">分類${i / 10}</th>` : ''}<td><a href="#${id}"><code>${id}</code></a></td><td>${id} の内容を、<code>Option&lt;&amp;str&gt;</code> のように書く。</td><td>独自</td></tr>`;
  const section = (id: string) =>
    `### ${id}\n\n${id} の説明。\n\n悪い例:\n\n\`\`\`rust\npub fn greet(name: Option<&String>) {}\n\`\`\`\n\n良い例:\n\n\`\`\`rust\npub fn greet(name: Option<&str>) {}\n\nfn main() {\n    greet(Some("Ferris"));\n}\n\`\`\`\n`;
  return `# 大きな規約\n\n<table>\n<tr><th>分類</th><th>規約</th><th>内容</th><th>根拠</th></tr>\n${ids.map(row).join('\n')}\n</table>\n\n${ids.map(section).join('\n')}`;
})();

const DRAWINGS = `# 数式と図

誤り率は $p \\approx 2^{-6}$ で、費用は $5 と $10 です。

$$
\\sum_{i=0}^{31} d_i = 240
$$

すぐ下の行

\`\`\`mermaid
flowchart LR
  A[受付] --> B{確認}
  B -->|よい| C[処理]
  B -->|だめ| A
\`\`\`

図の下の行

\`\`\`mermaid
sequenceDiagram
  PC->>nucleo: 指令
  nucleo-->>PC: 状態
\`\`\`

\`\`\`mermaid
flowchart LR
  A[閉じていない --> B
\`\`\`

| 式 | 説明 |
| --- | --- |
| $\\frac{a}{b}$ | 比 |

1. 項目

   $$x^2 + y^2$$

最後の行
`;

const COMPARED = (() => {
  const lines = (name: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${name}${i + 1}の段落。\n`).join('\n');
  const row = (i: number) =>
    `<tr>${i % 10 === 0 ? `<th rowspan="10">分類${i / 10}</th>` : ''}<td><code>api_${i}</code></td><td>説明${i}</td></tr>`;
  const table = Array.from({ length: 40 }, (_, i) => row(i)).join('\n');
  const old = `# 比較\n\n${lines('前書き', 40)}\n<table>\n${table}\n</table>\n\n${lines('後書き', 60)}`;
  const now = old
    .replace('説明12<', '直した内容12<')
    .replace(row(25), `${row(25)}\n<tr><td>追加した行</td><td>${'長い説明。'.repeat(20)}</td></tr>`)
    .replace('rowspan="10">分類2<', 'rowspan="11">分類2<')
    .replace('後書き20の段落。\n\n', '')
    .replace('後書き40の', '後書き40の直した');
  return { old, now };
})();
const FOLD = `# 題

## 一の節

本文一

| 見出し |
| --- |
| 値 |

\`\`\`sh
echo
\`\`\`

## 二の節

本文二
`;

const PRINT = `# 刷る

本文の **太字** と \`code\` と $x^2$。

> [!WARNING]
> 気をつける

- [x] 済んだ
- [ ] まだ

| 列 | 値 |
| --- | --- |
| a | 1 |

<table><tr><td rowspan="2">結合</td><td>上</td></tr><tr><td>下</td></tr></table>

\`\`\`ts
const answer: number = 42; // 答え
\`\`\`

\`\`\`mermaid
graph LR
  A[始め] --> B[終わり]
\`\`\`

![点](dot.svg)
`;

const MINAMO_DIFF = JSON.stringify({
  'workbench.diffEditorAssociations': { '*.md': 'minamo.editor' },
});

const changedInGit = (dir: string) => {
  git(dir, 'init');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'first');
  writeFileSync(`${dir}/doc.md`, COMPARED.now);
  return [];
};

const changed = (before: string, after: string) => {
  const old = new Set(before.split('\n'));
  return after.split('\n').filter((l) => !old.has(l));
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const svg = (width: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20"><rect width="100%" height="100%" fill="green"/></svg>`;

const SAVE_AS = `(() => { const q = document.querySelector(".quick-input-widget"); return q && q.style.display !== "none" ? q.querySelector("input:not([type=checkbox])").value : null; })()`;

export interface Scenario {
  files: Record<string, string>;
  args?: (dir: string) => string[];
  run: (code: VSCode, step: (name: string) => void) => Promise<void>;
}

export const scenarios: Record<string, Scenario> = {
  表の編集: {
    files: { 'sample.md': SAMPLE },
    async run(code, step) {
      const e = await code.open('sample.md', 'サンプル');
      step('HTML表のセルを直すと、その行だけが変わる');
      await e.click(`cell("使わないものは消す。")`);
      if (await e.eval(`return d.querySelector(".cm-content").innerText.includes("<td>")`)) {
        throw new Error('生のHTMLが見えている');
      }
      await code.key('End');
      await code.type('追記');
      await code.saved('1行だけ変わる', 'sample.md', (s) =>
        same(changed(SAMPLE, s), [
          '<tr><td><code>unused</code></td><td>使わないものは消す。追記</td></tr>',
        ]),
      );
      step('日本語入力');
      await code.compose(['へ', 'へんかん'], '変換');
      await code.saved('確定した文字が入る', 'sample.md', (s) => s.includes('追記変換</td>'));
      step('行を足してすぐ書く');
      await e.click(`button("行を下に追加")`);
      await code.type('新しい行');
      await code.saved('新しい行に入る', 'sample.md', (s) =>
        s.includes('<tr><th></th><td></td><td>新しい行</td></tr>'),
      );
      step('セルを結合する');
      await e.click(`cell("構文エラーのない状態にする。")`);
      await e.click(`cell("使わないものは消す。追記変換")`, SHIFT);
      await e.click(`button("セルを結合")`);
      await code.saved('結合される', 'sample.md', (s) =>
        s.includes(
          '<td rowspan="2">構文エラーのない状態にする。<br>使わないものは消す。追記変換</td>',
        ),
      );
      step('Markdownの表を直し、Tabで行を足す');
      await e.click(`cell("OSが決める")`);
      await code.key('End');
      await code.type(' | `x`');
      await code.key('Tab');
      await code.key('Tab');
      await code.type('増えた行');
      await code.saved('表が切れずに増える', 'sample.md', (s) =>
        s.includes('| 起点 | OSが決める \\| `x` | スケジューラの開始 |\n| 増えた行 |  |  |\n'),
      );
      await e.until(
        'セルのMarkdownが整形される',
        `has("td code").some((c) => c.textContent === "x")`,
      );
      step('すべて元に戻す');
      for (let i = 0; i < 25; i++) await code.key('z', CTRL);
      await code.saved('最初の内容に戻る', 'sample.md', (s) => s === SAMPLE);
    },
  },
  見ただけでは変えない: {
    files: { 'raw.md': RAW },
    async run(code, step) {
      const e = await code.open('raw.md', '書き方');
      step('すべてのセルをクリックしても、文書は変わらない');
      for (const text of ['一二', '"引用" > 記号', 'x と y', '終わりの空白']) {
        await e.click(`cell(${JSON.stringify(text)})`);
      }
      await e.click(`line("最後の行")`);
      await sleep(500);
      if (await code.eval(`!!document.querySelector(".tab.dirty")`)) {
        throw new Error('触っていないのに未保存になった');
      }
      step('窓を切り替えて戻っても、セルの記号が消えない');
      await e.click(`cell("x と y")`);
      await code.click(200, 400);
      await sleep(200);
      await e.click(`cell("x と y") ?? cell("\`x\` と **y**")`);
      await code.key('End');
      await code.type('z');
      await code.saved('記号が残る', 'raw.md', (t) => t === RAW.replace('**y**', '**y**z'));
    },
  },
  戻っても続きを書ける: {
    files: { 'sample.md': SAMPLE },
    async run(code, step) {
      const e = await code.open('sample.md', 'サンプル');
      const leaveAndReturn = async () => {
        await code.click(200, 500);
        await until('画面の外へ移る', () => e.eval('return d.activeElement === d.body'));
        await code.key('1', CTRL);
        await sleep(200);
      };
      step('表のセル: 同じ文字の位置に戻る');
      await e.click(`cell("OSが決める")`);
      await code.key('Home');
      await leaveAndReturn();
      await code.type('各');
      await code.saved('先頭に入る', 'sample.md', (s) => s.includes('| 各OSが決める |'));
      step('記号のあるセル');
      await e.click(`cell("nucleo")`);
      await code.key('End');
      await code.type('`x`');
      await leaveAndReturn();
      await code.type('y');
      await code.saved('記号が残る', 'sample.md', (s) => s.includes('| nucleo`x`y |'));
      step('本文');
      await e.click(`line("終わり")`);
      await code.key('Home');
      await leaveAndReturn();
      await code.type('これで');
      await code.saved('本文に入る', 'sample.md', (s) => s.endsWith('これで終わり。\n'));
    },
  },
  本文と表の間: {
    files: {
      'sample.md': SAMPLE,
      'docs/other.md': '# other\n',
      'below.md': '# below\n\n| a |\n| --- |\n| 1 |\n\n',
    },
    async run(code, step) {
      const e = await code.open('sample.md', 'サンプル');
      step('記号はカーソルのある行にだけ出る');
      await e.click(`line("終わり")`);
      await e.until(
        '見出しの # が隠れる',
        `d.querySelector(".cm-line.h1").textContent === "サンプル"`,
      );
      await e.click(`line("サンプル")`);
      await e.until(
        '見出しの # が見える',
        `d.querySelector(".cm-line.h1").textContent === "# サンプル"`,
      );
      step('HTML表を足し、表計算から貼り付ける');
      await e.click(`line("終わり")`);
      await code.key('End');
      await e.click(`button("表を入れる")`);
      await e.click(`button("セルを結合できる表")`);
      await code.type('見出し1');
      await code.key('Enter');
      await e.paste(`t.setData("text/plain", "A1\\tB1\\nA2 <x>\\tB2\\nA3\\tB3")`);
      await code.saved('足りない行が増える', 'sample.md', (s) =>
        s.endsWith(
          '終わり。\n\n<table>\n<tr><th>見出し1</th><th></th><th></th></tr>\n<tr><td>A1</td><td>B1</td><td></td></tr>\n<tr><td>A2 &lt;x&gt;</td><td>B2</td><td></td></tr>\n<tr><td>A3</td><td>B3</td><td></td></tr>\n</table>\n',
        ),
      );
      step('最後の行でEnterを押し、表の下に書く');
      await e.click(`cell("A3")`);
      await code.key('Enter');
      await code.type('表の下の文');
      await code.saved('空行で区切られる', 'sample.md', (s) => /<\/table>\n\n+表の下の文/.test(s));
      step('リンク先を候補から選ぶ');
      await code.key('Enter');
      await code.type('[他](');
      await code.type('doc');
      await e.until(
        '候補が出る',
        `d.querySelector(".cm-tooltip-autocomplete")?.textContent.includes("docs/other.md")`,
      );
      await sleep(150);
      await code.key('Enter');
      await code.type(')');
      await code.saved('相対パスが入る', 'sample.md', (s) => s.includes('[他](docs/other.md)'));
      step('画像を貼り付ける');
      await code.key('Enter');
      await e.paste(
        `const c = d.createElement("canvas"); c.width = 80; c.height = 40; c.getContext("2d").fillRect(0, 0, 80, 40); t.items.add(new w.File([await new Promise((r) => c.toBlob(r))], "a.png", { type: "image/png" }))`,
      );
      await until('保存先を聞く', () => code.eval(SAVE_AS).then((v) => v === 'assets/a.png'));
      await code.key('Enter');
      await code.saved('記号が入る', 'sample.md', (s) => s.includes('\n![](assets/a.png)'));
      await code.key('Enter');
      await e.until(
        '画像が表示される',
        `has(".cm-content img").some((i) => i.naturalWidth === 80)`,
      );
      step('表のすぐ下の空行に、日本語で書く');
      const b = await code.open('below.md', 'below');
      await b.eval(
        `d.querySelector(".cm-content").focus(); w.getSelection().collapse(has(".cm-line").at(-1), 0)`,
      );
      await sleep(150);
      await code.compose(['に', 'にほんご'], '日本語');
      await code.type('の文');
      await code.saved('表に混ざらない', 'below.md', (s) => /\| 1 \|\n\n+日本語の文\n*$/.test(s));
    },
  },
  画像の保存先: {
    files: {
      'shot.md': '# 保存先\n\nここ\n',
      'docs/rule.md': '# 決まり\n\nここ\n',
      '.vscode/settings.json': JSON.stringify({
        'markdown.copyFiles.destination': { '/docs/*.md': '/pictures/${documentBaseName}/' },
      }),
    },
    async run(code, step) {
      const paste = `const c = d.createElement("canvas"); c.width = 80; c.height = 40; t.items.add(new w.File([await new Promise((r) => c.toBlob(r))], "image.png", { type: "image/png" }))`;
      const asked = (name: string, pattern: RegExp) =>
        until(name, () => code.eval<string | null>(SAVE_AS).then((v) => pattern.test(v ?? '')));
      const e = await code.open('shot.md', '保存先');
      await e.click(`line("ここ")`);
      await code.key('End');
      step('名前だけを打ち替えて保存する');
      await e.paste(paste);
      await asked('日時の名前が入っている', /^assets\/\d{8}-\d{6}\.png$/);
      await code.type('配線 図');
      await asked('名前の所だけが変わる', /^assets\/配線 図\.png$/);
      await code.key('Enter');
      await e.until('記号が入る', `!!line("![](assets/配線%20図.png)")`);
      await code.type('の続き');
      await code.saved('続けて書ける', 'shot.md', (s) =>
        s.includes('ここ![](assets/配線%20図.png)の続き\n'),
      );
      await e.click(`line("保存先")`);
      await e.until('画像になる', `has(".cm-content img").some((i) => i.naturalWidth === 80)`);
      step('同じ名前では保存できず、Escで取りやめる');
      await e.click(`line("保存先")`);
      await e.paste(paste);
      await asked('もう一度聞く', /^assets\/\d/);
      await code.type('配線 図');
      await until('理由が出る', () =>
        code.eval(
          `document.querySelector(".quick-input-widget")?.textContent.includes("同じ名前のファイルがあります")`,
        ),
      );
      await code.key('Escape');
      await until('閉じる', () => code.eval(SAVE_AS).then((v) => v === null));
      await code.key('End');
      await code.type('だけ');
      await code.saved('文書はそのまま、続けて書ける', 'shot.md', (s) =>
        s.startsWith('# 保存先だけ\n\nここ![](assets/配線%20図.png)の続き\n'),
      );
      step('VS Codeの設定に書いた場所に保存する');
      await code.eval(
        `[...document.querySelectorAll(".explorer-folders-view .monaco-list-row")].find((r) => r.textContent.trim() === "docs").click()`,
      );
      const r = await code.open('rule.md', '決まり');
      await r.click(`line("ここ")`);
      await r.paste(paste);
      await asked('設定の場所が入っている', /^\.\.\/pictures\/rule\/\d{8}-\d{6}\.png$/);
      await code.key('Enter');
      await r.click(`line("決まり")`);
      await r.until('表示される', `has(".cm-content img").some((i) => i.naturalWidth === 80)`);
    },
  },
  大きな文書: {
    files: { 'large.md': LARGE, 'small.md': '# 小さな文書\n' },
    async run(code, step) {
      await code.open('small.md', '小さな文書');
      const started = performance.now();
      let e = await code.open('large.md', '大きな規約');
      step(`開く（${Math.round(performance.now() - started)}ms）`);
      const latency = async () => {
        const v = await e.eval<number>(
          `const v = []; for (let i = 0; i < 20; i++) { const s = w.performance.now(); d.execCommand("insertText", false, "あ"); d.activeElement.getBoundingClientRect(); v.push(w.performance.now() - s); await new Promise((r) => setTimeout(r, 20)) } return v.sort((a, b) => a - b)[10]`,
        );
        if (v > 50) throw new Error(`1文字の処理に ${v.toFixed(1)}ms かかった`);
        return `${v.toFixed(1)}ms`;
      };
      await e.click(`cell("rule-13 の内容を、Option<&str> のように書く。")`);
      await code.key('End');
      step(`80行の表のセルに書く（1文字 ${await latency()}）`);
      await code.saved('1行だけ変わる', 'large.md', (s) => changed(LARGE, s).length === 1);
      step('検索が、表の中のセルを見せる');
      await code.key('f', CTRL);
      await e.until('検索欄が出る', `d.activeElement.matches("[main-field]")`);
      await code.type('rule-52');
      await code.key('End');
      await code.key('Enter');
      await e.until(
        'セルに印が付いて見える',
        `(() => { const f = d.querySelector(".found"); const b = f?.getBoundingClientRect(); return f?.textContent.includes("rule-52") && b.top > 0 && b.bottom < w.innerHeight })()`,
      );
      await code.key('Escape');
      step('見出し一覧から移動する');
      await e.click(`heading("rule-52")`);
      const at = `(() => { const l = has(".cm-line.h").find((l) => l.textContent.includes("rule-52")); return l && Math.abs(l.getBoundingClientRect().top - d.querySelector("#root").getBoundingClientRect().top) < 60 && d.querySelector("nav [aria-current]")?.textContent.includes("rule-52") })()`;
      await e.until('見出しが一番上に来る', at);
      await sleep(300);
      step(`本文に書く（1文字 ${await latency()}）`);
      step('ソースと行き来しても、場所を保つ');
      await sleep(300);
      await code.key('m', CTRL | ALT);
      await until('ソースで同じ場所が見える', () =>
        code.eval(
          `[...document.querySelectorAll(".monaco-editor .view-line")].some((l) => l.textContent.replace(/\\u00a0/g, " ").startsWith("### rule-52"))`,
        ),
      );
      await code.key('m', CTRL | ALT);
      e = await code.editor('rule-52');
      await sleep(1000);
      await e.until('戻っても同じ場所', at);
    },
  },
  外部の変更と改行コード: {
    files: {
      'sample.md': SAMPLE,
      'crlf.md': '# crlf\r\n\r\n| a | b |\r\n| --- | --- |\r\n| 1 | 2 |\r\n',
    },
    async run(code, step) {
      const e = await code.open('sample.md', 'サンプル');
      step('ほかの場所での変更を取り込む');
      await until('画面に出る', async () => {
        await code.write('sample.md', SAMPLE.replace('終わり。', '外から変更。'));
        await sleep(500);
        return e.eval(`return !!line("外から変更。")`);
      });
      step('CRLFを保つ');
      const g = await code.open('crlf.md', 'crlf');
      await g.click(`cell("2")`);
      await code.key('End');
      await code.type('0');
      await code.key('Tab');
      await code.type('n');
      await code.saved(
        'CRLFのまま変わる',
        'crlf.md',
        (s) => s === '# crlf\r\n\r\n| a | b |\r\n| --- | --- |\r\n| 1 | 20 |\r\n| n |  |\r\n',
      );
    },
  },
  見た目: {
    files: { 'look.md': LOOK },
    async run(code, step) {
      const e = await code.open('look.md', '見た目');
      await e.eval(`d.querySelector(".cm-scroller").scrollTop = 1e6`);
      await e.click(`line("最後")`);
      const color = (find: string, prop = 'color') =>
        e.eval<string>(`return w.getComputedStyle(${find}).${prop}`);
      const code1 = `line("Get-ChildItem")`;
      const brightness = (rgb: string) =>
        Math.max(...(rgb.match(/[\d.]+/g) ?? ['255']).slice(0, 3).map(Number));
      step('暗いテーマで、背景が白い所がない');
      await code.key('f', CTRL);
      await e.until('検索欄が出る', `!!d.querySelector(".find")`);
      for (const find of [
        'd.body',
        code1,
        `cell("見出し")`,
        `d.querySelector(".find .field")`,
        `d.querySelector(".cm-panels")`,
      ]) {
        const bg = await color(find, 'backgroundColor');
        if (brightness(bg) > 100 && !bg.endsWith(', 0)')) {
          throw new Error(`${find} の背景が明るい: ${bg}`);
        }
      }
      await code.key('Escape');
      step('コードの言語名とコメントは、コードと違う色');
      const plain = await color(code1);
      if ((await color(`line("powershell")`)) === plain) throw new Error('言語名がコードと同じ色');
      await e.until(
        'コメントに色が付く',
        `w.getComputedStyle(line("# 説明").querySelector("span") ?? line("# 説明")).color !== ${JSON.stringify(plain)}`,
      );
      step('箇条書きの折り返しが、本文の下に揃う');
      await e.eval(`d.querySelector(".cm-scroller").scrollTop = 0`);
      await e.until('先頭が描かれる', `!!line("長い項目")`);
      for (const text of ['長い項目', '番号の項目', '入れ子の項目', '完了の項目', '続きの段落']) {
        const lefts: number[] = await e.eval(
          `const l = line("${text}"); const t = d.createTreeWalker(l, 4); let n; while ((n = t.nextNode()) && !n.data.includes("${text}")); const r = d.createRange(); r.setStart(n, n.data.indexOf("${text}")); r.setEnd(n, n.length); return [...new Set([...r.getClientRects()].map((b) => Math.round(b.left)))]`,
        );
        if (Math.max(...lefts) - Math.min(...lefts) > 2) {
          throw new Error(`${text}: 行の左端がずれている ${lefts.join()}`);
        }
      }
      const height = await e.eval<number>(`return line("長い項目").getBoundingClientRect().height`);
      if (height < 40) throw new Error('折り返していないので、確かめられていない');
      step('GitHubの注意書きは、色の付いた箱で見せる');
      await e.until(
        '記号の代わりに題が出る',
        `line("気をつける")?.classList.contains("warning") && d.querySelector(".alert-title")?.textContent === "Warning" && !line("[!WARNING]")`,
      );
      if (
        (await color(`line("気をつける")`)) === (await color(`d.querySelector(".alert-title")`))
      ) {
        throw new Error('題に色が付いていない');
      }
      await e.click(`d.querySelector(".alert-title")`);
      await e.until('触ると記号が見える', `!!line("[!WARNING]")`);
      step('コードブロックのボタンで、中身だけをコピーする');
      await e.click(`d.querySelector(".copy")`);
      await e.until('済みの印に変わる', `!!d.querySelector(".copy.done")`);
      await e.click(`line("最後")`);
      await code.key('End');
      await code.key('Enter');
      await code.key('v', CTRL);
      await code.saved('記号のない中身が貼られる', 'look.md', (s) =>
        s.endsWith('最後\n# 説明\nGet-ChildItem\n'),
      );
    },
  },
  選んだ所の色: {
    files: {
      'pick.md': '# 選択\n\n段落と `文の中` のコード\n\n```sh\nbun install\n```\n\n終わり\n',
    },
    async run(code, step) {
      const e = await code.open('pick.md', '選択');
      const beside = async (text: string) => {
        const { y } = await e.locate(`line("${text}")`);
        const right = await e.eval<number>(`return line("${text}").getBoundingClientRect().right`);
        const { x } = await e.locate(`d.body`);
        const left = await e.eval<number>(
          `const b = d.body.getBoundingClientRect(); return b.x + Math.min(b.width / 2, 200)`,
        );
        return code.pixel({ x: x - left + right - 24, y });
      };
      step('コードブロックの中でも、選択の色が見える');
      await e.click(`line("終わり")`);
      const before = [await beside('段落と'), await beside('bun install')];
      if (before[0] === before[1]) throw new Error('コードブロックに背景がない');
      await code.key('a', CTRL);
      await until('どちらも色が変わる', async () => {
        const [text, block] = [await beside('段落と'), await beside('bun install')];
        return text !== before[0] && block !== before[1];
      });
      step('インラインコードにも、選択の色が付く');
      await e.until(
        '色が付く',
        `w.getComputedStyle(d.querySelector(".code .selected")).backgroundColor === w.getComputedStyle(d.querySelector(".cm-selectionBackground")).backgroundColor`,
      );
      step('インラインコードの一部を選んでも、コードの箱は切れない');
      await e.eval(
        `const t = d.createTreeWalker(d.querySelector(".code"), 4); let n; while ((n = t.nextNode()) && !n.data.includes("の中")); const i = n.data.indexOf("の中"); w.getSelection().setBaseAndExtent(n, i, n, i + 2)`,
      );
      await e.until(
        '選んだ所だけがコードの中で色付きになる',
        `d.querySelectorAll(".code").length === 1 && d.querySelector(".code .selected")?.textContent === "の中"`,
      );
    },
  },
  ボタン: {
    files: { 'format.md': '# ボタン\n\n文字を直す\n\n一\n二\n\n| 表 |\n| --- |\n| 値 |\n\n最後\n' },
    async run(code, step) {
      const e = await code.open('format.md', 'ボタン');
      const pressed = (name: string) =>
        `(button("${name}").getAttribute("aria-pressed") === "true")`;
      const pick = (from: string, to: string) =>
        e.eval(
          `const text = (t) => { const w1 = d.createTreeWalker(line(t), 4); return w1.nextNode(); }; w.getSelection().setBaseAndExtent(text("${from}"), 0, text("${to}"), ${to.length})`,
        );
      step('太字と斜体を重ねて付け、別々に外す');
      await e.click(`line("文字を直す")`);
      await pick('文字を直す', '文字を直す');
      await sleep(100);
      await e.click(`button("太字")`);
      await e.click(`button("斜体")`);
      await code.saved('両方付く', 'format.md', (s) => s.includes('\n***文字を直す***\n'));
      await e.until(
        '押された見た目になる',
        `${pressed('太字')} && ${pressed('斜体')} && !${pressed('取り消し線')}`,
      );
      await e.click(`button("太字")`);
      await code.saved('太字だけが外れる', 'format.md', (s) => s.includes('\n*文字を直す*\n'));
      step('見出しの大きさを選ぶ');
      await e.click(`button("見出しの大きさ")`);
      await e.click(`button("見出し3")`);
      await code.saved('見出しになる', 'format.md', (s) => s.includes('\n### *文字を直す*\n'));
      await e.until('今の大きさが出る', `button("見出しの大きさ").textContent === "見出し3"`);
      step('2行を箇条書きにし、種類を変え、外す');
      await e.click(`line("一")`);
      await pick('一', '二');
      await sleep(100);
      await e.click(`button("箇条書き")`);
      await code.saved('箇条書き', 'format.md', (s) => s.includes('\n- 一\n- 二\n'));
      await e.click(`button("番号付きの箇条書き")`);
      await code.saved('番号', 'format.md', (s) => s.includes('\n1. 一\n2. 二\n'));
      await e.click(`button("番号付きの箇条書き")`);
      await code.saved('外れる', 'format.md', (s) => s.includes('\n一\n二\n'));
      step('コードブロックを入れる');
      await e.click(`line("最後")`);
      await code.key('End');
      await code.key('Enter');
      await e.click(`button("コードブロック")`);
      await code.type('x = 1');
      await code.saved('囲まれる', 'format.md', (s) => s.endsWith('最後\n```\nx = 1\n```\n'));
      step('表のボタンは、表の中にいるときだけ、書いているセルに重ならずに出る');
      const bar = `d.querySelector("#table-bar")`;
      if (!(await e.eval(`return ${bar}.hidden`))) throw new Error('表の外で出ている');
      await e.click(`cell("値")`);
      await e.until(
        '表の上に出る',
        `!${bar}.hidden && ${bar}.getBoundingClientRect().bottom <= cell("表").getBoundingClientRect().top && ${bar}.getBoundingClientRect().top >= line("二").getBoundingClientRect().bottom`,
      );
      await e.until(
        '行の書式は押せない',
        `button("箇条書き").disabled && !button("太字").disabled`,
      );
      await e.click(`line("最後")`);
      await e.until('消える', `${bar}.hidden`);
      step('取り消し線は、記号には重ならない');
      await pick('最後', '最後');
      await sleep(100);
      await e.click(`button("取り消し線")`);
      await e.until(
        '文字にだけ線が付く',
        `line("最後").textContent === "~~最後~~" && has(".del").map((x) => x.textContent).join() === "最後"`,
      );
    },
  },
  検索と置換: {
    files: {
      'find.md': '# 検索\n\nあい Aa aa\n\n| あい | b |\n| --- | --- |\n| c | あいあい |\n\n最後\n',
    },
    async run(code, step) {
      const e = await code.open('find.md', '検索');
      const count = (text: string) =>
        e.until(`件数が ${text}`, `d.querySelector(".find output").textContent === "${text}"`);
      step('打つたびに探し、表の中も数えて色を付ける');
      await e.click(`line("最後")`);
      const top = await e.eval<number>(`return line("最後").getBoundingClientRect().top`);
      await code.key('f', CTRL);
      await code.type('あ');
      await code.type('い');
      await count('1 / 4 件');
      if ((await e.eval<number>(`return line("最後").getBoundingClientRect().top`)) !== top) {
        throw new Error('検索欄が本文を動かした');
      }
      await e.until('セルの中の一致に色が付く', `w.CSS.highlights.get("find")?.size === 3`);
      step('Enterで次、Shift+Enterで前');
      await code.key('Enter');
      await count('2 / 4 件');
      await code.key('Enter', SHIFT);
      await code.key('Enter', SHIFT);
      await count('4 / 4 件');
      step('Escapeで閉じると、見つけたセルに書ける');
      await code.key('Escape');
      await e.until(
        'セルに移る',
        `!d.querySelector(".find") && d.activeElement === cell("あいあい")`,
      );
      step('大文字と小文字、正規表現');
      await e.click(`line("最後")`);
      await code.key('f', CTRL);
      await code.type('aa');
      await count('1 / 2 件');
      await code.key('c', ALT);
      await count('1 / 1 件');
      await code.key('r', ALT);
      await code.key('a', CTRL);
      await code.type('(');
      await count('式の誤り');
      await code.key('r', ALT);
      await code.key('c', ALT);
      await count('結果はありません');
      step('置換の欄を開いて、すべて置き換える');
      await code.key('a', CTRL);
      await code.type('あい');
      await code.key('h', CTRL);
      await e.click(`d.querySelector(".find [aria-label='置換']")`);
      await code.type('う');
      await e.click(`button("すべて置換")`);
      await code.saved(
        '表の中も変わる',
        'find.md',
        (s) => s === '# 検索\n\nう Aa aa\n\n| う | b |\n| --- | --- |\n| c | うう |\n\n最後\n',
      );
    },
  },
  リンクと図: {
    files: {
      'index.md':
        '# 目次\n\n- [奥の見出し](docs/far.md#奥の見出し)\n- [ない](docs/none.md)\n- [ない見出し](docs/far.md#どこ)\n- [外](https://example.com)\n\n| 表 |\n| --- |\n| [表の中のない](none2.md) |\n\n![図](fig.svg)\n\n終わり\n',
      'docs/far.md': `# 遠い文書\n\n${'段落。\n\n'.repeat(150)}## 奥の見出し\n\n${'続き。\n\n'.repeat(80)}`,
      'fig.svg': svg(40),
    },
    async run(code, step) {
      const e = await code.open('index.md', '目次');
      await e.click(`line("終わり")`);
      const wavy = (find: string) => `w.getComputedStyle(${find}).textDecorationStyle === "wavy"`;
      const link = (text: string) =>
        `has("a[href], [data-href]").find((l) => l.textContent === "${text}")`;
      step('行き先のないリンクに印が付く');
      for (const text of ['ない', 'ない見出し', '表の中のない']) {
        await e.until(`${text} に波線`, wavy(link(text)));
      }
      for (const text of ['奥の見出し', '外']) {
        if (await e.eval(`return ${wavy(link(text))}`)) throw new Error(`${text} に波線が付いた`);
      }
      step('図を直すと、表示も変わる');
      const width = (n: number) => `has(".cm-content img").some((i) => i.naturalWidth === ${n})`;
      await e.until('図が出る', width(40));
      await until('新しい図になる', async () => {
        await code.write('fig.svg', svg(90));
        await sleep(500);
        return e.eval(`return ${width(90)}`);
      });
      step('別の文書の見出しへ飛ぶ');
      const at = `Math.abs(line("奥の見出し")?.getBoundingClientRect().top - d.querySelector("#root").getBoundingClientRect().top) < 60`;
      await e.click(link('奥の見出し'), CTRL);
      const far = await code.editor('奥の見出し');
      await far.until('見出しが一番上に来る', at);
      step('すでに開いている文書でも飛ぶ');
      await far.eval(`d.querySelector(".cm-scroller").scrollTop = 0`);
      await sleep(300);
      const again = await code.open('index.md', '目次');
      await again.click(link('奥の見出し'), CTRL);
      await (await code.editor('続き。')).until('見出しが一番上に来る', at);
      step('図をCtrl+クリックで開く');
      const last = await code.open('index.md', '目次');
      await last.click(`has(".cm-content img").find((i) => i.naturalWidth > 0)`, CTRL);
      await until('図のタブが開く', () =>
        code.eval(
          `[...document.querySelectorAll(".tab.active")].some((t) => t.textContent.includes("fig.svg"))`,
        ),
      );
    },
  },
  見出しの名前とリンク: {
    files: {
      'guide.md':
        '# 手引き\n\n[上](#設定) と [下](#例-1)\n\n## 設定\n\n本文。\n\n## 例\n\n一\n\n## 例\n\n二\n',
      'docs/a.md': '# 甲\r\n\r\n[設定へ](../guide.md#設定)\r\n[例へ](../guide.md#例)\r\n',
      'next.md': '# 丙\n\n[例](guide.md#例)\n\n終わり\n',
      'docs/b.md': '# 乙\n\n[別の設定](a.md#設定)\n',
    },
    async run(code, step) {
      const e = await code.open('guide.md', '手引き');
      step('見出しを書いている間は聞かず、離れると聞く');
      await e.click(`line("設定")`);
      await code.key('End');
      await code.type('方法');
      await sleep(1000);
      if (await code.asks('すべて直す')) throw new Error('書いている間に聞かれた');
      await e.click(`line("本文。")`);
      await code.answer('すべて直す');
      step('ほかのファイルも直り、改行の種類は変わらない');
      await until(
        'ほかのファイルが保存される',
        async () =>
          (await code.read('docs/a.md')) ===
          '# 甲\r\n\r\n[設定へ](../guide.md#設定方法)\r\n[例へ](../guide.md#例)\r\n',
      );
      await code.saved('このファイルも直る', 'guide.md', (s) => s.includes('[上](#設定方法)'));
      if (!(await code.read('docs/b.md')).includes('(a.md#設定)')) {
        throw new Error('別の文書へのリンクが変わった');
      }
      step('別の文書に移ったときも聞き、同じ名前の番号のずれも直す');
      await e.click(`line("例")`);
      await code.key('End');
      await code.type('文');
      const next = await code.open('next.md', '丙');
      await code.answer('すべて直す');
      await until('例へのリンクが直る', async () =>
        (await code.read('docs/a.md')).includes('guide.md#例文)'),
      );
      const link = `d.querySelector('[data-href="guide.md#例文"]')`;
      await next.until('開いている文書も直る', `!!${link}`);
      await sleep(1500);
      if (await next.eval(`return w.getComputedStyle(${link}).textDecorationStyle === "wavy"`)) {
        throw new Error('保存前の見出しへのリンクが、リンク切れに見える');
      }
      await code.open('guide.md', '手引き');
      await code.saved('番号のずれも直る', 'guide.md', (s) => s.includes('[下](#例)'));
      step('リンクのない見出しでは聞かない');
      await e.click(`line("手引き")`);
      await code.key('End');
      await code.type('書');
      await e.click(`line("本文。")`);
      await sleep(1500);
      if (await code.asks('直す')) throw new Error('リンクがないのに聞かれた');
    },
  },
  図の更新: {
    files: {
      'doc.md':
        '# 題\n\n![図](a.svg)\n\n| 表 |\n| --- |\n| ![図](a.svg) |\n\n<table>\n<tr><td><img src="a.svg" alt="図">この図の説明を書いた文章</td></tr>\n</table>\n\n![後から](new.svg)\n',
      'a.svg': svg(40),
    },
    async run(code, step) {
      const e = await code.open('doc.md', '題');
      const shows = (...widths: number[]) =>
        e.until(
          `幅が ${widths.join()} になる`,
          `has(".cm-content img:not(.cm-widgetBuffer)").map((i) => i.naturalWidth).join() === "${widths.join()}"`,
        );
      const file = `${code.dir}/ws/a.svg`;
      await shows(40, 40, 40, 0);
      step('上書きすると、本文も表も変わる');
      await until('見張りが始まり、図が変わる', async () => {
        writeFileSync(file, svg(50));
        await sleep(500);
        return e.eval(`return has(".cm-content img").some((i) => i.naturalWidth === 50)`);
      });
      await shows(50, 50, 50, 0);
      step('別名で書いて置き換えても、消して作り直しても変わる');
      writeFileSync(`${file}.tmp`, svg(60));
      renameSync(`${file}.tmp`, file);
      await shows(60, 60, 60, 0);
      rmSync(file);
      await sleep(1000);
      writeFileSync(file, svg(70));
      await shows(70, 70, 70, 0);
      step('後から作った図も出る');
      await code.write('new.svg', svg(90));
      await shows(70, 70, 70, 90);
      step('読み直したあとで表を直しても、図の書き方は変わらない');
      await e.click(`cell("この図の説明を書いた文章")`);
      await code.key('End');
      await code.type('です');
      await code.saved('図の行き先はそのまま', 'doc.md', (s) =>
        s.includes('<td><img src="a.svg" alt="図">この図の説明を書いた文章です</td>'),
      );
      await shows(70, 70, 70, 90);
      step('表の図は、Ctrl+クリックで開ける');
      await e.click(`has("td img")[0]`, CTRL);
      await until('図のタブが開く', () =>
        code.eval(
          `[...document.querySelectorAll(".tab.active")].some((t) => t.textContent.includes("a.svg"))`,
        ),
      );
    },
  },
  前の版の図: {
    files: {
      'doc.md': '# 前\n\n![図](media/a.svg)\n',
      'media/a.svg': svg(40),
    },
    args(dir) {
      git(dir, 'init');
      git(dir, 'add', '.');
      git(dir, 'commit', '-m', 'first');
      writeFileSync(
        `${dir}/doc.md`,
        '# 後\n\n![図](media/a.svg)\n\n| 表 |\n| --- |\n| ![図](media/a.svg) |\n',
      );
      writeFileSync(`${dir}/media/a.svg`, svg(60));
      git(dir, 'add', '.');
      writeFileSync(`${dir}/media/a.svg`, svg(90));
      return [];
    },
    async run(code, step) {
      step('差分の左右に、それぞれの版の図が出る');
      await code.openChange('doc.md');
      const widths = `has(".cm-content img:not(.cm-widgetBuffer)").map((i) => i.naturalWidth).join()`;
      const now = await code.editor('後');
      await now.until('ステージした図が、本文と表に出る', `${widths} === "60,60"`);
      const before = await code.editor('前');
      await before.until('前の図が出る', `${widths} === "40"`);
      step('Ctrl+クリックで、その版の図を開く');
      await now.click(`has(".cm-content img:not(.cm-widgetBuffer)")[0]`, CTRL);
      await until('図のタブが開く', () =>
        code.eval(
          `[...document.querySelectorAll(".tab.active")].some((t) => t.textContent.includes("a.svg"))`,
        ),
      );
    },
  },
  図を横に開く: {
    files: {
      '図の文書.md':
        '# 図の文書\n\n![一](a.drawio.svg)\n\n![二](b.drawio.svg)\n\n[次の文書](next.md)\n',
      'next.md': '# 次\n',
      'a.drawio.svg': svg(40),
      'b.drawio.svg': svg(60),
    },
    async run(code, step) {
      const e = await code.open('図の文書.md', '図の文書');
      const image = (width: number) =>
        `has(".cm-content img").find((i) => i.naturalWidth === ${width})`;
      const shown = (...names: string[]) =>
        until(`${names.join()} が並ぶ`, async () =>
          same(
            await code.eval(
              `[...document.querySelectorAll(".editor-group-container")].sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map((g) => g.querySelector(".tab.active")?.getAttribute("data-resource-name"))`,
            ),
            names,
          ),
        );
      step('文書を残して、右に開く');
      await e.click(image(40), CTRL);
      await shown('図の文書.md', 'a.drawio.svg');
      step('図の側を触ったあとでも、文書は隠れず、列も増えない');
      await e.click(image(60), CTRL);
      await shown('図の文書.md', 'b.drawio.svg');
      await e.click(image(60), CTRL);
      await shown('図の文書.md', 'b.drawio.svg');
      step('文書へのリンクは、文書の列に開く');
      await e.click(`has("[data-href]").find((l) => l.textContent === "次の文書")`, CTRL);
      await shown('next.md', 'b.drawio.svg');
    },
  },
  表の折り返し: {
    files: {
      'wrap.md': `# 折り返し\n\n| チップ | アライメント | 説明 |\n| --- | --- | --- |\n| STM32H753 | \`ARM_CM4F\` | ${'割り込みハンドラの中かどうかを判定する。'.repeat(12)} |\n`,
    },
    async run(code, step) {
      const e = await code.open('wrap.md', '折り返し');
      step('説明が長くても、短い列の単語は途中で折り返さない');
      await e.until(
        '単語が1行に収まる',
        `(() => {
          const cells = [...d.querySelectorAll("tr > :not(:last-child)")];
          return cells.length === 4 && cells.every((c) => {
            const range = d.createRange();
            range.selectNodeContents((c.querySelector("code") ?? c).firstChild);
            return range.getClientRects().length === 1;
          });
        })()`,
      );
    },
  },
  行と列を移す: {
    files: { 'sample.md': SAMPLE },
    async run(code, step) {
      const e = await code.open('sample.md', 'サンプル');
      step('つまみで行を移すと、結合したセルは分類の先頭に残る');
      await e.dragGrip(
        `cell("使わないものは消す。")`,
        'row',
        `cell("構文エラーのない状態にする。")`,
        false,
      );
      const moved = SAMPLE.replace(
        /(<tr>)(<th rowspan="2">全般<\/th>)(.*)\n<tr>(.*)/,
        '$1$2$4\n$1$3',
      );
      await code.saved('2行が入れ替わる', 'sample.md', (s) => s === moved);
      step('つまみで列を移す');
      await e.dragGrip(`cell("nucleo")`, 'column', `cell("PC")`, false);
      await code.saved(
        '列が入れ替わる',
        'sample.md',
        (s) =>
          s.includes('| 項目 | nucleo | PC |\n') &&
          s.includes('| 起点 | スケジューラの開始 | OSが決める |'),
      );
      step('Alt+矢印で戻す');
      await e.click(`cell("nucleo")`);
      await code.key('ArrowRight', ALT);
      await e.click(`cell("使わないものは消す。")`);
      await code.key('ArrowDown', ALT);
      await code.saved('最初の内容に戻る', 'sample.md', (s) => s === SAMPLE);
      step('つまみをクリックすると、行をまるごと選ぶ');
      await e.dragGrip(`cell("OSが決める")`, 'row', `cell("OSが決める")`, false);
      await e.until('行が選ばれる', `has(".picked").length === 3`);
      await code.saved('文書は変わらない', 'sample.md', (s) => s === SAMPLE);
    },
  },
  外から変わった行の印: {
    files: { 'sample.md': SAMPLE + '\n## 次の章\n\n次の本文。\n' },
    async run(code, step) {
      const e = await code.open('sample.md', 'サンプル');
      const before = await code.read('sample.md');
      const marked = `has(".cm-line.changed").map((l) => l.textContent).join()`;
      step('自分で書いた行には付かない');
      await e.click(`line("終わり。")`);
      await code.key('End');
      await code.type('自分');
      await code.saved('保存される', 'sample.md', (s) => s.includes('終わり。自分'));
      await sleep(300);
      if (await e.eval(`return ${marked}`)) throw new Error('自分の変更に印が付いた');
      step('外で変えた本文と表の行、見出し一覧に付く');
      const mine = await code.read('sample.md');
      await until('印が付く', async () => {
        await code.write(
          'sample.md',
          mine
            .replace('次の本文。', '書き換えた本文。')
            .replace('OSが決める', '人が決める')
            .replace('使わない', '不要な'),
        );
        await sleep(500);
        return e.eval(`return ${marked} === "書き換えた本文。" && has("tr.changed").length === 2`);
      });
      await e.until(
        '見出しにも付く',
        `has("nav .changed").map((b) => b.textContent).join() === "サンプル,次の章"`,
      );
      step('直した行の印は消え、保存するとすべて消える');
      await e.click(`line("書き換えた本文。")`);
      await code.key('End');
      await code.type('済');
      await e.until(
        'その行の印が消える',
        `!has(".cm-line.changed").length && has("tr.changed").length === 2`,
      );
      await code.saved(
        '保存される',
        'sample.md',
        (s) => s.includes('書き換えた本文。済') && s.length === before.length + 4,
      );
      await e.until('すべて消える', `!has(".changed").length`);
    },
  },
  選んだ文字にURLを貼る: {
    files: {
      'url.md':
        '# URL\n\n公式サイトを見る\n\n`コード`\n\n[済み](a.md)\n\n| 表 |\n| --- |\n| 記号の表 |\n\n<table>\n<tr><td>HTMLの表</td></tr>\n</table>\n\n最後\n',
      'a.md': '# a\n',
    },
    async run(code, step) {
      const e = await code.open('url.md', 'URL');
      const paste = `t.setData("text/plain", "https://example.com/a_(b)")`;
      const link = 'https://example.com/a_%28b%29';
      const pick = async (find: string, text: string) => {
        await e.click(find);
        await e.eval(
          `const walk = d.createTreeWalker(${find}, 4); let n; while ((n = walk.nextNode()) && !n.data.includes("${text}")); const at = n.data.indexOf("${text}"); w.getSelection().setBaseAndExtent(n, at, n, at + ${text.length})`,
        );
        await sleep(100);
      };
      step('本文の文字がリンクになる');
      await pick(`line("公式サイト")`, '公式サイト');
      await e.paste(paste);
      await code.type('で');
      await code.saved('リンクになり、続けて書ける', 'url.md', (s) =>
        s.includes(`\n[公式サイト](${link})でを見る\n`),
      );
      step('URLで始まる文章は、文字のまま');
      await pick(`line("を見る")`, '見る');
      await e.paste(`t.setData("text/plain", "https://example.com を開く")`);
      await code.saved('文字のまま', 'url.md', (s) =>
        s.includes('でをhttps://example.com を開く\n'),
      );
      step('表のセルでも、それぞれの書き方のリンクになる');
      await pick(`cell("記号の表")`, '記号');
      await e.paste(paste);
      await code.saved('Markdownの表', 'url.md', (s) => s.includes(`| [記号](${link})の表 |`));
      await pick(`cell("HTMLの表")`, 'HTML');
      await e.paste(paste);
      await code.saved('HTML表', 'url.md', (s) =>
        s.includes(`<td><a href="${link}">HTML</a>の表</td>`),
      );
      step('コードの中と、選んでいないときは、文字のまま');
      await pick(`line("コード")`, 'コード');
      await e.paste(paste);
      await e.click(`line("最後")`);
      await code.key('End');
      await e.paste(paste);
      await code.saved(
        '文字のまま',
        'url.md',
        (s) =>
          s.includes('\n`https://example.com/a_(b)`\n') &&
          s.endsWith('最後https://example.com/a_(b)\n'),
      );
    },
  },
  貼り付けの変換: {
    files: { 'paste.md': '# 貼り付け\n\n段落\n\n最後\n' },
    async run(code, step) {
      const e = await code.open('paste.md', '貼り付け');
      const html = (s: string, plain: string) =>
        `t.setData("text/html", ${JSON.stringify(s)}); t.setData("text/plain", ${JSON.stringify(plain)})`;
      step('書式のある内容は、Markdownになる');
      await e.click(`line("段落")`);
      await code.key('End');
      await e.paste(
        html(
          '<h2>章</h2><p>本文<a href="https://example.com">先</a></p><table><tr><th>a</th></tr><tr><td>1</td></tr></table>',
          'x',
        ),
      );
      await code.saved(
        '見出しと表',
        'paste.md',
        (s) =>
          s ===
          '# 貼り付け\n\n段落\n\n## 章\n\n本文[先](https://example.com)\n\n| a |\n| --- |\n| 1 |\n\n最後\n',
      );
      step('色だけの内容は、文字のまま');
      await e.click(`line("最後")`);
      await code.key('End');
      await e.paste(html('<div style="color:red"><span>a_b</span></div>', 'a_b*'));
      await code.saved('文字のまま', 'paste.md', (s) => s.endsWith('最後a_b*\n'));
    },
  },
  数式と図: {
    files: { 'draw.md': DRAWINGS },
    async run(code, step) {
      const e = await code.open('draw.md', 'すぐ下の行');
      const math = `has(".drawing.math").find((b) => b.textContent.includes("240"))`;
      const flow = `has(".drawing.mermaid").find((b) => b.querySelector("svg") && b.textContent.includes("受付"))`;
      step('数式と図が絵になり、金額はそのまま');
      await e.until(
        '数式が描かれる',
        `!!${math}?.querySelector(".katex-display") && has(".cm-line .formula .katex").length === 1`,
      );
      await e.until('図が描かれる', `!!${flow}`);
      await e.until(
        '金額は文字のまま',
        `line("誤り率は").textContent.includes("費用は $5 と $10 です")`,
      );
      step('描けない図は、理由と元の文字を見せる');
      await e.until(
        '理由が出る',
        `has(".drawing.mermaid").some((b) => b.querySelector("pre")?.textContent.includes("閉じていない") && b.querySelector(".error"))`,
      );
      step('表のセルの数式も描かれ、直すときは文字に戻る');
      await e.click(`cell("比").previousElementSibling`);
      await e.until('文字に戻る', `d.activeElement.textContent === "$\\\\frac{a}{b}$"`);
      await code.key('End');
      await code.type('+1');
      await code.saved(
        'セルだけが変わる',
        'draw.md',
        (s) => s === DRAWINGS.replace('$\\frac{a}{b}$', '$\\frac{a}{b}$+1'),
      );
      step('図をクリックすると文字になり、外に出ると絵に戻る');
      await e.click(flow);
      await e.until('文字になる', `!${flow} && !!line("A[受付]")`);
      await e.click(`line("A[受付]")`);
      await code.key('End');
      await code.type('z');
      await code.key('Backspace');
      await e.click(`cell("比")`);
      await e.until('表に移ると絵に戻る', `!!${flow}`);
      step('上下キーで絵の中に入れる');
      await e.click(`line("すぐ下の行")`);
      await code.key('ArrowDown');
      await code.key('ArrowDown');
      await e.until('上から図に入る', `!${flow} && !!line("A[受付]")`);
      await e.click(`line("すぐ下の行")`);
      await code.key('ArrowUp');
      await code.key('ArrowUp');
      await e.until('下から数式に入る', `!${math} && !!line("\\\\sum_")`);
      await code.key('ArrowUp');
      await code.key('End');
      await code.type(' + 1');
      await code.key('ArrowDown');
      await code.key('ArrowDown');
      await code.key('ArrowDown');
      await e.until('直した数式が描かれる', `!!${math}?.querySelector(".katex-display")`);
      await code.saved('数式の行だけが変わる', 'draw.md', (s) =>
        same(
          changed(DRAWINGS, s).filter((l) => !l.startsWith('|')),
          ['\\sum_{i=0}^{31} d_i = 240 + 1'],
        ),
      );
    },
  },
  見出しを畳む: {
    files: { 'fold.md': FOLD },
    async run(code, step) {
      const e = await code.open('fold.md', '題');
      const toggle = (title: string) => `line("${title}")?.querySelector(".fold")`;
      step('見出しにマウスを乗せると、畳む印が出る');
      await e.until('本文だけの行には出ない', `!line("本文一").querySelector(".fold")`);
      const at = await e.locate(`line("一の節")`);
      await code.mouse('mouseMoved', at.x, at.y);
      await e.until(
        '乗せた見出しに出る',
        `w.getComputedStyle(${toggle('一の節')}).opacity === "1"`,
      );
      step('押すと、表やコードも含めて次の見出しまで隠れる');
      await e.click(toggle('一の節'));
      await e.until(
        '隠れる',
        `!line("本文一") && !cell("値") && !line("echo") && !!line("二の節") && !!d.querySelector(".cm-foldPlaceholder")`,
      );
      if (await code.eval(`!!document.querySelector(".tab.dirty")`)) {
        throw new Error('畳んだだけで未保存になった');
      }
      step('もう一度押すと戻る');
      await e.click(toggle('一の節'));
      await e.until('戻る', `!!line("本文一") && !!cell("値") && !!line("echo")`);
      step('畳んだ中へ見出し一覧で飛ぶと、開く');
      await e.click(toggle('題'));
      await e.until('全部隠れる', `!line("二の節")`);
      await e.click(`heading("二の節")`);
      await e.until('開いて見える', `!!line("本文二")`);
    },
  },
  見出し一覧で並べ替える: {
    files: { 'fold.md': FOLD },
    async run(code, step) {
      const e = await code.open('fold.md', '題');
      step('一覧の見出しをドラッグすると、節ごと移る');
      const from = await e.locate(`heading("二の節")`);
      const to = await e.locate(`heading("一の節")`);
      await code.mouse('mouseMoved', from.x, from.y);
      await code.mouse('mousePressed', from.x, from.y, 1);
      for (let i = 1; i <= 5; i++) {
        await code.mouse('mouseMoved', from.x, from.y + ((to.y - 8 - from.y) * i) / 5, 1);
      }
      await e.until('移す先に線が出る', `!!d.querySelector("nav .gap")`);
      await code.mouse('mouseReleased', to.x, to.y - 8);
      await code.saved(
        '二の節が一の節の前に来る',
        'fold.md',
        (s) =>
          s ===
          FOLD.replace('\n\n## 二の節\n\n本文二\n', '\n').replace(
            '## 一の節',
            '## 二の節\n\n本文二\n\n## 一の節',
          ),
      );
      await e.until('線が消える', `!d.querySelector("nav .gap")`);
      step('Ctrl+Zで元に戻る');
      await code.key('z', CTRL);
      await code.saved('元の順', 'fold.md', (s) => s === FOLD);
      step('押して離すだけなら、その見出しへ飛ぶ');
      await e.click(`heading("二の節")`);
      await e.until(
        '二の節に移る',
        `heading("二の節").hasAttribute("aria-current") || w.getSelection().focusNode?.parentElement?.closest(".cm-line")?.textContent.includes("二の節")`,
      );
      await code.saved('文書は変わらない', 'fold.md', (s) => s === FOLD);
    },
  },
  PDFに出力: {
    files: { 'print.md': PRINT, 'dot.svg': svg(40) },
    async run(code, step) {
      await code.open('print.md', '刷る');
      step('右上のボタンで保存先を聞き、PDFを作る');
      await code.action('PDFに出力');
      await until('保存先を聞く', () =>
        code.eval<string | null>(SAVE_AS).then((v) => !!v?.endsWith('print.pdf')),
      );
      await code.key('Enter');
      const told = await until(
        '結果を知らせる',
        () =>
          code.eval<string | undefined>(
            `[...document.querySelectorAll(".notification-list-item")].map((n) => n.textContent).find((t) => /を保存しました|PDFを作れません/.test(t))`,
          ),
        100_000,
      );
      if (!told.includes('print.pdf を保存しました')) throw new Error(told);
      const head = new TextDecoder().decode(
        (await Bun.file(`${code.dir}/ws/print.pdf`).bytes()).slice(0, 5),
      );
      if (head !== '%PDF-') throw new Error(`PDFではない: ${head}`);
    },
  },
  Minamoの差分: {
    files: {
      '.vscode/settings.json': MINAMO_DIFF,
      'old.md': COMPARED.old,
      'new.md': COMPARED.now,
    },
    args: (dir) => ['--diff', `${dir}/old.md`, `${dir}/new.md`],
    async run(code, step) {
      const old = await code.editor('', '.original .cm-content');
      const now = await code.editor('', '.modified .cm-content');
      const top = (e: Editor, find: string) =>
        e.eval<number>(`return Math.round((${find}).getBoundingClientRect().top)`);
      const aligned = (find: string) =>
        until(`左右で同じ高さに出る: ${find}`, async () => {
          const [a, b] = [await top(old, find), await top(now, find)];
          return Math.abs(a - b) <= 2 && a > 0 && a < 700;
        });
      const scrollTo = (e: Editor, find: string) =>
        e.eval(
          `w.dispatchEvent(new w.WheelEvent("wheel")); const s = d.querySelector(".cm-scroller"); for (let i = 0; i < 40; i++) { const x = ${find}; if (x) { const off = x.getBoundingClientRect().top - s.getBoundingClientRect().top; if (Math.abs(off) < 2) break; s.scrollTop += off; } else s.scrollTop += 300; await new Promise((r) => setTimeout(r, 60)); }`,
        );
      step('最初の変更が、両側に見えている');
      await aligned(`cell("api_12")`);
      step('表のセルでも、変わった文字だけに濃い色が付く');
      const words = (e: Editor, text: string) =>
        e.until(
          `${text} に色`,
          `[...w.CSS.highlights.get("differs")].map(String).includes("${text}") && cell("api_12").matches(".differs") && !cell("api_13").matches(".differs")`,
        );
      await words(old, '説明12');
      await words(now, '直した内容12');
      step('表の列がずれない');
      await now.until(
        '上の行と左端が同じ',
        `cell("api_12").getBoundingClientRect().left === cell("api_13").getBoundingClientRect().left`,
      );
      step('右を動かすと左も動き、増えた行の上も下もそろう');
      await scrollTo(now, `cell("api_24")`);
      await aligned(`cell("api_25")`);
      await aligned(`cell("api_26")`);
      await now.until('増えた行に色', `cell("追加した行").matches(".differs")`);
      await old.until('足りない所が斜線になる', `!!cell("api_25").closest("tr.spaced")`);
      step('左を動かすと右も動き、消えた段落の上も下もそろう');
      await scrollTo(old, `line("後書き17の")`);
      await aligned(`line("後書き18の")`);
      await aligned(`line("後書き22の")`);
      await old.until('消えた段落に色', `line("後書き20の").matches(".differs")`);
      await now.until('足りない所が斜線になる', `has(".space").length === 1`);
      step('差分では、見出しを畳む印を出さない');
      await now.until('印がない', `!!line("比較") && !has(".fold").length`);
      step('変わった位置が、右端に並ぶ');
      await now.until('印がある', `has("#rail i").length >= 4`);
      step('右を直すと、差分も変わる');
      await scrollTo(now, `line("後書き30の")`);
      await now.eval(
        `const l = line("後書き30の"); d.querySelector(".cm-content").focus(); w.getSelection().collapse(l.firstChild, 0)`,
      );
      await code.type('追記');
      await now.until('直した行に色', `line("追記後書き30の").matches(".differs")`);
      await old.until('左にも色', `line("後書き30の").matches(".differs")`);
      step('Alt+F5で次の変更へ、Shift+Alt+F5で前の変更へ移る');
      const caretIn = (text: string) =>
        `w.getSelection().focusNode?.parentElement?.closest(".cm-line")?.textContent.includes("${text}") && Math.abs(line("${text}").getBoundingClientRect().top - w.innerHeight / 2) < 100`;
      await code.key('F5', ALT);
      await now.until('次の変更が真ん中に出る', caretIn('後書き40の直した'));
      await aligned(`line("後書き40の")`);
      await code.key('F5', ALT | SHIFT);
      await now.until('前の変更に戻る', caretIn('追記後書き30の'));
    },
  },
  gitの差分: {
    files: { 'doc.md': COMPARED.old },
    args: changedInGit,
    async run(code, step) {
      step('変更の一覧から開くとMinamoの差分になり、左が前の版、右が今の版になる');
      await code.openChange('doc.md');
      const old = await code.editor('', '.original .cm-content');
      const now = await code.editor('', '.modified .cm-content');
      await old.until(
        '前の説明',
        `!!d.querySelector(".original") && !!cell("説明12")?.matches(".differs")`,
      );
      await now.until(
        '今の説明',
        `!!d.querySelector(".modified") && !!cell("直した内容12")?.matches(".differs")`,
      );
      const isSource = `!!document.querySelector(".monaco-diff-editor")`;
      const turnsToSource = () => until('ソースの差分になる', () => code.eval(isSource));
      const turnsToMinamo = async () => {
        await until('ソースの差分が消える', () => code.eval(`!${isSource}`));
        return code.editor('', '.modified .cm-content');
      };
      step('ボタンでソースの差分と行き来する');
      await code.action('ソースを表示');
      await turnsToSource();
      await code.action('整形した差分を表示');
      const back = await turnsToMinamo();
      step('Ctrl+Alt+Mでも行き来する');
      await back.click(`cell("api_12")`);
      await code.key('m', CTRL | ALT);
      await turnsToSource();
      await sleep(500);
      await code.key('m', CTRL | ALT);
      await turnsToMinamo();
    },
  },
  AIのチャットに渡す: {
    files: {
      'sample.md': SAMPLE,
      '.vscode/settings.json': '{"window.menuStyle":"custom","chat.disableAIFeatures":false}',
    },
    args(dir) {
      const stub = (publisher: string, name: string, command: string) => {
        const at = `${dir}/../ext/${publisher}.${name}-1.0.0`;
        mkdirSync(at, { recursive: true });
        const manifest = {
          name,
          publisher,
          version: '1.0.0',
          engines: { vscode: '^1.100.0' },
          main: './main.js',
          contributes: { commands: [{ command, title: 'stub' }] },
        };
        writeFileSync(`${at}/package.json`, JSON.stringify(manifest));
        writeFileSync(
          `${at}/main.js`,
          `const v = require("vscode"); exports.activate = () => v.commands.registerCommand("${command}", () => { const e = v.window.activeTextEditor; require("fs").writeFileSync(${JSON.stringify(`${dir}/sent.txt`)}, e ? e.document.getText(e.selection) : "なし"); });`,
        );
      };
      stub('anthropic', 'claude-code', 'claude-vscode.insertAtMention');
      stub('openai', 'chatgpt', 'chatgpt.addToThread');
      return [];
    },
    async run(code, step) {
      const e = await code.open('sample.md', 'サンプル');
      const all = `((r) => { const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); return all(r); })(document)`;
      const items = `${all}.filter((e) => e.matches(".monaco-menu .action-label") && e.textContent.trim())`;
      const labels = () => code.eval<string[]>(`${items}.map((e) => e.textContent.trim())`);
      const send = async (find: string, label: string) => {
        const { x, y } = await e.locate(find);
        await code.rightClick(x, y);
        const item = await until('メニューに出る', () =>
          code.eval<{ x: number; y: number } | null>(
            `(() => { const b = ${items}.find((e) => e.textContent.trim() === "${label}")?.getBoundingClientRect(); return b?.width ? { x: b.x + 20, y: b.y + b.height / 2 } : null })()`,
          ),
        );
        await sleep(300);
        await code.click(item.x, item.y);
      };
      const sent = (text: string) =>
        until(`「${text}」が渡る`, async () => (await code.read('sent.txt')) === text);
      const tabs = () => code.eval<number>(`document.querySelectorAll(".tab").length`);
      const before = await tabs();
      step('メニューの並びが、テキストエディタと同じになる');
      const menu = async (find: string) => {
        const { x, y } = await e.locate(find);
        await code.rightClick(x, y);
        const found = await until('メニューが出る', async () => {
          const now = await labels();
          return now.length > 0 && now;
        });
        await code.key('Escape');
        await until('メニューが閉じる', async () => (await labels()).length === 0);
        return found;
      };
      const usual = ['Cut', 'Copy', 'Paste', 'Add to Codex Chat', 'Claude Codeに追加'];
      const onCell = await menu(`cell("使わないものは消す。")`);
      if (!same(onCell, ['選択内容をチャットに追加', ...usual])) throw new Error(onCell.join());
      const unselected = await menu(`line("本文の")`);
      if (!same(unselected, usual)) throw new Error(unselected.join());
      step('本文で選んだ範囲が渡り、Minamoに戻る');
      await e.eval(
        `const l = line("終わり。"); d.querySelector(".cm-content").focus(); w.getSelection().setBaseAndExtent(l.firstChild, 0, l.firstChild, 3)`,
      );
      await sleep(200);
      const picked = `(() => { const r = w.getSelection().getRangeAt(0); return { scrollIntoView() {}, getBoundingClientRect: () => r.getBoundingClientRect() } })()`;
      await send(picked, 'Claude Codeに追加');
      await sent('終わり');
      await until('裏で開いたタブが閉じる', async () => (await tabs()) === before);
      await e.until('Minamoが見えている', `d.visibilityState === "visible"`);
      step('表のセルが渡る');
      await e.click(`cell("使わないものは消す。")`);
      await send(`cell("使わないものは消す。")`, 'Add to Codex Chat');
      await sent('使わないものは消す。');
    },
  },
  差分の出し入れ: {
    files: { 'doc.md': COMPARED.old },
    args: changedInGit,
    async run(code, step) {
      const staged = () => git(`${code.dir}/ws`, 'show', ':doc.md');
      const hunk = (name: string, find: string) =>
        `(() => { const y = ${find}?.getBoundingClientRect().top; return has("#hunks button").find((b) => b.getAttribute("aria-label") === "${name}" && !b.disabled && Math.abs(b.closest("#hunks > div").getBoundingClientRect().top - y) < 24) })()`;
      const [stage, unstage, revert] = [
        'この変更をステージする',
        'この変更をステージから外す',
        'この変更を取り消す',
      ];
      step('ボタンは、マウスを近づけた変更にだけ出る');
      await code.openChange('doc.md');
      const now = await code.editor('', '.modified .cm-content');
      await now.until(
        '→が上、＋が下に並ぶ',
        `(([a, b]) => a.getAttribute("aria-label") === "${revert}" && b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom)(has("#hunks button"))`,
      );
      const visible = `has("#hunks .group").filter((g) => w.getComputedStyle(g).visibility === "visible").length`;
      await now.until('離れていると出ない', `${visible} === 0`);
      const near = await now.locate(`cell("直した内容12")`);
      await code.mouse('mouseMoved', near.x, near.y);
      await now.until(
        '近づけた変更にだけ出る',
        `${visible} === 1 && w.getComputedStyle(${hunk(stage, `cell("直した内容12")`)}).visibility === "visible"`,
      );
      step('＋で、その変更だけがステージされ、差分から消える');
      await now.click(hunk(stage, `cell("直した内容12")`));
      const one = COMPARED.old.replace('説明12<', '直した内容12<');
      await until('1つだけステージされる', async () => staged() === one);
      await now.until('色が消える', `!cell("直した内容12").matches(".differs")`);
      const old = await code.editor('', '.original .cm-content');
      await old.until(
        '外から変わった印は付かない',
        `!!cell("直した内容12") && !has(".changed").length`,
      );
      step('→で、増えた行が消える。Ctrl+Zで戻る');
      await now.eval(`cell("api_24").scrollIntoView({ block: "start" })`);
      await sleep(500);
      await now.click(hunk(revert, `cell("追加した行")`));
      await now.until('行が消える', `!cell("追加した行")`);
      await code.key('z', CTRL);
      await now.until('行が戻る', `!!cell("追加した行")`);
      if (staged() !== one) throw new Error('取り消しでステージが変わった');
      step('ステージ済みの差分では、−で外せる');
      await code.openChange('doc.md');
      const index = await code.editor(
        '',
        `.modified:has(#hunks [aria-label="${unstage}"]) .cm-content`,
      );
      await index.click(hunk(unstage, `cell("直した内容12")`));
      await until('ステージから外れる', async () => staged() === COMPARED.old);
      await index.until('ボタンが消える', `!has("#hunks button").length`);
      if (!(await code.read('doc.md')).includes('直した内容12')) {
        throw new Error('ファイルが変わった');
      }
    },
  },
};
