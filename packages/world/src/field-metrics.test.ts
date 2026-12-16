import { describe, expect, it } from "vitest";
import type { CardDef } from "@shandalar/cards";
import { countedCard, fieldMetrics, fieldSimilarity, winningMix, swissTopMix } from "./field-metrics.js";

const card = (id: string, extra: Partial<CardDef> = {}): CardDef => ({ id, name: id, source: "custom", manaCost: "{1}", types: ["Creature"], ...extra }) as CardDef;
const defs = new Map<string, CardDef>([
  ["kavu", card("kavu")], ["spell", card("spell", { types: ["Instant"] })], ["solo", card("solo")],
  ["mountain", card("mountain", { types: ["Land"], abilities: [{ kind: "activated", cost: { tap: true }, effects: [{ type: "addMana", mana: "{R}" }] }] as never })],
  ["pinnacle", card("pinnacle", { types: ["Land"], abilities: [{ kind: "triggered", event: "X", effects: [{ type: "damage", amount: 3 }] }] as never })],
  ["black_lotus", card("black_lotus", { types: ["Artifact"] })],
  ["cairnbrand", card("cairnbrand", { types: ["Land"], abilities: [{ kind: "static" }] as never })],
]);
const d = (...p: [string, number][]) => p.map(([cardId, count]) => ({ cardId, count }));
const lists = [
  { key: "a", name: "A", decklist: d(["kavu", 4], ["spell", 2], ["mountain", 20], ["black_lotus", 1], ["cairnbrand", 1]) },
  { key: "b", name: "B", decklist: d(["kavu", 4], ["pinnacle", 4]) },
  { key: "c", name: "C", decklist: d(["kavu", 3], ["spell", 4], ["solo", 4]) },
  { key: "d", name: "D", decklist: d(["spell", 2]) },
];
const rates = { a: 70, b: 60, c: 40, d: 30 };
// a beats everyone 2:1; the rest are level with one another
const pairs = { "a|b": { w: 40, n: 60 }, "a|c": { w: 40, n: 60 }, "a|d": { w: 40, n: 60 }, "b|c": { w: 30, n: 60 }, "b|d": { w: 30, n: 60 }, "c|d": { w: 30, n: 60 } };

describe("field metrics (post-S77): prevalence, edge, lift, the winning mix", () => {
  it("counts spells and the lands that do more than make mana; not basics, the Power or the High Grounds", () => {
    expect(countedCard(defs.get("kavu")!)).toBe(true);
    expect(countedCard(defs.get("pinnacle")!)).toBe(true);
    expect(countedCard(defs.get("mountain")!)).toBe(false);
    expect(countedCard(defs.get("black_lotus")!)).toBe(false);
    expect(countedCard(defs.get("cairnbrand")!)).toBe(false);
    expect(countedCard(defs.get("cairnbrand")!, { highGrounds: true })).toBe(true);
  });

  it("the Swiss Top 8 mix sums to one, repeats on its seed, and gives the list that beats the field more than its seat", () => {
    const keys = ["a", "b", "c", "d"], rates = { a: 70, b: 50, c: 45, d: 35 };
    const pairs = { "a|b": { w: 7, n: 10 }, "a|c": { w: 7, n: 10 }, "a|d": { w: 7, n: 10 }, "b|c": { w: 5, n: 10 }, "b|d": { w: 6, n: 10 }, "c|d": { w: 6, n: 10 } };
    const o = { seats: 32, rounds: 6, events: 300, seed: 5 };
    const w = swissTopMix(keys, rates, pairs, o);
    expect(Object.values(w).reduce((x, y) => x + y, 0)).toBeCloseTo(1);
    expect(swissTopMix(keys, rates, pairs, o)).toEqual(w);
    expect(w.a!).toBeGreaterThan(0.4);
    expect(w.d!).toBeLessThan(0.2);
  });

  it("prevalence is copies over lists; edge the copy-weighted win rate less fifty; lift their product", () => {
    const m = fieldMetrics(lists, rates, pairs, defs, { dial: 0 });
    const kavu = m.cards.find((c) => c.id === "kavu")!;
    expect(kavu.lists).toBe(3);
    expect(kavu.prevalence).toBeCloseTo(11 / 4);
    expect(kavu.share).toBeCloseTo(0.75);
    expect(kavu.copiesWherePlayed).toBeCloseTo(11 / 3);
    expect(kavu.edge).toBeCloseTo((4 * 20 + 4 * 10 + 3 * -10) / 11);
    expect(kavu.lift).toBeCloseTo((4 * 20 + 4 * 10 + 3 * -10) / 4);
    expect(kavu.lift).toBeCloseTo(kavu.prevalence * kavu.edge);
    expect(kavu.shrunkLift).toBeCloseTo(kavu.prevalence * kavu.shrunk);
    expect(kavu.shrunk).toBeCloseTo((kavu.edge * 3) / 5);
    // a card in one list repeats that list's rate, and is shrunk to a third of it
    const solo = m.cards.find((c) => c.id === "solo")!;
    expect(solo.edge).toBeCloseTo(-10);
    expect(solo.shrunk).toBeCloseTo(-10 / 3);
    expect(m.oneList).toBe(2); // solo and the Pinnacle
    expect(m.cards.map((c) => c.id).sort()).toEqual(["kavu", "pinnacle", "solo", "spell"]);
    // dial 0 is the flat field: the mix is the prevalence
    expect(kavu.mix).toBeCloseTo(kavu.prevalence);
    expect(m.effectiveLists).toBeCloseTo(4);
  });

  it("the mix moves weight to the list that beats the field, and a card follows its lists", () => {
    const w = winningMix(["a", "b", "c", "d"], pairs, 10);
    expect(w.a! + w.b! + w.c! + w.d!).toBeCloseTo(1);
    expect(w.a!).toBeGreaterThan(0.4);
    expect(w.b!).toBeCloseTo(w.c!);
    const m = fieldMetrics(lists, rates, pairs, defs);
    const solo = m.cards.find((c) => c.id === "solo")!;
    expect(solo.mix).toBeLessThan(solo.prevalence);
    expect(m.effectiveLists).toBeLessThan(4);
    expect(m.lists[0]!.key).toBe("a");
  });

  it("a list with no win rate is out of the field; two fields are compared by their card columns", () => {
    const three = fieldMetrics(lists, { a: 70, b: 60, c: 40 }, pairs, defs);
    expect(three.lists).toHaveLength(3);
    const all = fieldMetrics(lists, rates, pairs, defs);
    expect(fieldSimilarity(all, all)).toBeCloseTo(1);
    const other = fieldMetrics([{ key: "x", name: "X", decklist: d(["solo", 4]) }, { key: "y", name: "Y", decklist: d(["solo", 4]) }], { x: 50, y: 50 }, {}, defs);
    const none = fieldMetrics([{ key: "x", name: "X", decklist: d(["pinnacle", 4]) }], { x: 50 }, {}, defs);
    expect(fieldSimilarity(other, none)).toBe(0);
    expect(fieldSimilarity(all, other)).toBeGreaterThan(0);
  });
});
