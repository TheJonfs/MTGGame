/** Post-S76: the pilot's Manaba taps that cast nothing with no Cobra out — its hand, lands and pool at each. */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay, type GameView } from "../../../packages/engine/src/index.ts";
import { RandomAgent } from "../../../packages/agents/src/index.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const nm = (id?: string) => (id ? pool.get(id)?.name ?? id : "?");
const want = new Set(process.argv.slice(3));
const file = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { games: any[] };
for (const g of file.games) {
  const tag = `${g.phase}${g.round}.${g.game}`;
  if (g.eventSeed !== 944990 || !want.has(tag)) continue;
  const spec = g.spec, decks: [string[], string[]] = [expandDecklist(spec.players[0].decklist), expandDecklist(spec.players[1].decklist)];
  const rules = { startingLife: 20, handSize: 7, maxTurns: 100, ante: 0, ...(spec.rules.startingPlayer !== undefined ? { startingPlayer: spec.rules.startingPlayer } : {}) };
  const n = (g.log as { t: string }[]).filter((e) => e.t === "ACTION").length;
  let follow = 0;
  await replayThenPlay(pool, decks, g.log, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, rules, spec.modifiers ?? [], undefined, (req: any, v: GameView, a: any) => {
    if (req.player !== 1) return;
    const o = a.type === "activateAbility" ? v.battlefield.find((b) => b.id === a.objectId) : undefined;
    if (o?.cardId === "manaba" || follow > 0) {
      if (o?.cardId === "manaba") follow = 4; else follow--;
      const lands = v.battlefield.filter((b) => b.controller === 1 && pool.get(b.cardId)?.types.includes("Land")).map((b) => `${nm(b.cardId)}${b.tapped ? "(T)" : ""}`).join(", ");
      console.log(`${tag} T${v.turn} ${v.step} ${a.type}${a.color ? " " + a.color : ""}${o ? " " + nm(o.cardId) : ""} | hand: ${v.hand.map((c) => nm(c.cardId)).join(", ")} | lands: ${lands} | pool ${JSON.stringify(v.manaPool)} | options ${req.options?.length ?? "?"}`);
    }
  });
}
