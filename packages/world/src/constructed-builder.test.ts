import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { cardColors, castableWith, castingColours, manaValue, parseManaCost } from "@shandalar/cards";
import { CONSTRUCTED_FORMATS, OPEN_FORMAT, PEASANT_FORMAT, PAUPER_FORMAT, BODIES_FORMAT, HALF_GROUND_FORMAT, NOTHING_DEAR_FORMAT, NOTHING_SMALL_FORMAT, NOTHING_SUDDEN_FORMAT, POWER_IDS } from "./formats.js";
import { authoredLists } from "./authored-lists.js";
import { buildConstructedDeck, cardLegal, copyCap, legalShare, OPEN_MEANS, selectCandidates, tuneVariation, VARIATION_TERMS } from "./constructed-builder.js";
import { checkDeck } from "./legality.js";
import { OPEN_SHAPE_SCALE, sideboardTermsFor } from "./sideboard-ai.js";
import { FORMAT_FIELD } from "@shandalar/sim/open-decks";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cards = loadCardPool(join(ROOT, "data/cards")).cards;
const rating = JSON.parse(readFileSync(join(ROOT, "data/convocation/card-rating.json"), "utf8"));
const library = authoredLists(ROOT);
const size = (l: { count: number }[]) => l.reduce((n, e) => n + e.count, 0);
const count = (l: { cardId: string; count: number }[], f: (id: string) => boolean) => l.reduce((n, e) => n + (f(e.cardId) ? e.count : 0), 0);
const d = (id: string) => cards.get(id)!;

/** S52 (Part 1): Constructed by select-and-repair. */
describe("the Constructed builder (S52)", () => {
  it("S56 (ADR-164): an archived list stays in the data and is out of the field — the Loop is in the library with its flag, in no seat's candidates, in no strength table, and never a seat's list", () => {
    const loop = library.find((l) => l.key === "open:loop")!;
    expect(loop.archived).toBe(true);
    expect(loop.decklist.reduce((n, e) => n + e.count, 0)).toBe(60); // kept whole
    expect(OPEN_MEANS["open:loop"]).toBeUndefined();
    expect(selectCandidates(OPEN_FORMAT, rating, library, cards).map((c) => c.l.key)).not.toContain("open:loop");
    expect(library.filter((l) => l.archived && l.key.startsWith("open:")).map((l) => l.key).sort()).toEqual(["open:cinder", "open:coin", "open:enchantress", "open:ford", "open:hearth", "open:larder", "open:locks", "open:loop", "open:reaper", "open:tally", "open:undertow"]); // post-S60: the Coin and the Hearth (replaced by Mardu Control); S60 (ADR-174): the Locks, the Tally and the Enchantress; // post-S59: the Ford (replaced by the Tollgate) and Reaper Control (by Reaper Clio); post-S57: the Larder (ADR-165's exit)
    for (let i = 1; i <= 200; i++) expect(buildConstructedDeck(OPEN_FORMAT, rating, i, library, cards).from).not.toBe("open:loop");
    expect(buildConstructedDeck(OPEN_FORMAT, rating, 1, library, cards, { from: "open:loop" }).from).toBe("open:loop"); // asked for by key (a study, a seat in an older save) it still builds
  });
  it("the Open: every seed yields a legal sixty from one of the TWELVE Open lists; a seed is a deck; a quarter of the seats play their list as written, the rest tinker lightly or heavily", () => {
    const top = Object.keys(OPEN_MEANS).filter((k) => k.startsWith("open:")); // (S62: the table holds Peasant's lists too, under "peasant:")
    const builds = Array.from({ length: 120 }, (_, i) => buildConstructedDeck(OPEN_FORMAT, rating, i + 1, library, cards));
    for (const b of builds) {
      expect(b.check.problems, b.from).toEqual([]);
      expect(size(b.deck)).toBe(60);
      expect(top).toContain(b.from);
      expect(b.legalShare).toBe(1);
      const stock = library.find((l) => l.key === b.from)!.decklist, moved = b.deck.reduce((n, e) => n + Math.max(0, e.count - (stock.find((x) => x.cardId === e.cardId)?.count ?? 0)), 0);
      if (b.tinker === "stock") { expect(b.swaps).toEqual([]); expect(moved).toBe(0); } // the list as written
      if (b.tinker === "light") expect(moved).toBeLessThanOrEqual(3);
      if (b.tinker === "heavy") expect(b.swaps.length).toBeGreaterThanOrEqual(3);
    }
    expect(new Set(builds.map((b) => b.from)).size).toBe(Object.keys(OPEN_MEANS).filter((k) => k.startsWith("open:")).length); // every measured Open list is in the field (twelve, and post-S53 the contributed)
    const share = (t: string) => builds.filter((b) => b.tinker === t).length / builds.length;
    expect(share("stock")).toBeGreaterThan(0.12); expect(share("stock")).toBeLessThan(0.4);
    expect(share("light")).toBeGreaterThan(0.35); expect(share("heavy")).toBeGreaterThan(0.12);
    expect(buildConstructedDeck(OPEN_FORMAT, rating, 9, library, cards, { tinker: "heavy", from: "open:larder" })).toMatchObject({ from: "open:larder", tinker: "heavy" });
    const levy = builds.filter((b) => b.from === "open:levy");
    expect(new Set(levy.map((b) => JSON.stringify(b.deck))).size).toBeGreaterThan(1); // one archetype, several decks
    expect(buildConstructedDeck(OPEN_FORMAT, rating, 7, library, cards)).toEqual(builds[6]);
    void levy;
    // the restricted list holds through repair and noise
    for (const b of builds) for (const e of b.deck) expect(e.count).toBeLessThanOrEqual(copyCap(cards.get(e.cardId)!, OPEN_FORMAT.rule));
  });

  it("post-S52 — the plan rules: a four-of is never swapped out or cut; a swap's card shares an authored list with the card it replaces; the land-down move adds a card the deck already plays; off, the noise is S52's", () => {
    const before = { ...VARIATION_TERMS };
    const isLand = (id: string) => d(id).types.includes("Land");
    try {
      const off = Array.from({ length: 40 }, (_, i) => buildConstructedDeck(OPEN_FORMAT, rating, 500 + i, library, cards, { tinker: "heavy", from: "open:undertow" }));
      tuneVariation({ plan: 1 });
      for (const from of ["open:undertow", "open:larder", "open:levy"]) for (let i = 0; i < 40; i++) {
        const b = buildConstructedDeck(OPEN_FORMAT, rating, 500 + i, library, cards, { tinker: "heavy", from });
        const src = library.find((l) => l.key === from)!.decklist, n = (l: { cardId: string; count: number }[], id: string) => l.find((e) => e.cardId === id)?.count ?? 0;
        expect(b.check.problems).toEqual([]);
        for (const e of src) if (e.count >= 4 && !isLand(e.cardId)) expect(n(b.deck, e.cardId), `${from} ${e.cardId}`).toBe(4); // the plan stands
        for (const sw of b.swaps) {
          if (isLand(sw.out)) expect(n(src, sw.in) > 0 || b.swaps.some((x) => x.in === sw.in && x !== sw), `${from}: the land-down move adds ${sw.in}`).toBe(true);
          else if (!isLand(sw.in)) expect(library.some((l) => l.decklist.some((e) => e.cardId === sw.out) && l.decklist.some((e) => e.cardId === sw.in)), `${from}: ${sw.out} → ${sw.in}`).toBe(true);
        }
        expect(b.swaps.length).toBeGreaterThanOrEqual(3); // still a heavy tinkerer
      }
      tuneVariation({ plan: 0 });
      expect(Array.from({ length: 40 }, (_, i) => buildConstructedDeck(OPEN_FORMAT, rating, 500 + i, library, cards, { tinker: "heavy", from: "open:undertow" }))).toEqual(off);
    } finally { tuneVariation(before); }
  });

  it("the campaign's forties and a thirty-card list are repaired to a legal sixty in their own colours and proportions", () => {
    for (const key of ["mage:oriel", "starter:red", "lord:usher", "beast:wurm"]) {
      const src = library.find((l) => l.key === key)!;
      const b = buildConstructedDeck(OPEN_FORMAT, rating, 52, [src], cards);
      expect(b.from).toBe(key);
      expect(b.check.problems, key).toEqual([]);
      expect(size(b.deck)).toBe(60);
      // S73 (concern 59): "its own colours" are the colours the source CASTS with — a hybrid card either of whose colours
      // the list makes is in them (mage:oriel takes a {W/B} Revivalist), and a list's own hybrid card adds no second colour
      const colours = castingColours(src.decklist.filter((e) => !d(e.cardId).types.includes("Land")).map((e) => d(e.cardId)));
      for (const e of b.deck) if (!d(e.cardId).types.includes("Land")) expect(castableWith(d(e.cardId), colours), `${key}: ${e.cardId}`).toBe(true);
      const landShare = (l: { cardId: string; count: number }[]) => count(l, (id) => d(id).types.includes("Land")) / size(l);
      expect(Math.abs(landShare(b.deck) - landShare(src.decklist))).toBeLessThan(0.06); // a land for a land
      expect(size(b.added)).toBeGreaterThanOrEqual(60 - size(src.decklist) - 1);
    }
  });

  it("Pauper and the five gates: every seed yields a deck the format's own check passes, and the rule is visibly met", () => {
    for (const f of CONSTRUCTED_FORMATS) for (let seed = 1; seed <= 25; seed++) {
      const b = buildConstructedDeck(f, rating, seed, library, cards);
      expect(b.check.problems, `${f.id} seed ${seed} from ${b.from}`).toEqual([]);
      expect(checkDeck(b.deck, null, f.rule, cards).ok).toBe(true);
      expect(size(b.deck)).toBeGreaterThanOrEqual(60);
      for (const e of b.deck) expect(cardLegal(d(e.cardId), f.rule), `${f.id}: ${e.cardId}`).toBe(true);
    }
    const one = (f: typeof OPEN_FORMAT) => buildConstructedDeck(f, rating, 3, library, cards).deck;
    expect(one(PAUPER_FORMAT).every((e) => ["plains", "island", "swamp", "mountain", "forest"].includes(e.cardId) || d(e.cardId).shopTier === 1)).toBe(true);
    expect(count(one(BODIES_FORMAT), (id) => d(id).types.includes("Creature"))).toBeGreaterThanOrEqual(24);
    expect(one(NOTHING_SMALL_FORMAT).every((e) => !d(e.cardId).types.includes("Creature") || (d(e.cardId).power ?? 0) >= 2)).toBe(true);
    expect(one(NOTHING_SUDDEN_FORMAT).some((e) => d(e.cardId).types.includes("Instant"))).toBe(false);
    expect(count(one(HALF_GROUND_FORMAT), (id) => d(id).types.includes("Land")) * 2).toBeGreaterThanOrEqual(size(one(HALF_GROUND_FORMAT)));
    expect(one(NOTHING_DEAR_FORMAT).every((e) => d(e.cardId).types.includes("Land") || manaValue(parseManaCost(d(e.cardId).manaCost)) <= 4)).toBe(true);
  });

  it("the repair cuts what a rule forbids and fills role for role: a list with instants under Nothing Sudden, a list with big spells under Nothing Dear, the extras of a restricted card", () => {
    const tally = library.find((l) => l.key === "open:kiln")!; // an instants-and-sorceries deck (S60: the Tally is archived; the Kiln stands in)
    const b = buildConstructedDeck(NOTHING_SUDDEN_FORMAT, rating, 1, [tally], cards, { from: tally.key }); // post-S76: Nothing Sudden has a field of its own too
    expect(b.cut.every((c) => d(c.cardId).types.includes("Instant") || (POWER_IDS as readonly string[]).includes(c.cardId) /* post-S76: the gate bans the Power too */ || b.swaps.some((s) => s.out === c.cardId))).toBe(true);
    expect(size(b.cut)).toBeGreaterThan(4);
    expect(b.check.ok).toBe(true);
    const wurm = library.find((l) => l.key === "open:wurmspeaker")!;
    const w = buildConstructedDeck(NOTHING_DEAR_FORMAT, rating, 1, [wurm], cards, { from: wurm.key }); // S72: Nothing Dear has a field of its own now — a list from outside it is repaired when named
    expect(w.cut.some((c) => manaValue(parseManaCost(d(c.cardId).manaCost)) > 4)).toBe(true);
    expect(w.check.ok).toBe(true);
    const lotus = { key: "x", archetype: "midrange" as const, decklist: [{ cardId: "black_lotus", count: 4 }, { cardId: "swamp", count: 24 }, { cardId: "vampire_nighthawk", count: 4 }, { cardId: "terror", count: 4 }] };
    expect(legalShare(lotus.decklist, OPEN_FORMAT.rule, cards)).toBeCloseTo(33 / 36);
    const l = buildConstructedDeck(OPEN_FORMAT, rating, 1, [lotus], cards);
    expect(l.deck.find((e) => e.cardId === "black_lotus")?.count ?? 0).toBeLessThanOrEqual(1);
    expect(l.check.ok).toBe(true);
    expect(legalShare([{ cardId: "serra_angel", count: 4 }], PAUPER_FORMAT.rule, cards)).toBe(0); // tier 3
    expect(legalShare([{ cardId: "savannah_lions", count: 4 }, { cardId: "plains", count: 4 }], PAUPER_FORMAT.rule, cards)).toBe(1);
  });
});

/** S62 (ADR-176): a format's lists are a parameter — Peasant has a field of its own. */
describe("Peasant (S62, ADR-176): a second format with its own field", () => {
  it("every seat of a Peasant field plays a Peasant list, legal in Peasant; no seat of the Open ever plays one; Pauper (no field of its own) still draws on the Open's", () => {
    const peasantKeys = new Set(Object.keys(FORMAT_FIELD.peasant!).map((k) => `peasant:${k}`));
    expect(peasantKeys.size).toBeGreaterThanOrEqual(12);
    const builds = Array.from({ length: 150 }, (_, i) => buildConstructedDeck(PEASANT_FORMAT, rating, i + 1, library, cards));
    for (const b of builds) {
      expect(peasantKeys.has(b.from), b.from).toBe(true);
      expect(b.check.problems, b.from).toEqual([]);
      for (const e of b.deck) { const d = cards.get(e.cardId)!; expect(cardLegal(d, PEASANT_FORMAT.rule), e.cardId).toBe(true); }
    }
    expect(new Set(builds.map((b) => b.from)).size).toBe(peasantKeys.size); // every active Peasant list is drawn
    expect(selectCandidates(PEASANT_FORMAT, rating, library, cards).every((c) => !c.l.key.startsWith("open:"))).toBe(true);
    for (const b of Array.from({ length: 150 }, (_, i) => buildConstructedDeck(OPEN_FORMAT, rating, i + 1, library, cards))) expect(b.from.startsWith("open:"), b.from).toBe(true);
    expect(selectCandidates(PAUPER_FORMAT, rating, library, cards).every((c) => !c.l.key.startsWith("peasant:"))).toBe(true);
    expect(library.filter((l) => l.archived && l.key.startsWith("peasant:")).map((l) => l.key).sort()).toEqual(["peasant:ubmill", "peasant:wbcontrol"]);
  });
  it("the small and large shapes are scaled to the format's field: the Open's thresholds are the ones its guides were measured at; Peasant's are its own field's counts at the same ranks", () => {
    expect(sideboardTermsFor("open").scale).toEqual(OPEN_SHAPE_SCALE);
    expect(OPEN_SHAPE_SCALE).toEqual({ small: 15, large: 8 });
    const p = sideboardTermsFor("peasant").scale!;
    expect(p.small).toBeGreaterThan(OPEN_SHAPE_SCALE.small); // Peasant's decks are made of small creatures: "small" asks for more of them
    expect(p.large).toBeLessThan(OPEN_SHAPE_SCALE.large);
    const count = (k: string, f: (t: number) => boolean) => FORMAT_FIELD.peasant![k]!.decklist.reduce((n, e) => { const d = cards.get(e.cardId)!; return n + (d.types.includes("Creature") && f(d.toughness ?? 0) ? e.count : 0); }, 0);
    const small = Object.keys(FORMAT_FIELD.peasant!).filter((k) => count(k, (t) => t <= 2) >= p.small).length, n = Object.keys(FORMAT_FIELD.peasant!).length;
    expect(small).toBeGreaterThanOrEqual(3);
    expect(small).toBeLessThan(n); // not every Peasant deck is "small"
    expect(sideboardTermsFor("nothing-small").scale).toEqual(OPEN_SHAPE_SCALE); // a format without a field: the Open's (post-S76: Nothing Sudden has one)
  });
});

