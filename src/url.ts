export function pastedUrl(text: string): string | undefined {
  const url = text.trim();
  if (!/^(https?:\/\/|mailto:)[^\s<>"]+$/i.test(url)) return undefined;
  return url.replace(/[()|\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
