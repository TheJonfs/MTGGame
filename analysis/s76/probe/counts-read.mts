/**
 * S76 Part 1 — three counts over saved games (concerns 104, 107, 110), with the scorer's prices.
 *   npx tsx analysis/s76/probe/counts-read.mts <games.json …> > counts.md
 * A (104): every removal spell cast at an opposing creature — was an ability of that creature already on the stack (its
 *   value banked), was it a token of power 1 or less; the target's worth (objectValue) beside the best creature opposite.
 * B (107): hand-size discards (what went), a draw spell cast with a creature of mana value 4+ castable, and the cards
 *   the loser held when the game ended — every list, and Temur Ramp apart.
 * C (110): Seasoned Pyromancer's discards — what went, and what stayed that the rule ranks above it.
 */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay, type Action, type GameView, type ActionRequest } from "../../../packages/engine/src/index.ts";
import { RandomAgent, objectValue } from "../../../packages/agents/src/index.ts";
import { answersCreatures } from "../../../packages/world/src/sideboard-ai.ts";

const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const files = process.argv.slice(2).filter((f) => f.endsWith(".json"));
const nm = (id?: string) => (id ? pool.get(id)?.name ?? id : "?");
const def = (id: string) => pool.get(id);
const mv = (id: string) => { const c = def(id)?.manaCost ?? ""; let n = 0; for (const m of c.matchAll(/\{([^}]+)\}/g)) n += /^\d+$/.test(m[1]!) ? Number(m[1]) : m[1] === "X" ? 0 : 1; return n; };
const isLand = (id: string) => !!def(id)?.types.includes("Land");
const isCreature = (id: string) => !!def(id)?.types.includes("Creature");
const draws = (id: string) => !isCreature(id) && (def(id)?.spellEffect ?? []).some((e: any) => e.type === "draw" && (typeof e.count !== "number" || e.count >= 2));
const bump = (m: Record<string, number>, k: string, n = 1) => { m[k] = (m[k] ?? 0) + n; };
const show = (m: Record<string, number>, top = 14) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, n]) => `${k} ${n}`).join(", ") || "—";

// A
let casts = 0, banked = 0, tokens = 0, bankedWorse = 0, tokenWorse = 0;
const bankedBy: Record<string, number> = {}, bankedAt: Record<string, number> = {}, tokenBy: Record<string, number> = {}, tokenAt: Record<string, number> = {}, bankedList: Record<string, number> = {};
const bankedGap: number[] = [], tokenGap: number[] = [];
// B
type B = { games: number; lost: number; discardTurns: number; discarded: Record<string, number>; discardedCreature4: number; drawOverBody: number; drawCasts: number; drawOverWhat: Record<string, number>; heldAtLoss: number[]; lostHolding5: number };
const bRows = new Map<string, B>();
const bRow = (k: string) => { let r = bRows.get(k); if (!r) { r = { games: 0, lost: 0, discardTurns: 0, discarded: {}, discardedCreature4: 0, drawOverBody: 0, drawCasts: 0, drawOverWhat: {}, heldAtLoss: [], lostHolding5: 0 }; bRows.set(k, r); } return r; };
// C
let pyro = 0; const pyroWent: Record<string, number> = {}, pyroKept: Record<string, number> = {}, pyroBy: Record<string, number> = {}; let pyroRemovalOverLand = 0, pyroRemoval = 0, pyroRemovalOverCheaper = 0;

let games = 0;
for (const file of files) {
  for (const g of (JSON.parse(readFileSync(file, "utf8")) as { games: any[] }).games) {
    games += 1;
    const names = g.spec.players.map((p: any) => p.name as string);
    const decks: [string[], string[]] = [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)];
    const rules = { startingLife: 20, handSize: 7, maxTurns: 120, ante: 0, ...g.spec.rules } as never;
    const n = g.log.filter((e: any) => e.t === "ACTION").length;
    const lastHand: [number, number] = [0, 0];
    const discardTurn: [number, number] = [-1, -1];
    for (const s of [0, 1]) { const r = bRow(names[s]); r.games += 1; if (g.result.winner === 1 - s) r.lost += 1; }
    await replayThenPlay(pool, decks, g.log as never, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, rules, (g.spec.modifiers ?? []) as never, undefined, (req: ActionRequest, v: GameView, a: Action) => {
      const me = req.player as 0 | 1;
      lastHand[me] = v.hand.length;
      if (a.type === "castSpell") {
        const card = v.hand.find((c) => c.objectId === a.objectId)?.cardId;
        const d = card ? def(card) : undefined;
        const tg = a.targets?.[0];
        const o = tg?.kind === "object" ? v.battlefield.find((b) => b.id === (tg as any).id) : undefined;
        if (d && !isCreature(card!) && answersCreatures(d) && o && o.controller !== me && o.power !== null) {
          casts += 1;
          const worth = objectValue(pool, o);
          const best = Math.max(0, ...v.battlefield.filter((b) => b.controller !== me && b.power !== null && b.id !== o.id).map((b) => objectValue(pool, b)));
          if (v.stack.some((s) => s.sourceId === o.id && s.controller !== me)) { banked += 1; bump(bankedBy, nm(card)); bump(bankedAt, nm(o.cardId)); bump(bankedList, names[me]); bankedGap.push(best - worth); if (best > worth) bankedWorse += 1; }
          if (o.token && (o.power ?? 0) <= 1) { tokens += 1; bump(tokenBy, nm(card)); bump(tokenAt, `${nm(o.cardId)} ${o.power}/${o.toughness}`); tokenGap.push(best - worth); if (best > worth) tokenWorse += 1; }
        }
        if (card && draws(card) && v.activePlayer === me && (v.step === "MAIN1" || v.step === "MAIN2")) {
          const r = bRow(names[me]); r.drawCasts += 1;
          const bodies = (req.actions.filter((x) => x.type === "castSpell") as any[]).map((x) => v.hand.find((c) => c.objectId === x.objectId)?.cardId).filter((c): c is string => !!c && isCreature(c) && mv(c) >= 4);
          if (bodies.length) { r.drawOverBody += 1; bump(r.drawOverWhat, `${nm(card)} over ${nm([...bodies].sort((x, y) => mv(y) - mv(x))[0])}`); }
        }
      }
      if (req.purpose === "discard" && a.type === "discard") {
        const card = v.hand.find((c) => c.objectId === (a as any).objectId)?.cardId;
        if (!card) return;
        if (v.step !== "CLEANUP" && !req.revealed && v.activePlayer === me && v.battlefield.some((b) => b.controller === me && b.cardId === "seasoned_pyromancer") && decks[me].includes("seasoned_pyromancer")) {
          pyro += 1; bump(pyroWent, nm(card)); bump(pyroBy, names[me]);
          const rest = v.hand.filter((c) => c.objectId !== (a as any).objectId).map((c) => c.cardId);
          if (def(card) && answersCreatures(def(card)!)) {
            pyroRemoval += 1;
            if (rest.some(isLand)) pyroRemovalOverLand += 1;
            const cheaper = rest.filter((c) => !isLand(c) && !answersCreatures(def(c)!) && mv(c) < mv(card));
            if (cheaper.length) { pyroRemovalOverCheaper += 1; for (const c of new Set(cheaper)) bump(pyroKept, `${nm(card)} went, ${nm(c)} stayed`); }
          }
        } else if (!req.source && v.step === "CLEANUP") {
          const r = bRow(names[me]);
          if (discardTurn[me] !== v.turn) { discardTurn[me] = v.turn; r.discardTurns += 1; }
          bump(r.discarded, nm(card));
          if (isCreature(card) && mv(card) >= 4) r.discardedCreature4 += 1;
        }
      }
    });
    if (g.result.winner !== null) { const l = (1 - g.result.winner) as 0 | 1; const r = bRow(names[l]); r.heldAtLoss.push(lastHand[l]); if (lastHand[l] >= 5) r.lostHolding5 += 1; }
  }
}
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]!.toFixed(1) : "–"; };
const mean = (xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : "–");
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "—");
const L: string[] = [`# Three counts — ${games} games`, "", "## A — removal at a body whose value is banked (104, 110's Char at a token)", "",
  `Removal spells cast at an opposing creature: **${casts}**.`, "",
  `- **At a creature whose own ability was already on the stack: ${banked}** (${pct(banked, casts)}). A better creature stood opposite in ${bankedWorse} of them (the gap, best other − target, median ${med(bankedGap)}). By spell: ${show(bankedBy)}. At: ${show(bankedAt)}. By list: ${show(bankedList)}.`,
  `- **At a token of power 1 or less: ${tokens}** (${pct(tokens, casts)}). A better creature stood opposite in ${tokenWorse} (gap median ${med(tokenGap)}). By spell: ${show(tokenBy)}. At: ${show(tokenAt)}.`,
  "", "## B — drawing instead of deploying; discarding to hand size (107)", "",
  "| list | games | lost | turns it discarded to hand size | cards discarded | creatures of mana value 4+ among them | draw spells cast in its main phase | of those, with a creature of mana value 4+ castable | lost holding five or more | cards held at a loss, mean |", "|---|---|---|---|---|---|---|---|---|---|"];
const bs = [...bRows].sort((a, b) => b[1].discardTurns / b[1].games - a[1].discardTurns / a[1].games);
for (const [k, r] of bs) { const nd = Object.values(r.discarded).reduce((a, b) => a + b, 0); if (nd === 0 && r.drawOverBody === 0) continue; L.push(`| ${k} | ${r.games} | ${r.lost} | ${r.discardTurns} | ${nd} | ${r.discardedCreature4} | ${r.drawCasts} | ${r.drawOverBody} | ${r.lostHolding5} (${pct(r.lostHolding5, r.lost)}) | ${mean(r.heldAtLoss)} |`); }
L.push("", "What went at hand size, the lists that discarded most:", "");
for (const [k, r] of bs.slice(0, 8)) L.push(`- **${k}**: ${show(r.discarded, 10)}. Draw over a body: ${show(r.drawOverWhat, 6)}.`);
const ramp = bRows.get("ramp"); if (ramp) L.push("", `**Temur Ramp**: ${ramp.games} games, lost ${ramp.lost}; discarded to hand size on ${ramp.discardTurns} turns — ${show(ramp.discarded, 12)}; ${ramp.drawOverBody} of ${ramp.drawCasts} main-phase draw spells were cast with a creature of mana value 4+ castable (${show(ramp.drawOverWhat, 8)}); lost holding five or more in ${ramp.lostHolding5} of ${ramp.lost} losses (mean ${mean(ramp.heldAtLoss)} cards).`);
L.push("", "## C — Seasoned Pyromancer's discards (110)", "", `Cards discarded to the Pyromancer: **${pyro}** (${show(pyroBy)}).`, "",
  `- What went: ${show(pyroWent, 20)}.`, `- **A removal spell went ${pyroRemoval} times** (${pct(pyroRemoval, pyro)}): with a land in hand ${pyroRemovalOverLand}; with a cheaper card that is not removal in hand ${pyroRemovalOverCheaper}.`, `- The pairs: ${show(pyroKept, 16)}.`);
console.log(L.join("\n"));
