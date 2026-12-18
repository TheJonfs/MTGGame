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
type Obj = { cardId: string; controller: number; zone: string };
type Final = { battlefield: string[]; objects: Record<string, Obj>; players: { graveyard: string[]; hand: string[] }[] };
const fin = (r: { finalStateSerialized: string }) => JSON.parse(r.finalStateSerialized) as Final;
const count = (f: Final, cardId: string, who: number) => f.battlefield.filter((id) => f.objects[id]!.cardId === cardId && f.objects[id]!.controller === who).length;
type Step = (v: GameView, r: ActionRequest) => Action | undefined;
const script = (...steps: Step[]): Agent => { let i = 0; return { chooseAction: async (v, r) => { if (i < steps.length) { const a = steps[i]!(v, r); if (a) { i++; return a; } } return pass(r); } }; };
const main = (v: GameView, r: ActionRequest) => r.purpose === "priority" && v.step === "MAIN1" && v.stack.length === 0;
const cast = (card: string): Step => (v, r) => (main(v, r) ? r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === card) : undefined);
const mode = (n: number, labels: string[] = []): Step => (_v, r) => { if (r.purpose !== "chooseMode") return undefined; for (const x of r.actions) if (x.type === "chooseMode") labels.push(x.label); return r.actions.find((x) => x.type === "chooseMode" && x.mode === n); };
const swamps = (n: number) => Array.from({ length: n }, () => perm(0, "swamp"));
const spec = (deck: Record<string, number>, mods: Modifier[]): MatchSpec =>
  ({ seed: 77, players: [{ name: "a", decklist: D(deck), agent: "x" }, { name: "b", decklist: D({ forest: 60 }), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 1, startingPlayer: 0 } as MatchSpec["rules"], modifiers: mods });

/**
 * Post-S77 — Chris's Undead Gargantuan ({5}{B}{B} Creature — Zombie Giant 5/5; tier 3): "Menace. When this creature
 * enters, choose one — each opponent sacrifices a creature; or create two 2/2 black Zombie creature tokens.
 * Swampcycling {2}." No new vocabulary. CR of 2026-11-06: 700.2b (the mode of a modal triggered ability is chosen as it
 * is put on the stack), 701.17a (to sacrifice: the player chooses which of their own), 702.29e (typecycling), 603.6a
 * (an enters ability triggers however the permanent entered — cast or returned from a graveyard).
 */
describe("Undead Gargantuan", () => {
  it("the first mode: the opponent sacrifices one of their two creatures; we make no Zombies", async () => {
    const labels: string[] = [];
    const f = fin(await runMatch(spec({ undead_gargantuan: 60 }, [...swamps(7), perm(1, "grizzly_bears"), perm(1, "grizzly_bears")]), cards, [script(cast("undead_gargantuan"), mode(0, labels)), passer]));
    expect(labels).toEqual(["Each opponent sacrifices a creature", "Create two 2/2 black Zombie creature tokens"]);
    expect(count(f, "undead_gargantuan", 0)).toBe(1);
    expect(count(f, "grizzly_bears", 1)).toBe(1);
    expect(count(f, "zombie_2_2", 0)).toBe(0);
  });
  it("the first mode against an empty board does nothing, and is still a choice", async () => {
    const f = fin(await runMatch(spec({ undead_gargantuan: 60 }, swamps(7)), cards, [script(cast("undead_gargantuan"), mode(0)), passer]));
    expect(count(f, "undead_gargantuan", 0)).toBe(1);
  });
  it("the second mode: two 2/2 black Zombies, and their creatures stay", async () => {
    const f = fin(await runMatch(spec({ undead_gargantuan: 60 }, [...swamps(7), perm(1, "grizzly_bears")]), cards, [script(cast("undead_gargantuan"), mode(1)), passer]));
    expect(count(f, "zombie_2_2", 0)).toBe(2);
    expect(count(f, "grizzly_bears", 1)).toBe(1);
  });
  it("Swampcycling {2}: a Swamp to hand, the Gargantuan to the graveyard", async () => {
    const cycle: Step = (v, r) => (main(v, r) ? r.actions.find((x) => x.type === "activateAbility" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "undead_gargantuan") : undefined);
    const pick: Step = (_v, r) => (r.purpose === "searchLibrary" ? r.actions.find((x) => x.type === "searchPick") : undefined);
    const f = fin(await runMatch(spec({ undead_gargantuan: 40, swamp: 20 }, swamps(2)), cards, [script(cycle, pick), passer]));
    expect(f.players[0]!.graveyard.map((id) => f.objects[id]!.cardId)).toEqual(["undead_gargantuan"]);
    expect(count(f, "swamp", 0)).toBe(2);
  });
  it("cycled and then returned by Zombify, its enters trigger asks again (603.6a)", async () => {
    let cycled = false, raised = false;
    const agent: Agent = { chooseAction: async (v, r) => {
      if (r.purpose === "searchLibrary") return r.actions.find((x) => x.type === "searchPick") ?? r.actions.find((x) => x.type === "declineSearch") ?? pass(r);
      if (r.purpose === "chooseMode") return r.actions.find((x) => x.type === "chooseMode" && x.mode === 1) ?? pass(r);
      if (main(v, r) && !cycled) { const a = r.actions.find((x) => x.type === "activateAbility" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "undead_gargantuan"); if (a) { cycled = true; return a; } }
      if (main(v, r) && cycled && !raised) { const a = r.actions.find((x) => x.type === "castSpell" && v.hand.find((h) => h.objectId === x.objectId)?.cardId === "zombify"); if (a) { raised = true; return a; } }
      return pass(r);
    } };
    const f = fin(await runMatch(spec({ undead_gargantuan: 30, zombify: 30 }, swamps(6)), cards, [agent, passer]));
    expect(cycled && raised).toBe(true);
    expect(count(f, "undead_gargantuan", 0)).toBe(1);
    expect(count(f, "zombie_2_2", 0)).toBe(2);
  });
});
