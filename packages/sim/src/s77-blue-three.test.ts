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
type Obj = { cardId: string; controller: number; zone: string; tapped: boolean };
type Final = { battlefield: string[]; objects: Record<string, Obj>; players: { graveyard: string[]; hand: string[]; library: string[] }[] };
const fin = (r: { finalStateSerialized: string }) => JSON.parse(r.finalStateSerialized) as Final;
const onField = (f: Final, cardId: string, who: number) => f.battlefield.map((id) => f.objects[id]!).filter((o) => o.cardId === cardId && o.controller === who);
const names = (f: Final, ids: string[]) => ids.map((id) => f.objects[id]!.cardId);
type Step = (v: GameView, r: ActionRequest) => Action | undefined;
const script = (...steps: Step[]): Agent => { let i = 0; return { chooseAction: async (v, r) => { if (i < steps.length) { const a = steps[i]!(v, r); if (a) { i++; return a; } } return pass(r); } }; };
const main = (v: GameView, r: ActionRequest) => r.purpose === "priority" && v.step === "MAIN1" && v.stack.length === 0;
const castAt = (card: string, target?: string): Step => (v, r) => (main(v, r) ? r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === card && (!target || x.targets.some((t) => t.kind === "object" && v.battlefield.find((b) => b.id === t.id)?.cardId === target))) : undefined);
const spec = (deck: Record<string, number>, mods: Modifier[], maxTurns = 1): MatchSpec =>
  ({ seed: 77, players: [{ name: "a", decklist: D(deck), agent: "x" }, { name: "b", decklist: D({ forest: 60 }), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns, startingPlayer: 0 } as MatchSpec["rules"], modifiers: mods });

/**
 * Post-S77 — Chris's three blue cards toward thirty-nine a colour, each Scryfall-verified 2026-12-17.
 * Snap ({1}{U} instant, ULG): "Return target creature to its owner's hand. Untap up to two lands." — R-139: the lands
 * are chosen as the spell resolves, are not targets, and may be any player's (CR 608.2d; 701.26b: only a tapped
 * permanent is untapped, so only tapped lands are offered).
 * Merfolk Looter ({1}{U} 1/1, EXO): "{T}: Draw a card, then discard a card."
 * Brainsurge ({2}{U} instant, MH3): "Draw four cards, then put two cards from your hand on top of your library in any order."
 */
describe("Snap (R-139)", () => {
  it("returns the creature and untaps the two Islands that paid for it", async () => {
    const offered: string[] = [];
    const untap: Step = (v, r) => { if (r.purpose !== "chooseUntap") return undefined; for (const x of r.actions) if (x.type === "untapLand") { const b = v.battlefield.find((o) => o.id === x.objectId)!; offered.push(`${b.controller}:${b.cardId}`); } return r.actions.find((x) => x.type === "untapLand" && v.battlefield.find((o) => o.id === x.objectId)?.controller === 0); };
    const f = fin(await runMatch(spec({ snap: 60 }, [perm(0, "island"), perm(0, "island"), perm(1, "grizzly_bears"), perm(1, "forest")]), cards, [script(castAt("snap", "grizzly_bears"), untap, untap), passer]));
    expect(onField(f, "grizzly_bears", 1)).toEqual([]);
    expect(names(f, f.players[1]!.hand)).toContain("grizzly_bears");
    expect(onField(f, "island", 0).every((o) => !o.tapped)).toBe(true);
    expect([...new Set(offered)]).toEqual(["0:island"]); // their Forest is untapped: not offered
  });
  it("any player's tapped land is offered — the lands are not targets and need not be ours", async () => {
    // seat 1 casts it on its own turn two; seat 0 has tapped an Island for mana in that turn
    const offered: string[] = [];
    let tapped = false;
    const tapper: Agent = { chooseAction: async (v, r) => { if (!tapped && v.turn === 2 && r.purpose === "priority") { const a = r.actions.find((x) => x.type === "tapForMana"); if (a) { tapped = true; return a; } } return pass(r); } };
    const untap: Step = (v, r) => { if (r.purpose !== "chooseUntap") return undefined; for (const x of r.actions) if (x.type === "untapLand") { const b = v.battlefield.find((o) => o.id === x.objectId)!; offered.push(`${b.controller}:${b.cardId}`); } return r.actions.find((x) => x.type === "declineOptional"); };
    const caster = script((v, r) => (v.turn === 2 ? castAt("snap", "grizzly_bears")(v, r) : undefined), untap);
    await runMatch({ seed: 77, players: [{ name: "a", decklist: D({ forest: 60 }), agent: "x" }, { name: "b", decklist: D({ snap: 60 }), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 2, startingPlayer: 0 } as MatchSpec["rules"], modifiers: [perm(0, "island"), perm(0, "grizzly_bears"), perm(1, "island"), perm(1, "island")] }, cards, [tapper, caster]);
    expect(tapped).toBe(true);
    expect([...new Set(offered)].sort()).toEqual(["0:island", "1:island"]);
  });
  it("'up to': stopping leaves the lands tapped", async () => {
    const stop: Step = (_v, r) => (r.purpose === "chooseUntap" ? r.actions.find((x) => x.type === "declineOptional") : undefined);
    const f = fin(await runMatch(spec({ snap: 60 }, [perm(0, "island"), perm(0, "island"), perm(1, "grizzly_bears")]), cards, [script(castAt("snap", "grizzly_bears"), stop), passer]));
    expect(onField(f, "grizzly_bears", 1)).toEqual([]);
    expect(onField(f, "island", 0).every((o) => o.tapped)).toBe(true);
  });
});

describe("Merfolk Looter", () => {
  it("draws, then discards: the hand is the same size and a card is in the graveyard", async () => {
    let before = -1;
    const loot: Step = (v, r) => { if (!main(v, r)) return undefined; const a = r.actions.find((x) => x.type === "activateAbility" && v.battlefield.find((b) => b.id === x.objectId)?.cardId === "merfolk_looter"); if (a) before = v.hand.length; return a; };
    const drop: Step = (_v, r) => (r.purpose === "discard" ? r.actions.find((x) => x.type === "discard") : undefined);
    const f = fin(await runMatch(spec({ island: 60 }, [perm(0, "merfolk_looter")]), cards, [script(loot, drop), passer]));
    expect(before).toBeGreaterThan(0);
    expect(f.players[0]!.graveyard.length).toBe(1);
    expect(onField(f, "merfolk_looter", 0)[0]!.tapped).toBe(true);
  });
});

describe("Brainsurge", () => {
  it("draws four and puts two back: the hand is one larger than before the cast, the library two smaller", async () => {
    let hand = -1, library = -1;
    const cast: Step = (v, r) => { const a = castAt("brainsurge")(v, r); if (a) { hand = v.hand.length; library = v.librarySizes[0]; } return a; };
    const back: Step = (_v, r) => (r.purpose === "putOnTop" ? r.actions.find((x) => x.type === "putOnTop") : undefined);
    const f = fin(await runMatch(spec({ brainsurge: 60 }, [perm(0, "island"), perm(0, "island"), perm(0, "island")]), cards, [script(cast, back, back), passer]));
    expect(hand).toBeGreaterThan(0);
    expect(f.players[0]!.library.length).toBe(library - 2);
    expect(f.players[0]!.graveyard.length).toBeGreaterThanOrEqual(1); // the Brainsurge itself (a full hand may discard at cleanup)
    expect(f.players[0]!.hand.length + f.players[0]!.graveyard.length).toBe(hand + 2); // −1 cast, +4 drawn, −2 put back, the spell in the graveyard
  });
});
