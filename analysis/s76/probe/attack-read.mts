/**
 * S76 Part 1 — the attack-trigger probe (concerns 116, 117). Saved games (open:rr --save-games) replayed; at the first
 * declare-attackers decision of each of the list's turns, every creature it could declare that has an attack trigger of
 * its own is read: did it attack; what the attack planner (pilot as it stands) prices the creature alone and the whole
 * team at (0 is "no attack"); and what the trigger had to work with.
 *   npx tsx analysis/s76/probe/attack-read.mts --format sultai --list hydrorock <games.json …> > read.md
 */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay, type Action, type GameView, type ActionRequest } from "../../../packages/engine/src/index.ts";
import { HeuristicAgent, RandomAgent, difficultyProfile } from "../../../packages/agents/src/index.ts";

const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const FORMAT = arg("format", ""), LIST = arg("list", "");
const files = process.argv.slice(2).filter((f, i, all) => f.endsWith(".json") && !(all[i - 1] ?? "").startsWith("--"));
const lists = JSON.parse(readFileSync(`${ROOT}data/convocation/formats/${FORMAT}/lists.json`, "utf8")).lists as { key: string; archetype: string }[];
const arch = (k: string) => (lists.find((l) => l.key === k)?.archetype ?? "midrange") as never;
const nm = (id: string) => pool.get(id)?.name ?? id;
const hasAttackTrigger = (id: string) => (pool.get(id)?.abilities ?? []).some((a: any) => a.kind === "triggered" && a.event === "ATTACKS" && a.condition?.source === "self");

type Rec = { aloneOn: number; teamOn: number; card: string; turn: number; attacked: boolean; alone: number; team: number; myLife: number; theirLife: number; theirCreatures: number; theirUntapped: number; biggestBlocker: string; walkInYard: boolean; yard: number; game: string; won: boolean; opp: string };
const recs: Rec[] = [];
let games = 0;

for (const file of files) {
  for (const g of (JSON.parse(readFileSync(file, "utf8")) as { games: any[] }).games) {
    const seat = g.spec.players.findIndex((p: any) => p.name === LIST);
    if (seat < 0) continue;
    games += 1;
    const oppName = g.spec.players[1 - seat].name as string;
    const decks: [string[], string[]] = [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)];
    const rules = { startingLife: 20, handSize: 7, maxTurns: 120, ante: 0, ...g.spec.rules } as never;
    const n = g.log.filter((e: any) => e.t === "ACTION").length;
    const prof = difficultyProfile("master", arch(LIST), [...g.spec.players[1 - seat].decklist], [...g.spec.players[seat].decklist]);
    // `agent` is the pilot that played the games (book 194 off); `agentOn` the pilot with the book
    const agent = new HeuristicAgent(1, pool, { ...prof, off: [...(prof.off ?? []), "attacktrigger"] }), agentOn = new HeuristicAgent(1, pool, prof);
    const won = g.result.winner === seat;
    const pending = new Map<string, Rec>(); // `${turn}:${objectId}`
    const jobs: Promise<void>[] = [];
    let readTurn = -1;
    await replayThenPlay(pool, decks, g.log as never, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, rules, (g.spec.modifiers ?? []) as never, undefined, (req: ActionRequest, v: GameView, a: Action) => {
      if (req.player !== seat || req.purpose !== "declareAttacker") return;
      if (a.type === "declareAttacker") { const r = pending.get(`${v.turn}:${(a as any).objectId}`); if (r) r.attacked = true; }
      if (readTurn === v.turn) return;
      readTurn = v.turn;
      const offered = (req.actions.filter((x) => x.type === "declareAttacker") as any[]).map((x) => x.objectId as string);
      const all = [...new Set([...v.combat.attackers, ...offered])];
      const them = v.battlefield.filter((o) => o.controller !== seat && o.power !== null);
      const big = [...them].filter((o) => !o.tapped).sort((p, q) => (q.toughness ?? 0) - (p.toughness ?? 0))[0];
      const yard = (v as any).graveyards?.[seat] ?? (v as any).graveyard?.[seat] ?? [];
      const yardIds = (yard as any[]).map((c) => c.cardId ?? c);
      for (const id of offered) {
        const o = v.battlefield.find((b) => b.id === id);
        if (!o || !hasAttackTrigger(o.cardId)) continue;
        const rec: Rec = { aloneOn: NaN, teamOn: NaN, card: o.cardId, turn: v.turn, attacked: a.type === "declareAttacker" && (a as any).objectId === id, alone: NaN, team: NaN, myLife: v.life[seat]!, theirLife: v.life[1 - seat]!, theirCreatures: them.length, theirUntapped: them.filter((x) => !x.tapped).length, biggestBlocker: big ? `${nm(big.cardId)} ${big.power}/${big.toughness}` : "none", walkInYard: yardIds.includes("time_walk"), yard: yardIds.length, game: `${oppName} m${g.round} g${g.game}`, won, opp: oppName };
        pending.set(`${v.turn}:${id}`, rec); recs.push(rec);
        const creatures = (agent as any).attackSimCreatures(v);
        jobs.push((async () => { rec.alone = await agent.scoreAttackSet(v, creatures, seat as never, [id]); rec.team = await agent.scoreAttackSet(v, creatures, seat as never, all); rec.aloneOn = await agentOn.scoreAttackSet(v, creatures, seat as never, [id]); rec.teamOn = await agentOn.scoreAttackSet(v, creatures, seat as never, all); })());
      }
    });
    await Promise.all(jobs);
  }
}

const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "–");
const med = (xs: number[]) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? f1(s[Math.floor(s.length / 2)]!) : "–"; };
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "–");
const L: string[] = [`# Attack triggers in ${LIST}'s hands (${FORMAT}) — ${games} games`, "",
  "| creature | turns it could attack | attacked | held back | held: priced alone at 0 or less | held: alone, median price | held: the whole team, median | held with no untapped creature opposite | held with them at 7 life or less | held while we were at 7 or less | held, the game won | **held turns book 194 prices above 0** | with the book: alone, median | attacked turns the book prices at 0 or less |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"];
const cards = [...new Set(recs.map((r) => r.card))].sort();
for (const c of cards) {
  const rs = recs.filter((r) => r.card === c), held = rs.filter((r) => !r.attacked);
  L.push(`| ${nm(c)} | ${rs.length} | ${rs.length - held.length} (${pct(rs.length - held.length, rs.length)}) | ${held.length} | ${held.filter((r) => r.alone <= 0.01).length} | ${med(held.map((r) => r.alone))} | ${med(held.map((r) => r.team))} | ${held.filter((r) => r.theirUntapped === 0).length} | ${held.filter((r) => r.theirLife <= 7).length} | ${held.filter((r) => r.myLife <= 7).length} | ${pct(held.filter((r) => r.won).length, held.length)} | **${held.filter((r) => Math.max(r.aloneOn, r.teamOn) > 0.01).length}** | ${med(held.map((r) => r.aloneOn))} | ${rs.filter((r) => r.attacked && Math.max(r.aloneOn, r.teamOn) <= 0.01).length} |`);
}
L.push("", "Held back, by opponent (turns held / turns it could attack):", "");
for (const c of cards) {
  const rs = recs.filter((r) => r.card === c);
  const by = new Map<string, [number, number]>();
  for (const r of rs) { const e = by.get(r.opp) ?? [0, 0]; e[1] += 1; if (!r.attacked) e[0] += 1; by.set(r.opp, e); }
  L.push(`- **${nm(c)}**: ${[...by].sort((a, b) => b[1][0] - a[1][0]).map(([k, [h, t]]) => `${k} ${h}/${t}`).join(", ")}`);
}
if (cards.includes("hydroilaur")) {
  const h = recs.filter((r) => r.card === "hydroilaur" && !r.attacked);
  L.push("", `Hydroilaur held with Time Walk in its controller's graveyard: ${h.filter((r) => r.walkInYard).length} of ${h.length} held turns (the attack would have returned it: an extra turn). Held with any card in the graveyard: ${h.filter((r) => r.yard > 0).length}. Held with a creature opposite to fight: ${h.filter((r) => r.theirCreatures > 0).length}.`);
}
L.push("", "A sample of the held turns (the first forty):", "");
for (const r of recs.filter((x) => !x.attacked).slice(0, 40)) L.push(`- ${nm(r.card)}, ${r.game}, turn ${r.turn}: us ${r.myLife}, them ${r.theirLife}; ${r.theirCreatures} creatures opposite (${r.theirUntapped} untapped; the largest untapped ${r.biggestBlocker}); alone ${f1(r.alone)}, the team ${f1(r.team)}; with the book ${f1(r.aloneOn)} and ${f1(r.teamOn)}${r.walkInYard ? "; Time Walk in the graveyard" : ""}; ${r.won ? "won" : "lost"}`);
console.log(L.join("\n"));
