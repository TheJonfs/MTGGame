import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { replayGame, runMatch, type Action, type ActionRequest, type Agent, type GameView, type MatchSpec } from "@shandalar/engine";
import { RandomAgent } from "@shandalar/agents";
import { FORMAT_FIELD } from "./open-decks.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const RULES = { startingLife: 20, handSize: 7, mulligan: "london" as const, maxTurns: 100 };
/** The cycle, each in a list of its colour with basics of its type: card, format, list, the basic. */
const SEATS: [string, string, string, string][] = [
  ["king_of_the_plains", "peasant", "wskies", "plains"], ["master_of_the_islands", "esper", "tempo", "island"], ["lord_of_the_swamps", "peasant", "mbc", "swamp"],
  ["primal_of_the_mountains", "naya", "rabble", "mountain"], ["alpha_of_the_forests", "naya", "wurms", "forest"],
];
/** The list with four copies for four off its last nonland entries. */
function withCard(card: string, f: string, k: string, cards: Map<string, { types: string[] }>) {
  const l = FORMAT_FIELD[f]![k]!;
  const out = l.decklist.map((e) => ({ ...e }));
  let left = 4;
  for (let i = out.length - 1; i >= 0 && left > 0; i--) { if (cards.get(out[i]!.cardId)!.types.includes("Land")) continue; const n = Math.min(left, out[i]!.count); out[i]!.count -= n; left -= n; }
  return { name: l.name, decklist: [...out.filter((e) => e.count > 0), { cardId: card, count: 4 }] };
}
/** Counts the card's casts, its pumps and its triggers on the stack. */
class Counter implements Agent {
  casts = 0; pumps = 0; triggers = new Set<string>();
  constructor(private readonly inner: RandomAgent, private readonly card: string) {}
  async chooseAction(view: GameView, request: ActionRequest): Promise<Action> {
    for (const s of view.stack) if (s.cardId === this.card && s.kind === "trigger") this.triggers.add(s.id);
    const a = await this.inner.chooseAction(view, request);
    if (a.type === "castSpell" && view.hand.find((h) => h.objectId === a.objectId)?.cardId === this.card) this.casts++;
    if (a.type === "activateAbility" && view.battlefield.find((b) => b.id === a.objectId)?.cardId === this.card) this.pumps++;
    return a;
  }
}

/**
 * Post-S77 fuzz (Chris's basic-land cycle, 2026-12-26 — five {2}{C}{C} 3/3s, two abilities at two basics of the type and
 * +2/+2 at four; R-140, R-141): each in a list of its colour with four copies, starting with three basics so both
 * thresholds are crossed in play, against the next card's list, both seats, random agents. Zero exceptions, every game
 * terminates, every card is cast, replays byte-identical. FUZZ_FULL: 40 seeds (400 games).
 */
describe("Post-S77 fuzz — the basic-land cycle", () => {
  const games = process.env.FUZZ_FULL ? 40 : 1;
  const start = (seat: 0 | 1, basic: string): MatchSpec["modifiers"] => Array.from({ length: 3 }, () => ({ type: "permanentOnBattlefield" as const, player: seat, cardId: basic }));

  it(`${games} games × 5 cards × 2 seats: zero exceptions, every game terminates, the cards are cast`, async () => {
    const cards = loadCardPool(join(ROOT, "data/cards")).cards;
    let all = 0;
    for (let i = 0; i < SEATS.length; i++) {
      const [card, f, k, basic] = SEATS[i]!, next = SEATS[(i + 1) % SEATS.length]!;
      const me = withCard(card, f, k, cards), o = withCard(next[0], next[1], next[2], cards);
      let casts = 0, pumps = 0, triggers = 0;
      for (let seed = 1; seed <= games; seed++) for (const seat of [0, 1] as const) { await new Promise((r) => setImmediate(r)); // yield: vitest's worker RPC times out after 60 s of unbroken work
        const a = { name: me.name, decklist: me.decklist, agent: "random" as const }, b = { name: o.name, decklist: o.decklist, agent: "random" as const };
        const counter = new Counter(new RandomAgent(seed * 2 + 1 + seat), card);
        const agents: [Agent, Agent] = seat === 0 ? [counter, new RandomAgent(seed * 2 + 2)] : [new RandomAgent(seed * 2 + 2), counter];
        const result = await runMatch({ seed: seed * 79 + seat + 14200 + i * 100, players: seat === 0 ? [a, b] : [b, a], rules: RULES, modifiers: start(seat, basic) }, cards, agents);
        expect(result.reason, `${me.name} vs ${o.name} seat ${seat} seed ${seed}`).toBeTruthy();
        casts += counter.casts; pumps += counter.pumps; triggers += counter.triggers.size;
      }
      if (process.env.FUZZ_FULL) {
        console.log(`${card}: ${casts} casts, ${pumps} pumps, ${triggers} triggers in ${games * 2} games`);
        expect(casts, card).toBeGreaterThan(0);
        if (card === "primal_of_the_mountains") expect(pumps).toBeGreaterThan(0);
        if (card === "master_of_the_islands" || card === "alpha_of_the_forests") expect(triggers, card).toBeGreaterThan(0);
      }
      all += casts;
    }
    expect(all).toBeGreaterThan(0);
  }, 1_800_000);

  it("replay determinism — a Primal against an Alpha replays byte-identical", async () => {
    const cards = loadCardPool(join(ROOT, "data/cards")).cards;
    const me = withCard("primal_of_the_mountains", "naya", "rabble", cards), o = withCard("alpha_of_the_forests", "naya", "wurms", cards);
    const seed = 99, modifiers = [...start(0, "mountain"), ...start(1, "forest")];
    const live = await runMatch({ seed, players: [{ name: me.name, decklist: me.decklist, agent: "random" }, { name: o.name, decklist: o.decklist, agent: "random" }], rules: RULES, modifiers }, cards, [new RandomAgent(seed * 2 + 1), new RandomAgent(seed * 2 + 2)]);
    const replayed = await replayGame(cards, [me.decklist.flatMap((d) => Array(d.count).fill(d.cardId)), o.decklist.flatMap((d) => Array(d.count).fill(d.cardId))], live.log, { startingLife: 20, handSize: 7, maxTurns: 100, ante: 0 }, modifiers);
    expect(replayed).toBe(live.finalStateSerialized);
  }, 600_000);
});
