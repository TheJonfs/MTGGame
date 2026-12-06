import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import type { CardDef } from "@shandalar/cards";
import { runMatch, type Action, type ActionRequest, type Agent, type GameView, type MatchSpec, type Modifier } from "@shandalar/engine";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cards: Map<string, CardDef> = new Map([...loadCardPool(join(ROOT, "data/cards")).cards]);
const perm = (player: 0 | 1, cardId: string): Modifier => ({ type: "permanentOnBattlefield", player, cardId });
const pass = (r: ActionRequest) => r.actions.find((a) => a.type === "pass") ?? r.actions[0]!;
type Final = { objects: Record<string, { cardId: string; controller: number; summoningSick: boolean }>; battlefield: string[] };
const at = (v: GameView, id?: string) => v.battlefield.find((o) => o.id === id);
/** Casts `card` once, in its own main phase of `turn`, at targets named by card id and controller. */
const caster = (seat: 0 | 1, turn: number, card: string, targets: [string, 0 | 1][]): Agent => {
  let done = false;
  return { chooseAction: async (v: GameView, r: ActionRequest): Promise<Action> => {
    if (!done && r.purpose === "priority" && v.turn === turn && v.activePlayer === seat) {
      const a = r.actions.find((x) => {
        if (x.type !== "castSpell" || v.hand.find((h) => h.objectId === x.objectId)?.cardId !== card) return false;
        const ts = x.targets as { id: string }[];
        return targets.every(([c, p], i) => { const o = at(v, ts[i]?.id); return !!o && o.cardId === c && o.controller === p; });
      });
      if (a) { done = true; return a; }
    }
    return pass(r);
  } };
};
const run = async (decks: [string, string], mods: Modifier[], agents: [Agent, Agent], turns: number) => JSON.parse((await runMatch({ seed: 31,
  players: [{ name: "a", decklist: [{ cardId: decks[0], count: 60 }], agent: "x" }, { name: "b", decklist: [{ cardId: decks[1], count: 60 }], agent: "x" }],
  rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: turns, startingPlayer: 0 }, modifiers: mods } as MatchSpec, cards, agents)).finalStateSerialized) as Final;
const of = (f: Final, id: string) => f.battlefield.map((o) => f.objects[o]!).filter((o) => o.cardId === id);
const lands = (p: 0 | 1, id: string) => [perm(p, id), perm(p, id), perm(p, id), perm(p, id)];

/** Post-S74 — the control layer in one timestamp order (R-087 made exact; CR 613.7). Chris's report (2026-12-05): the
 * opponent's Control Magic on a Vampire Nighthawk he had taken with Correspondence left it on his side. */
describe("Post-S74 — a control Aura and a resolved exchange apply in timestamp order (R-087, R-126)", () => {
  it("Control Magic cast after an exchange takes the creature (and it is summoning sick for its new controller)", async () => {
    const f = await run(["correspondence", "control_magic"], [...lands(0, "volcanic_island"), ...lands(1, "island"), perm(0, "grizzly_bears"), perm(1, "vampire_nighthawk")],
      [caster(0, 1, "correspondence", [["grizzly_bears", 0], ["vampire_nighthawk", 1]]), caster(1, 2, "control_magic", [["vampire_nighthawk", 0]])], 2);
    expect(of(f, "control_magic")).toHaveLength(1); // it resolved and stayed attached
    expect(of(f, "vampire_nighthawk")[0]).toMatchObject({ controller: 1, summoningSick: true });
    expect(of(f, "grizzly_bears")[0]!.controller).toBe(1); // the other half of the exchange stands
  });

  it("an exchange cast after a Control Magic takes the creature from under the Aura", async () => {
    const f = await run(["control_magic", "correspondence"], [...lands(0, "island"), ...lands(1, "volcanic_island"), perm(1, "vampire_nighthawk"), perm(1, "grizzly_bears")],
      [caster(0, 1, "control_magic", [["vampire_nighthawk", 1]]), caster(1, 2, "correspondence", [["vampire_nighthawk", 0], ["grizzly_bears", 1]])], 2);
    expect(of(f, "vampire_nighthawk")[0]!.controller).toBe(1);
    expect(of(f, "grizzly_bears")[0]!.controller).toBe(0);
    expect(of(f, "control_magic")).toHaveLength(1); // the Aura stays on; it no longer decides
  });
});
