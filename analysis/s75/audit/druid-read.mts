/**
 * S75 Part 4 — the Druid audit's read of saved games (open:rr --save-games): every game of a field list against Hydro
 * Rock replayed by the engine from its log, with the event bus heard.
 *   npx tsx analysis/s75/audit/druid-read.mts <games.json> [<games.json> …] > read.md
 * Per opponent: Order Druids cast; countered; dead (or bounced, or stolen) before Hydro Rock's next untap; alive at
 * that untap — and what answers the opponent then held uncast; Druids used and what they fetched. The loop: games in
 * which Time Walk is cast a second time, the turn, whether the chain was broken, the result.
 */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";

const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const HR = process.env.HR ?? "hydrorock";
const files = process.argv.slice(2);
const games = files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")).games as any[]).filter((g) => g.spec.players.some((p: any) => p.name === HR));
// the count's classes (analysis/s75/audit/count.py), by card id
const ANSWER = new Set(["doom_blade", "putrefy", "diabolic_edict", "boomerang", "reapers_forerunner", "prey_upon", "man_o_war", "aether_channeler", "temporal_spring", "protocol"]);
const INSTANT = new Set(["doom_blade", "putrefy", "diabolic_edict", "boomerang", "reapers_forerunner"]);
const name = (id: string) => pool.get(id)?.name ?? id;

type Row = { games: number; hrWins: number; cast: number; countered: number; early: number; earlyBy: Record<string, number>; alive: number; heldWhenAlive: Record<string, number>; aliveWithAnswer: number; aliveWithInstant: number; used: number; fetched: Record<string, number>; diedLater: number; unused: number;
  twFirst: number; twCountered: number; loops: number; loopTurns: number[]; loopBroken: number; brokenBy: Record<string, number>; loopWon: number; loopGames: string[]; gyExileCast: Record<string, number>; laterGames: number };
const rows = new Map<string, Row>();
const row = (k: string): Row => { let r = rows.get(k); if (!r) { r = { games: 0, hrWins: 0, cast: 0, countered: 0, early: 0, earlyBy: {}, alive: 0, heldWhenAlive: {}, aliveWithAnswer: 0, aliveWithInstant: 0, used: 0, fetched: {}, diedLater: 0, unused: 0, twFirst: 0, twCountered: 0, loops: 0, loopTurns: [], loopBroken: 0, brokenBy: {}, loopWon: 0, loopGames: [], gyExileCast: {}, laterGames: 0 }; rows.set(k, r); } return r; };
const bump = (m: Record<string, number>, k: string, n = 1) => { m[k] = (m[k] ?? 0) + n; };

for (const g of games) {
  const hr = g.spec.players.findIndex((p: any) => p.name === HR) as 0 | 1, opp = (1 - hr) as 0 | 1;
  const R = row(g.spec.players[opp].name);
  R.games += 1; if (g.game > 0) R.laterGames += 1;
  const acts = g.log.filter((e: any) => e.t === "ACTION");
  const rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
  let cursor = 0;
  let game!: Game;
  const source: ActionSource = (req) => { const e = acts[cursor]; if (!e) throw new Error("log exhausted"); if (e.player !== req.player) throw new Error(`divergence at ${cursor}`); cursor++; return Promise.resolve(e.action as Action); };
  const dl: [string[], string[]] = [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)];
  const rl = new ArrayLog<Action>();
  game = new Game(pool, dl, new ReplayRng(rngs, rl), rl, source, g.spec.rules);
  const bus = (game as any).ctx.bus;
  const live = new Map<string, { untapSeen: boolean }>(); // Order Druids on the battlefield under Hydro Rock
  let lastOppSpell = "combat or an ability", sacrificed = new Set<string>(), awaitingFetch = 0;
  let twCasts = 0, loopOn = false, broken = false, twOnStack: string | null = null, hydroLeftBy = "";
  bus.on("SPELL_CAST", (e: any) => {
    if (e.controller === opp) lastOppSpell = name(e.cardId);
    if (e.controller === opp && ["tormods_crypt", "faerie_macabre"].includes(e.cardId)) bump(R.gyExileCast, name(e.cardId));
    if (e.controller === hr && e.cardId === "order_druid") R.cast += 1;
    if (e.controller === hr && e.cardId === "time_walk") { twCasts += 1; twOnStack = e.objectId; if (twCasts === 1) R.twFirst += 1; if (twCasts === 2) { loopOn = true; R.loops += 1; R.loopTurns.push(game.state.turn); } }
  });
  bus.on("SACRIFICED", (e: any) => { sacrificed.add(e.objectId); });
  bus.on("ZONE_CHANGE", (e: any) => {
    if (e.cardId === "order_druid") {
      if (e.from === "stack" && e.to === "battlefield" && e.controller === hr) live.set(e.newId, { untapSeen: false });
      else if (e.from === "stack" && e.to !== "battlefield" && e.controllerBefore === hr) R.countered += 1;
      else if (e.from === "battlefield" && live.has(e.oldId)) {
        const d = live.get(e.oldId)!; live.delete(e.oldId);
        if (sacrificed.has(e.oldId) && d.untapSeen) { R.used += 1; awaitingFetch += 1; }
        else if (!d.untapSeen) { R.early += 1; bump(R.earlyBy, lastOppSpell); }
        else R.diedLater += 1;
      }
    }
    if (awaitingFetch > 0 && e.from === "library" && e.to === "battlefield" && e.controller === hr) { awaitingFetch -= 1; bump(R.fetched, name(e.cardId)); }
    if (e.cardId === "time_walk" && e.from === "stack" && e.to !== "graveyard" && e.oldId === twOnStack) { /* resolved to elsewhere */ }
    if (e.cardId === "time_walk" && e.from === "stack" && e.oldId === twOnStack) twOnStack = null;
    if (loopOn && e.cardId === "hydroilaur" && e.from === "battlefield" && e.controllerBefore === hr) hydroLeftBy = lastOppSpell;
    if (e.cardId === "protocol" || e.cardId === "control_magic") { /* a steal is read at the untap below */ }
  });
  bus.on("STEP_BEGIN", (e: any) => {
    if (e.step !== "UNTAP") return;
    const s = game.state;
    if (e.activePlayer === opp && loopOn && !broken) { broken = true; R.loopBroken += 1; bump(R.brokenBy, hydroLeftBy || "the chain ran out (no attack or no return)"); }
    if (e.activePlayer !== hr) return;
    for (const [id, d] of live) {
      if (d.untapSeen) continue;
      const o = s.objects[id];
      if (!o || o.zone !== "battlefield" || o.controller !== hr) { live.delete(id); R.early += 1; bump(R.earlyBy, "taken (Protocol or Control Magic)"); continue; }
      d.untapSeen = true; R.alive += 1;
      const held = s.players[opp]!.hand.map((h: string) => s.objects[h]!.cardId).filter((c: string) => ANSWER.has(c));
      if (held.length) R.aliveWithAnswer += 1;
      if (held.some((c: string) => INSTANT.has(c))) R.aliveWithInstant += 1;
      for (const c of new Set<string>(held)) bump(R.heldWhenAlive, name(c));
    }
  });
  try { await game.run(g.spec.modifiers ?? []); } catch (err) { if ((err as Error).message !== "log exhausted") throw err; }
  R.unused += [...live.values()].filter((d) => d.untapSeen).length;
  const won = game.state.result?.winner === hr; if (won) R.hrWins += 1;
  if (loopOn) { if (won) R.loopWon += 1; R.loopGames.push(`m${g.round} g${g.game}: ${twCasts} Time Walks from turn ${R.loopTurns[R.loopTurns.length - 1]}, ${broken ? "broken" : "unbroken"}, ${won ? "Hydro Rock won" : "lost"} on turn ${game.state.turn}`); }
}

const show = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ") || "—";
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "—");
const L: string[] = [];
const all = [...rows.entries()];
L.push("| against | games | Hydro Rock wins | Druids cast | countered | dead before its untap | **stopped in time** | alive at the untap | of those, the opponent held an answer | used | died later |", "|---|---|---|---|---|---|---|---|---|---|---|");
for (const [k, r] of all) L.push(`| ${k} | ${r.games} | ${pct(r.hrWins, r.games)} | ${r.cast} | ${r.countered} | ${r.early} | **${pct(r.countered + r.early, r.cast)}** | ${r.alive} | ${r.aliveWithAnswer} (${r.aliveWithInstant} an instant-speed one) | ${r.used} | ${r.diedLater} |`);
{ const t = all.reduce((a, [, r]) => ({ g: a.g + r.games, w: a.w + r.hrWins, c: a.c + r.cast, x: a.x + r.countered, e: a.e + r.early, al: a.al + r.alive, h: a.h + r.aliveWithAnswer, hi: a.hi + r.aliveWithInstant, u: a.u + r.used, d: a.d + r.diedLater }), { g: 0, w: 0, c: 0, x: 0, e: 0, al: 0, h: 0, hi: 0, u: 0, d: 0 });
  L.push(`| **all** | ${t.g} | ${pct(t.w, t.g)} | ${t.c} | ${t.x} | ${t.e} | **${pct(t.x + t.e, t.c)}** | ${t.al} | ${t.h} (${t.hi}) | ${t.u} | ${t.d} |`); }
L.push("", "What stopped a Druid before its untap, what the opponent held when one lived, and what the Druids fetched:", "");
for (const [k, r] of all) L.push(`- **${k}**: stopped by ${show(r.earlyBy)}. Held uncast when a Druid untapped: ${show(r.heldWhenAlive)}. Fetched: ${show(r.fetched)}. Graveyard exile cast: ${show(r.gyExileCast)} (in ${r.laterGames} sideboarded games).`);
L.push("", "**The loop** (a second Time Walk cast in one game):", "", "| against | games | Time Walk cast at all | loop starts | mean turn of the second Walk | broken | by | Hydro Rock won |", "|---|---|---|---|---|---|---|---|");
for (const [k, r] of all) L.push(`| ${k} | ${r.games} | ${r.twFirst} | ${r.loops} | ${r.loopTurns.length ? (r.loopTurns.reduce((a, b) => a + b, 0) / r.loopTurns.length).toFixed(1) : "—"} | ${r.loopBroken} | ${show(r.brokenBy)} | ${r.loopWon} |`);
{ const g = all.reduce((a, [, r]) => a + r.games, 0), l = all.reduce((a, [, r]) => a + r.loops, 0), b = all.reduce((a, [, r]) => a + r.loopBroken, 0), w = all.reduce((a, [, r]) => a + r.loopWon, 0), tw = all.reduce((a, [, r]) => a + r.twFirst, 0);
  L.push(`| **all** | ${g} | ${tw} | ${l} (${pct(l, g)}) | | ${b} | | ${w} |`); }
L.push("", "The games:", "", ...all.flatMap(([k, r]) => r.loopGames.map((x) => `- ${k} ${x}`)));
console.log(L.join("\n"));
