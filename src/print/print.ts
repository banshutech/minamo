import mermaid from 'mermaid';
import { alertIn, alertTitle } from '../webview/alerts';

function drawTasks() {
  for (const item of document.querySelectorAll('li')) {
    const holder = item.firstElementChild?.matches('p') ? item.firstElementChild : item;
    const first = holder.firstChild;
    const mark = first?.nodeType === Node.TEXT_NODE && /^\[([ xX])\]\s/.exec(first.textContent!);
    if (!first || !mark) continue;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = mark[1] !== ' ';
    box.disabled = true;
    first.textContent = first.textContent!.slice(mark[0].length);
    holder.insertBefore(box, first);
    item.classList.add('task');
  }
}

function drawAlerts() {
  for (const quote of document.querySelectorAll('blockquote')) {
    const first = quote.querySelector(':scope > p:first-child');
    const text = first?.firstChild;
    if (!first || text?.nodeType !== Node.TEXT_NODE) continue;
    const [line, ...rest] = text.textContent!.split('\n');
    const kind = alertIn(line);
    if (!kind) continue;
    text.textContent = rest.join('\n');
    if (first.firstChild?.nextSibling?.nodeName === 'BR') first.firstChild.nextSibling.remove();
    if (!first.textContent!.trim() && !first.children.length) first.remove();
    quote.classList.add('alert', kind);
    quote.prepend(alertTitle(kind, 'p'));
  }
}

async function drawDiagrams() {
  for (const code of document.querySelectorAll('pre > code.language-mermaid')) {
    const box = document.createElement('div');
    box.className = 'mermaid';
    box.textContent = code.textContent;
    code.parentElement!.replaceWith(box);
  }
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'default',
    fontFamily: getComputedStyle(document.body).fontFamily,
  });
  await mermaid.run({ querySelector: '.mermaid', suppressErrors: true });
}

drawTasks();
drawAlerts();
void drawDiagrams();
