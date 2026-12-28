/** How the Usher lists win: npx tsx analysis/s78/usher/read.mts <list> <games.json…> — one JSON row a game to stdout.
 * A game is replayed from its log with the event bus heard. returns = Ushers put onto the battlefield from a graveyard under the list's
 * control; a drain = the opponent's loss of 2 without damage, at once followed by the list's gain of 2 (the Usher's second ability). */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
const pool = loadCardPool(new URL("../../../", import.meta.url).pathname + "data/cards").cards, [ME, ...files] = process.argv.slice(2);
for (const f of files) for (const g of JSON.parse(readFileSync(f, "utf8")).games as any[]) {
  const me = g.spec.players.findIndex((p: any) => p.name === ME), opp = 1 - me;
  const acts = g.log.filter((e: any) => e.t === "ACTION"), rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
  let c = 0; const src: ActionSource = (req) => { const e = acts[c]; if (!e) throw new Error("log exhausted"); if (e.player !== req.player) throw new Error("divergence"); c++; return Promise.resolve(e.action as Action); };
  const rl = new ArrayLog<Action>(), game = new Game(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)] as any, new ReplayRng(rngs, rl), rl, src, g.spec.rules);
  const bus = (game as any).ctx.bus, T: Record<number, { ret: number; drain: number; dmg: number; other: number; start: number }> = {}; let ushers = 0, dmg = false, pend = 0, last = 20, angel = 0, returned: Record<string, number> = {};
  const t = () => (T[game.state.turn] ??= { ret: 0, drain: 0, dmg: 0, other: 0, start: last });
  bus.on("SPELL_CAST", (e: any) => { if (e.controller === me && e.cardId === "the_usher") ushers++; });
  bus.on("ZONE_CHANGE", (e: any) => { if (e.from === "graveyard" && e.to === "battlefield" && e.controller === me) { returned[e.cardId] = (returned[e.cardId] ?? 0) + 1; if (e.cardId === "the_usher") t().ret++; } if (e.cardId === "the_usher" && e.from === "exile" && e.to === "battlefield") angel++; });
  bus.on("DAMAGE", () => { dmg = true; });
  bus.on("LIFE_CHANGE", (e: any) => {
    if (pend) { if (e.player === me && e.delta === 2 && !dmg) t().drain += pend; else t().other += pend; pend = 0; }
    if (e.player === opp) { const x = t(); last = e.total; if (e.delta < 0) { if (dmg) x.dmg -= e.delta; else if (e.delta === -2) pend = 2; else x.other -= e.delta; } } dmg = false; });
  try { await game.run(g.spec.modifiers ?? []); } catch (err) { if ((err as Error).message !== "log exhausted") throw err; }
  if (pend) t().other += pend;
  const S = Object.values(T), sum = (k: "ret" | "drain" | "dmg" | "other") => S.reduce((a, x) => a + x[k], 0), fin = T[game.state.turn] ?? { ret: 0, drain: 0, dmg: 0, other: 0, start: last };
  console.log(JSON.stringify({ opp: g.spec.players[opp].name, game: g.game, won: game.state.result?.winner === me, ok: (game.state.result?.winner ?? null) === g.result.winner, reason: g.result.reason, turn: game.state.turn, ushers, angel, maxRet: Math.max(0, ...S.map((x) => x.ret)), chainTurn: Number(Object.entries(T).find(([, x]) => x.ret >= 2)?.[0] ?? 0), ret: sum("ret"), drain: sum("drain"), dmg: sum("dmg"), other: sum("other"), fin, returned }));
}
