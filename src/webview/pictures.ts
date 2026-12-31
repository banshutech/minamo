import { post } from './host';

const hrefOf = (img: HTMLImageElement) => img.dataset.href ?? img.getAttribute('src') ?? '';

export function askForUnreadable(): void {
  document.addEventListener(
    'error',
    ({ target }) => {
      if (!(target instanceof HTMLImageElement) || target.src.startsWith('data:')) return;
      target.dataset.href = hrefOf(target);
      post({ type: 'picture', href: hrefOf(target) });
    },
    true,
  );
}

export function showPicture(href: string, data: string): void {
  for (const img of document.images) {
    if (img.dataset.href === href && !img.naturalWidth) img.src = data;
  }
}
