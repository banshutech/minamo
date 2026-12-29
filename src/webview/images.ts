import type { EditorView } from '@codemirror/view';
import { folderIn } from '../images';
import { post } from './host';

const SCREENSHOT_NAME = 'image.png';

export function addImage(view: EditorView, data: DataTransfer | null): boolean {
  const file = [...(data?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (!file) return false;
  const extension =
    /\.([a-z0-9]+)$/i.exec(file.name)?.[1] ??
    file.type.slice('image/'.length).replace('jpeg', 'jpg').replace('svg+xml', 'svg');
  const originalName = file.name === SCREENSHOT_NAME ? undefined : file.name;
  const reader = new FileReader();
  reader.onload = () =>
    post({
      type: 'image',
      siblingFolder: folderIn(view.state.doc.toString()),
      originalName,
      extension,
      base64: (reader.result as string).split(',')[1],
    });
  reader.readAsDataURL(file);
  return true;
}
