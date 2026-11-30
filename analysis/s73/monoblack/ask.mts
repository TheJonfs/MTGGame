/** Post-S73a (2026-11-30): a recorded game replayed to a turn and step; at each priority decision of `seat` there, what
 * the pilot was offered and how the current pilot scores it (a fresh master agent on the seat's own sixty).
 *   npx tsx analysis/s73/monoblack/ask.mts <games.json> <eventSeed> <index> <turn> <STEP|any> [seat=1] [archetype=midrange] */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
import { HeuristicAgent, difficultyProfile } from "../../../packages/agents/src/index.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const [file, ev, gi, turn, step, seatArg, arch] = process.argv.slice(2) as string[];
const seat = Number(seatArg ?? 1);
const pool = loadCardPool(ROOT + "data/cards").cards;
const g = (JSON.parse(readFileSync(file!, "utf8")).games as any[]).filter((x) => x.eventSeed === Number(ev))[Number(gi)];
const agent = new HeuristicAgent(1, pool, difficultyProfile("master", (arch ?? "midrange") as never, [...g.spec.players[1 - seat].decklist], [...g.spec.players[seat].decklist]));
const acts = g.log.filter((e: any) => e.t === "ACTION"), rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
let cursor = 0; let game!: Game;
const nm = (id: string) => { const o = game.state.objects[id]; return o ? o.cardId : id; };
const source: ActionSource = (req, view) => {
  const e = acts[cursor++];
  if (req.player === seat && game.state.turn === Number(turn) && (step === "any" || game.state.step === step) && req.purpose === "priority") {
    console.log(`\n-- decision ${cursor - 1} ${game.state.step}; stack [${game.state.stack.map((x: any) => nm(x.sourceId ?? x.objectId ?? x.id)).join(" < ")}]; hand [${game.state.players[seat]!.hand.map(nm).join(", ")}]; taken: ${JSON.stringify(e.action).replace(/obj_\d+/g, nm)}`);
    console.log(`   board: ${game.state.battlefield.map((id) => game.state.objects[id]!).filter((o) => o.controller === seat).map((o) => o.cardId + (o.tapped ? "(T)" : "") + (o.summoningSick ? "(sick)" : "")).join(", ")}; pool ${JSON.stringify(game.state.players[seat]!.manaPool)}`);
    const rows = req.actions.filter((a) => a.type !== "tapForMana").map((a) => { let s: number | string; try { s = agent.scorePriorityAction(view, a); } catch (x) { s = `err ${x}`; } return [s, JSON.stringify(a).replace(/obj_\d+/g, nm).slice(0, 170)] as const; });
    for (const [s, t] of rows) console.log(`   ${String(typeof s === "number" ? (Number.isFinite(s) ? s.toFixed(3) : "-inf") : s).padStart(9)}  ${t}`);
  }
  return Promise.resolve(e.action);
};
const rl = new ArrayLog<Action>();
game = new Game(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)], new ReplayRng(rngs, rl), rl, source, g.spec.rules);
await game.run(g.spec.modifiers ?? []);
