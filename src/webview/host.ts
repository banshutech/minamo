import type { ToHost } from '../protocol';

declare function acquireVsCodeApi(): { postMessage(m: ToHost): void };
const api = acquireVsCodeApi();

export const post = (m: ToHost): void => api.postMessage(m);

const FILES_FRESH_MS = 30_000;
let pending: Promise<string[]> | undefined;
let resolve: (files: string[]) => void = () => {};

export function files(): Promise<string[]> {
  pending ??= new Promise((r) => {
    resolve = r;
    post({ type: 'files' });
    setTimeout(() => (pending = undefined), FILES_FRESH_MS);
  });
  return pending;
}

export const receiveFiles = (list: string[]): void => resolve(list);
