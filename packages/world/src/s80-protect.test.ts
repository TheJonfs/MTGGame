import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadCardPool } from "@shandalar/cards/loader";
import { FORMAT_DECKS, FORMAT_FIELD } from "@shandalar/sim/open-decks";
import { buildSideboard } from "./constructed-builder.js";
import { fieldFormat } from "./formats.js";
import { aiSideboard, answersCreatures, answersRelics, sideboardTermsFor } from "./sideboard-ai.js";
import { SIDEBOARD_PROTECT } from "./sideboard-guides.generated.js";
import { formatView, type CardRatingTable } from "./rating.js";

/** S80 Part 4 (ADR-208, concern 75): `protect` — the cards a list never sides out — and the four lists that lost matches to their own fifteen. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cards = loadCardPool(join(ROOT, "data/cards")).cards;
const table = JSON.parse(readFileSync(join(ROOT, "data/convocation/card-rating.json"), "utf8")) as CardRatingTable;
const plans = (f: string, k: string, over: object = {}) => Object.keys(FORMAT_FIELD[f]!).filter((o) => o !== k).map((o) => {
  const me = FORMAT_DECKS[f]![k]!;
  const side = me.sideboard ?? buildSideboard(me.decklist, fieldFormat(f)!, formatView(table, f), cards, answersRelics, answersCreatures, true);
  return aiSideboard(me.decklist, side, FORMAT_DECKS[f]![o]!.decklist, cards, formatView(table, f), { ...sideboardTermsFor(f), ...over }).swaps;
});

describe("protect (ADR-208)", () => {
  it("every entry names a card of its sixty, and none of them ever leaves", () => {
    expect(SIDEBOARD_PROTECT.map((r) => `${r.format}:${r.key} ${r.protect.join()}`).sort()).toEqual(["abzan:abzantokens soul_warden", "bant:thicket pacifism", "nothing-dear:tally counterspell"]);
    for (const r of SIDEBOARD_PROTECT) {
      const outs = plans(r.format, r.key).flat().map((s) => s.out);
      expect(outs.length).toBeGreaterThan(0);
      for (const c of r.protect) { expect(r.sixty.some((e) => e.cardId === c)).toBe(true); expect(outs).not.toContain(c); }
      const without = plans(r.format, r.key, { protect: [] }).flat().map((s) => s.out); // the entry is what keeps it in
      expect(r.protect.every((c) => without.includes(c))).toBe(true);
    }
  });
  it("an entry is its own format's: the same sixty elsewhere does not read it", () => {
    const outs = plans("abzan", "abzantokens", { formatId: "open" }).flat().map((s) => s.out);
    expect(outs).toContain("soul_warden");
  });
  it("the two guided lists do what their guide says and nothing more", () => {
    const ins = (f: string, k: string) => new Set(plans(f, k).flat().map((s) => `${s.in}>${s.out}`));
    expect(ins("jund", "ashen")).toEqual(new Set(["drana_kalastria_bloodchief>typhoid_rats", "daunting_terror>typhoid_rats"]));
    expect(ins("naya", "warband")).toEqual(new Set(["flametongue_kavu>goblin_piker"]));
  });
});
