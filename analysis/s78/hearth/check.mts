/** Legality of the builds: npx tsx check.mts <format> <deck.json…> (a <deck>.side.json beside one is checked with it) */
import { readFileSync, existsSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.js"; import { fieldFormat } from "../../../packages/world/src/formats.js";
import { checkDeck, sideboardProblem } from "../../../packages/world/src/legality.js";
const [fmt, ...fs] = process.argv.slice(2), f = fieldFormat(fmt!)!, pool = loadCardPool("data/cards").cards; let bad = 0;
for (const p of fs) { const D = JSON.parse(readFileSync(p, "utf8")), s = p.replace(".json", ".side.json"), n = D.reduce((a: number, e: any) => a + e.count, 0);
  for (const e of D) if (!pool.has(e.cardId)) { console.log("no card", e.cardId, p); bad++; }
  const S = existsSync(s) ? JSON.parse(readFileSync(s, "utf8")) : null;
  const P = [...checkDeck(D, null, f.rule, pool).problems, ...(n !== 60 ? [`${n} cards`] : []), ...(S ? [sideboardProblem(D, S, f.rule, pool), S.reduce((a: number, e: any) => a + e.count, 0) !== 15 ? "fifteen not 15" : ""].filter(Boolean) : [])]; if (P.length) { bad++; console.log("BAD", p, P.join("; ")); } }
console.log(fs.length, "decks,", bad, "bad"); process.exit(bad ? 1 : 0);
