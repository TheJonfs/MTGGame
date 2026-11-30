/** Book 187's check: round four, game two replayed to the bad block (decision 43), then played on by the pilot (seat 1; seat 0 passes) to the end of combat. */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { replayThenPlay, expandDecklist, type Agent } from "../../../packages/engine/src/index.ts";
import { HeuristicAgent, difficultyProfile } from "../../../packages/agents/src/index.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const g = (JSON.parse(readFileSync(process.argv[2]!, "utf8")).games as any[]).filter((x) => x.eventSeed === 414697)[7];
const ai = new HeuristicAgent(1, pool, difficultyProfile("master", "midrange" as never, [...g.spec.players[0].decklist], [...g.spec.players[1].decklist]));
const passer: Agent = { chooseAction: async (_v, req) => req.actions.find((a) => a.type === "pass") ?? req.actions[0]! };
let n = 0;
class Stop extends Error {}
try {
  await replayThenPlay(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)], g.log, 43, null, [passer, ai], 7, g.spec.rules, [], (req, view, action) => {
    const nm = (id: string) => view.battlefield.find((o) => o.id === id)?.cardId ?? id;
    console.log(`T${view.turn} ${view.step} P${req.player} ${JSON.stringify(action).replace(/obj_\d+/g, nm).slice(0, 140)}`);
    if (view.turn > 5 || ++n > 14) { console.log("board P1:", view.battlefield.filter((o) => o.controller === 1 && o.power !== null).map((o) => `${o.cardId} ${o.power}/${o.toughness}`).join(", "), "| P0:", view.battlefield.filter((o) => o.controller === 0 && o.power !== null).map((o) => o.cardId).join(", ")); throw new Stop(); }
  });
} catch (e) { if (!(e instanceof Stop)) throw e; }
