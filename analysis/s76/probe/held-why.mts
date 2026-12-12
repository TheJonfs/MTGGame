/** S76: at the windows where an instant-speed answer was castable at an Order Druid and the holder passed — the scorer's
 * price for the cast, for the pass, and for what it did. First N cases. npx tsx held-why.mts <format> <games.json…> */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay, type Action, type GameView, type ActionRequest } from "../../../packages/engine/src/index.ts";
import { HeuristicAgent, RandomAgent, difficultyProfile } from "../../../packages/agents/src/index.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const FORMAT = process.argv[2]!, files = process.argv.slice(3);
const TARGET = process.env.TARGET ?? "order_druid", N = Number(process.env.N ?? 30);
const lists = JSON.parse(readFileSync(`${ROOT}data/convocation/formats/${FORMAT}/lists.json`, "utf8")).lists as { key: string; archetype: string }[];
const arch = (k: string) => (lists.find((l) => l.key === k)?.archetype ?? "midrange") as never;
const nm = (id: string) => pool.get(id)?.name ?? id;
let shown = 0; const tally: Record<string, number> = {};
for (const file of files) for (const g of (JSON.parse(readFileSync(file, "utf8")) as { games: any[] }).games) {
  const decks: [string[], string[]] = [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)];
  const rules = { startingLife: 20, handSize: 7, maxTurns: 120, ante: 0, ...g.spec.rules } as never;
  const n = g.log.filter((e: any) => e.t === "ACTION").length;
  const agents = [0, 1].map((s) => new HeuristicAgent(1, pool, difficultyProfile("master", arch(g.spec.players[s].name), [...g.spec.players[1 - s].decklist], [...g.spec.players[s].decklist])));
  const seenKey = new Set<string>();
  await replayThenPlay(pool, decks, g.log as never, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, rules, (g.spec.modifiers ?? []) as never, undefined, (req: ActionRequest, v: GameView, a: Action) => {
    if (req.purpose !== "priority") return;
    const me = req.player as 0 | 1;
    const druids = v.battlefield.filter((o) => o.controller !== me && o.cardId === TARGET);
    if (!druids.length) return;
    const casts = (req.actions.filter((x) => x.type === "castSpell") as any[]).filter((x) => x.targets.some((t: any) => t.kind === "object" && druids.some((d) => d.id === t.id)) || v.hand.find((h) => h.objectId === x.objectId)?.cardId === "reapers_forerunner");
    if (!casts.length || (a.type === "castSpell" && casts.some((c) => c.objectId === (a as any).objectId))) return;
    const key = `${v.turn}:${v.step}:${v.stack.length}`; if (seenKey.has(key)) return; seenKey.add(key);
    const ag = agents[me]!;
    const pass = ag.scorePriorityAction(v, { type: "passPriority" } as never);
    for (const c of casts) {
      const card = v.hand.find((h) => h.objectId === c.objectId)!.cardId;
      const sc = ag.scorePriorityAction(v, c);
      const GATES = ["bounceCostBlocked", "costFloorBlocked", "discardWasteGated", "emptyTargetsWasteGated", "pumpWasteGated", "fleetingWasteGated", "threatenGated", "tapperGated", "legendDuplicateGated", "cantripTimingGated", "ownerBlinkTimingGated", "flashAuraHeld", "upkeepInstantGated", "entersModesHeld", "flashTimingGated", "selfCounterGated", "spellPayoffHoldGated", "faceBurnHoldGated", "alreadyAnsweredGated", "burnKillsGated", "burnHoldGated", "sweepWaitGated", "payoffCostGated", "counterWarGated", "attackAuraOnNonAttackerGated", "entersHarmGated", "selfPumpGated", "teamPumpGated", "teamGrantGated", "secondAnswerGated", "pingTimingGated", "stunTimingGated", "graveyardTokensGated", "idleSinkGated", "glaciersDropGated", "glaciersActivationGated", "libraryDrawGated", "ownDeckGated", "collectorGated", "plainscyclingGated", "edictWasteGated", "altarGated", "buriedGated", "planGated", "graveyardHateGated", "hallowGated", "skeletonGated", "yardReturnPending", "lifeForCardsGated", "lockHoldGated", "removalHoldGated", "accumulatorSpendGated", "floodSinkGated", "landUntapGated", "selfSacSearchGated", "tapMillTimingGated"];
      const gate = sc === -Infinity ? GATES.filter((n) => { try { return (ag as any)[n](v, c); } catch { return false; } }).join("+") || "?" : "";
      const why = sc === -Infinity ? `gated (${gate})` : sc <= pass ? "priced under the pass" : "priced above the pass (softmax or a later choice)";
      tally[`${nm(card)}: ${why} — ${v.activePlayer === me ? "own" : "their"} ${v.step}`] = (tally[`${nm(card)}: ${why} — ${v.activePlayer === me ? "own" : "their"} ${v.step}`] ?? 0) + 1;
      if (shown < N) { shown += 1; console.log(`${g.spec.players[me].name} m${g.round} g${g.game} t${v.turn} ${v.activePlayer === me ? "own" : "their"} ${v.step} stack ${v.stack.length}: ${nm(card)} at ${nm(TARGET)} = ${sc === -Infinity ? "-inf" : sc.toFixed(2)}; pass = ${pass.toFixed(2)}; did ${a.type}${a.type === "castSpell" ? " " + nm(v.hand.find((h) => h.objectId === (a as any).objectId)?.cardId ?? "") : ""}`); }
    }
  });
}
console.log("\n" + Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n}  ${k}`).join("\n"));
