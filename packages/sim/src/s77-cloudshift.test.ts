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
type Obj = { cardId: string; controller: number; zone: string; attachedTo: string | null };
type Final = { battlefield: string[]; objects: Record<string, Obj>; players: { graveyard: string[]; hand: string[]; library: string[]; life: number }[] };
const fin = (r: { finalStateSerialized: string }) => JSON.parse(r.finalStateSerialized) as Final;
const onField = (f: Final, cardId: string) => f.battlefield.filter((id) => f.objects[id]!.cardId === cardId);
/** Casts Cloudshift at the first creature of `target` in its first main phase, logging the cards it could have aimed at and the target's id. */
const caster = (target: string, offered: string[], ids: string[]): Agent => {
  let cast = false;
  return { chooseAction: async (v, r) => {
    if (!cast && r.purpose === "priority" && v.step === "MAIN1" && v.stack.length === 0) {
      const casts = r.actions.filter((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "cloudshift");
      for (const c of casts) if (c.type === "castSpell") for (const t of c.targets) if (t.kind === "object") { const b = v.battlefield.find((o) => o.id === t.id)!; offered.push(`${b.controller}:${b.cardId}`); }
      const a = casts.find((c) => c.type === "castSpell" && c.targets.some((t) => t.kind === "object" && v.battlefield.find((o) => o.id === t.id)?.cardId === target));
      if (a && a.type === "castSpell") { cast = true; ids.push((a.targets[0] as { id: string }).id); return a; }
    }
    return r.actions.find((x) => x.type === "acceptOptional") ?? pass(r);
  } };
};
const spec = (mods: Modifier[]): MatchSpec =>
  ({ seed: 77, players: [{ name: "a", decklist: D({ cloudshift: 60 }), agent: "x" }, { name: "b", decklist: D({ forest: 60 }), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 1, startingPlayer: 0 } as MatchSpec["rules"], modifiers: [perm(0, "plains"), ...mods] });

/**
 * Post-S77 — Cloudshift ({W} instant; Scryfall-verified 2026-12-17: "Exile target creature you control, then return
 * that card to the battlefield under your control."). No new vocabulary: Restoration Angel's `exileThenReturn`.
 * CR of 2026-11-06: 400.7 (the returned card is a new object — what was attached to the old one falls off, and its
 * enters ability triggers again), 111.7 with 110.5g (a token exiled is gone; it is not a card to return).
 */
describe("Cloudshift", () => {
  it("targets only a creature we control; the Overseer returns as a new object and its enters trigger draws again", async () => {
    const offered: string[] = [], ids: string[] = [];
    const f = fin(await runMatch(spec([perm(0, "inspiring_overseer"), perm(1, "grizzly_bears")]), cards, [caster("inspiring_overseer", offered, ids), passer]));
    expect([...new Set(offered)]).toEqual(["0:inspiring_overseer"]);
    const now = onField(f, "inspiring_overseer");
    expect(now.length).toBe(1);
    expect(now[0]).not.toBe(ids[0]); // a new object (CR 400.7)
    expect(f.players[0]!.graveyard.map((id) => f.objects[id]!.cardId)).toContain("cloudshift");
    expect(f.players[0]!.life).toBe(21); // its enters trigger again: one life and a card (a permanent placed at the start does not trigger)
  });
  it("an Aura on the creature falls off: the old object is gone", async () => {
    // Spirit Link placed at the start has no host and is in the graveyard at once, so the Aura here is cast in the game
    const ids: string[] = [];
    let auraCast = false;
    const agent: Agent = { chooseAction: async (v, r) => {
      if (r.purpose === "priority" && v.step === "MAIN1" && v.stack.length === 0) {
        if (!auraCast) { const a = r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "spirit_link" && x.targets.some((t) => t.kind === "object" && v.battlefield.find((o) => o.id === t.id)?.cardId === "grizzly_bears" && v.battlefield.find((o) => o.id === t.id)?.controller === 0)); if (a) { auraCast = true; return a; } }
        else if (ids.length === 0) { const a = r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "cloudshift"); if (a && a.type === "castSpell") { ids.push((a.targets[0] as { id: string }).id); return a; } }
      }
      return pass(r);
    } };
    const f = fin(await runMatch({ ...spec([perm(0, "plains"), perm(0, "grizzly_bears")]), players: [{ name: "a", decklist: D({ cloudshift: 30, spirit_link: 30 }), agent: "x" }, { name: "b", decklist: D({ forest: 60 }), agent: "x" }] }, cards, [agent, passer]));
    expect(auraCast && ids.length === 1).toBe(true);
    expect(onField(f, "grizzly_bears").length).toBe(1);
    expect(onField(f, "spirit_link")).toEqual([]);
    expect(f.players[0]!.graveyard.map((id) => f.objects[id]!.cardId)).toContain("spirit_link");
  });
  it("a token exiled does not come back (111.7)", async () => {
    const f = fin(await runMatch(spec([perm(0, "soldier_1_1")]), cards, [caster("soldier_1_1", [], []), passer]));
    expect(onField(f, "soldier_1_1")).toEqual([]);
  });
});
