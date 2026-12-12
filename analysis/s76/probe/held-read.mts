/**
 * S76 Part 1 — the held-answers probe (concern 123). Saved games replayed; every creature with a {T} ability that is
 * not mana (and Silt Spirit, which gives one) is followed from the turn it enters to its controller's next turn: did it
 * live to untap, and if it did, was the opponent ever OFFERED a cast aimed at it in between (the engine offers a cast
 * only when it can be paid — so "offered" is "the mana was there"), at instant speed or only in its own main phase;
 * what the opponent did at those windows; and what the held card was spent on later.
 *   npx tsx analysis/s76/probe/held-read.mts <games.json …> > held.md
 */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay, type Action, type GameView, type ActionRequest } from "../../../packages/engine/src/index.ts";
import { RandomAgent } from "../../../packages/agents/src/index.ts";
import { answersCreatures } from "../../../packages/world/src/sideboard-ai.ts";

const ROOT = new URL("../../../", import.meta.url).pathname;
const pool = loadCardPool(ROOT + "data/cards").cards;
const files = process.argv.slice(2).filter((f) => f.endsWith(".json"));
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const nm = (id: string) => pool.get(id)?.name ?? id;
const def = (id: string) => pool.get(id);
const tapAbility = (id: string) => id === "silt_spirit" || (def(id)?.abilities ?? []).some((a: any) => a.kind === "activated" && a.cost?.tap && !a.effects.every((e: any) => e.type === "addMana"));
const instantSpeed = (id: string) => !!def(id)?.types.includes("Instant") || (def(id)?.keywords ?? []).includes("flash" as never);
const bounces = (id: string) => (def(id)?.spellEffect ?? []).some((e: any) => e.type === "bounce");
const isAnswer = (id: string) => { const d = def(id); return !!d && (answersCreatures(d) || bounces(id)); };
const flashFight = (id: string) => { const d = def(id); return !!d && (d.keywords ?? []).includes("flash" as never) && (d.abilities ?? []).some((a: any) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && (a.modes ?? []).some((m: any) => m.effects.some((e: any) => e.type === "fight" && e.self))); };

type T = { card: string; ctrl: 0 | 1; enterTurn: number; done: boolean; instantOffered: Set<string>; sorceryOffered: Set<string>; heldSeen: Set<string>; windows: Set<string>; did: Map<string, number>; heldObjects: Map<string, string>; opp: string; me: string };
type Row = { entered: number; stopped: number; alive: number; instant: number; sorcery: number; heldNoMana: number; nothing: number; byCard: Record<string, number>; windows: Record<string, number>; did: Record<string, number>; spent: Record<string, number>; byOpp: Record<string, [number, number, number]> };
const rows = new Map<string, Row>();
const row = (k: string) => { let r = rows.get(k); if (!r) { r = { entered: 0, stopped: 0, alive: 0, instant: 0, sorcery: 0, heldNoMana: 0, nothing: 0, byCard: {}, windows: {}, did: {}, spent: {}, byOpp: {} }; rows.set(k, r); } return r; };
const bump = (m: Record<string, number>, k: string, n = 1) => { m[k] = (m[k] ?? 0) + n; };
let games = 0;

for (const file of files) {
  for (const g of (JSON.parse(readFileSync(file, "utf8")) as { games: any[] }).games) {
    games += 1;
    const decks: [string[], string[]] = [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)];
    const rules = { startingLife: 20, handSize: 7, maxTurns: 120, ante: 0, ...g.spec.rules } as never;
    const n = g.log.filter((e: any) => e.t === "ACTION").length;
    const live = new Map<string, T>();
    const seen = new Set<string>();
    const awaiting = new Map<string, { card: string; forCard: string }>(); // a held answer's objectId → what it was held past
    const close = (id: string, t: T, alive: boolean) => {
      t.done = true; live.delete(id);
      const R = row(t.card); R.entered += 1;
      const o = (R.byOpp[t.opp] ??= [0, 0, 0]); o[0] += 1;
      if (!alive) { R.stopped += 1; return; }
      R.alive += 1; o[1] += 1;
      if (t.instantOffered.size) { R.instant += 1; o[2] += 1; for (const c of t.instantOffered) bump(R.byCard, nm(c)); for (const w of t.windows) bump(R.windows, w); for (const [k, v] of t.did) bump(R.did, k, v); for (const [oid, c] of t.heldObjects) awaiting.set(oid, { card: c, forCard: t.card }); }
      else if (t.sorceryOffered.size) R.sorcery += 1;
      else if (t.heldSeen.size) R.heldNoMana += 1;
      else R.nothing += 1;
    };
    await replayThenPlay(pool, decks, g.log as never, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, rules, (g.spec.modifiers ?? []) as never, undefined, (req: ActionRequest, v: GameView, a: Action) => {
      // new tracked creatures
      for (const o of v.battlefield) {
        if (seen.has(o.id) || o.power === null || !tapAbility(o.cardId) || (ONLY && !ONLY.has(o.cardId))) continue;
        seen.add(o.id);
        live.set(o.id, { card: o.cardId, ctrl: o.controller as 0 | 1, enterTurn: v.turn, done: false, instantOffered: new Set(), sorceryOffered: new Set(), heldSeen: new Set(), windows: new Set(), did: new Map(), heldObjects: new Map(), opp: g.spec.players[1 - o.controller].name, me: g.spec.players[o.controller].name });
      }
      for (const [id, t] of [...live]) {
        const o = v.battlefield.find((b) => b.id === id);
        if (!o || o.controller !== t.ctrl) { close(id, t, false); continue; }
        if (v.turn > t.enterTurn && v.activePlayer === t.ctrl && v.step !== "UNTAP") { close(id, t, true); continue; }
      }
      // a held answer cast later: what at
      if (a.type === "castSpell" && awaiting.has(a.objectId)) {
        const h = awaiting.get(a.objectId)!; awaiting.delete(a.objectId);
        const tgt = a.targets?.[0]; const o = tgt?.kind === "object" ? v.battlefield.find((b) => b.id === (tgt as any).id) : undefined;
        bump(row(h.forCard).spent, o ? nm(o.cardId) : `${nm(h.card)} cast with no target`);
      }
      if (req.purpose !== "priority") return;
      for (const [id, t] of live) {
        if (req.player === t.ctrl) continue;
        const o = v.battlefield.find((b) => b.id === id)!;
        const hand = v.hand.map((c) => ({ id: c.objectId, card: c.cardId }));
        for (const h of hand) if (isAnswer(h.card) || flashFight(h.card)) t.heldSeen.add(h.card);
        const offered = (req.actions.filter((x) => x.type === "castSpell") as Extract<Action, { type: "castSpell" }>[]).filter((x) => {
          const c = hand.find((h) => h.id === x.objectId)?.card; if (!c) return false;
          if (flashFight(c)) return (def(c)!.keywords ?? []).includes("deathtouch" as never) || (def(c)!.power ?? 0) >= (o.toughness ?? 0) - o.damage;
          return isAnswer(c) && x.targets.some((tg: any) => tg.kind === "object" && tg.id === id);
        });
        if (!offered.length) continue;
        let anyInstant = false;
        for (const x of offered) { const c = hand.find((h) => h.id === x.objectId)!.card; if (instantSpeed(c)) { t.instantOffered.add(c); t.heldObjects.set(x.objectId, c); anyInstant = true; } else t.sorceryOffered.add(c); }
        if (!anyInstant) continue;
        t.windows.add(`${v.activePlayer === t.ctrl ? "the creature's controller's" : "its own"} ${v.step}${v.stack.length ? " (a spell on the stack)" : ""}`);
        const what = a.type === "passPriority" ? "passed" : a.type === "castSpell" ? `cast ${nm(v.hand.find((c) => c.objectId === a.objectId)?.cardId ?? "?")}` : a.type === "playLand" ? "played a land" : a.type === "activateAbility" ? "used an ability" : a.type;
        t.did.set(what, (t.did.get(what) ?? 0) + 1);
      }
    });
    for (const [id, t] of [...live]) { t.done = true; live.delete(id); } // the game ended first: not counted
    for (const [, h] of awaiting) bump(row(h.forCard).spent, "never cast");
  }
}

const show = (m: Record<string, number>, top = 12) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, n]) => `${k} ${n}`).join(", ") || "—";
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "—");
const L: string[] = [`# Held answers — ${games} games`, "",
  "| creature | entered | gone before its controller's next turn | alive then | **an instant-speed answer was castable at it** | only a main-phase answer was castable | an answer in hand, never castable | no answer in hand |", "|---|---|---|---|---|---|---|---|"];
const sorted = [...rows].sort((a, b) => b[1].instant - a[1].instant);
for (const [k, r] of sorted) L.push(`| ${nm(k)} | ${r.entered} | ${r.stopped} (${pct(r.stopped, r.entered)}) | ${r.alive} | **${r.instant}** (${pct(r.instant, r.alive)}) | ${r.sorcery} | ${r.heldNoMana} | ${r.nothing} |`);
for (const [k, r] of sorted) {
  if (!r.instant) continue;
  L.push("", `**${nm(k)}** — ${r.instant} lived past a castable instant-speed answer.`, "", `- The answers: ${show(r.byCard)}.`, `- The windows it was castable in (a creature counts once a window): ${show(r.windows, 14)}.`, `- What the holder did at those decisions: ${show(r.did, 14)}.`, `- What the held card was cast at later: ${show(r.spent, 14)}.`, `- By opponent (entered / alive / alive past a castable instant): ${Object.entries(r.byOpp).sort((a, b) => b[1][2] - a[1][2]).map(([o, [e, al, i]]) => `${o} ${e}/${al}/${i}`).join(", ")}.`);
}
console.log(L.join("\n"));
