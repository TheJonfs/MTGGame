/** S74 Part 5, concern 95 (probe): every Wrackroot activation by seat 0 — whose turn, the step, the target, the hand
 * held and the lands left untapped after it.   npx tsx analysis/s74/deckclock/probe95.mts <games.json> */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const all = JSON.parse(readFileSync(process.argv[2]!, "utf8")).games as any[];
const tally: Record<string, number> = {}; let uses = 0, games = 0, withWrack = 0;
for (const [gi, g] of all.entries()) {
  const acts = g.log.filter((e: any) => e.t === "ACTION"), rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
  let cursor = 0, had = false; let game!: Game;
  const source: ActionSource = (req) => {
    const e = acts[cursor++]; const s = game.state, a = e.action;
    const objs = Object.values(s.objects) as any[];
    if (!had && objs.some((o) => o.zone === "battlefield" && o.controller === 0 && o.cardId === "wrackroot")) had = true;
    if (req.player === 0 && a.type === "activateAbility" && s.objects[a.objectId]?.cardId === "wrackroot" && a.abilityIndex === 2) {
      uses++;
      const t = s.objects[a.targets?.[0]?.id] as any, own = s.activePlayer === 0;
      const hand = objs.filter((o) => o.zone === "hand" && o.owner === 0).map((o) => o.cardId);
      const lands = objs.filter((o) => o.zone === "battlefield" && o.controller === 0 && pool.get(o.cardId)!.types.includes("Land"));
      const untapped = lands.filter((o) => !o.tapped).length;
      const key = `${own ? "our" : "their"} ${s.step}, ${t?.controller === 0 ? "our" : "their"} creature`;
      tally[key] = (tally[key] ?? 0) + 1;
      console.log(`g${gi} t${s.turn} ${key}: ${t?.cardId}; lands ${lands.length} (untapped before paying ${untapped}); hand [${hand.join(", ")}]`);
    }
    return Promise.resolve(a);
  };
  const rl = new ArrayLog<Action>();
  game = new Game(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)], new ReplayRng(rngs, rl), rl, source, g.spec.rules);
  try { await game.run([]); } catch { continue; }
  games++; if (had) withWrack++;
}
console.log(`\ngames ${games}, with Wrackroot out ${withWrack}, uses ${uses}`); for (const [k, n] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${n}  ${k}`);
