import { useEffect, useState } from "react";
import type { Runtime, SavedRuntime } from "../sim/runtime";
import { LANG_KEY, retell, T } from "./lang";

/**
 * Another language means a new page, because dates, digits, and direction are read once. What a
 * visitor did in between moves along: the shop, open tabs, filters, and half-written forms.
 */

const SESSION_KEY = "omnisync-session";

interface Session {
  shop: SavedRuntime;
  screen: Record<string, unknown>;
  scroll: number;
}

function read(): Session | null {
  try {
    const text = sessionStorage.getItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    return text === null ? null : (JSON.parse(text) as Session);
  } catch {
    return null;
  }
}

const session = read();
const old = new Map(Object.entries(session?.screen ?? {}));
const screen = new Map<string, unknown>();

/** Continues where the other language stopped. Every text of the page has to be loaded by now. */
export function resume(shop: Runtime): void {
  if (!session) return;
  shop.shop.nameEverything();
  // A scenario that was cut off in the middle must not leave the shop offline.
  shop.load(retell(session.shop), old.get("console.busy") === true);
  old.set("console.busy", false);
  setTimeout(() => { scrollTo({ top: session.scroll, behavior: "instant" }); }, 60);
}

/** useState whose value comes along when the language changes. */
export function useKept<V>(key: string, initial: V | (() => V)): [V, (value: V) => void] {
  const [value, setValue] = useState<V>(() => {
    if (old.has(key)) return retell(old.get(key)) as V;
    return initial instanceof Function ? initial() : initial;
  });

  useEffect(() => {
    // Only the first screen gets the old value; a form that is opened later starts fresh.
    old.delete(key);
    screen.set(key, value);
    return () => { screen.delete(key); };
  }, [key, value]);

  return [value, setValue];
}

/** Remembers the other language and opens the page in it. */
export function switchLang(shop: Runtime): void {
  const next = T("fa", "en");
  const now: Session = { shop: shop.save(), screen: Object.fromEntries(screen), scroll: scrollY };
  try {
    localStorage.setItem(LANG_KEY, next);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(now));
  } catch { /* The address below still carries the language. */ }
  const url = new URL(location.href);
  url.searchParams.set("lang", next);
  location.replace(url);
}
