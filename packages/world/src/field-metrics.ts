import type { CardDef } from "@shandalar/cards";
import { LIST_DRAW_SCALE, listCap } from "./constructed-builder.js";
import { HIGH_GROUNDS, POWER_IDS } from "./formats.js";
import { WorldRng } from "./rng.js";

/**
 * Post-S77 (Chris): what a field is made of, read from its lists and its table of record. Four numbers a card:
 *
 * - **prevalence** — copies of the card across the field over the number of lists (a universal four-of is 4; a four-of in a
 *   quarter of the lists is 1), with its two parts: the share of lists that play it and the copies where played.
 * - **edge** — each copy carries its list's win rate less fifty; the mean over the card's copies. How good the lists that
 *   play it are. **shrunk**: the edge times lists / (lists + `shrink`), since a card in one list only repeats that list's rate.
 * - **lift** — the same sum over the number of lists in the field: prevalence × edge. Where the field's winning points sit.
 * - **shrunkLift** — prevalence × the shrunk edge: common *and* in winning lists. The lift ranks a four-of in the best list
 *   beside a staple (Manaba in two Open lists +8.4, Flametongue Kavu in eight +7.3); this one does not, and is the ranking.
 * - **mix** — prevalence with each list weighted by how it does against the weighted field (below), not counted once.
 *
 * Counted: every nonland card but the Power, and a land that does more than make mana (Valakut) — the High Grounds apart
 * unless asked for. Pure: the CLI (`pnpm field:metrics`) and the app's page (/metrics) both call this.
 */

export interface FieldMetricsList { key: string; name: string; archetype?: string; decklist: readonly { cardId: string; count: number }[] }
/** A pairing's matches won by the list named first in `"a|b"`, as matches.json keeps them. */
export type FieldPairs = Record<string, { w: number; n: number }>;

export interface FieldMetricsOptions {
  /** How sharply the mix follows results: a list's weight goes as e^(dial × its edge against the mix, as a fraction). At 10,
   * ten points of win rate is 2.7 times the weight. 0 is the flat field. */
  dial?: number;
  /** Instead of the dial: weight the lists by their share of the Top 8 of a simulated Swiss event (`swissTopMix`). */
  swiss?: SwissMixOptions;
  /** The edge's shrink constant (default 2). */
  shrink?: number;
  /** Count the High Grounds (default false: one copy each by rule, and in half the lists). */
  highGrounds?: boolean;
}

export interface CardMetric {
  id: string;
  name: string;
  /** Lists that play it, and which (list key → copies). */
  lists: number;
  by: Record<string, number>;
  share: number;
  copiesWherePlayed: number;
  prevalence: number;
  edge: number;
  shrunk: number;
  lift: number;
  shrunkLift: number;
  mix: number;
}

export interface ListMetric { key: string; name: string; archetype?: string; winRate: number; weight: number; cards: number }

export interface FieldMetrics {
  lists: ListMetric[];
  cards: CardMetric[];
  /** Cards at prevalence 0.5 or more; cards in one list only; the lists the mix effectively holds (1 / Σ weight²). */
  staples: number;
  oneList: number;
  effectiveLists: number;
  dial: number;
  /** The Swiss event the mix was taken from, where it was. */
  swiss?: SwissMixOptions;
  shrink: number;
}

/** Whether a card is one the metrics count (see the file comment). */
export function countedCard(def: CardDef, opts: { highGrounds?: boolean } = {}): boolean {
  if ((POWER_IDS as readonly string[]).includes(def.id)) return false;
  if ((HIGH_GROUNDS as readonly string[]).includes(def.id)) return opts.highGrounds === true;
  if (!def.types.includes("Land")) return true;
  return (def.abilities ?? []).some((a) => {
    const effects = (a as { effects?: readonly { type: string }[] }).effects;
    return !effects || effects.some((e) => e.type !== "addMana");
  });
}

/** The row list's share of a pairing's matches, 0.5 where the pairing was not played. */
function pairRate(pairs: FieldPairs, a: string, b: string): number {
  const ab = pairs[`${a}|${b}`];
  if (ab && ab.n > 0) return ab.w / ab.n;
  const ba = pairs[`${b}|${a}`];
  if (ba && ba.n > 0) return 1 - ba.w / ba.n;
  return 0.5;
}

/**
 * The winning mix: each list's weight follows e^(dial × (its win rate against the mix − ½)), solved by damped iteration
 * (a list meets itself at ½). Softened on purpose — a 60-match pairing carries about ±6 points, and the exact equilibrium
 * turns on that noise; with no softening a list that loses to nothing takes everything.
 */
export function winningMix(keys: readonly string[], pairs: FieldPairs, dial: number): Record<string, number> {
  const n = keys.length;
  let w: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 1 / n]));
  if (dial <= 0 || n < 2) return w;
  for (let i = 0; i < 400; i++) {
    const t: Record<string, number> = {};
    let sum = 0;
    for (const a of keys) {
      let fit = 0;
      for (const b of keys) fit += w[b]! * (a === b ? 0.5 : pairRate(pairs, a, b));
      t[a] = Math.exp(dial * (fit - 0.5));
      sum += t[a]!;
    }
    w = Object.fromEntries(keys.map((k) => [k, 0.9 * w[k]! + (0.1 * t[k]!) / sum]));
  }
  return w;
}

/** A Swiss event's shape: the short Convocation's Constructed day is 16 seats and 5 rounds; the grand one, in one
 * Constructed format, 128 seats and 16 rounds. */
export interface SwissMixOptions { seats: number; rounds: number; /** how many places count (the Top 8) */ cut?: number; events?: number; seed?: number }
export const SWISS_SHORT: SwissMixOptions = { seats: 16, rounds: 5 };
export const SWISS_GRAND: SwissMixOptions = { seats: 128, rounds: 16 };

/**
 * The lists' shares of the Top 8 after a Swiss event, by simulation from the table's own pairings (post-S77, Chris:
 * what a short or a grand Convocation does to a field). Not the dial's question — the dial lets every list answer the
 * mix; here nobody changes deck, and a list is in the Top 8 for having beaten the field as it was seated.
 *
 * The event is the game's own in outline: every seat draws a list the way `buildConstructedDeck` does (a quarter of
 * seats lean to the strong lists by e^((win rate − 50)/LIST_DRAW_SCALE), a quarter to the weak, under the cap of
 * `listCap(seats)` seats a list); round one is random, later rounds pair down the standings without a rematch where
 * the next seat allows it; the Top 8 is by points, ties at random. Simplified: every seat is an AI seat with a field
 * list (no human, no tinkering), a series is won or lost (never drawn) at the table's match rate, and the pairing is
 * greedy where the game's backtracks.
 */
export function swissTopMix(keys: readonly string[], winRates: Record<string, number>, pairs: FieldPairs, o: SwissMixOptions): Record<string, number> {
  const n = keys.length, seats = o.seats, cut = Math.min(o.cut ?? 8, seats);
  const events = o.events ?? Math.max(500, Math.round(400_000 / seats));
  const rng = new WorldRng(o.seed ?? 77);
  const p = new Float64Array(n * n);
  keys.forEach((a, i) => keys.forEach((b, j) => { p[i * n + j] = i === j ? 0.5 : pairRate(pairs, a, b); }));
  const lean = [1, 0, -1].map((l) => keys.map((k) => Math.exp((l * ((winRates[k] ?? 50) - 50)) / LIST_DRAW_SCALE)));
  const cap = listCap(seats);
  const top = new Float64Array(n), list = new Int32Array(seats), points = new Int32Array(seats), jitter = new Float64Array(seats), held = new Int32Array(n);
  const met = new Uint8Array(seats * seats), paired = new Uint8Array(seats);
  const order = Array.from({ length: seats }, (_, i) => i);
  const rank = (byPoints: boolean) => { for (let s = 0; s < seats; s++) jitter[s] = rng.float(); order.sort((a, b) => (byPoints ? points[b]! - points[a]! : 0) || jitter[a]! - jitter[b]!); };
  for (let e = 0; e < events; e++) {
    held.fill(0); points.fill(0); met.fill(0);
    for (let s = 0; s < seats; s++) {
      const r = rng.float(), w = lean[r < 0.25 ? 0 : r < 0.75 ? 1 : 2]!;
      let total = 0;
      for (let k = 0; k < n; k++) if (held[k]! < cap) total += w[k]!;
      const open = total > 0; // every list at the cap: the cap is lifted, as the builder's is
      if (!open) total = w.reduce((a, b) => a + b, 0);
      let roll = rng.float() * total, chosen = -1;
      for (let k = 0; k < n; k++) { if (open && held[k]! >= cap) continue; chosen = k; if (roll < w[k]!) break; roll -= w[k]!; }
      list[s] = chosen; held[chosen]!++;
    }
    for (let round = 0; round < o.rounds; round++) {
      rank(round > 0);
      paired.fill(0);
      for (let i = 0; i < seats; i++) {
        const a = order[i]!;
        if (paired[a]) continue;
        let b = -1, fallback = -1;
        for (let j = i + 1; j < seats; j++) { const c = order[j]!; if (paired[c]) continue; if (fallback < 0) fallback = c; if (!met[a * seats + c]) { b = c; break; } }
        if (b < 0) b = fallback;
        if (b < 0) continue; // the odd seat out: a bye, unscored here
        paired[a] = 1; paired[b] = 1; met[a * seats + b] = 1; met[b * seats + a] = 1;
        if (rng.float() < p[list[a]! * n + list[b]!]!) points[a]!++; else points[b]!++;
      }
    }
    rank(true);
    for (let i = 0; i < cut; i++) top[list[order[i]!]!]!++;
  }
  return Object.fromEntries(keys.map((k, i) => [k, top[i]! / (events * cut)]));
}

export function fieldMetrics(
  lists: readonly FieldMetricsList[],
  /** Each list's win rate on the table of record, in percent. A list with none is left out. */
  winRates: Record<string, number>,
  pairs: FieldPairs,
  defs: ReadonlyMap<string, CardDef>,
  opts: FieldMetricsOptions = {},
): FieldMetrics {
  const dial = opts.dial ?? 10;
  const shrink = opts.shrink ?? 2;
  const field = lists.filter((l) => typeof winRates[l.key] === "number");
  const n = field.length;
  const weight = opts.swiss ? swissTopMix(field.map((l) => l.key), winRates, pairs, opts.swiss) : winningMix(field.map((l) => l.key), pairs, dial);
  const by = new Map<string, Record<string, number>>();
  const cardsIn: Record<string, number> = {};
  for (const l of field) {
    cardsIn[l.key] = 0;
    for (const { cardId, count } of l.decklist) {
      const def = defs.get(cardId);
      if (!def || !countedCard(def, opts)) continue;
      const row = by.get(cardId) ?? {};
      row[l.key] = (row[l.key] ?? 0) + count;
      by.set(cardId, row);
      cardsIn[l.key]! += count;
    }
  }
  const cards: CardMetric[] = [];
  for (const [id, row] of by) {
    const entries = Object.entries(row);
    const copies = entries.reduce((s, [, c]) => s + c, 0);
    const sum = entries.reduce((s, [k, c]) => s + c * (winRates[k]! - 50), 0);
    const edge = sum / copies;
    cards.push({
      id,
      name: defs.get(id)!.name,
      lists: entries.length,
      by: row,
      share: entries.length / n,
      copiesWherePlayed: copies / entries.length,
      prevalence: copies / n,
      edge,
      shrunk: (edge * entries.length) / (entries.length + shrink),
      lift: sum / n,
      shrunkLift: (copies / n) * ((edge * entries.length) / (entries.length + shrink)),
      mix: entries.reduce((s, [k, c]) => s + weight[k]! * c, 0),
    });
  }
  cards.sort((a, b) => b.prevalence - a.prevalence || a.name.localeCompare(b.name));
  return {
    lists: field
      .map((l) => ({ key: l.key, name: l.name, ...(l.archetype ? { archetype: l.archetype } : {}), winRate: winRates[l.key]!, weight: weight[l.key]!, cards: cardsIn[l.key]! }))
      .sort((a, b) => b.winRate - a.winRate),
    cards,
    staples: cards.filter((c) => c.prevalence >= 0.5).length,
    oneList: cards.filter((c) => c.lists === 1).length,
    effectiveLists: n === 0 ? 0 : 1 / field.reduce((s, l) => s + weight[l.key]! ** 2, 0),
    dial,
    ...(opts.swiss ? { swiss: opts.swiss } : {}),
    shrink,
  };
}

/** How alike two fields are by one of their card columns: the cosine of the two vectors over every card in either (1 the
 * same proportions, 0 nothing shared). */
export function fieldSimilarity(a: FieldMetrics, b: FieldMetrics, column: "prevalence" | "mix" = "prevalence"): number {
  const va = new Map(a.cards.map((c) => [c.id, c[column]]));
  const vb = new Map(b.cards.map((c) => [c.id, c[column]]));
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [id, x] of va) {
    dot += x * (vb.get(id) ?? 0);
    na += x * x;
  }
  for (const x of vb.values()) nb += x * x;
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}
