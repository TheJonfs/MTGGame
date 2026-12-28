import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { FORMAT_DECKS } from "@shandalar/sim/open-decks";
import { deckColourWeights } from "./event.js";

/** S78 (Chris): the marks beside a seat's name tell a deck's main colours from a splash or a hybrid's other colour. */
const cards = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../../data/cards")).cards;
const of = (...es: [string, number][]) => deckColourWeights(es.map(([cardId, count]) => ({ cardId, count })), cards);
const list = (f: string, k: string) => deckColourWeights(FORMAT_DECKS[f]![k]!.decklist, cards);

describe("deckColourWeights", () => {
  it("a hybrid symbol goes to the colour the deck's plain symbols ask for: a red-white deck with {B/R} and {U/R} cards is red and white", () => {
    expect(of(["lightning_bolt", 4], ["swords_to_plowshares", 4], ["daunting_terror", 4], ["correspondence", 4])).toEqual({ main: ["R", "W"], light: ["B", "U"] });
  });
  it("hybrid cards alone are both their colours, and lands and unknown cards are not read", () => {
    expect(of(["daunting_terror", 4], ["badlands", 4], ["island", 9], ["no_such_card", 4])).toEqual({ main: ["B", "R"], light: [] });
    expect(of(["island", 60])).toEqual({ main: [], light: [] });
  });
  it("a splash under a sixth of the symbols is light; real three-colour decks keep three", () => {
    expect(of(["counterspell", 10], ["lightning_bolt", 2])).toEqual({ main: ["U"], light: ["R"] });
    expect(list("nothing-weak", "marducontrol")).toEqual({ main: ["B", "W", "R"], light: [] });
    expect(list("nothing-weak", "funpolice")).toEqual({ main: ["R", "W", "B"], light: ["U", "G"] });
  });
  it("AltCorona, the deck that asked", () => {
    const w = list("nothing-weak", "altcorona");
    expect(w.main).toEqual(["R", "W"]); expect([...w.light].sort()).toEqual(["B", "U"]);
  });
});
