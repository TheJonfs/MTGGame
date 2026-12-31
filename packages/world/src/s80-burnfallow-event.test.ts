import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { HeuristicAgent, difficultyProfile } from "@shandalar/agents";
import { defaultKnobs } from "./knobs.js";
import { authoredLists } from "./authored-lists.js";
import { convocationNames } from "./convocation-names.js";
import { runHeadless } from "./convocation-run.js";
import { newConstructedEvent, type SeatAgents } from "./event.js";
import type { ConvocationPackData } from "./packs.js";
import { CONSTRUCTED_FORMATS, FIELD_FORMAT_IDS, GATE_FIELD_IDS, BURNFALLOW_FORMAT } from "./formats.js";
import { cardLegal } from "./constructed-builder.js";
import { sideboardProblem } from "./legality.js";

/** S80 (Chris, 2026-12-30): Burnfallow on the door, the sixth High Ground's gate. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cards = loadCardPool(join(ROOT, "data/cards")).cards;
const read = (f: string) => JSON.parse(readFileSync(join(ROOT, "data/convocation", f), "utf8"));
const packs: ConvocationPackData = { power: read("sets.json").power, sets: read("sets.json").sets, recipes: read("recipes.json").recipes };
const deps = { cards, packs, rating: read("card-rating.json"), knobs: defaultKnobs(), library: authoredLists(ROOT) };
const agents: SeatAgents = (seat, opp, seed, side) => new HeuristicAgent(seed * 2 + 1 + side, cards, difficultyProfile("master", seat.archetype, opp.deck, seat.deck));
const FACES = Array.from({ length: 40 }, (_, i) => ({ portrait: `face${i}`, colors: "WUBRG"[i % 5]! }));

describe("Burnfallow at the door (S80)", () => {
  const f = BURNFALLOW_FORMAT, legal = (id: string) => cardLegal(cards.get(id)!, f.rule);
  it("is a door format with a field, and no longer a gate's seed field", () => {
    expect(CONSTRUCTED_FORMATS.some((x) => x.id === f.id)).toBe(true);
    expect(FIELD_FORMAT_IDS as readonly string[]).toContain(f.id);
    expect(GATE_FIELD_IDS as readonly string[]).not.toContain(f.id);
  });
  it("basics and the High Grounds one each, no other land; the Power is out", () => {
    for (const id of ["mountain", "burnfallow", "ranksmere"]) expect(legal(id), id).toBe(true);
    for (const id of ["taiga", "stomping_ground", "evolving_wilds", "valakut_the_molten_pinnacle", "library_of_alexandria", "black_lotus"]) expect(legal(id), id).toBe(false);
  });
  it("a Constructed event — every seat one of its own lists, the sixty and the fifteen legal; played to a champion", async () => {
    const start = newConstructedEvent({ seed: 8001, format: f, names: convocationNames(15), faces: FACES, library: deps.library, seats: 16, rounds: 2, top8: false }, deps);
    expect(start.formatId).toBe(f.id);
    const e = await runHeadless(start, deps, agents);
    expect(e.phase).toBe("over");
    for (const s of e.field) {
      for (const x of [...s.deck, ...s.sideboard]) expect(legal(x.cardId), `${s.name}: ${x.cardId}`).toBe(true);
      expect(sideboardProblem(s.deck, s.sideboard, f.rule, cards), s.name).toBeFalsy();
      if (s.list) expect(s.list.startsWith("burnfallow:"), s.list).toBe(true);
    }
    expect(e.results.length).toBeGreaterThan(0);
  }, 240_000);
});
