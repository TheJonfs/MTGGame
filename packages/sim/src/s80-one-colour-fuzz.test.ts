import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { parseManaCost } from "@shandalar/cards";
import { emptyPool, replayGame, runMatch, solvePayment, type Action, type ActionRequest, type Agent, type EngineCtx, type GameView, type MatchSpec } from "@shandalar/engine";
import { RandomAgent } from "@shandalar/agents";
import { FORMAT_FIELD } from "./open-decks.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const RULES = { startingLife: 20, handSize: 7, mulligan: "london" as const, maxTurns: 100 };
/** Each card in a list of its colour (Molten Tide also beside duals): card, format, list, the land it starts with. */
const SEATS: [string, string, string, string][] = [
  ["marshal_of_the_pure", "peasant", "wskies", "plains"], ["molten_tide", "naya", "rabble", "mountain"], ["bribery", "esper", "tempo", "island"],
  ["nightmare", "peasant", "mbc", "swamp"], ["gaeas_touch", "naya", "wurms", "forest"], ["molten_tide", "temur", "kindling", "taiga"],
];
const cards = loadCardPool(join(ROOT, "data/cards")).cards;
function withCard(card: string, f: string, k: string) {
  const l = FORMAT_FIELD[f]![k]!, out = l.decklist.map((e) => ({ ...e }));
  let left = 4;
  for (let i = out.length - 1; i >= 0 && left > 0; i--) { if (cards.get(out[i]!.cardId)!.types.includes("Land")) continue; const n = Math.min(left, out[i]!.count); out[i]!.count -= n; left -= n; }
  return { name: l.name, decklist: [...out.filter((e) => e.count > 0), { cardId: card, count: 4 }] };
}
/** Counts what the card does, and checks the pool is never negative. */
class Counter implements Agent {
  casts = 0; uses = 0; puts = 0; doubled = 0; triggers = new Set<string>();
  constructor(private readonly inner: RandomAgent, private readonly card: string) {}
  async chooseAction(view: GameView, request: ActionRequest): Promise<Action> {
    for (const s of view.stack) if (s.cardId === this.card && s.kind === "trigger") this.triggers.add(s.id);
    if (Object.values(view.manaPool).some((n) => n < 0)) throw new Error("a negative mana pool");
    if (view.tapManaBonuses?.length) this.doubled++;
    const a = await this.inner.chooseAction(view, request);
    if (a.type === "castSpell" && view.hand.find((h) => h.objectId === a.objectId)?.cardId === this.card) this.casts++;
    if (a.type === "activateAbility" && view.battlefield.find((b) => b.id === a.objectId)?.cardId === this.card) this.uses++;
    if (a.type === "putLand") this.puts++;
    return a;
  }
}
const start = (seat: 0 | 1, land: string): MatchSpec["modifiers"] => Array.from({ length: 3 }, () => ({ type: "permanentOnBattlefield" as const, player: seat, cardId: land }));

/**
 * Post-S80 fuzz (Chris's one-colour five, 2026-12-31; R-142 to R-145): each in a list of its colour with four copies,
 * three lands down, against the next card's list, both seats, random agents. Zero exceptions, every game terminates,
 * every card is cast and does its work, replays byte-identical. FUZZ_FULL: 30 seeds a row (360 games).
 */
describe("Post-S80 fuzz — the one-colour five", () => {
  const games = process.env.FUZZ_FULL ? 30 : 1;
  it.each(SEATS.map((s, i) => [`${s[0]} in ${s[1]}:${s[2]}`, i] as const))("%s", async (_name, i) => {
    const [card, f, k, land] = SEATS[i]!, next = SEATS[(i + 1) % SEATS.length]!;
    const me = withCard(card, f, k), o = withCard(next[0], next[1], next[2]);
    let casts = 0, uses = 0, puts = 0, doubled = 0, triggers = 0;
    for (let seed = 1; seed <= games; seed++) for (const seat of [0, 1] as const) {
      await new Promise((r) => setImmediate(r));
      const a = { name: me.name, decklist: me.decklist, agent: "random" as const }, b = { name: o.name, decklist: o.decklist, agent: "random" as const };
      const counter = new Counter(new RandomAgent(seed * 2 + 1 + seat), card), other = new Counter(new RandomAgent(seed * 2 + 2), next[0]);
      const result = await runMatch({ seed: seed * 83 + seat + 17100 + i * 100, players: seat === 0 ? [a, b] : [b, a], rules: RULES, modifiers: start(seat, land) }, cards, seat === 0 ? [counter, other] : [other, counter]);
      expect(result.reason, `${me.name} vs ${o.name} seat ${seat} seed ${seed}`).toBeTruthy();
      casts += counter.casts; uses += counter.uses; puts += counter.puts; doubled += counter.doubled; triggers += counter.triggers.size;
    }
    if (process.env.FUZZ_FULL) {
      console.log(`${card} (${f}:${k}): ${casts} casts, ${uses} uses, ${puts} lands put, ${triggers} triggers, ${doubled} decisions under a Tide in ${games * 2} games`);
      expect(casts).toBeGreaterThan(0);
      if (card === "marshal_of_the_pure") expect(triggers).toBeGreaterThan(0);
      if (card === "molten_tide") expect(doubled).toBeGreaterThan(0);
      if (card === "gaeas_touch") expect(puts).toBeGreaterThan(0);
    }
  }, 1_800_000);

  it("replay determinism — a Tide and a Touch against a Marshal replay byte-identical", async () => {
    for (const [x, y, seed] of [[1, 4, 99], [2, 0, 101]] as const) {
      const [p, q] = [SEATS[x]!, SEATS[y]!], me = withCard(p[0], p[1], p[2]), o = withCard(q[0], q[1], q[2]), modifiers = [...start(0, p[3])!, ...start(1, q[3])!];
      const live = await runMatch({ seed, players: [{ name: me.name, decklist: me.decklist, agent: "random" }, { name: o.name, decklist: o.decklist, agent: "random" }], rules: RULES, modifiers }, cards, [new RandomAgent(seed * 2 + 1), new RandomAgent(seed * 2 + 2)]);
      const replayed = await replayGame(cards, [me.decklist.flatMap((d) => Array(d.count).fill(d.cardId)), o.decklist.flatMap((d) => Array(d.count).fill(d.cardId))], live.log, { startingLife: 20, handSize: 7, maxTurns: 100, ante: 0 }, modifiers);
      expect(replayed).toBe(live.finalStateSerialized);
    }
  }, 600_000);

  it("under a Tide the payment solver agrees with brute force on what can be paid, and its taps do pay it", () => {
    const LANDS = ["mountain", "taiga", "volcanic_island", "forest", "island", "badlands", "mox_ruby", "mind_stone"], COSTS = ["{R}", "{1}{R}", "{2}", "{G}{R}", "{R}{R}{R}", "{3}{R}{R}", "{U}{R}", "{5}", "{U/R}{U/R}", "{G}{G}{R}", "{4}{U}", "{B}{R}{1}", "{R/G}{G}"];
    let s = 12345; const rnd = (n: number) => ((s = (s * 1103515245 + 12345) % 2147483648), Math.floor((s / 2147483648) * n));
    let yes = 0, no = 0;
    for (let t = 0; t < 4000; t++) {
      const mine = Array.from({ length: 1 + rnd(4) }, () => LANDS[rnd(LANDS.length)]!), copies = 1 + rnd(2), pool = emptyPool();
      if (rnd(3) === 0) pool[(["R", "G", "C"] as const)[rnd(3)]!] = 1;
      const objects = Object.fromEntries(mine.map((cardId, i) => [`o${i}`, { id: `o${i}`, cardId, controller: 0, zone: "battlefield", tapped: false, counters: {}, attachedTo: null }]));
      const ctx = { defs: { def: (id: string) => cards.get(id)! }, state: { battlefield: Object.keys(objects), objects, players: [{ manaPool: pool }, { manaPool: emptyPool() }], continuousEffects: [], tapManaBonuses: Array.from({ length: copies }, () => ({ player: 0, subtype: "Mountain", mana: "{R}" })) } } as unknown as EngineCtx;
      const cost = parseManaCost(COSTS[rnd(COSTS.length)]!);
      // every way of tapping everything: a pool for each choice of symbols
      const pays = (p: Record<string, number>): boolean => {
        const q = { ...p };
        for (const c of ["W", "U", "B", "R", "G"] as const) if ((q[c]! -= cost.colored[c]) < 0) return false;
        const hy = (i: number, r: Record<string, number>): boolean => i === cost.hybrid.length ? Object.values(r).reduce((x, y) => x + y, 0) >= cost.generic : cost.hybrid[i]!.some((c) => r[c]! > 0 && hy(i + 1, { ...r, [c]: r[c]! - 1 }));
        return hy(0, q);
      };
      const symbols = (id: string) => [...new Set(cards.get(id)!.abilities!.flatMap((a) => (a.kind === "activated" && !a.cost.sacrifice && !a.cost.mana ? a.effects : [])).flatMap((e) => (e.type === "addMana" && e.mana ? [e.mana[1]!] : [])))];
      const tap = (p: Record<string, number>, id: string, sym: string) => { const r: Record<string, number> = { ...p, [sym]: p[sym]! + 1 }; if (cards.get(id)!.subtypes?.includes("Mountain")) r.R = r.R! + copies; return r; };
      const brute = (i: number, p: Record<string, number>): boolean => i === mine.length ? pays(p) : symbols(mine[i]!).some((sym) => brute(i + 1, tap(p, mine[i]!, sym)));
      const plan = solvePayment(ctx, 0, cost);
      expect(plan !== null, `${mine.join("+")} ×${copies} ${JSON.stringify(pool)} for ${JSON.stringify(cost)}`).toBe(brute(0, pool));
      if (!plan) { no++; continue; }
      yes++;
      expect(new Set(plan.taps.map((x) => x.id)).size).toBe(plan.taps.length);
      expect(pays(plan.taps.reduce((p, x) => { const id = objects[x.id]!.cardId; expect(symbols(id)).toContain(x.symbol); return tap(p, id, x.symbol); }, { ...pool } as Record<string, number>))).toBe(true);
    }
    expect(Math.min(yes, no)).toBeGreaterThan(300);
  });
});
