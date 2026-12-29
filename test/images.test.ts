import { expect, test } from 'bun:test';
import { destination, folderIn, imageLink, numbered, problem, stamp, tidy } from '../src/images';

const now = new Date(2026, 11, 29, 9, 5, 7);
const place = { document: '/c:/work/docs/guide/setup.md', root: '/C:/work' };
const to = (rule: string, name = '図.png') => destination(rule, place, name, now);

test('文書の中の画像と同じフォルダを見つける', () => {
  expect(folderIn('![a](https://x.jp/i/a.png)\n![](../img/b.png)')).toBe('../img/');
  expect(folderIn('![](my%20img/b.png)')).toBe('my img/');
  expect(folderIn('![](100%/b.png)')).toBe('100%/');
  expect(folderIn('![](b.png) [文書](docs/a.md)')).toBeUndefined();
});

test('日時の名前', () => {
  expect(stamp(now)).toBe('20261229-090507');
});

test('VS Codeの設定に書かれた行き先に従う', () => {
  expect(to('images/')).toBe('images/図.png');
  expect(to('')).toBe('図.png');
  expect(to('/images/')).toBe('../../images/図.png');
  expect(to('${documentWorkspaceFolder}/img/${documentBaseName}/${fileName}')).toBe(
    '../../img/setup/図.png',
  );
  expect(to('/img/${documentRelativeDirName}/')).toBe('../../img/docs/guide/図.png');
  expect(to('${documentBaseName}-${unixTime}.${fileExtName}')).toBe(`setup-${now.getTime()}.png`);
  expect(to('${isoTime}.png')).not.toContain(':');
  expect(to('${documentBaseName/set(.*)/$1/}/')).toBe('up/図.png');
  expect(to('${unknown}/\\${x}/')).toBe('${unknown}/${x}/図.png');
  expect(destination('/img/', { document: '/home/a/b.md' }, 'c.png', now)).toBe('img/c.png');
});

test('同じ名前があるときは番号を付ける', () => {
  expect(numbered('a/b.png', 0)).toBe('a/b.png');
  expect(numbered('a.b/c.drawio.svg', 2)).toBe('a.b/c.drawio-2.svg');
});

test('入力された保存先を整える', () => {
  expect(tidy(' img\\配線図 ', 'png')).toBe('img/配線図.png');
  expect(tidy('img/a.PNG', 'png')).toBe('img/a.PNG');
  expect(tidy('./img//v1.2', 'png')).toBe('img/v1.2.png');
  expect(tidy('a.jpeg', 'jpg')).toBe('a.jpeg');
});

test('使えない保存先は理由を返す', () => {
  for (const ok of ['a', 'assets/図.png', '../img/a b.png']) expect(problem(ok)).toBeUndefined();
  for (const bad of ['', 'assets/', 'assets/.png', '..', '/a.png', 'C:\\a.png', 'a?.png']) {
    expect(problem(bad)).toBeString();
  }
});

test('リンクの区切りになる文字だけを置き換える', () => {
  expect(imageLink('assets/配線図 (2)#1.png')).toBe('![](assets/配線図%20%282%29%231.png)');
});
