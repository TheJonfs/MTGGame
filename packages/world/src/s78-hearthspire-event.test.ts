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
import { CONSTRUCTED_FORMATS, FIELD_FORMAT_IDS, GATE_FIELD_IDS, HEARTHSPIRE_FORMAT } from "./formats.js";
import { cardLegal } from "./constructed-builder.js";
import { checkDeck, sideboardProblem } from "./legality.js";

/** Post-S78 (Chris, 2026-12-28): Hearthspire on the door, the fifth High Ground's gate. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cards = loadCardPool(join(ROOT, "data/cards")).cards;
const read = (f: string) => JSON.parse(readFileSync(join(ROOT, "data/convocation", f), "utf8"));
const packs: ConvocationPackData = { power: read("sets.json").power, sets: read("sets.json").sets, recipes: read("recipes.json").recipes };
const deps = { cards, packs, rating: read("card-rating.json"), knobs: defaultKnobs(), library: authoredLists(ROOT) };
const agents: SeatAgents = (seat, opp, seed, side) => new HeuristicAgent(seed * 2 + 1 + side, cards, difficultyProfile("master", seat.archetype, opp.deck, seat.deck));
const FACES = Array.from({ length: 40 }, (_, i) => ({ portrait: `face${i}`, colors: "WUBRG"[i % 5]! }));

describe("Hearthspire at the door (post-S78)", () => {
  const f = HEARTHSPIRE_FORMAT, legal = (id: string) => cardLegal(cards.get(id)!, f.rule);
  it("is a door format with a field, and no longer a gate's seed field", () => {
    expect(CONSTRUCTED_FORMATS.some((x) => x.id === f.id)).toBe(true);
    expect(FIELD_FORMAT_IDS as readonly string[]).toContain(f.id);
    expect(GATE_FIELD_IDS as readonly string[]).not.toContain(f.id);
  });
  it("caps copies by tier, lands included and basics free; the Power is out", () => {
    const problems = (d: { cardId: string; count: number }[]) => checkDeck([...d, { cardId: "mountain", count: 60 - d.reduce((a, e) => a + e.count, 0) }], null, f.rule, cards).problems;
    for (const [id, cap] of [["raging_goblin", 4], ["lightning_bolt", 3], ["sacred_foundry", 3], ["siege_gang_commander", 2], ["lumen_the_hearth_fire", 1], ["terrain_collapse", 1], ["plateau", 1], ["hearthspire", 1]] as const) {
      expect(problems([{ cardId: id, count: cap }]), id).toEqual([]);
      expect(problems([{ cardId: id, count: cap + 1 }]).length, id).toBeGreaterThan(0);
    }
    expect(legal("black_lotus")).toBe(false);
  });
  it("a Constructed event — every seat one of its own lists, the sixty and the fifteen legal; played to a champion", async () => {
    const start = newConstructedEvent({ seed: 7802, format: f, names: convocationNames(15), faces: FACES, library: deps.library, seats: 16, rounds: 2, top8: false }, deps);
    expect(start.formatId).toBe(f.id);
    const e = await runHeadless(start, deps, agents);
    expect(e.phase).toBe("over");
    for (const s of e.field) {
      for (const x of [...s.deck, ...s.sideboard]) expect(legal(x.cardId), `${s.name}: ${x.cardId}`).toBe(true);
      expect(sideboardProblem(s.deck, s.sideboard, f.rule, cards), s.name).toBeFalsy();
      if (s.list) expect(s.list.startsWith("hearthspire:"), s.list).toBe(true);
    }
    expect(e.results.length).toBeGreaterThan(0);
  }, 240_000);
});
