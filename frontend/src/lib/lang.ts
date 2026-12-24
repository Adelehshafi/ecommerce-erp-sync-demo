/**
 * The page is in English by default, with Persian as an option. The script in index.html
 * has set the language of the page before this file loads, and it stays until a reload.
 */
export type Lang = "en" | "fa";

export const LANG_KEY = "omnisync-lang";
const current: Lang = globalThis.document?.documentElement.lang === "fa" ? "fa" : "en";

/** Every text that was asked for, by its form in the other language. */
const translations = new Map<string, string>();
const ENOUGH = 6000;

export const getLang = (): Lang => current;

/** The text for the language of the page. */
export const T = (en: string, fa: string): string => {
  const [mine, other] = current === "fa" ? [fa, en] : [en, fa];
  if (other && translations.size < ENOUGH) translations.set(other, mine);
  return mine;
};

/** Texts inside saved data, such as names and error messages, in the language of the page. */
export function retell<V>(value: V): V {
  if (typeof value === "string") return (translations.get(value) ?? value) as V;
  if (Array.isArray(value)) return value.map(retell) as V;
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, retell(item)])) as V;
}
