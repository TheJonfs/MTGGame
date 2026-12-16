import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { runMatch, type ActionRequest, type Agent, type MatchSpec, type Modifier } from "@shandalar/engine";

const cards = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../..", "data/cards")).cards;
const perm = (player: 0 | 1, cardId: string): Modifier => ({ type: "permanentOnBattlefield", player, cardId });
const D = (ids: Record<string, number>) => Object.entries(ids).map(([cardId, count]) => ({ cardId, count }));
const pass = (r: ActionRequest) => r.actions.find((a) => a.type === "pass") ?? r.actions[0]!;
const passer: Agent = { chooseAction: async (_v, r) => pass(r) };
type Obj = { cardId: string; controller: number; zone: string };
type Final = { battlefield: string[]; objects: Record<string, Obj>; players: { graveyard: string[]; hand: string[] }[] };
const fin = (r: { finalStateSerialized: string }) => JSON.parse(r.finalStateSerialized) as Final;
const field = (f: Final, who: number) => f.battlefield.map((id) => f.objects[id]!).filter((o) => o.controller === who).map((o) => o.cardId).sort();
const hand = (f: Final, who: number) => f.players[who]!.hand.map((id) => f.objects[id]!.cardId).filter((c) => c !== "wash_out" && c !== "forest").sort();
/** Casts Wash Out in its first main phase and names `color` (logging the colours offered). */
const caster = (color: string, offered: string[]): Agent => {
  let cast = false;
  return { chooseAction: async (v, r) => {
    if (!cast && r.purpose === "priority" && v.step === "MAIN1" && v.stack.length === 0) { const a = r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "wash_out"); if (a) { cast = true; return a; } }
    if (r.purpose === "chooseColor") { for (const x of r.actions) if (x.type === "chooseColor") offered.push(x.color); return r.actions.find((x) => x.type === "chooseColor" && x.color === color)!; }
    return pass(r);
  } };
};
const islands = [perm(0, "island"), perm(0, "island"), perm(0, "island"), perm(0, "island")];
const spec = (mods: Modifier[]): MatchSpec =>
  ({ seed: 77, players: [{ name: "a", decklist: D({ wash_out: 60 }), agent: "x" }, { name: "b", decklist: D({ forest: 60 }), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 1, startingPlayer: 0 } as MatchSpec["rules"], modifiers: [...islands, ...mods] });

/**
 * Post-S77 — R-137, Wash Out ({3}{U} sorcery, Scryfall-verified 2026-12-16: "Return all permanents of the color of your
 * choice to their owners' hands."). CR of 2026-11-06: 608.2d (a choice an effect offers is made while it is applied —
 * the colour is named on resolution, not on casting), 105.2 (a gold permanent is each of its colours; a land or an
 * artifact with no coloured cost has none), 111.7 (a token that leaves the battlefield ceases to exist).
 */
describe("Wash Out (R-137)", () => {
  it("names a colour as it resolves — all five offered — and returns every permanent of it, both sides, a gold one included", async () => {
    const offered: string[] = [];
    const f = fin(await runMatch(spec([perm(0, "grizzly_bears"), perm(0, "wind_drake"), perm(1, "grizzly_bears"), perm(1, "mystic_snake"), perm(1, "vampire_nighthawk"), perm(1, "forest")]), cards, [caster("G", offered), passer]));
    expect(offered).toEqual(["W", "U", "B", "R", "G"]);
    expect(field(f, 0)).toEqual(["island", "island", "island", "island", "wind_drake"]);
    expect(field(f, 1)).toEqual(["forest", "vampire_nighthawk"]); // a Forest has no colour
    expect(hand(f, 0)).toEqual(["grizzly_bears"]);
    expect(hand(f, 1)).toEqual(["grizzly_bears", "mystic_snake"]);
  });
  it("blue takes the caster's own Drake and their Mystic Snake, and leaves the Islands", async () => {
    const f = fin(await runMatch(spec([perm(0, "wind_drake"), perm(1, "mystic_snake"), perm(1, "grizzly_bears")]), cards, [caster("U", []), passer]));
    expect(field(f, 0)).toEqual(["island", "island", "island", "island"]);
    expect(field(f, 1)).toEqual(["grizzly_bears"]);
    expect(hand(f, 0)).toEqual(["wind_drake"]);
    expect(hand(f, 1)).toEqual(["mystic_snake"]);
  });
  it("a token of the colour is gone for good (111.7); a colourless artifact stays", async () => {
    const f = fin(await runMatch(spec([perm(0, "soldier_1_1"), perm(1, "soldier_1_1"), perm(1, "soldier_1_1"), perm(1, "soul_warden"), perm(1, "bonesplitter")]), cards, [caster("W", []), passer]));
    expect(field(f, 0)).toEqual(["island", "island", "island", "island"]);
    expect(field(f, 1)).toEqual(["bonesplitter"]);
    expect(hand(f, 1)).toEqual(["soul_warden"]);
    expect(Object.values(f.objects).filter((o) => o.cardId === "soldier_1_1" && o.zone !== "battlefield" && o.zone !== undefined && ["hand", "graveyard", "library"].includes(o.zone))).toEqual([]);
  });
  it("a colour nothing has returns nothing", async () => {
    const f = fin(await runMatch(spec([perm(0, "wind_drake"), perm(1, "grizzly_bears")]), cards, [caster("B", []), passer]));
    expect(field(f, 0)).toEqual(["island", "island", "island", "island", "wind_drake"]);
    expect(field(f, 1)).toEqual(["grizzly_bears"]);
  });
});
