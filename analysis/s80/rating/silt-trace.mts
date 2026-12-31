/** S80 Part 3, concern 171: what moved Silt Spirit's Limited number between pilots 177 and 193. The Sealed decks that play
 * it (v1.8's builds), each against its next neighbours, twice on the same seeds: the Silt deck's pilot with the named books on or off.
 * tsx silt-trace.mts <pools> <games> <shard i/n> <off words, + joined> ; prints JSON {arm:{seen:[w,n],unseen:[w,n]}} */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.js";
import { runMatch } from "../../../packages/engine/src/index.js";
import { HeuristicAgent, difficultyProfile } from "../../../packages/agents/src/index.js";
import { buildLimitedDeck } from "../../../packages/world/src/limited-builder.js";
import { rollSealedPool } from "../../../packages/world/src/packs.js";
import { limitedView } from "../../../packages/world/src/rating.js";
const R = "/Users/christopherjones/MTGGame/", rd = (f: string) => JSON.parse(readFileSync(R + f, "utf8"));
const cards = loadCardPool(R + "data/cards").cards, sets = rd("data/convocation/sets.json"), rec = rd("data/convocation/recipes.json").recipes;
const N = +process.argv[2]!, G = +process.argv[3]!, [si, sn] = process.argv[4]!.split("/").map(Number) as [number, number], arms = process.argv.slice(5);
const set = sets.sets.find((s: any) => s.id === "plane"), recipe = rec.find((r: any) => r.id === "classic"), rating = limitedView(rd("analysis/s80/rating/v1.8.json"));
const decks = Array.from({ length: N }, (_, i) => buildLimitedDeck(rollSealedPool(set, recipe, cards, sets.power, 176 * 100003 + i, 6).flat(), rating, cards).deck);
const silt = decks.map((d, i) => [d, i] as const).filter(([d]) => d.some((e) => e.cardId === "silt_spirit")).map(([, i]) => i);
const out: any = { decks: silt.length }; let p = 0;
for (const i of silt) for (let d = 1; d <= 10; d++) { if (p++ % sn !== si) continue;
  const A = decks[i]!, B = decks[(i + d) % N]!;
  for (let g = 0; g < G; g++) for (const arm of ["on", ...arms]) {
    const seat = g % 2, seed = 171000 + p * 1009 + g * 37, pr: any = difficultyProfile("master", "midrange", B);
    if (arm !== "on") pr.off = [...(pr.off ?? []), ...arm.split("+")];
    const inner = new HeuristicAgent(seed * 2 + 1, cards, pr); let seen = false;
    const a = { chooseAction: (v: any, q: any) => { seen ||= v.hand.some((c: any) => c.cardId === "silt_spirit"); return inner.chooseAction(v, q); } };
    const b = new HeuristicAgent(seed * 2 + 2, cards, difficultyProfile("master", "midrange", A)), [d0, d1] = seat ? [B, A] : [A, B];
    const r = await runMatch({ seed, players: [{ name: "a", decklist: d0, agent: "heuristic:master" }, { name: "b", decklist: d1, agent: "heuristic:master" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 120 }, modifiers: [] } as any, cards, (seat ? [b, a] : [a, b]) as any);
    const x = ((out[arm] ??= { seen: [0, 0], unseen: [0, 0] })[seen ? "seen" : "unseen"]); x[0] += r.winner === null ? 0.5 : r.winner === seat ? 1 : 0; x[1]++;
  } }
console.log(JSON.stringify(out));
