/** After S76: the three older gate formats without a field (Nothing Small, Nothing Sudden, Half Ground) against the registered
 * sixties: how many are wholly legal, the median copies a list loses, and the cards the rule takes most.  npx tsx analysis/s76/pending/census.mts */
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { FORMAT_FIELD } from "../../../packages/sim/src/open-decks.ts";
import { NOTHING_SMALL_FORMAT, NOTHING_SUDDEN_FORMAT, HALF_GROUND_FORMAT, FIELD_FORMAT_IDS } from "../../../packages/world/src/formats.ts";
import { checkDeck } from "../../../packages/world/src/legality.ts";
import { cardLegal } from "../../../packages/world/src/constructed-builder.ts";
const cards = loadCardPool("data/cards").cards as Map<string, any>; const pool = [...cards.values()];
const seen = new Map<string, { key: string; deck: { cardId: string; count: number }[] }>();
for (const f of FIELD_FORMAT_IDS) for (const [k, d] of Object.entries((FORMAT_FIELD as any)[f] ?? {})) { const deck = (d as any).decklist ?? d; const sig = JSON.stringify([...deck].sort((a: any, b: any) => a.cardId.localeCompare(b.cardId))); if (!seen.has(sig)) seen.set(sig, { key: `${f}:${k}`, deck }); }
console.log(`${seen.size} distinct registered sixties`);
for (const fmt of [NOTHING_SMALL_FORMAT, NOTHING_SUDDEN_FORMAT, HALF_GROUND_FORMAT]) {
  const lost: number[] = [], taken = new Map<string, number>(), legal: string[] = [];
  for (const { key, deck } of seen.values()) {
    let n = 0; for (const e of deck) if (!cardLegal(cards.get(e.cardId)!, fmt.rule)) { n += e.count; taken.set(e.cardId, (taken.get(e.cardId) ?? 0) + 1); }
    const ok = (checkDeck as any)(deck, null, fmt.rule, cards); const problems = ok.problems ?? ok;
    if (n === 0 && problems.length === 0) legal.push(key);
    lost.push(n);
  }
  lost.sort((a, b) => a - b);
  const top = [...taken.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => `${cards.get(c)!.name} ${n}`).join(" · ");
  console.log(`\n${fmt.name}: ${pool.filter((c: any) => cardLegal(c, fmt.rule)).length} of ${pool.length} cards legal; ${legal.length} lists wholly legal (${legal.slice(0, 12).join(", ")}); copies lost to card bans: median ${lost[lost.length >> 1]}, least ${lost[0]}, most ${lost[lost.length - 1]}\n  taken most (lists): ${top}`);
}
