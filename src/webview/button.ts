import { icons } from './icons';

export interface Look {
  icon?: keyof typeof icons;
  text?: string;
  name: string;
  hint?: string;
}

export function button({ icon, text, name, hint }: Look, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  if (icon) b.innerHTML = icons[icon];
  if (text) b.append(text);
  b.type = 'button';
  b.setAttribute('aria-label', name);
  b.dataset.tip = hint ? `${name}  ${hint}` : name;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', run);
  return b;
}

export function group(...children: Array<HTMLElement | string>): HTMLDivElement {
  const div = document.createElement('div');
  div.className = 'group';
  div.append(
    ...children.map((c) =>
      typeof c === 'string' ? Object.assign(document.createElement('span'), { textContent: c }) : c,
    ),
  );
  return div;
}

export function menu(
  look: Look,
  items: Array<{ name: string; hint: string; run: () => void }>,
): { box: HTMLDivElement; opener: HTMLButtonElement } {
  const box = document.createElement('div');
  box.className = 'menu';
  const list = document.createElement('div');
  list.className = 'items';
  list.hidden = true;
  const show = (open: boolean) => {
    list.hidden = !open;
    opener.setAttribute('aria-expanded', String(open));
  };
  const opener = button(look, () => show(!!list.hidden));
  opener.insertAdjacentHTML('beforeend', icons.chevronDown);
  show(false);
  list.append(
    ...items.map(({ name, hint, run }) => {
      const b = button({ text: name, name }, () => {
        show(false);
        run();
      });
      delete b.dataset.tip;
      b.append(Object.assign(document.createElement('small'), { textContent: hint }));
      return b;
    }),
  );
  box.append(opener, list);
  window.addEventListener(
    'mousedown',
    (e) => {
      if (!list.hidden && !(e.target instanceof Node && box.contains(e.target))) show(false);
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (list.hidden) return;
      show(false);
      if (e.key === 'Escape') e.preventDefault();
    },
    true,
  );
  window.addEventListener('blur', () => show(false));
  return { box, opener };
}
