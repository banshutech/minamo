// 画像の貼り付けとドロップ。
import type { EditorView } from "@codemirror/view";
import { post } from "./host";

/** 画像が含まれていれば保存を頼み、true を返す。保存が済むと、VS Code側から挿入する文字が届く。 */
export function addImage(view: EditorView, data: DataTransfer | null): boolean {
  const file = [...(data?.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (!file) return false;
  // 文書の中の画像と同じフォルダに置く。
  const folder = /!\[[^\]]*\]\((?!https?:|data:|\/)([^)\s]*\/)[^)/]*\)/.exec(view.state.doc.toString())?.[1] ?? "assets/";
  const stamp = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const extension = file.type.slice("image/".length).replace("jpeg", "jpg").replace("svg+xml", "svg");
  const reader = new FileReader();
  reader.onload = () => post({ type: "image", folder, name: `${stamp}.${extension}`, base64: (reader.result as string).split(",")[1] });
  reader.readAsDataURL(file);
  return true;
}
