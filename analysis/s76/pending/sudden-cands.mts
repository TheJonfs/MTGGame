/** Nothing Sudden's candidates: every registered sixty by copies the rule takes, with its format's match rate.  npx tsx analysis/s76/pending/sudden-cands.mts */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { FORMAT_FIELD } from "../../../packages/sim/src/open-decks.ts";
import { NOTHING_SUDDEN_FORMAT, FIELD_FORMAT_IDS } from "../../../packages/world/src/formats.ts";
import { cardLegal, openStrength } from "../../../packages/world/src/constructed-builder.ts";
const cards = loadCardPool("data/cards").cards as Map<string, any>;
const rows: string[] = []; const seen = new Set<string>();
for (const f of FIELD_FORMAT_IDS) for (const [k, l] of Object.entries((FORMAT_FIELD as any)[f] ?? {}) as [string, any][]) {
  const deck = l.decklist; const sig = JSON.stringify([...deck].sort((a: any, b: any) => a.cardId.localeCompare(b.cardId)));
  const dup = seen.has(sig); seen.add(sig);
  const out = deck.filter((e: any) => !cardLegal(cards.get(e.cardId), NOTHING_SUDDEN_FORMAT.rule));
  const n = out.reduce((a: number, e: any) => a + e.count, 0);
  rows.push(`${String(n).padStart(2)} | ${(f + ":" + k).padEnd(26)} | ${String(openStrength(`${f}:${k}`) ?? "").padEnd(5)} | ${l.archetype.padEnd(8)} | ${dup ? "(dup) " : ""}${l.name} | ${out.map((e: any) => `${e.count} ${cards.get(e.cardId).name}`).join(", ")}`);
}
console.log(rows.sort().join("\n"));
