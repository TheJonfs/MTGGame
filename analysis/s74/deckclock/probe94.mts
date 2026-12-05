/** S74 Part 5, concern 94 (probe): in Bant Silt's games, with a Silt Spirit out on seat 0's side, how often seat 0's
 * creatures attack (giving up the granted tap-mill of their toughness), by card; and how the game ended.
 *   npx tsx analysis/s74/deckclock/probe94.mts <games.json> [formatId] */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const all = (JSON.parse(readFileSync(process.argv[2]!, "utf8")).games as any[]).filter((g) => !process.argv[3] || g.formatId === process.argv[3]);
const by: Record<string, { turns: number; attacks: number; dmg: number; millGiven: number }> = {};
let games = 0, spiritGames = 0, turnsWithSpirit = 0, turnsAttacked = 0; const perGame: string[] = [];
for (const [gi, g] of all.entries()) {
  const acts = g.log.filter((e: any) => e.t === "ACTION"), rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
  let cursor = 0, lastTurn = -1, gTurns = 0, gAtk = 0; let game!: Game;
  const seenTurn = new Set<number>();
  const source: ActionSource = (req) => {
    const e = acts[cursor++]; const s = game.state;
    if (s.activePlayer === 0 && s.step === "DECLARE_ATTACKERS" && req.player === 0) {
      const mine = Object.values(s.objects).filter((o: any) => o.zone === "battlefield" && o.controller === 0) as any[];
      const spirit = mine.some((o) => o.cardId === "silt_spirit");
      if (spirit && !seenTurn.has(s.turn)) {
        seenTurn.add(s.turn); gTurns++; turnsWithSpirit++;
        for (const o of mine) { const d = pool.get(o.cardId)!; if (!d.types.includes("Creature") || o.tapped || o.summoningSick || d.keywords?.includes("defender")) continue; (by[o.cardId] ??= { turns: 0, attacks: 0, dmg: 0, millGiven: 0 }).turns++; }
        lastTurn = -1;
      }
      if (spirit && e.action.type === "declareAttacker") {
        const o = s.objects[e.action.objectId] as any, d = pool.get(o.cardId)!; const r = (by[o.cardId] ??= { turns: 0, attacks: 0, dmg: 0, millGiven: 0 });
        r.attacks++; r.dmg += d.power ?? 0; r.millGiven += d.toughness ?? 0;
        if (lastTurn !== s.turn) { lastTurn = s.turn; turnsAttacked++; gAtk++; }
      }
    }
    return Promise.resolve(e.action);
  };
  const rl = new ArrayLog<Action>();
  game = new Game(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)], new ReplayRng(rngs, rl), rl, source, g.spec.rules);
  try { await game.run([]); } catch (x) { console.log("replay failed", gi, String(x).slice(0, 80)); continue; }
  games++; if (gTurns) { spiritGames++; perGame.push(`${gi}:${g.result?.winner === 0 ? "W" : "L"} ${gAtk}/${gTurns}`); }
}
console.log(`games ${games}, with a Silt Spirit out at an attack step ${spiritGames}; our turns with it out ${turnsWithSpirit}, attacked on ${turnsAttacked} (${(100 * turnsAttacked / Math.max(1, turnsWithSpirit)).toFixed(0)}%)`);
console.log("card: turns able to attack, attacks, printed power sent, printed toughness (the mill given up)");
for (const [c, r] of Object.entries(by).sort((a, b) => b[1].attacks - a[1].attacks)) console.log(`  ${c}: ${r.turns} able, ${r.attacks} attacks (${(100 * r.attacks / Math.max(1, r.turns)).toFixed(0)}%), power ${r.dmg}, toughness ${r.millGiven}`);
console.log("per game (index:result attackTurns/turnsWithSpirit): " + perGame.join("  "));
