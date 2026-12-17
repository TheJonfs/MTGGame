import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { runMatch, type ActionRequest, type Agent, type GameView, type MatchSpec, type Modifier } from "@shandalar/engine";

const cards = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../..", "data/cards")).cards;
const perm = (player: 0 | 1, cardId: string): Modifier => ({ type: "permanentOnBattlefield", player, cardId });
const D = (ids: Record<string, number>) => Object.entries(ids).map(([cardId, count]) => ({ cardId, count }));
const pass = (r: ActionRequest) => r.actions.find((a) => a.type === "pass") ?? r.actions[0]!;
const passer: Agent = { chooseAction: async (_v, r) => pass(r) };
type Obj = { cardId: string; controller: number; counters: Record<string, number> };
type Final = { battlefield: string[]; objects: Record<string, Obj>; players: { life: number }[] };
const fin = (r: { finalStateSerialized: string }) => JSON.parse(r.finalStateSerialized) as Final;
const count = (f: Final, cardId: string, who: number) => f.battlefield.filter((id) => f.objects[id]!.cardId === cardId && f.objects[id]!.controller === who).length;
/** Casts a Lightning Bolt at the other player's face whenever `when` allows, on an empty stack; `seen` logs the Caller's charge counters each time it does. */
const bolter = (me: number, when: (v: GameView, cast: number) => boolean, seen: number[] = []): Agent => {
  let cast = 0;
  return { chooseAction: async (v, r) => {
    if (r.purpose === "priority" && v.stack.length === 0 && when(v, cast)) {
      const a = r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "lightning_bolt" && x.targets.some((t) => t.kind === "player" && t.player !== me));
      if (a) { seen.push((v.battlefield.find((b) => b.cardId === "clique_caller") as { counters?: Record<string, number> } | undefined)?.counters?.charge ?? 0); cast++; return a; }
    }
    return pass(r);
  } };
};
const mountains = (p: 0 | 1, n: number) => Array.from({ length: n }, () => perm(p, "mountain"));
const spec = (mods: Modifier[], maxTurns: number, other: Record<string, number> = { forest: 60 }): MatchSpec =>
  ({ seed: 77, players: [{ name: "a", decklist: D({ lightning_bolt: 60 }), agent: "x" }, { name: "b", decklist: D(other), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns, startingPlayer: 0 } as MatchSpec["rules"], modifiers: mods });

/**
 * Post-S77 — R-138, Chris's Clique Caller ({1}{U}{U} Creature — Elemental Wizard 2/2; built at {2}{U}{U}):
 * "Whenever you cast an instant or sorcery spell, put a charge counter on this creature. Then create a 1/1 blue Faerie
 * creature token with flying for each charge counter on it. At the beginning of each end step, remove all charge
 * counters from this creature." CR of 2026-11-06: 603.2 and 601.2i (a cast trigger goes on the stack above the spell and
 * resolves first), 122.1 (counters), 513 (the end step: each turn has one, so "each end step" is every player's), 608.2h (the count is read once, as the effect is applied).
 */
describe("Clique Caller (R-138)", () => {
  it("three spells in a turn make one, two and three Faeries — six — and the counters are gone after the end step", async () => {
    const seen: number[] = [];
    const f = fin(await runMatch(spec([...mountains(0, 3), perm(0, "clique_caller")], 1), cards, [bolter(0, (v) => v.step === "MAIN1", seen), passer]));
    expect(seen).toEqual([0, 1, 2]); // the count before each cast: it builds through the turn
    expect(count(f, "faerie_1_1_u", 0)).toBe(6);
    expect(f.players[1]!.life).toBe(11);
    expect(Object.values(f.objects).find((o) => o.cardId === "clique_caller")!.counters.charge ?? 0).toBe(0);
  });
  it("each end step empties it: two spells on our turn (three Faeries), then one on theirs makes one, not three", async () => {
    const f = fin(await runMatch(spec([...mountains(0, 3), perm(0, "clique_caller")], 2), cards, [bolter(0, (v, cast) => (v.turn === 1 && v.step === "MAIN1" && cast < 2) || (v.turn === 2 && v.step === "MAIN1")), passer]));
    expect(count(f, "faerie_1_1_u", 0)).toBe(4);
  });
  it("an opponent's spell is not ours: no counter, no Faerie", async () => {
    const f = fin(await runMatch(spec([perm(0, "clique_caller"), ...mountains(1, 2)], 2, { lightning_bolt: 60 }), cards, [passer, bolter(1, (v) => v.turn === 2 && v.step === "MAIN1")]));
    expect(f.players[0]!.life).toBeLessThan(20);
    expect(count(f, "faerie_1_1_u", 0)).toBe(0);
  });
});
