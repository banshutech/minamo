const notice = document.createElement('div');
notice.id = 'notice';
notice.setAttribute('role', 'status');
export { notice };

let timer: ReturnType<typeof setTimeout> | undefined;

export function notify(message: string): void {
  clearTimeout(timer);
  notice.textContent = message;
  timer = setTimeout(() => notice.replaceChildren(), 5000);
}

export interface Choice {
  label: string;
  detail: string;
}

export function ask(
  label: string,
  value: string,
  choices: Promise<Choice[]>,
): Promise<string | undefined> {
  clearTimeout(timer);
  const input = document.createElement('input');
  input.value = value;
  input.setAttribute('aria-label', label);
  const list = document.createElement('datalist');
  list.id = 'choices';
  input.setAttribute('list', list.id);
  void choices.then((all) => list.append(...all.map((c) => new Option(c.detail, c.label))));
  notice.replaceChildren(`${label} `, input, list);
  input.focus();
  input.select();
  return new Promise((resolve) => {
    let open = true;
    const finish = (v: string | undefined) => {
      if (!open) return;
      open = false;
      notice.replaceChildren();
      resolve(v);
    };
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') finish(input.value.trim());
      if (e.key === 'Escape') finish(undefined);
    });
    input.addEventListener('blur', () => finish(input.value.trim()));
  });
}
