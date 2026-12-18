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
type Final = { objects: Record<string, { cardId: string }>; players: { graveyard: string[]; hand: string[]; life: number }[] };
const fin = (r: { finalStateSerialized: string }) => JSON.parse(r.finalStateSerialized) as Final;
const on = (v: GameView, id: string) => v.battlefield.find((b) => b.id === id)?.cardId;
/** Loots with the Merfolk Looter (the card drawn is discarded if it is the only choice offered first), then activates the
 * Reclamation if the engine offers it; `offered` logs every graveyard card it could target, `seen` whether it was offered. */
const player = (offered: string[], seen: { loot: boolean; reclaim: boolean }): Agent => ({ chooseAction: async (v, r) => {
  if (r.purpose === "discard") return r.actions.find((x) => x.type === "discard") ?? pass(r);
  if (r.purpose === "priority" && v.step === "MAIN1" && v.stack.length === 0) {
    if (!seen.loot) { const a = r.actions.find((x) => x.type === "activateAbility" && on(v, x.objectId) === "merfolk_looter"); if (a) { seen.loot = true; return a; } }
    const acts = r.actions.filter((x) => x.type === "activateAbility" && on(v, x.objectId) === "phyrexian_reclamation");
    for (const a of acts) if (a.type === "activateAbility") for (const t of a.targets) if (t.kind === "object") offered.push(v.graveyardObjects.flat().find((g) => g.objectId === t.id)?.cardId ?? "?");
    if (seen.loot && !seen.reclaim && acts[0]) { seen.reclaim = true; return acts[0]; }
  }
  return pass(r);
} });
const spec = (deck: Record<string, number>): MatchSpec =>
  ({ seed: 77, players: [{ name: "a", decklist: D(deck), agent: "x" }, { name: "b", decklist: D({ forest: 60 }), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 1, startingPlayer: 0 } as MatchSpec["rules"], modifiers: [perm(0, "swamp"), perm(0, "swamp"), perm(0, "merfolk_looter"), perm(0, "phyrexian_reclamation")] });

/**
 * Post-S77 — Phyrexian Reclamation ({B} enchantment, Urza's Legacy; Scryfall-verified 2026-12-17): "{1}{B}, Pay 2 life:
 * Return target creature card from your graveyard to your hand." No new vocabulary (the Jet Witch's life cost,
 * Gravedigger's target). CR of 2026-11-06: 602.2b with 601.2h (the life is paid as the ability is activated), 119.4 (a
 * player can pay life only up to their total).
 */
describe("Phyrexian Reclamation", () => {
  it("for {1}{B} and two life, a creature card comes back from our graveyard to our hand", async () => {
    const offered: string[] = [], seen = { loot: false, reclaim: false };
    const f = fin(await runMatch(spec({ grizzly_bears: 60 }), cards, [player(offered, seen), passer]));
    expect(seen).toEqual({ loot: true, reclaim: true });
    expect([...new Set(offered)]).toEqual(["grizzly_bears"]);
    expect(f.players[0]!.life).toBe(18); // (the card is back in hand; an eighth card is then discarded at cleanup, so the graveyard is not asserted)
  });
  it("a land in the graveyard is no target: the ability is not offered", async () => {
    const offered: string[] = [], seen = { loot: false, reclaim: false };
    const f = fin(await runMatch(spec({ swamp: 60 }), cards, [player(offered, seen), passer]));
    expect(seen).toEqual({ loot: true, reclaim: false });
    expect(offered).toEqual([]);
    expect(f.players[0]!.life).toBe(20);
    expect(f.players[0]!.graveyard.map((id) => f.objects[id]!.cardId)).toEqual(["swamp"]);
  });
});
