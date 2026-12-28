// VS Code側とのやり取り。
import type { ToHost } from "../protocol";

declare function acquireVsCodeApi(): { postMessage(m: ToHost): void };
const api = acquireVsCodeApi();

export const post = (m: ToHost) => api.postMessage(m);

let pending: Promise<string[]> | undefined;
let resolve: (files: string[]) => void = () => {};

/** ワークスペースのファイル。文書からの相対パス。 */
export function files(): Promise<string[]> {
  pending ??= new Promise((r) => {
    resolve = r;
    post({ type: "files" });
    // 増えたファイルも候補に出すため、しばらくしたら取り直す。
    setTimeout(() => (pending = undefined), 30_000);
  });
  return pending;
}

export const receiveFiles = (list: string[]) => resolve(list);
