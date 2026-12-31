import { post } from './host';

const written = new WeakMap<HTMLImageElement, string>();
let version = 0;

export const writtenSrc = (img: HTMLImageElement): string =>
  img.dataset.href ?? written.get(img) ?? img.getAttribute('src') ?? '';

export function versioned(src: string, n: number): string {
  if (!n || /^(https?:|data:|\/\/)/i.test(src)) return src;
  const [path, ...fragment] = src.split('#');
  return [`${path}${path.includes('?') ? '&' : '?'}${n}`, ...fragment].join('#');
}

export function freshen(cell: HTMLElement): void {
  if (!version) return;
  for (const img of cell.querySelectorAll('img')) {
    const src = writtenSrc(img);
    if (!src) continue;
    written.set(img, src);
    img.setAttribute('src', versioned(src, version));
  }
}

export function reloadCells(): void {
  version++;
  for (const box of document.querySelectorAll<HTMLElement>('.table-box')) freshen(box);
}

export function asWritten(cell: HTMLElement): HTMLElement {
  const images = [...cell.querySelectorAll('img')];
  if (!images.some((img) => written.has(img))) return cell;
  const copy = cell.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('img').forEach((img, i) => {
    const src = written.get(images[i]);
    if (src !== undefined) img.setAttribute('src', src);
  });
  return copy;
}

export function askForUnreadable(): void {
  document.addEventListener(
    'error',
    ({ target }) => {
      if (!(target instanceof HTMLImageElement) || target.src.startsWith('data:')) return;
      post({ type: 'picture', href: writtenSrc(target) });
    },
    true,
  );
}

export function showPicture(href: string, data: string): void {
  for (const img of document.images) {
    if (img.naturalWidth || writtenSrc(img) !== href) continue;
    written.set(img, href);
    img.src = data;
  }
}
