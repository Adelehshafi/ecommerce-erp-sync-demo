/**
 * The page is in English by default, with Persian as an option. The script in index.html
 * has set the language of the page before this file loads, and it stays until a reload.
 */
export type Lang = "en" | "fa";

const STORAGE_KEY = "omnisync-lang";
const current: Lang = globalThis.document?.documentElement.lang === "fa" ? "fa" : "en";

export const getLang = (): Lang => current;

/** The text for the language of the page. */
export const T = (en: string, fa: string): string => (current === "fa" ? fa : en);

/** Remembers the other language and opens the page in it. */
export function switchLang(): void {
  const next = T("fa", "en");
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* The address below still carries the choice. */ }
  const url = new URL(location.href);
  url.searchParams.set("lang", next);
  location.replace(url);
}
