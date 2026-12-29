// 画像の貼り付けとドロップ。
import type { EditorView } from "@codemirror/view";
import { folderIn } from "../images";
import { post } from "./host";

/** 画像が含まれていれば保存を頼み、true を返す。保存が済むと、VS Code側から挿入する文字が届く。 */
export function addImage(view: EditorView, data: DataTransfer | null): boolean {
  const file = [...(data?.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (!file) return false;
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1] ?? file.type.slice("image/".length).replace("jpeg", "jpg").replace("svg+xml", "svg");
  // 画面を切り取った画像には、ブラウザーがいつも image.png という名前を付ける。
  const name = file.name === "image.png" ? undefined : file.name;
  const reader = new FileReader();
  reader.onload = () => post({ type: "image", folder: folderIn(view.state.doc.toString()), name, extension, base64: (reader.result as string).split(",")[1] });
  reader.readAsDataURL(file);
  return true;
}
