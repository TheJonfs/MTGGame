import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { replayGame, runMatch, type MatchSpec } from "@shandalar/engine";
import { RandomAgent } from "@shandalar/agents";
import { FORMAT_FIELD } from "./open-decks.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const RULES = { startingLife: 20, handSize: 7, mulligan: "london" as const, maxTurns: 100 };
/** Chris's UR Storm sixty (2026-12-16), the Caller's first home — four Divinations where he first wrote four Tidewalls (tier 3: not Peasant-legal). */
export const UR_STORM = Object.entries({ brainstorm: 4, ponder: 4, thought_scour: 4, lightning_bolt: 4, young_pyromancer: 4, counterspell: 4, divination: 4, storm_shaman: 4, clique_caller: 4, wash_out: 2, traumatizer: 2, gravitational_shift: 2, steam_vents: 4, island: 10, mountain: 4 }).map(([cardId, count]) => ({ cardId, count }));
const OPPONENTS: [string, string][] = [["peasant", "rabble"], ["peasant", "wskies"], ["peasant", "tokens"], ["peasant", "mbc"], ["peasant", "urcontrol"]];

/**
 * Post-S77 fuzz (R-138, Chris's Clique Caller — a charge counter and a Faerie for
 * each counter whenever its controller casts an instant or sorcery; the counters come off at each end step): his UR
 * Storm sixty, starting with the Caller and four lands on the battlefield, against five Peasant lists, both seats,
 * random agents. Zero exceptions, every game terminates, Faeries are made, replays byte-identical. FUZZ_FULL: 32 seeds
 * (320 games).
 */
describe("Post-S77 fuzz — Clique Caller", () => {
  const games = process.env.FUZZ_FULL ? 32 : 1;
  const start = (seat: 0 | 1): MatchSpec["modifiers"] => ["island", "island", "island", "mountain", "clique_caller"].map((cardId) => ({ type: "permanentOnBattlefield" as const, player: seat, cardId }));

  it(`${games} games × 5 opponents × 2 seats: zero exceptions, every game terminates, Faeries are made`, async () => {
    const cards = loadCardPool(join(ROOT, "data/cards")).cards;
    let faeries = 0;
    for (let i = 0; i < OPPONENTS.length; i++) {
      const o = FORMAT_FIELD[OPPONENTS[i]![0]]![OPPONENTS[i]![1]]!;
      for (let seed = 1; seed <= games; seed++) for (const seat of [0, 1] as const) { await new Promise((r) => setImmediate(r)); // yield: vitest's worker RPC times out after 60 s of unbroken work
        const a = { name: "UR Storm", decklist: UR_STORM, agent: "random" as const }, b = { name: o.name, decklist: o.decklist, agent: "random" as const };
        const result = await runMatch({ seed: seed * 61 + seat + 9900 + i * 100, players: seat === 0 ? [a, b] : [b, a], rules: RULES, modifiers: start(seat) }, cards, [new RandomAgent(seed * 2 + 1 + seat), new RandomAgent(seed * 2 + 2 - seat)]);
        expect(result.reason, `UR Storm vs ${o.name} seat ${seat} seed ${seed}`).toBeTruthy();
        faeries += (result.finalStateSerialized.match(/"cardId":"faerie_1_1_u"/g) ?? []).length;
      }
    }
    if (process.env.FUZZ_FULL) console.log(`Clique Caller: ${faeries} Faerie objects in the final states of ${OPPONENTS.length * games * 2} games`);
    expect(faeries).toBeGreaterThan(0);
  }, 1_800_000);

  it("replay determinism — a Caller game replays byte-identical", async () => {
    const cards = loadCardPool(join(ROOT, "data/cards")).cards;
    const o = FORMAT_FIELD.peasant!.rabble!;
    const seed = 99, modifiers = start(0);
    const live = await runMatch({ seed, players: [{ name: "UR Storm", decklist: UR_STORM, agent: "random" }, { name: o.name, decklist: o.decklist, agent: "random" }], rules: RULES, modifiers }, cards, [new RandomAgent(seed * 2 + 1), new RandomAgent(seed * 2 + 2)]);
    const replayed = await replayGame(cards, [UR_STORM.flatMap((d) => Array(d.count).fill(d.cardId)), o.decklist.flatMap((d) => Array(d.count).fill(d.cardId))], live.log, { startingLife: 20, handSize: 7, maxTurns: 100, ante: 0 }, modifiers);
    expect(replayed).toBe(live.finalStateSerialized);
  }, 600_000);
});
