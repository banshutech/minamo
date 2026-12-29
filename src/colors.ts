// 使用中のテーマのファイルから、見出しやコードの色を読む。VS Codeは、これらの色を拡張に渡してくれない。
// package.json の main は、1つのファイルにまとめると部品を見失う形式（UMD）なので、もう一方を直に使う。
import { type ParseError, parse } from "jsonc-parser/lib/esm/main.js";

interface Rule {
  scope?: string | string[];
  settings?: { foreground?: string };
}

interface ThemeFile {
  include?: string;
  tokenColors?: Rule[] | string;
}

/** 画面で使う色と、その文字に付くスコープ。外側から並べる。 */
const STACKS = {
  heading: ["markup.heading.markdown", "heading.1.markdown", "entity.name.section.markdown"],
  code: ["markup.inline.raw.string.markdown"],
  quote: ["markup.quote.markdown"],
  keyword: ["source", "keyword.control"],
  string: ["source", "string.quoted.double"],
  number: ["source", "constant.numeric"],
  function: ["source", "entity.name.function"],
  type: ["source", "entity.name.type"],
  property: ["source", "variable.other.property"],
  comment: ["source", "comment.line"],
};

export type Colors = Partial<Record<keyof typeof STACKS, string>>;

/** セレクターがどれだけ詳しく合うか。合わなければ -1。内側のスコープに合うほど、長く合うほど強い。 */
function strength(selector: string, stack: string[]): number {
  const parts = selector.trim().split(/\s+/);
  let depth = stack.length;
  let score = -1;
  for (const part of parts.reverse()) {
    do depth--;
    while (depth >= 0 && stack[depth] !== part && !stack[depth].startsWith(`${part}.`));
    if (depth < 0) return -1;
    if (score < 0) score = depth * 1000 + part.length;
  }
  return score + parts.length / 10;
}

export function pickColors(rules: Rule[]): Colors {
  const out: Colors = {};
  for (const name of Object.keys(STACKS) as (keyof typeof STACKS)[]) {
    let best = 0;
    for (const { scope, settings } of rules) {
      const color = settings?.foreground;
      // 色はそのままCSSに入る。
      if (!scope || !color || !/^#[0-9a-f]{3,8}$/i.test(color)) continue;
      const selectors = Array.isArray(scope) ? scope : scope.split(",");
      const s = Math.max(...selectors.map((one) => strength(one, STACKS[name])));
      if (s >= best) [best, out[name]] = [s, color];
    }
  }
  return out;
}

/** テーマのファイルを、取り込んでいるファイルも含めて読む。read は、base から見た path の中身を返す。 */
export async function readRules(path: string, read: (path: string) => Promise<string>, depth = 0): Promise<Rule[]> {
  const errors: ParseError[] = [];
  const theme = parse(await read(path), errors, { allowTrailingComma: true }) as ThemeFile | undefined;
  const base = theme?.include && depth < 5 ? await readRules(decodeURIComponent(new URL(theme.include, `file:///${path}`).pathname.slice(1)), read, depth + 1) : [];
  return [...base, ...(Array.isArray(theme?.tokenColors) ? theme.tokenColors : [])];
}
