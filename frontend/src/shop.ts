import { useEffect, useState, useSyncExternalStore } from "react";
import { Runtime, type Snapshot } from "./sim/runtime";

/** One shop for the whole page. A reload starts a fresh one. */
export const shop = new Runtime();

export const useShop = (): Snapshot => useSyncExternalStore(shop.subscribe, shop.getSnapshot);

/** The shop's own time, for texts like "three minutes ago". */
export function useNow(): number {
  const [now, setNow] = useState(() => shop.clock.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(shop.clock.now()), 500);
    return () => clearInterval(timer);
  }, []);

  return now;
}

const photos = import.meta.glob<string>("./photos/*.webp", { eager: true, query: "?inline", import: "default" });

export const photo = (image: string): string => photos[`./photos/${image.replace(/\.jpg$/, ".webp")}`];

/** The dot on each box, by photo, because color names depend on the language. */
export const swatches: Record<string, string> = {
  "rahsepar-white.jpg": "#fbfaf6", "rahsepar-tan.jpg": "#b0642a", "sahel-navy.jpg": "#2f4d97", "alborz-brown.jpg": "#46302a", "negin-olive.jpg": "#4c5c2c",
};
