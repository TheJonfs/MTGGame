/** Which pairings can book 212, book 213 or ownyard change? One seat needs a flash creature, a counter, or a Crypt in its seventy-five. */
import { writeFileSync } from "node:fs";
import { loadCardPool } from "../../packages/cards/src/loader.ts";
import { FORMAT_FIELD } from "../../packages/sim/src/open-decks.ts";
import { countersWhat, isFlashBody } from "../../packages/agents/src/index.ts";
const pool = loadCardPool(process.cwd() + "/data/cards").cards, R: any = {}; let t = 0, all = 0;
const crypt = (d: any) => (d.abilities ?? []).some((a: any) => a.kind === "activated" && a.effects.some((e: any) => e.type === "exileGraveyard"));
for (const f of Object.keys(FORMAT_FIELD)) {
  if (f === "open-no-power") continue;
  const L = Object.values(FORMAT_FIELD[f]!) as any[], hot = L.filter((l) => [...l.decklist, ...(l.sideboard ?? [])].some((c: any) => { const d = pool.get(c.cardId)!; return countersWhat(d) || isFlashBody(d) || crypt(d); })).map((l) => l.key);
  const n = L.length, c = n - hot.length, p = n * (n - 1) / 2, tp = p - c * (c - 1) / 2; t += tp; all += p; R[f] = { keys: L.map((l) => l.key), hot };
  console.log(f.padEnd(15), n, "lists, hot", hot.length, "pairings that can change", tp, "of", p);
}
console.log("ALL", t, "of", all); writeFileSync("analysis/s79/touched.json", JSON.stringify(R));
