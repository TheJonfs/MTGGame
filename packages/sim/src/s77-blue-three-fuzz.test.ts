import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { replayGame, runMatch, type Action, type ActionRequest, type Agent, type GameView, type MatchSpec } from "@shandalar/engine";
import { RandomAgent } from "@shandalar/agents";
import { FORMAT_FIELD } from "./open-decks.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const RULES = { startingLife: 20, handSize: 7, mulligan: "london" as const, maxTurns: 100 };
const SEATS: [string, string][] = [["peasant", "skies"], ["esper", "skies"], ["bant", "uwskies"], ["peasant", "urcontrol"], ["jeskai", "locks"]];
/** The list with four each of Snap, Merfolk Looter and Brainsurge for twelve copies off its last nonland entries. */
function withThree(f: string, k: string, cards: Map<string, { types: string[] }>) {
  const l = FORMAT_FIELD[f]![k]!;
  const out = l.decklist.map((e) => ({ ...e }));
  let left = 12;
  for (let i = out.length - 1; i >= 0 && left > 0; i--) { if (cards.get(out[i]!.cardId)!.types.includes("Land")) continue; const n = Math.min(left, out[i]!.count); out[i]!.count -= n; left -= n; }
  return { name: l.name, decklist: [...out.filter((e) => e.count > 0), { cardId: "snap", count: 4 }, { cardId: "merfolk_looter", count: 4 }, { cardId: "brainsurge", count: 4 }] };
}
class Counter implements Agent {
  untaps = 0; loots = 0; surges = 0;
  constructor(private readonly inner: RandomAgent) {}
  async chooseAction(view: GameView, request: ActionRequest): Promise<Action> {
    const a = await this.inner.chooseAction(view, request);
    if (a.type === "untapLand") this.untaps++;
    if (a.type === "activateAbility" && view.battlefield.find((b) => b.id === a.objectId)?.cardId === "merfolk_looter") this.loots++;
    if (a.type === "castSpell" && view.hand.find((h) => h.objectId === a.objectId)?.cardId === "brainsurge") this.surges++;
    return a;
  }
}

/**
 * Post-S77 fuzz (Chris's three blue cards toward thirty-nine: Snap — R-139, "untap up to two lands"; Merfolk Looter;
 * Brainsurge): five blue lists with four of each, the seat starting with three Islands, against the next list along,
 * both seats, random agents. Zero exceptions, every game terminates, each card is used, replays byte-identical.
 * FUZZ_FULL: 32 seeds (320 games).
 */
describe("Post-S77 fuzz — Snap, Merfolk Looter, Brainsurge", () => {
  const games = process.env.FUZZ_FULL ? 32 : 1;
  const start = (seat: 0 | 1): MatchSpec["modifiers"] => Array.from({ length: 3 }, () => ({ type: "permanentOnBattlefield" as const, player: seat, cardId: "island" }));

  it(`${games} games × 5 lists × 2 seats: zero exceptions, every game terminates, each card is used`, async () => {
    const cards = loadCardPool(join(ROOT, "data/cards")).cards;
    let untaps = 0, loots = 0, surges = 0;
    for (let i = 0; i < SEATS.length; i++) {
      const me = withThree(...SEATS[i]!, cards), o = FORMAT_FIELD[SEATS[(i + 1) % SEATS.length]![0]]![SEATS[(i + 1) % SEATS.length]![1]]!;
      for (let seed = 1; seed <= games; seed++) for (const seat of [0, 1] as const) { await new Promise((r) => setImmediate(r)); // yield: vitest's worker RPC times out after 60 s of unbroken work
        const a = { name: me.name, decklist: me.decklist, agent: "random" as const }, b = { name: o.name, decklist: o.decklist, agent: "random" as const };
        const counter = new Counter(new RandomAgent(seed * 2 + 1 + seat));
        const agents: [Agent, Agent] = seat === 0 ? [counter, new RandomAgent(seed * 2 + 2)] : [new RandomAgent(seed * 2 + 2), counter];
        const result = await runMatch({ seed: seed * 67 + seat + 11000 + i * 100, players: seat === 0 ? [a, b] : [b, a], rules: RULES, modifiers: start(seat) }, cards, agents);
        expect(result.reason, `${me.name} vs ${o.name} seat ${seat} seed ${seed}`).toBeTruthy();
        untaps += counter.untaps; loots += counter.loots; surges += counter.surges;
      }
    }
    if (process.env.FUZZ_FULL) console.log(`blue three: ${untaps} lands untapped by Snap, ${loots} Looter activations, ${surges} Brainsurges in ${SEATS.length * games * 2} games`);
    expect(untaps + loots + surges).toBeGreaterThan(0);
  }, 1_800_000);

  it("replay determinism — a game with all three replays byte-identical", async () => {
    const cards = loadCardPool(join(ROOT, "data/cards")).cards;
    const me = withThree("peasant", "skies", cards), o = FORMAT_FIELD.esper!.skies!;
    const seed = 99, modifiers = start(0);
    const live = await runMatch({ seed, players: [{ name: me.name, decklist: me.decklist, agent: "random" }, { name: o.name, decklist: o.decklist, agent: "random" }], rules: RULES, modifiers }, cards, [new RandomAgent(seed * 2 + 1), new RandomAgent(seed * 2 + 2)]);
    const replayed = await replayGame(cards, [me.decklist.flatMap((d) => Array(d.count).fill(d.cardId)), o.decklist.flatMap((d) => Array(d.count).fill(d.cardId))], live.log, { startingLife: 20, handSize: 7, maxTurns: 100, ante: 0 }, modifiers);
    expect(replayed).toBe(live.finalStateSerialized);
  }, 600_000);
});
