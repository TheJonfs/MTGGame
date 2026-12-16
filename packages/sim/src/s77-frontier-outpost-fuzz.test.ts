import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { replayGame, runMatch, type Action, type ActionRequest, type Agent, type GameView, type MatchSpec } from "@shandalar/engine";
import { RandomAgent } from "@shandalar/agents";
import { FORMAT_FIELD } from "./open-decks.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const RULES = { startingLife: 20, handSize: 7, mulligan: "london" as const, maxTurns: 100 };
/** Lists with Plains — three with Karmic Mentor (an Aura returned to the battlefield), two that meet Vindicate. */
const SEATS: [string, string][] = [["peasant", "wbbasilisk"], ["peasant", "wskies"], ["mardu", "roll"], ["abzan", "roll"], ["esper", "bwtokens"]];
/** The list with four Frontier Outposts for four copies off its last nonland entries. */
function withOutpost(f: string, k: string, cards: Map<string, { types: string[] }>) {
  const l = FORMAT_FIELD[f]![k]!;
  const out = l.decklist.map((e) => ({ ...e }));
  let left = 4;
  for (let i = out.length - 1; i >= 0 && left > 0; i--) { if (cards.get(out[i]!.cardId)!.types.includes("Land")) continue; const n = Math.min(left, out[i]!.count); out[i]!.count -= n; left -= n; }
  return { name: l.name, decklist: [...out.filter((e) => e.count > 0), { cardId: "frontier_outpost", count: 4 }] };
}
/** Counts the modal activations (the Outpost's granted ability is the only modal activated ability in these lists) and the hosts chosen for a returned Aura. */
class Counter implements Agent {
  activated = 0; hosts = 0;
  constructor(private readonly inner: RandomAgent) {}
  async chooseAction(view: GameView, request: ActionRequest): Promise<Action> {
    const a = await this.inner.chooseAction(view, request);
    if (a.type === "activateAbility" && a.mode !== undefined) this.activated++;
    if (a.type === "chooseAttachHost") this.hosts++;
    return a;
  }
}

/**
 * Post-S77 fuzz (R-136, Chris's Frontier Outpost — an Aura that enchants a Plains and gives it a modal ability, with
 * Plainscycling): five lists with four Outposts each, the Outpost seat starting with two Plains, against the next list
 * along, both seats, random agents. Zero exceptions, every game terminates, the granted ability is activated, replays
 * byte-identical. FUZZ_FULL: 32 seeds (320 games).
 */
describe("Post-S77 fuzz — Frontier Outpost", () => {
  const games = process.env.FUZZ_FULL ? 32 : 1;
  const start = (seat: 0 | 1): MatchSpec["modifiers"] => Array.from({ length: 2 }, () => ({ type: "permanentOnBattlefield" as const, player: seat, cardId: "plains" }));

  it(`${games} games × 5 lists × 2 seats: zero exceptions, every game terminates, the granted ability is used`, async () => {
    const cards = loadCardPool(join(ROOT, "data/cards")).cards;
    let activated = 0, hosts = 0;
    for (let i = 0; i < SEATS.length; i++) {
      const me = withOutpost(...SEATS[i]!, cards), o = FORMAT_FIELD[SEATS[(i + 1) % SEATS.length]![0]]![SEATS[(i + 1) % SEATS.length]![1]]!;
      for (let seed = 1; seed <= games; seed++) for (const seat of [0, 1] as const) { await new Promise((r) => setImmediate(r)); // yield: vitest's worker RPC times out after 60 s of unbroken work
        const a = { name: me.name, decklist: me.decklist, agent: "random" as const }, b = { name: o.name, decklist: o.decklist, agent: "random" as const };
        const counter = new Counter(new RandomAgent(seed * 2 + 1 + seat));
        const agents: [Agent, Agent] = seat === 0 ? [counter, new RandomAgent(seed * 2 + 2)] : [new RandomAgent(seed * 2 + 2), counter];
        const result = await runMatch({ seed: seed * 53 + seat + 7700 + i * 100, players: seat === 0 ? [a, b] : [b, a], rules: RULES, modifiers: start(seat) }, cards, agents);
        expect(result.reason, `${me.name} vs ${o.name} seat ${seat} seed ${seed}`).toBeTruthy();
        activated += counter.activated; hosts += counter.hosts;
      }
    }
    if (process.env.FUZZ_FULL) console.log(`Frontier Outpost: ${activated} activations, ${hosts} hosts chosen for a returned Aura, in ${SEATS.length * games * 2} games`);
    expect(activated).toBeGreaterThan(0);
  }, 1_800_000);

  it("replay determinism — an Outpost game replays byte-identical", async () => {
    const cards = loadCardPool(join(ROOT, "data/cards")).cards;
    const me = withOutpost("peasant", "wbbasilisk", cards), o = FORMAT_FIELD.peasant!.wskies!;
    const seed = 99, modifiers = start(0);
    const live = await runMatch({ seed, players: [{ name: me.name, decklist: me.decklist, agent: "random" }, { name: o.name, decklist: o.decklist, agent: "random" }], rules: RULES, modifiers }, cards, [new RandomAgent(seed * 2 + 1), new RandomAgent(seed * 2 + 2)]);
    const replayed = await replayGame(cards, [me.decklist.flatMap((d) => Array(d.count).fill(d.cardId)), o.decklist.flatMap((d) => Array(d.count).fill(d.cardId))], live.log, { startingLife: 20, handSize: 7, maxTurns: 100, ante: 0 }, modifiers);
    expect(replayed).toBe(live.finalStateSerialized);
  }, 600_000);
});
