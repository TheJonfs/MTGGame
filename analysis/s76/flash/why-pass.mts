/** Post-S76: the pilot passed with Manaba mana floating — the board and its scorer's price for each offered action. */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay, type GameView } from "../../../packages/engine/src/index.ts";
import { HeuristicAgent, RandomAgent, difficultyProfile } from "../../../packages/agents/src/index.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const nm = (id?: string) => (id ? pool.get(id)?.name ?? id : "?");
const want = process.argv[3], N = Number(process.argv[4] ?? 3);
let shown = 0;
for (const g of (JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { games: any[] }).games) {
  if (want && String(g.spec.seed) !== want) continue;
  const decks: [string[], string[]] = [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)];
  const rules = { startingLife: 20, handSize: 7, maxTurns: 120, ante: 0, ...g.spec.rules } as never;
  const n = g.log.filter((e: any) => e.t === "ACTION").length;
  const ag = [0, 1].map((s) => new HeuristicAgent(1, pool, difficultyProfile("master", "midrange", [...g.spec.players[1 - s].decklist], [...g.spec.players[s].decklist])));
  const old = [0, 1].map((s) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", [...g.spec.players[1 - s].decklist], [...g.spec.players[s].decklist]), off: (process.env.OFF ?? "secondmain,xsink,counterspread").split(",") }));
  await replayThenPlay(pool, decks, g.log as never, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, rules, (g.spec.modifiers ?? []) as never, undefined, (req: any, v: GameView, a: any) => {
    if (shown >= N || req.purpose !== "priority") return;
    const floating = Object.values(v.manaPool).reduce((x, y) => x + y, 0);
    const manabaTap = a.type === "activateAbility" && v.battlefield.find((b) => b.id === a.objectId)?.cardId === "manaba";
    if (!(a.type === "pass" && floating > 0) && !(manabaTap && floating === 0)) return;
    if (a.type === "pass") shown++;
    const me = req.player as 0 | 1;
    console.log(`\n${g.spec.players[me].name} seed ${g.spec.seed} T${v.turn} ${v.activePlayer === me ? "own" : "their"} ${v.step} — stack ${v.stack.length} did ${a.type}${a.color ? " " + a.color : ""}; pool ${JSON.stringify(v.manaPool)}`);
    console.log(`  hand: ${v.hand.map((c) => nm(c.cardId)).join(", ")}`);
    console.log(`  mine: ${v.battlefield.filter((b) => b.controller === me).map((b) => nm(b.cardId) + (b.tapped ? "(T)" : "")).join(", ")}`);
    console.log(`  theirs: ${v.battlefield.filter((b) => b.controller !== me && b.power !== null).map((b) => `${nm(b.cardId)} ${b.power}/${b.toughness}`).join(", ")}`);
    if (a.type === "pass") for (const c of v.hand) { const d = pool.get(c.cardId)!; if (d.types.includes("Land")) continue; const A = ag[me]! as any; const ready = v.battlefield.filter((b) => b.controller === me && !b.tapped && (pool.get(b.cardId)?.subtypes ?? []).includes("Snake")).length;
      console.log(`    life ${v.life[me]} ready snakes ${ready} | ${d.name}: pays0 ${A.tapBurstPays(v, d.manaCost, 0)} paysAll ${A.tapBurstPays(v, d.manaCost, ready)} cast-score ${A.scorePriorityAction(v, { type: "castSpell", objectId: c.objectId, targets: [] })}`); }
    { const A = ag[me]! as any; const tapG = (req.actions as any[]).find((x) => x.type === "activateAbility" && x.color === "G"); if (tapG) { console.log(`    manaBurst(G) offered=null: ${JSON.stringify(A.manaBurst(v, tapG))}`); A.offered = (req.actions as any[]).filter((x) => x.type !== "tapForMana"); console.log(`    manaBurst(G) offered=live: ${JSON.stringify(A.manaBurst({ ...v }, tapG))}`); A.offered = null; console.log(`    fresh view: ${JSON.stringify(A.manaBurst({ ...v }, tapG))} sinkMemo-fresh; planGated ${A.profile.plan ? A.planGated(v, tapG) : "no plan"}`); } }
    { const A = ag[me]! as any; const c = "{G/U}{G/U}"; console.log(`    CG pays: 0→${A.tapBurstPays(v, c, 0)} 1→${A.tapBurstPays(v, c, 1)} 2→${A.tapBurstPays(v, c, 2)} 1+G→${A.tapBurstPays(v, c, 1, undefined, "G")} 0+G→${A.tapBurstPays(v, c, 0, undefined, "G")}; sources ${JSON.stringify(A.manaSources(v))}; canAct ${v.battlefield.filter((b) => b.controller === me).map((b) => pool.get(b.cardId)!.name + ":" + b.tapped + ":" + b.summoningSick).join(",")}`); }
    for (const x of req.actions as any[]) {
      if (x.type === "tapForMana" || x.type === "untapForMana") continue;
      const o = x.objectId ? v.battlefield.find((b) => b.id === x.objectId) ?? v.hand.find((h) => h.objectId === x.objectId) : undefined;
      const sc = ag[me]!.scorePriorityAction(v, x), so = old[me]!.scorePriorityAction(v, x);
      console.log(`    ${sc === -Infinity ? "-inf" : sc.toFixed(2)} (old ${so === -Infinity ? "-inf" : so.toFixed(2)})  ${x.type} ${nm((o as any)?.cardId)}${x.abilityIndex !== undefined ? "#" + x.abilityIndex : ""}${x.color ? " " + x.color : ""}${x.x !== undefined ? " x=" + x.x : ""}`);
    }
  });
}
