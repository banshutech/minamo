import { autocompletion } from '@codemirror/autocomplete';
import type { EditorState, Extension } from '@codemirror/state';
import type { Heading } from '../document';
import { slug } from '../anchor';
import type { Choice } from './dialogs';

const encodePath = (p: string) => p.replace(/[ ()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);

export async function targets(
  headings: Heading[],
  files: () => Promise<string[]>,
): Promise<Choice[]> {
  return [
    ...headings.map((h) => ({ label: `#${slug(h.title)}`, detail: '見出し' })),
    ...(await files()).map((f) => ({ label: encodePath(f), detail: 'ファイル' })),
  ];
}

export function linkCompletion(
  headings: (state: EditorState) => Heading[],
  files: () => Promise<string[]>,
): Extension {
  return autocompletion({
    icons: false,
    override: [
      async (context) => {
        const { state } = context;
        const m = context.matchBefore(/\]\([^)\s]*/);
        if (!m) return null;
        const all = await targets(headings(state), files);
        const image = /!\[[^\]]*$/.test(state.sliceDoc(state.doc.lineAt(m.from).from, m.from));
        const options = image
          ? all.filter((o) => /\.(png|jpe?g|gif|svg|webp|avif)$/i.test(o.label))
          : all;
        return { from: m.from + 2, options, validFor: /^[^)\s]*$/ };
      },
    ],
  });
}
