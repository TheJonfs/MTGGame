/** Do the pilot's Crypts answer the Usher? Replays saved games: each creature Mardu returns while our Crypt stands untapped, by whose graveyard it came from. */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
const pool = loadCardPool(new URL("../../../", import.meta.url).pathname + "data/cards").cards, N: Record<string, number> = {}, add = (k: string) => { N[k] = (N[k] ?? 0) + 1; };
for (const f of process.argv.slice(2)) for (const g of JSON.parse(readFileSync(f, "utf8")).games as any[]) {
  const me = g.spec.players.findIndex((p: any) => p.name === "marducontrol"), opp = 1 - me;
  if (!JSON.stringify(g.spec.players[opp].decklist).includes("tormods_crypt")) continue;
  const acts = g.log.filter((e: any) => e.t === "ACTION"), rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
  let c = 0; const src: ActionSource = (req) => { const e = acts[c]; if (!e) throw new Error("log exhausted"); c++; return Promise.resolve(e.action as Action); };
  const rl = new ArrayLog<Action>(), game = new Game(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)] as any, new ReplayRng(rngs, rl), rl, src, g.spec.rules);
  const st = () => game.state as any, objs = () => { const b = st().battlefield; return (Array.isArray(b) ? b : [...b.values()]).map((o: any) => typeof o === "string" ? (st().objects.get?.(o) ?? st().objects[o]) : o); };
  const crypt = () => objs().some((o: any) => o?.cardId === "tormods_crypt" && o.controller === opp);
  add("games"); let u = false, ans = false;
  (game as any).ctx.bus.on("SPELL_CAST", (e: any) => { if (e.controller === me && e.cardId === "the_usher") { u = true; add(crypt() ? "Usher cast, our Crypt out" : "Usher cast, no Crypt out"); } });
  (game as any).ctx.bus.on("ZONE_CHANGE", (e: any) => {
    if (e.from === "battlefield" && e.to === "graveyard" && e.cardId === "tormods_crypt") add(st().stack.length > 0 ? "Crypt used with something on the stack" : "Crypt used, empty stack (or destroyed)");
    if (e.from === "graveyard" && e.to === "battlefield" && e.controller === me) add(`returned from ${e.owner === undefined ? "?" : e.owner === me ? "Mardu's" : "our"} graveyard, ${crypt() ? "our Crypt out" : "no Crypt"}`); });
  try { await game.run(g.spec.modifiers ?? []); } catch (err) { if ((err as Error).message !== "log exhausted") throw err; }
}
console.log(JSON.stringify(N, null, 1));
