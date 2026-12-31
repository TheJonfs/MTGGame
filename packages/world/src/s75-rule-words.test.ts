import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { CONSTRUCTED_FORMATS, HIGH_GROUNDS, OPEN_FORMAT, PHASE_THREE_DRAFTS, POWER_IDS, phaseThreeJourneyRule, fieldFormat } from "./formats.js";
import { authoredLists } from "./authored-lists.js";
import { buildConstructedDeck, buildSideboard, cardLegal, copyCap } from "./constructed-builder.js";
import { checkDeck, copyLimit, describeDeckRule, isBasic, sideboardProblem, tierKey, validateDeckRule, type DeckRule } from "./legality.js";
import { FORMAT_DECKS } from "@shandalar/sim/open-decks";
import type { Decklist } from "./state.js";
import { answersCreatures, answersRelics } from "./sideboard-ai.js";

/**
 * S75 (Parts 1 and 2): the rule words of the five grounds' draft gates — `copiesByTier`, `landsWithin`,
 * `creatureShape` — and the existing `minCards` at forty. Each: a legal and an illegal sixty, the per-card reading the
 * builder and the deck screen share (`cardLegal`, `copyCap`), and the builder never emitting an illegal list.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cards = loadCardPool(join(ROOT, "data/cards")).cards;
const rating = JSON.parse(readFileSync(join(ROOT, "data/convocation/card-rating.json"), "utf8"));
const library = authoredLists(ROOT);
const d = (id: string) => cards.get(id)!;
const size = (l: Decklist) => l.reduce((n, e) => n + e.count, 0);
const draft = (ground: string) => PHASE_THREE_DRAFTS.find((f) => f.ground === ground)!;
/** A sixty: the named cards and Forests to fill. */
const sixty = (named: Record<string, number>, n = 60): Decklist => { const l = Object.entries(named).map(([cardId, count]) => ({ cardId, count })); return [...l, { cardId: "forest", count: n - size(l) }]; };
// one card a tier, read from the pool so a re-tiering fails here and not silently
const T1 = "llanowar_elves", T2 = "dungrove_elder", T3 = "rampaging_baloths", TR = "putrefy", PRIZE = "hydroilaur";

describe("S75 Part 1 — copiesByTier", () => {
  const hearth = draft("hearthspire").rule, night = draft("nightbower").rule;

  it("the tiers the test reads are the pool's: a prize-only card and a card at R both count as R", () => {
    expect([T1, T2, T3, TR, PRIZE].map((id) => tierKey(d(id)))).toEqual([1, 2, 3, "R", "R"]);
    expect(d(PRIZE).prizeOnly).toBe(true);
    expect(d(TR).shopTier).toBe("R");
  });

  it("{4,3,2,1}: a legal and an illegal sixty at each tier, and the sentence names the cards", () => {
    expect(checkDeck(sixty({ [T1]: 4, [T2]: 3, [T3]: 2, [TR]: 1, [PRIZE]: 1 }), null, hearth, cards)).toEqual({ ok: true, problems: [] });
    for (const [id, over, tier] of [[T2, 4, "tier-2"], [T3, 3, "tier-3"], [TR, 2, "tier-R or prize"], [PRIZE, 2, "tier-R or prize"]] as const) {
      const c = checkDeck(sixty({ [id]: over }), null, hearth, cards);
      expect(c.ok, id).toBe(false);
      expect(c.failed).toEqual(["copiesByTier"]);
      expect(c.problems).toHaveLength(1);
      expect(c.problems[0]).toContain(tier);
      expect(c.problems[0]).toContain(`${d(id).name} ×${over}`);
    }
    // tier one's cap is the four-copy cap: five is the base rule's problem, and the tier's
    expect(checkDeck(sixty({ [T1]: 5 }), null, hearth, cards).problems).toHaveLength(2);
    expect(checkDeck(sixty({ forest: 40, swamp: 20 }), null, hearth, cards).ok).toBe(true); // basics are exempt
  });

  it("{1,1,1,1} reads as singleton: one of each is legal, two of anything is not — at every tier", () => {
    expect(checkDeck(sixty({ [T1]: 1, [T2]: 1, [T3]: 1, [TR]: 1, [PRIZE]: 1 }), null, night, cards).ok).toBe(true);
    for (const id of [T1, T2, T3, TR, PRIZE]) {
      expect(checkDeck(sixty({ [id]: 2 }), null, night, cards).ok, id).toBe(false);
      expect(copyCap(d(id), night)).toBe(1);
      const single: DeckRule = { label: "single", singleton: true };
      expect(checkDeck(sixty({ [id]: 2 }), null, single, cards).ok).toBe(false); // the old word says the same
      expect(copyLimit(d(id), single)).toBe(copyLimit(d(id), night));
    }
    expect(describeDeckRule(night)).toContain("one copy of each card");
  });

  it("the lowest cap applies: a restricted card stays at one under a tier that allows four; a tier at 0 is a tier the format does not hold", () => {
    const rule: DeckRule = { label: "t", restricted: [T1], copiesByTier: { 1: 4, 2: 4, 3: 0, R: 0 } };
    expect(copyLimit(d(T1), rule)).toBe(1);
    expect(copyLimit(d(T2), rule)).toBe(4);
    expect(copyLimit(d("forest"), rule)).toBe(Infinity);
    expect(cardLegal(d(T3), rule)).toBe(false);
    expect(cardLegal(d(PRIZE), rule)).toBe(false);
    expect(cardLegal(d(T2), rule)).toBe(true);
    const c = checkDeck(sixty({ [T3]: 1 }), null, rule, cards);
    expect(c.ok).toBe(false);
    expect(c.problems[0]).toMatch(/of a tier t does not hold: Rampaging Baloths/);
    // Peasant could be written this way: the same cards legal as under maxTier 2
    const peasantAsCopies: DeckRule = { label: "p", copiesByTier: { 1: 4, 2: 4, 3: 0, R: 0 } }, peasant: DeckRule = { label: "p", maxTier: 2 };
    for (const c2 of cards.values()) if (!c2.isTokenDef) expect(cardLegal(c2, peasantAsCopies), c2.id).toBe(cardLegal(c2, peasant));
  });

  it("validation: every tier named, each an integer from 0 to 4", () => {
    expect(validateDeckRule({ label: "x", copiesByTier: { 1: 4, 2: 3, 3: 2, R: 1 } }, "t")).toEqual([]);
    for (const bad of [{ 1: 4, 2: 3, 3: 2 }, { 1: 5, 2: 3, 3: 2, R: 1 }, { 1: 4, 2: 3, 3: 2, R: -1 }, { 1: 4, 2: 3, 3: 2, R: 1.5 }, null, 4]) expect(validateDeckRule({ label: "x", copiesByTier: bad }, "t"), JSON.stringify(bad)).toHaveLength(1);
  });
});

describe("S75 Part 2 — landsWithin, creatureShape, and forty cards", () => {
  it("landsWithin: basics and the ten High Grounds are legal; a dual, a shock and Valakut are not", () => {
    const rule = draft("burnfallow").rule;
    expect(rule.landsWithin).toEqual([...HIGH_GROUNDS]);
    expect(checkDeck(sixty({ [T1]: 4, burnfallow: 1, nightbower: 1, mountain: 10 }), null, rule, cards).ok).toBe(true);
    const c = checkDeck(sixty({ [T1]: 4, taiga: 4, stomping_ground: 2, valakut_the_molten_pinnacle: 1 }), null, rule, cards);
    expect(c.ok).toBe(false);
    expect(c.failed).toEqual(["landsWithin"]);
    expect(c.problems).toEqual(["7 lands are outside Burnfallow's lands: Taiga ×4, Stomping Ground ×2, Valakut, the Molten Pinnacle"]);
    for (const id of ["taiga", "stomping_ground", "valakut_the_molten_pinnacle"]) expect(cardLegal(d(id), rule), id).toBe(false);
    for (const id of [...HIGH_GROUNDS, "forest", "mountain", T1]) expect(cardLegal(d(id), rule), id).toBe(true);
    expect(checkDeck(sixty({ burnfallow: 2 }), null, rule, cards).ok).toBe(false); // the grounds one each, as everywhere
    expect(validateDeckRule({ label: "x", landsWithin: "taiga" }, "t")).toHaveLength(1);
  });

  it("creatureShape: a square creature, a wall and a star are legal; power above toughness is not; a noncreature is not read", () => {
    const rule: DeckRule = { ...draft("nightbower").rule, label: "Ranksmere", creatureShape: "powerAtMostToughness" }; delete rule.copiesByTier; // the first rule (archived, S79)
    expect(checkDeck(sixty({ grizzly_bears: 4, wall_of_blossoms: 4, [T2]: 4, lightning_bolt: 4 }), null, rule, cards).ok).toBe(true);
    expect([d("grizzly_bears").power, d("grizzly_bears").toughness, d(T2).power, d(T2).toughness]).toEqual([2, 2, 0, 0]); // the star is encoded 0/0
    const c = checkDeck(sixty({ savannah_lions: 4, thundersnake: 2, grizzly_bears: 4 }), null, rule, cards);
    expect(c.ok).toBe(false);
    expect(c.failed).toEqual(["creatureShape"]);
    expect(c.problems).toEqual(["6 creatures have power greater than toughness; Ranksmere allows none: Savannah Lions ×4, Thundersnake ×2"]);
    expect(cardLegal(d("savannah_lions"), rule)).toBe(false);
    expect(cardLegal(d("grizzly_bears"), rule)).toBe(true);
    expect(validateDeckRule({ label: "x", creatureShape: "square" }, "t")).toHaveLength(1);
  });

  it("forty cards (S76, Chris's ruling: exactly forty): Volmaw takes a forty and refuses a thirty-nine and a forty-one; the Open still asks sixty; the Journey's reading is forty at most over its own floor", () => {
    const rule = draft("volmaw").rule;
    expect(rule.minCards).toBe(40);
    expect(checkDeck(sixty({ [T1]: 4 }, 40), null, rule, cards).ok).toBe(true);
    expect(checkDeck(sixty({ [T1]: 4 }, 39), null, rule, cards).problems).toEqual(["39 cards; Volmaw asks 40"]);
    expect(checkDeck(sixty({ [T1]: 4 }, 40), null, OPEN_FORMAT.rule, cards).ok).toBe(false);
    expect(rule.maxCards).toBe(40);
    expect(checkDeck(sixty({ [T1]: 4 }, 41), null, rule, cards).problems).toEqual(["41 cards; Volmaw allows 40 at most"]);
    expect(describeDeckRule(rule)).toContain("exactly 40 cards");
    const journey = phaseThreeJourneyRule(draft("volmaw"));
    expect(journey.minCards).toBeUndefined();
    expect(journey.maxCards).toBe(40);
    expect(checkDeck(sixty({ [T1]: 4 }, 30), null, journey, cards).ok).toBe(true);
    expect(checkDeck(sixty({ [T1]: 4 }, 41), null, journey, cards).ok).toBe(false);
    expect(validateDeckRule({ label: "x", minCards: 40, maxCards: 30 }, "t")).toHaveLength(1);
  });
});

describe("S75 — the five draft gates", () => {
  it("are on no door but Hearthspire's, Ranksmere's as Nothing Weak (Chris, 2026-12-28) and Burnfallow's (2026-12-30); each bans the Power in the Convocation's reading and keeps the High Grounds at one; the Journey's reading lets the Power back", () => {
    expect(PHASE_THREE_DRAFTS.map((f) => f.ground)).toEqual(["burnfallow", "ranksmere", "nightbower", "hearthspire", "volmaw"]);
    for (const f of PHASE_THREE_DRAFTS) {
      expect(CONSTRUCTED_FORMATS.some((c) => c.id === f.id), f.id).toBe(["hearthspire", "ranksmere", "burnfallow"].includes(f.ground));
      expect(validateDeckRule(f.rule, f.id)).toEqual([]);
      for (const p of POWER_IDS) { expect(cardLegal(d(p), f.rule), `${f.id} ${p}`).toBe(false); if (p !== "library_of_alexandria" || f.ground !== "burnfallow") expect(cardLegal(d(p), phaseThreeJourneyRule(f)), `${f.id} journey ${p}`).toBe(true); }
      for (const g of HIGH_GROUNDS) expect(copyCap(d(g), f.rule)).toBe(1);
      expect(cardLegal(d(f.guardian), f.rule), f.guardian).toBe(f.ground !== "ranksmere" || (d(f.guardian).toughness ?? 0) >= 3); // the legends stay legal; Nothing Weak may refuse its own (ruled, 2026-12-28)
    }
    // the Library is neither a basic nor a High Ground: Burnfallow's rule as written keeps it out of the Journey's reading too
    expect(cardLegal(d("library_of_alexandria"), phaseThreeJourneyRule(draft("burnfallow")))).toBe(false);
  });

  it("the builder never emits an illegal list under any of them — the sixty and its fifteen, twenty seeds a gate", () => {
    for (const f of PHASE_THREE_DRAFTS) for (let seed = 1; seed <= 20; seed++) {
      const b = buildConstructedDeck(f, rating, seed, library, cards);
      expect(b.check.problems, `${f.id} seed ${seed} from ${b.from}`).toEqual([]);
      expect(checkDeck(b.deck, null, f.rule, cards).ok).toBe(true);
      for (const e of b.deck) { expect(cardLegal(d(e.cardId), f.rule), `${f.id}: ${e.cardId}`).toBe(true); if (!isBasic(e.cardId)) expect(e.count, `${f.id}: ${e.cardId}`).toBeLessThanOrEqual(copyCap(d(e.cardId), f.rule)); }
      const side = buildSideboard(b.deck, f, rating, cards, answersRelics, answersCreatures);
      const both = new Map<string, number>(); for (const e of [...b.deck, ...side]) both.set(e.cardId, (both.get(e.cardId) ?? 0) + e.count);
      for (const [id, n] of both) { expect(cardLegal(d(id), f.rule), `${f.id} side: ${id}`).toBe(true); if (!isBasic(id)) expect(n, `${f.id} seventy-five: ${id}`).toBeLessThanOrEqual(copyCap(d(id), f.rule)); }
    }
  });

  it("the repair shows the rule: a four-of list under Nightbower holds one of each; a dual-land list under Burnfallow holds basics and grounds", () => {
    const hydro = library.find((l) => l.key === "sultai:hydrorock")!;
    const n = buildConstructedDeck(draft("nightbower"), rating, 1, [hydro], cards, { from: hydro.key, tinker: "stock" });
    expect(n.deck.every((e) => isBasic(e.cardId) || e.count === 1)).toBe(true);
    expect(size(n.deck)).toBeGreaterThanOrEqual(60);
    const b = buildConstructedDeck(draft("burnfallow"), rating, 1, [hydro], cards, { from: hydro.key, tinker: "stock" });
    expect(b.deck.filter((e) => d(e.cardId).types.includes("Land")).every((e) => isBasic(e.cardId) || (HIGH_GROUNDS as readonly string[]).includes(e.cardId))).toBe(true);
    expect(b.cut.some((c) => c.cardId === "bayou")).toBe(true);
    expect(b.check.ok).toBe(true);
  });
});

describe("S78: a registered fifteen is legal beside its sixty, the two halves added together", () => {
  it("four in the sixty and two in the fifteen is six", () => {
    expect(sideboardProblem([{ cardId: "putrefy", count: 4 }], [{ cardId: "putrefy", count: 2 }], { label: "x" }, cards)).toMatch(/×6 exceeds/);
    expect(sideboardProblem([{ cardId: "putrefy", count: 2 }, { cardId: "swamp", count: 30 }], [{ cardId: "putrefy", count: 2 }, { cardId: "swamp", count: 3 }], { label: "x" }, cards)).toBeNull();
  });
  it("every registered list of every field passes", () => {
    const bad: string[] = [];
    for (const [id, decks] of Object.entries(FORMAT_DECKS)) for (const l of Object.values(decks)) {
      const p = l.sideboard ? sideboardProblem([...l.decklist], [...l.sideboard], fieldFormat(id)!.rule, cards) : null; if (p) bad.push(`${id}:${l.key}: ${p}`);
    }
    expect(bad).toEqual([]);
  });
});
