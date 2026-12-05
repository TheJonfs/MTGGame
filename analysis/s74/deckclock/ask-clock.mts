/** S74 book 188: replay a Bant Silt pilot game to a turn's MAIN1; print what the decking clock reads there. */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
import { HeuristicAgent, difficultyProfile } from "../../../packages/agents/src/index.ts";
import { predictAction } from "../../../packages/agents/src/view-sim.ts";
import { FORMAT_FIELD } from "../../../packages/sim/src/open-decks.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const [file, gi, turn] = process.argv.slice(2) as [string, string, string];
const pool = loadCardPool(ROOT + "data/cards").cards;
const g = (JSON.parse(readFileSync(file, "utf8")).games as any[])[Number(gi)];
const D = FORMAT_FIELD.bant!, A = D.silt!, B = D[g.opponent]!;
const agent = new HeuristicAgent(1, pool, difficultyProfile("master", A.archetype as never, [...B.decklist], [...A.decklist])) as any;
const acts = g.log.filter((e: any) => e.t === "ACTION"), rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
let cursor = 0, done = false; let game!: Game;
const source: ActionSource = (req, view) => {
  const e = acts[cursor++];
  if (!done && req.player === 0 && game.state.turn === Number(turn) && game.state.step === "MAIN1") {
    done = true;
    console.log("libs", view.librarySizes, "life", view.life, "stack", view.stack.length, "step", view.step, "active", view.activePlayer);
    console.log("crackback now", agent.crackbackLethal(view, [], null));
    for (const o of view.battlefield) if (o.power !== null) console.log("  ", o.controller, o.cardId, o.power, o.toughness, o.keywords.join(","), o.tapped ? "T" : "", o.cantAttack ? "cantAttack" : "", o.cantBlock ? "cantBlock" : "");
    for (const a of req.actions) if (a.type === "castSpell") { const p = predictAction(view, a, agent.defs, agent.C); console.log(view.hand.find((h: any) => h.objectId === a.objectId)?.cardId, "crackback after", agent.crackbackLethal(p.view, [], null), "bonus", agent.deckClockBonus(view, a, p.view), "pred board", p.view.battlefield.filter((o: any) => o.controller === 0 && o.power !== null).map((o: any) => o.cardId).join(",")); }
  }
  return Promise.resolve(e.action);
};
const rl = new ArrayLog<Action>();
game = new Game(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)], new ReplayRng(rngs, rl), rl, source, g.spec.rules);
await game.run([]);
