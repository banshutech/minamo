// 画面上部のお知らせと、1行の入力欄。
const notice = document.createElement("div");
notice.id = "notice";
notice.setAttribute("role", "status");
export { notice };

let timer: ReturnType<typeof setTimeout> | undefined;

export function notify(message: string) {
  clearTimeout(timer);
  notice.textContent = message;
  timer = setTimeout(() => notice.replaceChildren(), 5000);
}

export interface Choice {
  label: string;
  detail: string;
}

/** 1行の入力を受け取る。Escapeで取り消したときは undefined を返す。 */
export function ask(label: string, value: string, choices: Promise<Choice[]>): Promise<string | undefined> {
  clearTimeout(timer);
  const input = document.createElement("input");
  input.value = value;
  input.setAttribute("aria-label", label);
  const list = document.createElement("datalist");
  list.id = "choices";
  input.setAttribute("list", list.id);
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
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") finish(input.value.trim());
      if (e.key === "Escape") finish(undefined);
    });
    input.addEventListener("blur", () => finish(input.value.trim()));
  });
}
