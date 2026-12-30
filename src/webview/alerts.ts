import { icons } from './icons';

export const ALERTS = {
  note: ['Note', icons.info],
  tip: ['Tip', icons.lightbulb],
  important: ['Important', icons.report],
  warning: ['Warning', icons.warning],
  caution: ['Caution', icons.caution],
} as const;

export type Alert = keyof typeof ALERTS;

export const alertIn = (text: string): Alert | undefined =>
  /^\[!(note|tip|important|warning|caution)\]\s*$/i.exec(text.trim())?.[1].toLowerCase() as
    | Alert
    | undefined;

export function alertTitle(kind: Alert, tag: 'span' | 'p'): HTMLElement {
  const el = document.createElement(tag);
  el.className = 'alert-title';
  const [name, icon] = ALERTS[kind];
  el.innerHTML = icon;
  el.append(name);
  return el;
}
