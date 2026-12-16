import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { runMatch, type Action, type ActionRequest, type Agent, type GameView, type MatchSpec, type Modifier } from "@shandalar/engine";

const cards = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../..", "data/cards")).cards;
const perm = (player: 0 | 1, cardId: string): Modifier => ({ type: "permanentOnBattlefield", player, cardId });
const D = (ids: Record<string, number>) => Object.entries(ids).map(([cardId, count]) => ({ cardId, count }));
const pass = (r: ActionRequest) => r.actions.find((a) => a.type === "pass") ?? r.actions[0]!;
const passer: Agent = { chooseAction: async (_v, r) => pass(r) };
type Obj = { cardId: string; controller: number; zone: string; attachedTo: string | null; tapped: boolean; counters: Record<string, number> };
type Final = { battlefield: string[]; objects: Record<string, Obj>; players: { graveyard: string[]; hand: string[] }[] };
const fin = (r: { finalStateSerialized: string }) => JSON.parse(r.finalStateSerialized) as Final;
const onField = (f: Final, cardId: string) => f.battlefield.map((id) => ({ id, ...f.objects[id]! })).filter((o) => o.cardId === cardId);
const cardOf = (v: GameView, id: string) => v.battlefield.find((b) => b.id === id)?.cardId;
type Step = (v: GameView, r: ActionRequest) => Action | undefined;
/** Plays its steps in order, each when it finds its action (at priority with an empty stack, or at its own request); otherwise passes. */
const script = (...steps: Step[]): Agent => {
  let i = 0;
  return { chooseAction: async (v, r) => { if (i < steps.length) { const a = steps[i]!(v, r); if (a) { i++; return a; } } return pass(r); } };
};
const main = (v: GameView, r: ActionRequest) => r.purpose === "priority" && v.step === "MAIN1" && v.stack.length === 0;
/** Cast the Outpost on the first offered land of `host` controlled by `who` (logging every land offered). */
const castOn = (host: string, who: number, offered: string[]): Step => (v, r) => {
  if (!main(v, r)) return undefined;
  const casts = r.actions.filter((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "frontier_outpost");
  for (const c of casts) if (c.type === "castSpell") for (const t of c.targets) if (t.kind === "object") { const b = v.battlefield.find((o) => o.id === t.id)!; offered.push(`${b.controller}:${b.cardId}`); }
  return casts.find((c) => c.type === "castSpell" && c.targets.some((t) => t.kind === "object" && cardOf(v, t.id) === host && v.battlefield.find((o) => o.id === t.id)!.controller === who));
};
/** Activate the enchanted land's granted ability in the given mode (on the first creature of `target`, for the counter). */
const activate = (mode: number, target?: string): Step => (v, r) => {
  if (!main(v, r)) return undefined;
  return r.actions.find((x) => x.type === "activateAbility" && x.mode === mode && (!target || x.targets.some((t) => t.kind === "object" && cardOf(v, t.id) === target)));
};
const spec = (deck: Record<string, number>, mods: Modifier[], maxTurns = 1, other: Record<string, number> = { forest: 60 }): MatchSpec =>
  ({ seed: 77, players: [{ name: "a", decklist: D(deck), agent: "x" }, { name: "b", decklist: D(other), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns, startingPlayer: 0 } as MatchSpec["rules"], modifiers: mods });

/**
 * Post-S77 — R-136, Chris's Frontier Outpost ({W} Aura as printed, built at {W}{W} — Enchant Plains; the enchanted land has "{W}, {T}: choose
 * one — create a 1/1 white Soldier; or put a +1/+1 counter on target creature"; Plainscycling {2}). CR of 2026-11-06:
 * 702.5a (enchant restricts what the Aura spell can target and what it can enchant), 205.3i (Plains is a land type — a
 * dual land with it counts), 303.4c / 704.5m (an Aura on an illegal object, or on none, goes to the graveyard), 303.4f
 * (an Aura entering without being cast: its controller chooses a legal object), 702.29e (typecycling).
 */
describe("Frontier Outpost (R-136)", () => {
  it("enchants a land with the Plains type — a Plains or a Godless Shrine, either player's; never a Swamp or a creature", async () => {
    const offered: string[] = [];
    const f = fin(await runMatch(spec({ frontier_outpost: 60 }, [perm(0, "plains"), perm(0, "plains"), perm(0, "godless_shrine"), perm(0, "swamp"), perm(0, "grizzly_bears"), perm(1, "plains"), perm(1, "forest")]), cards, [script(castOn("godless_shrine", 0, offered)), passer]));
    expect([...new Set(offered)].sort()).toEqual(["0:godless_shrine", "0:plains", "1:plains"]);
    expect(onField(f, "frontier_outpost")[0]!.attachedTo).toBe(onField(f, "godless_shrine")[0]!.id);
  });
  it("the enchanted land makes a Soldier for {W} and its own tap, and the Outpost stays on it (704.5m reads the enchant ability)", async () => {
    const f = fin(await runMatch(spec({ frontier_outpost: 60 }, [perm(0, "plains"), perm(0, "plains"), perm(0, "plains")], 3), cards, [script(castOn("plains", 0, []), activate(0)), passer])); // activated on turn three: every land untapped again
    const outpost = onField(f, "frontier_outpost")[0]!;
    expect(outpost.zone).toBe("battlefield");
    expect(f.objects[outpost.attachedTo!]!.tapped).toBe(true);
    expect(onField(f, "soldier_1_1").map((o) => o.controller)).toEqual([0]);
    expect(onField(f, "plains").filter((o) => o.tapped).length).toBe(2); // the enchanted one for the cost, and one more for {W}
  });
  it("or puts a +1/+1 counter on target creature", async () => {
    const f = fin(await runMatch(spec({ frontier_outpost: 60 }, [perm(0, "plains"), perm(0, "plains"), perm(0, "plains"), perm(0, "plains"), perm(0, "grizzly_bears")], 3), cards, [script(castOn("plains", 0, []), activate(1, "grizzly_bears")), passer]));
    expect(onField(f, "grizzly_bears")[0]!.counters["+1/+1"]).toBe(1);
    expect(onField(f, "soldier_1_1")).toEqual([]);
  });
  it("with one untapped Plains left the ability is not offered: the land's own tap is a cost, not its payment", async () => {
    let seen = false;
    const watch: Step = (v, r) => { if (main(v, r) && v.battlefield.some((b) => b.cardId === "frontier_outpost") && r.actions.some((x) => x.type === "activateAbility" && x.mode !== undefined)) seen = true; return undefined; };
    await runMatch(spec({ frontier_outpost: 60 }, [perm(0, "plains"), perm(0, "plains")]), cards, [script(castOn("plains", 0, []), watch), passer]);
    expect(seen).toBe(false);
  });
  it("on their Plains the ability is theirs: the land's controller has it", async () => {
    let theirs = false;
    const them: Agent = { chooseAction: async (v, r) => { const a = r.actions.find((x) => x.type === "activateAbility" && x.mode === 0); if (a) { theirs = true; return a; } return pass(r); } };
    const f = fin(await runMatch(spec({ frontier_outpost: 60 }, [perm(0, "plains"), perm(0, "plains"), perm(1, "plains"), perm(1, "plains")], 2, { plains: 60 }), cards, [script(castOn("plains", 1, [])), them]));
    expect(theirs).toBe(true);
    expect(onField(f, "soldier_1_1").map((o) => o.controller)).toContain(1);
  });
  it("Plainscycling {2}: a Plains to hand, the Outpost to the graveyard", async () => {
    const cycle: Step = (v, r) => (main(v, r) ? r.actions.find((x) => x.type === "activateAbility" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "frontier_outpost") : undefined);
    const pick: Step = (_v, r) => (r.purpose === "searchLibrary" ? r.actions.find((x) => x.type === "searchPick") : undefined);
    const f = fin(await runMatch(spec({ frontier_outpost: 30, plains: 30 }, [perm(0, "swamp"), perm(0, "swamp")]), cards, [script(cycle, pick), passer]));
    expect(f.players[0]!.graveyard.map((id) => f.objects[id]!.cardId)).toEqual(["frontier_outpost"]);
    expect(onField(f, "swamp").every((o) => o.tapped)).toBe(true);
  });
  it("Karmic Mentor returns it from the graveyard onto a Plains its controller chooses (303.4f) — only Plains are offered", async () => {
    const offered: string[][] = [];
    const mentor: Step = (v, r) => (main(v, r) ? r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "karmic_mentor") : undefined);
    const host: Step = (v, r) => { if (r.purpose !== "chooseAttachHost") return undefined; offered.push(r.actions.map((x) => cardOf(v, (x as { objectId: string }).objectId)!)); return r.actions[0]; };
    // an Aura on the battlefield at the start has no host and goes to the graveyard at once (704.5m)
    const f = fin(await runMatch(spec({ karmic_mentor: 60 }, [perm(0, "plains"), perm(0, "plains"), perm(0, "plains"), perm(0, "swamp"), perm(0, "grizzly_bears"), perm(0, "frontier_outpost")]), cards, [script(mentor, host), passer] /* the trigger's one legal target is taken without asking */));
    expect(offered).toEqual([["plains", "plains", "plains"]]);
    expect(f.objects[onField(f, "frontier_outpost")[0]!.attachedTo!]!.cardId).toBe("plains");
  });
  it("when the enchanted land is destroyed the Outpost goes to the graveyard (303.4c)", async () => {
    const vindicate: Agent = { chooseAction: async (v, r) => {
      const a = r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "vindicate" && x.targets.some((t) => t.kind === "object" && v.battlefield.some((b) => b.id === t.id && b.cardId === "plains" && v.battlefield.some((o) => o.cardId === "frontier_outpost" && o.attachedTo === b.id))));
      return a ?? pass(r);
    } };
    const f = fin(await runMatch(spec({ frontier_outpost: 60 }, [perm(0, "plains"), perm(0, "plains"), perm(0, "plains"), perm(1, "plains"), perm(1, "swamp"), perm(1, "swamp")], 2, { vindicate: 60 }), cards, [script(castOn("plains", 0, [])), vindicate]));
    expect(onField(f, "frontier_outpost")).toEqual([]);
    expect(f.players[0]!.graveyard.map((id) => f.objects[id]!.cardId)).toContain("frontier_outpost");
    expect(onField(f, "plains").filter((o) => o.controller === 0).length).toBe(2);
  });
});
