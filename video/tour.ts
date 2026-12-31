import type { Recorder } from './recorder';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ALT, CTRL, git, SHIFT, sleep, until, type VSCode } from '../vscode-driver/vscode';

export interface Scene {
  files: Record<string, string>;
  args?: (dir: string) => string[];
  open?: [name: string, text: string];
  play: (code: VSCode, recorder: Recorder) => Promise<void>;
}

const NOTES = `# 京都の旅

1泊2日の **ゆっくり** した旅。

持っていく物

カメラ
折りたたみ傘

晴れたら歩く
`;

const PLAN = `# 旅のしおり

<table>
<tr><th>日</th><th>時刻</th><th>場所</th></tr>
<tr><td>1日目</td><td>10:00</td><td>清水寺</td></tr>
<tr><td></td><td>14:00</td><td>錦市場</td></tr>
<tr><td>2日目</td><td>9:00</td><td>嵐山</td></tr>
</table>
`;

const LINKS = `# 旅の記録

地図は [ここ](map.md) にある。

泊まる所は

公式サイトも見る

着いた日の写真

次の日
`;

const HOTEL = `# 宿

${'駅から歩いて5分。\n\n'.repeat(3)}## 夕食

18時から。
`;

const DRAWINGS = `# 計算と図

一人あたりは $\\frac{a + b}{n}$ 円。

$$
\\sum_{i=1}^{n} p_i x_i
$$

\`\`\`mermaid
flowchart LR
  A[京都駅] --> B[清水寺] --> C[宿]
\`\`\`

![道順](route.drawio.svg)
`;

const ROUTE = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="90" font-family="sans-serif" font-size="18" text-anchor="middle"><rect width="420" height="90" fill="#fff"/><g fill="#dae8fc" stroke="#6c8ebf"><rect x="10" y="22" width="110" height="46" rx="6"/><rect x="155" y="22" width="110" height="46" rx="6"/><rect x="300" y="22" width="110" height="46" rx="6"/></g><path d="M120 45h35M265 45h35" stroke="#333" stroke-width="2"/><g fill="#222"><text x="65" y="51">駅</text><text x="210" y="51">寺</text><text x="355" y="51">宿</text></g></svg>`;

const DAY = (name: string) =>
  `## ${name}\n\n${name}は嵐山へ行く。\n\n- 朝: 竹林\n- 昼: 嵐山の川沿い\n- 夜: 宿\n`;
const LONG = `# 五日間の旅\n\n${['一日目', '二日目', '三日目', '四日目', '五日目'].map(DAY).join('\n')}\n| 日 | 行き先 |\n| --- | --- |\n| 予備 | 嵐山 |\n`;

const CHANGED = `# 予定

朝は9時に集まる。

| 係 | 名前 |
| --- | --- |
| 切符 | 田中 |
| 地図 | 鈴木 |

昼は川沿いで食べる。
`;

const BRING = `# 持ち物

> [!WARNING]
> 雨の予報。傘を忘れない。

宿のWi-Fiにつなぐ:

\`\`\`sh
nmcli dev wifi connect kyoto-inn
\`\`\`
`;

const PRINTED = `# 旅のしおり

> [!TIP]
> 集合は京都駅の中央口。

| 日 | 行き先 |
| --- | --- |
| 1日目 | 清水寺 |
| 2日目 | 嵐山 |

\`\`\`mermaid
flowchart LR
  A[京都駅] --> B[清水寺] --> C[宿]
\`\`\`
`;

const SAVE_PDF = `(() => { const q = document.querySelector(".quick-input-widget"); return !!q && q.style.display !== "none" && q.querySelector("input:not([type=checkbox])").value.endsWith(".pdf"); })()`;

const PHOTO = `const c = d.createElement("canvas"); c.width = 420; c.height = 170; const g = c.getContext("2d"); const sky = g.createLinearGradient(0, 0, 0, 170); sky.addColorStop(0, "#f6a55f"); sky.addColorStop(1, "#fde3b5"); g.fillStyle = sky; g.fillRect(0, 0, 420, 170); g.fillStyle = "#fff4dc"; g.beginPath(); g.arc(310, 62, 26, 0, 7); g.fill(); for (const [color, points] of [["#7d8fb3", [0, 120, 110, 50, 230, 130, 330, 80, 420, 125]], ["#3f5878", [0, 150, 90, 105, 200, 150, 300, 110, 420, 155]]]) { g.fillStyle = color; g.beginPath(); g.moveTo(0, 170); for (let i = 0; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]); g.lineTo(420, 170); g.fill(); } t.items.add(new w.File([await new Promise((r) => c.toBlob(r))], "image.png", { type: "image/png" }))`;

const SAVE_AS = `(() => { const q = document.querySelector(".quick-input-widget"); return !!q && q.style.display !== "none" && q.querySelector("input:not([type=checkbox])").value.startsWith("assets/"); })()`;

const pick = (from: string, to: string) =>
  `const text = (t) => d.createTreeWalker(line(t), 4).nextNode(); w.getSelection().setBaseAndExtent(text("${from}"), 0, text("${to}"), ${to.length})`;

export const scenes: Record<string, Scene> = {
  文章を書く: {
    files: { '旅行.md': NOTES },
    open: ['旅行.md', '京都の旅'],
    async play(code, recorder) {
      const e = await code.editor('京都の旅');
      await recorder.say('カーソルを置いた所だけ、Markdownの記号が見えます');
      await e.click(`has(".strong").find((s) => s.textContent.includes("ゆっくり"))`);
      await e.until('記号が見える', `line("ゆっくり").textContent.includes("**ゆっくり**")`);
      await sleep(1200);
      await recorder.say('見出しの大きさは、一覧から選びます');
      await e.click(`line("持っていく物")`);
      await e.click(`button("見出しの大きさ")`);
      await sleep(500);
      await e.click(`button("見出し2")`);
      await sleep(600);
      await recorder.say('選んだ行を、チェックリストにします');
      await e.click(`line("カメラ")`);
      await e.eval(pick('カメラ', '折りたたみ傘'));
      await sleep(500);
      await e.click(`button("チェックリスト")`);
      await e.click(`line("晴れたら歩く")`);
      await e.click(`has(".cm-content input[type=checkbox]")[0]`);
      await sleep(600);
      await recorder.say('Ctrl+B で太字にします');
      await e.eval(pick('晴れたら歩く', '晴れたら'));
      await sleep(400);
      await code.key('b', CTRL);
      await sleep(600);
      await code.saved(
        '書いたとおりになる',
        '旅行.md',
        (s) =>
          s.includes('\n## 持っていく物\n') &&
          s.includes('- [x] カメラ\n- [ ] 折りたたみ傘\n') &&
          s.includes('**晴れたら**歩く'),
      );
    },
  },
  表を直す: {
    files: { 'しおり.md': PLAN },
    open: ['しおり.md', '旅のしおり'],
    async play(code, recorder) {
      const e = await code.editor('旅のしおり');
      await recorder.say('HTML表も、セルをその場で直せます');
      await e.click(`cell("清水寺")`);
      await code.key('End');
      await recorder.write('と茶わん坂');
      await sleep(500);
      await recorder.say('行や列は、表の上のボタンで足します');
      await e.click(`cell("嵐山")`);
      await e.click(`button("行を下に追加")`);
      await recorder.write('金閣寺');
      await sleep(500);
      await recorder.say('セルを選んで、結合します');
      await e.click(`cell("1日目")`);
      await e.click(`cell("1日目").closest("tr").nextElementSibling.cells[0]`, SHIFT);
      await sleep(400);
      await e.click(`button("セルを結合")`);
      await sleep(600);
      await recorder.say('つまみを引いて、列や行を動かします');
      await e.dragGrip(`cell("場所")`, 'column', `cell("時刻")`, false);
      await sleep(900);
      await code.saved(
        '表が直る',
        'しおり.md',
        (s) =>
          s.includes('<td rowspan="2">1日目</td><td>清水寺と茶わん坂</td><td>10:00</td>') &&
          s.includes('<td>金閣寺</td>'),
      );
    },
  },
  '表を作る・貼り付ける': {
    files: { '費用.md': '# 費用\n\n内訳\n\n参考\n' },
    open: ['費用.md', '費用'],
    async play(code, recorder) {
      const e = await code.editor('費用');
      await recorder.say('表は、ボタンで入れます');
      await e.click(`line("内訳")`);
      await e.click(`button("表を入れる")`);
      await sleep(400);
      await e.click(`button("表")`);
      await recorder.write('品目');
      await code.key('Tab');
      await recorder.write('金額');
      await sleep(400);
      await recorder.say('表計算ソフトのセルを、そのまま貼れます');
      await e.click(`has("td")[0]`);
      await e.paste(
        `t.setData("text/plain", "切符\\t2,800円\\t往復\\n宿\\t9,500円\\t1泊\\n食事\\t4,000円\\t")`,
      );
      await sleep(1200);
      await recorder.say('Webページの内容は、Markdownにして貼ります');
      await e.click(`line("参考")`);
      await code.key('End');
      await e.paste(
        `t.setData("text/html", "<h2>拝観料</h2><ul><li><b>清水寺</b> 500円</li><li>金閣寺 500円</li></ul>"); t.setData("text/plain", "拝観料")`,
      );
      await sleep(1200);
      await code.saved(
        '貼り付けられる',
        '費用.md',
        (s) =>
          /\| 切符 +\| 2,800円 +\| 往復 +\|/.test(s) &&
          s.includes('## 拝観料') &&
          s.includes('- **清水寺** 500円'),
      );
    },
  },
  リンクと画像: {
    files: { '記録.md': LINKS, 'hotel.md': HOTEL },
    open: ['記録.md', '旅の記録'],
    async play(code, recorder) {
      const e = await code.editor('旅の記録');
      await recorder.say('行き先のないリンクには、波線が付きます');
      await e.until(
        '波線が付く',
        `w.getComputedStyle(has("[data-href]").find((l) => l.textContent === "ここ")).textDecorationStyle === "wavy"`,
      );
      await sleep(900);
      await recorder.say('リンク先は、候補から選べます');
      await e.click(`line("泊まる所は")`);
      await code.key('End');
      await recorder.write('[この宿](hot');
      await e.until(
        '候補が出る',
        `d.querySelector(".cm-tooltip-autocomplete")?.textContent.includes("hotel.md")`,
      );
      await sleep(900);
      await code.key('Enter');
      await recorder.write(')');
      await sleep(400);
      await recorder.say('文字を選んでURLを貼ると、リンクになります');
      await e.click(`line("公式サイトも見る")`);
      await e.eval(pick('公式サイトも見る', '公式サイト'));
      await sleep(700);
      await e.paste(`t.setData("text/plain", "https://example.com/kyoto")`);
      await sleep(1200);
      await recorder.say('画像を貼ると、保存する場所と名前を聞きます');
      await e.click(`line("着いた日の写真")`);
      await code.key('End');
      await code.key('Enter');
      await code.key('Enter');
      await e.paste(PHOTO);
      await until('保存先を聞く', () => code.eval(SAVE_AS));
      await sleep(900);
      await recorder.write('山の夕日');
      await sleep(700);
      await code.key('Enter');
      await e.until('記号が入る', `!!line("![](assets/山の夕日.png)")`);
      await e.click(`line("次の日")`);
      await e.until('画像になる', `has(".cm-content img").some((i) => i.naturalWidth === 420)`);
      await sleep(900);
      await code.saved(
        '保存される',
        '記録.md',
        (s) =>
          s.includes('[この宿](hotel.md)') && s.includes('[公式サイト](https://example.com/kyoto)'),
      );
      await recorder.say('Ctrl+クリックで、リンク先を開きます');
      await e.click(`has("[data-href]").find((l) => l.textContent === "この宿")`, CTRL);
      await code.editor('駅から歩いて');
      await sleep(900);
    },
  },
  数式と図: {
    files: { '計算.md': DRAWINGS, 'route.drawio.svg': ROUTE },
    open: ['計算.md', '計算と図'],
    async play(code, recorder) {
      const e = await code.editor('計算と図');
      const flow = `has(".drawing.mermaid").find((b) => b.querySelector("svg"))`;
      await e.until('数式が描かれる', `has(".katex").length >= 2`);
      await e.until('図が描かれる', `!!${flow}`);
      await recorder.say('数式とmermaidの図は、描いた形で見えます');
      await sleep(900);
      await recorder.say('押すと、元の文字を直せます');
      await e.click(flow);
      await e.until('文字になる', `!!line("A[京都駅]")`);
      await e.click(`line("A[京都駅]")`);
      await code.key('End');
      await recorder.write(' --> D[夕食]');
      await sleep(400);
      await e.click(`line("一人あたりは")`);
      await e.until('描き直される', `${flow}?.textContent.includes("夕食")`);
      await sleep(1100);
      await code.saved('保存される', '計算.md', (s) => s.includes('C[宿] --> D[夕食]'));
      await recorder.say('draw.ioの図は、Ctrl+クリックで横に開きます');
      await e.click(`has(".cm-content img").find((i) => i.naturalWidth === 420)`, CTRL);
      await until('横に開く', () =>
        code.eval(
          `document.querySelectorAll(".editor-group-container").length === 2 && [...document.querySelectorAll(".tab.active")].some((t) => t.textContent.includes("route.drawio.svg"))`,
        ),
      );
      await sleep(1100);
    },
  },
  注意書きとコード: {
    files: { '持ち物.md': BRING },
    open: ['持ち物.md', '持ち物'],
    async play(code, recorder) {
      const e = await code.editor('持ち物');
      await e.until('箱になる', `!!d.querySelector(".alert-title")`);
      await recorder.say('GitHubの注意書きは、色の付いた箱で見せます');
      await sleep(900);
      await recorder.say('コードは、右上のボタンでコピーします');
      await e.click(`d.querySelector(".copy")`);
      await e.until('済みの印になる', `!!d.querySelector(".copy.done")`);
      await sleep(900);
    },
  },
  見出しと検索: {
    files: { '五日間.md': LONG },
    open: ['五日間.md', '五日間の旅'],
    async play(code, recorder) {
      const e = await code.editor('五日間の旅');
      await recorder.say('左の見出しを押すと、その場所へ移ります');
      await e.click(`heading("四日目")`);
      await sleep(900);
      await e.click(`heading("一日目")`);
      await sleep(700);
      await recorder.say('Ctrl+F の検索は、表の中も探します');
      await code.key('f', CTRL);
      await recorder.write('嵐山');
      await e.until('見つかる', `/ 11 件/.test(d.querySelector(".find output").textContent)`);
      await sleep(900);
      await recorder.say('Ctrl+H で、まとめて置き換えます');
      await code.key('h', CTRL);
      await e.click(`d.querySelector(".find [aria-label='置換']")`);
      await recorder.write('大原');
      await sleep(400);
      await e.click(`button("すべて置換")`);
      await sleep(900);
      await code.saved(
        'すべて変わる',
        '五日間.md',
        (s) => !s.includes('嵐山') && s.includes('| 予備 | 大原 |'),
      );
    },
  },
  '畳む・並べ替える': {
    files: { '五日間.md': LONG },
    open: ['五日間.md', '五日間の旅'],
    async play(code, recorder) {
      const e = await code.editor('五日間の旅');
      await recorder.say('見出しの横の印で、その節を畳みます');
      for (const day of ['一日目', '二日目', '三日目']) {
        const at = await e.locate(`line("${day}")`);
        await code.mouse('mouseMoved', at.x, at.y);
        await e.click(`line("${day}").querySelector(".fold")`);
        await sleep(300);
      }
      await e.until('畳まれる', `!line("三日目は")`);
      await sleep(900);
      await recorder.say('見出し一覧をドラッグして、節ごと並べ替えます');
      const from = await e.locate(`heading("五日目")`);
      const to = await e.locate(`heading("一日目")`);
      await code.mouse('mousePressed', from.x, from.y, 1);
      for (let i = 1; i <= 4; i++) {
        await code.mouse('mouseMoved', from.x, from.y + ((to.y - 8 - from.y) * i) / 4, 1);
      }
      await sleep(500);
      await code.mouse('mouseReleased', to.x, to.y - 8);
      await sleep(1200);
      await code.saved(
        '並べ替わる',
        '五日間.md',
        (s) => s.indexOf('## 五日目') < s.indexOf('## 一日目'),
      );
    },
  },
  見出しの名前を変える: {
    files: {
      '案内.md': '# 旅の案内\n\n先に [持ち物](#持ち物) を見る。\n\n## 持ち物\n\nカメラと傘。\n',
      '予定.md': '# 予定\n\n前の日に [持ち物](案内.md#持ち物) を確かめる。\n',
    },
    open: ['案内.md', '旅の案内'],
    async play(code, recorder) {
      const e = await code.editor('旅の案内');
      await recorder.say('見出しの名前を変えると、リンクも直すか聞きます');
      await e.click(`has(".cm-line").findLast((l) => l.textContent.includes("持ち物"))`);
      await code.key('End');
      await recorder.write('リスト');
      await sleep(500);
      await e.click(`line("カメラと傘")`);
      await code.answer('すべて直す', 1500);
      await until('ほかのファイルも直る', async () =>
        (await code.read('予定.md')).includes('(案内.md#持ち物リスト)'),
      );
      await sleep(500);
      await recorder.say('ほかのファイルからのリンクも、新しい名前になります');
      const other = await code.open('予定.md', '予定');
      await other.click(`has("[data-href]")[0]`);
      await other.until('新しい名前が見える', `!!line("案内.md#持ち物リスト")`);
      await sleep(1800);
    },
  },
  外からの変更とソース: {
    files: { '予定.md': CHANGED },
    open: ['予定.md', '予定'],
    async play(code, recorder) {
      const e = await code.editor('朝は9時');
      await recorder.say('Claudeやgitが書き換えた行には、印が付きます');
      const edited = CHANGED.replace('9時', '8時').replace('鈴木', '佐藤');
      await until('印が付く', async () => {
        await code.write('予定.md', edited);
        await sleep(500);
        return e.eval(
          `return has(".cm-line.changed").length === 1 && has("tr.changed").length === 1`,
        );
      });
      await sleep(1500);
      await recorder.say('右上のボタンか Ctrl+Alt+M で、ソースと行き来します');
      await code.action('ソースを表示');
      await sleep(1300);
      await code.action('エディタで表示');
      await code.editor('朝は8時');
      await sleep(700);
    },
  },
  AIのチャットに渡す: {
    files: {
      '予定.md': CHANGED,
      '.vscode/settings.json': '{"window.menuStyle":"custom","chat.disableAIFeatures":false}',
    },
    args(dir) {
      const at = `${dir}/../ext/anthropic.claude-code-1.0.0`;
      mkdirSync(at, { recursive: true });
      const contributes = {
        commands: [{ command: 'claude-vscode.insertAtMention', title: 'stub' }],
      };
      const manifest = {
        name: 'claude-code',
        publisher: 'anthropic',
        version: '1.0.0',
        engines: { vscode: '^1.100.0' },
        main: './main.js',
        contributes,
      };
      writeFileSync(`${at}/package.json`, JSON.stringify(manifest));
      writeFileSync(`${at}/main.js`, 'exports.activate = () => {};');
      return [];
    },
    open: ['予定.md', '予定'],
    async play(code, recorder) {
      const e = await code.editor('予定');
      await recorder.say('選んだ範囲は、右クリックからAIのチャットに渡せます');
      await e.click(`line("朝は9時")`);
      await e.eval(pick('朝は9時に集まる。', '朝は9時に集まる。'));
      await sleep(500);
      const picked = await e.locate(
        `(() => { const r = w.getSelection().getRangeAt(0); return { scrollIntoView() {}, getBoundingClientRect: () => r.getBoundingClientRect() } })()`,
      );
      await code.showPointer(picked, true);
      await code.rightClick(picked.x, picked.y);
      const item = await until('メニューが出る', () =>
        code.eval<{ x: number; y: number } | null>(
          `(() => { const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); const b = all(document).find((e) => e.matches(".monaco-menu .action-label") && e.textContent.trim() === "Claude Codeに追加")?.getBoundingClientRect(); return b?.width ? { x: b.x + 40, y: b.y + b.height / 2 } : null })()`,
        ),
      );
      await code.mouse('mouseMoved', item.x, item.y);
      await sleep(1500);
      await code.key('Escape');
      await sleep(500);
    },
  },
  差分を見る: {
    files: { '前.md': CHANGED, '後.md': CHANGED.replace('9時', '8時').replace('鈴木', '佐藤') },
    args: (dir) => ['--diff', `${dir}/前.md`, `${dir}/後.md`],
    async play(code, recorder) {
      await until(
        '差分が開く',
        () => code.eval(`!!document.querySelector(".monaco-diff-editor")`),
        20_000,
      );
      await recorder.say('差分も、整形した形で見られます');
      await code.action('整形した差分を表示');
      await until('整形した差分になる', () =>
        code.eval(
          `!document.querySelector(".monaco-diff-editor") && !!document.querySelector("iframe")`,
        ),
      );
      await sleep(2000);
    },
  },
  変更を出し入れする: {
    files: { '予定.md': CHANGED },
    args(dir) {
      git(dir, 'init');
      git(dir, 'add', '.');
      git(dir, 'commit', '-m', 'first');
      writeFileSync(`${dir}/予定.md`, CHANGED.replace('9時', '8時').replace('鈴木', '佐藤'));
      return [];
    },
    async play(code, recorder) {
      await code.openChange('予定.md');
      const now = await code.editor('', '.modified .cm-content');
      const hunk = (name: string, find: string) =>
        `(() => { const y = ${find}?.getBoundingClientRect().top; return has("#hunks button").find((b) => b.getAttribute("aria-label") === "${name}" && !b.disabled && Math.abs(b.closest("#hunks > div").getBoundingClientRect().top - y) < 24) })()`;
      await now.until('ボタンができる', `has("#hunks button").length > 0`);
      await recorder.say('変更にマウスを近づけると、ボタンが出ます');
      const near = await now.locate(`line("朝は8時")`);
      await code.mouse('mouseMoved', near.x, near.y);
      await sleep(900);
      await recorder.say('＋でステージに入れます');
      await now.click(hunk('この変更をステージする', 'line("朝は8時")'));
      await now.until('ステージに入る', `!line("朝は8時").matches(".differs")`);
      await sleep(900);
      await recorder.say('Alt+F5 で、次の変更へ移ります');
      await code.key('F5', ALT);
      await sleep(900);
      await recorder.say('→で、その変更を取り消します');
      await now.click(hunk('この変更を取り消す', 'cell("佐藤")'));
      await now.until('元に戻る', `!!cell("鈴木")`);
      await sleep(1200);
    },
  },
  PDFに出力: {
    files: { 'しおり.md': PRINTED },
    open: ['しおり.md', '旅のしおり'],
    async play(code, recorder) {
      await recorder.say('右上のボタンで、PDFに出力します');
      await code.action('PDFに出力');
      await until('保存先を聞く', () => code.eval(SAVE_PDF));
      await sleep(900);
      await code.key('Enter');
      const told = await until(
        '結果を知らせる',
        () =>
          code.eval<string | undefined>(
            `[...document.querySelectorAll(".notification-list-item")].map((n) => n.textContent).find((t) => /を保存しました|PDFを作れません/.test(t))`,
          ),
        100_000,
      );
      if (!told.includes('を保存しました')) throw new Error(told);
      await sleep(2000);
    },
  },
};
