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
import { CONSTRUCTED_FORMATS, FIELD_FORMAT_IDS, GATE_FIELD_IDS, NOTHING_WEAK_FORMAT } from "./formats.js";
import { cardLegal } from "./constructed-builder.js";
import { sideboardProblem } from "./legality.js";

/** Post-S78 (Chris, 2026-12-28): Nothing Weak on the door, on trial for Ranksmere — a star is not a number. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cards = loadCardPool(join(ROOT, "data/cards")).cards;
const read = (f: string) => JSON.parse(readFileSync(join(ROOT, "data/convocation", f), "utf8"));
const packs: ConvocationPackData = { power: read("sets.json").power, sets: read("sets.json").sets, recipes: read("recipes.json").recipes };
const deps = { cards, packs, rating: read("card-rating.json"), knobs: defaultKnobs(), library: authoredLists(ROOT) };
const agents: SeatAgents = (seat, opp, seed, side) => new HeuristicAgent(seed * 2 + 1 + side, cards, difficultyProfile("master", seat.archetype, opp.deck, seat.deck));
const FACES = Array.from({ length: 40 }, (_, i) => ({ portrait: `face${i}`, colors: "WUBRG"[i % 5]! }));

describe("Nothing Weak at the door (post-S78)", () => {
  const f = NOTHING_WEAK_FORMAT, legal = (id: string) => cardLegal(cards.get(id)!, f.rule);
  it("is a door format with a field, and no longer a gate's seed field", () => {
    expect(CONSTRUCTED_FORMATS.some((x) => x.id === f.id)).toBe(true);
    expect(FIELD_FORMAT_IDS as readonly string[]).toContain(f.id);
    expect(GATE_FIELD_IDS as readonly string[]).not.toContain(f.id);
  });
  it("reads printed toughness: the star, the small and the Power out; the walls and the basic-land cycle in", () => {
    for (const id of ["dungrove_elder", "flametongue_kavu", "raging_goblin", "clique_caller", "black_lotus", "mox_jet"]) expect(legal(id), id).toBe(false);
    for (const id of ["wall_of_blossoms", "silt_spirit", "nyxathid", "king_of_the_plains", "master_of_the_islands", "lord_of_the_swamps", "primal_of_the_mountains", "alpha_of_the_forests", "dragon_fodder", "lightning_bolt"]) expect(legal(id), id).toBe(true);
  });
  it("a Constructed event — every seat one of its own lists, the sixty and the fifteen legal; played to a champion", async () => {
    const start = newConstructedEvent({ seed: 7801, format: f, names: convocationNames(15), faces: FACES, library: deps.library, seats: 16, rounds: 2, top8: false }, deps);
    expect(start.formatId).toBe(f.id);
    const e = await runHeadless(start, deps, agents);
    expect(e.phase).toBe("over");
    for (const s of e.field) {
      for (const x of [...s.deck, ...s.sideboard]) expect(legal(x.cardId), `${s.name}: ${x.cardId}`).toBe(true);
      expect(sideboardProblem(s.deck, s.sideboard, f.rule, cards), s.name).toBeFalsy();
      if (s.list) expect(s.list.startsWith("nothing-weak:"), s.list).toBe(true);
    }
    expect(e.results.length).toBeGreaterThan(0);
  }, 240_000);
});
