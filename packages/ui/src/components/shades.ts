import { cardColors, type CardDef } from "@shandalar/cards";

/** The deck editor's colour filter (post-S77): any of the colours picked; a gold card shows under each of its own. */
export const SHADES = [["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"], ["C", "Colourless"]] as const;

export function inShades(def: CardDef, picked: ReadonlySet<string>): boolean {
  if (picked.size === 0) return true;
  const colours = cardColors(def);
  return colours.length === 0 ? picked.has("C") : colours.some((s) => picked.has(s));
}
