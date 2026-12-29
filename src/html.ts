// HTMLをMarkdownにする。貼り付けで使う。
import Turndown from "turndown";
import { encodeCell } from "./pipe";

/** 色や書体だけのHTMLは、文字のまま貼り付けるほうがよい。コードエディタからのコピーなどがそうなる。 */
const STRUCTURE = /<(h[1-6]|a\s[^>]*href|strong|b|em|i|code|pre|ul|ol|table|blockquote|del|s)\b/i;

const service = new Turndown({ headingStyle: "atx", hr: "---", bulletListMarker: "-", codeBlockStyle: "fenced", emDelimiter: "*" });
service.remove(["style", "script", "title", "meta", "noscript", "button"] as (keyof HTMLElementTagNameMap)[]);

service.addRule("item", {
  filter: "li",
  replacement(content, node) {
    const list = node.parentNode as HTMLElement;
    const marker = list.nodeName === "OL" ? `${Number(list.getAttribute("start") ?? 1) + Array.from(list.children).indexOf(node as HTMLElement)}. ` : "- ";
    const body = content.trim().replace(/\n{2,}(?=\s*(?:- |\d+\. ))/g, "\n").replace(/\n/g, `\n${" ".repeat(marker.length)}`).replace(/[ \t]+$/gm, "");
    return `${marker}${body}${node.nextSibling ? "\n" : ""}`;
  },
});
service.addRule("strike", { filter: ["del", "s"], replacement: (content) => (content.trim() ? `~~${content}~~` : "") });
// Googleドキュメントは、全体を「太字ではない <b>」で包む。
service.addRule("plainBold", { filter: (node) => node.nodeName === "B" && /font-weight:\s*(normal|400)/.test(node.getAttribute("style") ?? ""), replacement: (content) => content });
service.addRule("link", {
  filter: (node) => node.nodeName === "A" && !/^(https?|mailto):/i.test(node.getAttribute("href") ?? ""),
  replacement: (content) => content,
});
service.addRule("image", {
  filter: "img",
  replacement(_, node) {
    const { src, alt } = { src: (node as HTMLElement).getAttribute("src") ?? "", alt: (node as HTMLElement).getAttribute("alt") ?? "" };
    return /^https?:/i.test(src) ? `![${alt.replace(/\s+/g, " ")}](${src})` : "";
  },
});
// セルは、表の側でまとめて読む。ここで表の記号に変える。
service.addRule("table", {
  filter: "table",
  replacement(_, node) {
    const rows = Array.from((node as HTMLElement).querySelectorAll("tr"), (tr) => Array.from(tr.children).filter((c) => /^T[DH]$/.test(c.nodeName)));
    const cells = rows.filter((row) => row.length).map((row) => row.flatMap((cell) => {
      const text = encodeCell(service.turndown((cell as HTMLElement).innerHTML).replace(/[ \t]*\n+/g, "\n"));
      // 結合したセルは、左上にだけ中身を入れる。
      const span = Math.min(Number(cell.getAttribute("colspan") ?? 1) || 1, 100);
      return [text, ...Array<string>(span - 1).fill("")];
    }));
    const width = Math.max(0, ...cells.map((row) => row.length));
    if (!width) return "";
    const line = (row: string[]) => `| ${Array.from({ length: width }, (_, i) => row[i] ?? "").join(" | ")} |`;
    const [head, ...body] = cells;
    return `\n\n${[line(head), line(Array<string>(width).fill("---")), ...body.map(line)].join("\n")}\n\n`;
  },
});

/** Markdownにする意味のないHTMLなら undefined。 */
export function toMarkdown(html: string): string | undefined {
  if (!STRUCTURE.test(html)) return undefined;
  return service.turndown(html).replace(/\n{3,}/g, "\n\n").trim() || undefined;
}
