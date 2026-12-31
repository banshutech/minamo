# Minamo

表もその場で直せる、VS CodeのMarkdownエディタです。カーソルを置いた所だけ、Markdownの記号が見えます。

[使い方の動画を見る](https://banshutech.github.io/minamo/)

[![使い方の動画を見る](images/screenshot.png)](https://banshutech.github.io/minamo/)

- HTML表もMarkdownの表も、セルを直接編集できます。セルの結合や、行と列の移動もできます。
- 数式とmermaidの図は、描いた形で表示します。draw.ioの図は横に開いて直せます。GitHubの注意書き（`> [!NOTE]` など）は、色の付いた箱で見せます。
- Claudeやgitが書き換えた行には、印が付きます。差分もMinamoで開き、変わった所に色が付き、左右が一緒に動きます。変更にマウスを近づけると横にボタンが出て、ステージに入れたり、外したり、取り消したりできます。VS Codeと同じく、Alt+F5で次の変更に移ります。
- 見出し一覧で見出しをドラッグすると、節ごと並べ替えられます。
- 見出しの名前を変えると、そこへのリンクも、ほかのファイルの分までまとめて直せます。直す前に確認します。
- 右上のボタンで、PDFに出力できます。白い紙に、図や数式も描いた形で刷ります。Microsoft EdgeかGoogle Chromeを使います。
- 選んだ範囲を、右クリックからClaude Code、Codex、VS Codeのチャットに渡せます。
- `Ctrl+Alt+M` で、ソース表示と切り替えます。差分でも使えます。Minamo独自のショートカットなので、VS Codeのキーボードショートカットの一覧で `minamo` を検索すると変えられます。

## インストール

[Releases](https://github.com/banshutech/minamo/releases) から `.vsix` をダウンロードし、VS Codeで「VSIXからのインストール...」を実行します。

## 開発

[Bun](https://bun.sh/) と [repo-check](https://github.com/banshutech/repo-check) を使います。

```sh
bun install
bun run check    # コミットの前に。repo-check と、本物のVS Codeを動かすテスト
bun run demo     # 使い方の動画を demo/ に作る。ffmpeg を使う
bun run package  # .vsix を作る
```

機能を足すときは、次の順に進めます。

1. 機能とテストを書き、`bun run check` を通して、機能ごとにコミットする。
2. 使い方が変わるなら、このREADMEと、動画の台本 `video/tour.ts` に場面を足す。`bun run demo` で撮って確かめる。
3. `main` にpushする。GitHub Actionsが動画を撮り直して、公開中のものと差し替える。

`git config core.hooksPath .githooks` を一度実行しておくと、コミットのたびに、手元のVS Code Insidersに入れ直します。`v0.6.3` のようなタグをpushすると、Releasesに公開します。

## ライセンス

[GPL-3.0-or-later](LICENSE)。アイコンは[いらすとや](https://www.irasutoya.com/)の絵を加工したもので、このライセンスには含まれません。ボタンの絵は [Codicons](https://github.com/microsoft/vscode-codicons)（CC BY 4.0）です。
