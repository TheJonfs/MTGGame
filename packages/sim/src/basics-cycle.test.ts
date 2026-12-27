import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { validateCard, type CardDef } from "@shandalar/cards";
import { runMatch, type ActionRequest, type Agent, type GameView, type MatchSpec, type Modifier } from "@shandalar/engine";
import { viewAbilityAt } from "@shandalar/agents";

/**
 * Post-S77 — Chris's basic-land cycle (2026-12-26): King of the Plains, Master of the Islands, Lord of the
 * Swamps, Primal of the Mountains, Alpha of the Forests — {2}{C}{C} 3/3, two abilities at two
 * basics of the colour's type, +2/+2 at four. R-140 counts the basics; R-141 (`onlyWhile`) is the triggered ability a
 * creature has only while the count holds; a granted "{R}: +1/+0" is the engine's own `grantAbility` under a condition.
 */
const cards: Map<string, CardDef> = new Map([...loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../../data/cards")).cards]);
const UNLAND: CardDef = { id: "t_unland", name: "t_unland", source: "custom", manaCost: "{0}", types: ["Instant"], shopTier: 1, art: { fallback: "rendered" }, targets: [{ count: 1, predicate: "land", zone: "battlefield" }], spellEffect: [{ type: "destroy", target: 0 }] } as unknown as CardDef;
cards.set(UNLAND.id, UNLAND);
const CYCLE: [string, string, string[]][] = [["king_of_the_plains", "plains", ["vigilance", "first strike"]], ["master_of_the_islands", "island", ["flying"]], ["lord_of_the_swamps", "swamp", ["menace", "lifelink"]], ["primal_of_the_mountains", "mountain", ["haste"]], ["alpha_of_the_forests", "forest", ["reach"]]];

const perm = (player: 0 | 1, cardId: string): Modifier => ({ type: "permanentOnBattlefield", player, cardId });
const lands = (n: number, id: string) => Array.from({ length: n }, () => perm(0, id));
const pass = (r: ActionRequest) => r.actions.find((a) => a.type === "pass") ?? r.actions[0]!;
const passer: Agent = { chooseAction: async (_v, r) => pass(r) };
const attacker: Agent = { chooseAction: async (_v, r) => r.actions.find((a) => a.type === "declareAttacker") ?? pass(r) };
const blockAll: Agent = { chooseAction: async (_v, r) => r.actions.find((a) => a.type === "declareBlocker") ?? pass(r) };
type Final = { objects: Record<string, { cardId: string; controller: number }>; battlefield: string[]; players: { life: number; graveyard: string[]; library: string[] }[] };
async function play(mods: Modifier[], agents: [Agent, Agent], decks: [string, string] = ["lightning_bolt", "forest"]) {
  const seen: GameView[] = [];
  const me: Agent = { chooseAction: async (v, r) => { seen.push(v); return agents[0].chooseAction(v, r); } };
  const res = await runMatch({ seed: 41, players: [{ name: "a", decklist: [{ cardId: decks[0], count: 60 }], agent: "x" }, { name: "b", decklist: [{ cardId: decks[1], count: 60 }], agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 1, startingPlayer: 0 } as MatchSpec["rules"], modifiers: mods }, cards, [me, agents[1]]);
  const f = JSON.parse(res.finalStateSerialized) as Final;
  const on = (id: string) => f.battlefield.filter((o) => f.objects[o]!.cardId === id).length;
  return { f, seen, on, yard: f.players[0]!.graveyard.map((o) => f.objects[o]!.cardId), library: f.players[0]!.library.length, life: f.players.map((p) => p.life) };
}

describe("post-S77 — the basic-land cycle's words (R-140, R-141)", () => {
  it("the five are valid, tier 2, {2}{C}{C} 3/3; onlyWhile is refused off a permanent's own combat and damage triggers", () => {
    for (const [id] of CYCLE) { const d = cards.get(id)!; expect(validateCard(d).errors).toEqual([]); expect([d.power, d.toughness, d.shopTier]).toEqual([3, 3, 2]); expect(d.manaCost).toMatch(/^\{2\}\{([WUBRG])\}\{\1\}$/); }
    const blue = cards.get("master_of_the_islands")!;
    const bad = { ...blue, abilities: [{ ...(blue.abilities![2] as object), event: "UPKEEP" }] } as unknown as CardDef;
    expect(validateCard(bad).errors.join()).toMatch(/onlyWhile lives only/);
  });

  it("all five: nothing at one basic, the keywords at two, still 3/3 at three, 5/5 at four", async () => {
    for (const [id, basic, keywords] of CYCLE) for (const n of [1, 2, 3, 4]) {
      const g = await play([perm(0, id), ...lands(n, basic)], [passer, passer], ["shock", "shock"]);
      const me = g.seen.at(-1)!.battlefield.find((o) => o.cardId === id)!;
      expect([[...me.keywords].sort(), me.power, me.toughness], `${id} at ${n}`).toEqual([n >= 2 ? [...keywords].sort() : [], n >= 4 ? 5 : 3, n >= 4 ? 5 : 3]);
    }
  });

  it("white: at two Plains it attacks untapped and first strike kills a 3/3 blocker unharmed; at one the two trade", async () => {
    const two = await play([perm(0, "king_of_the_plains"), ...lands(2, "plains"), perm(1, "centaur_courser")], [attacker, blockAll]);
    expect([two.on("king_of_the_plains"), two.on("centaur_courser")]).toEqual([1, 0]);
    expect(two.seen.at(-1)!.battlefield.find((o) => o.cardId === "king_of_the_plains")!.tapped).toBe(false);
    const one = await play([perm(0, "king_of_the_plains"), perm(0, "plains"), perm(1, "centaur_courser")], [attacker, blockAll]);
    expect([one.on("king_of_the_plains"), one.on("centaur_courser")]).toEqual([0, 0]);
  });

  it("black: at two Swamps one creature cannot block it and its damage is life; at one it is blocked", async () => {
    const two = await play([perm(0, "lord_of_the_swamps"), ...lands(2, "swamp"), perm(1, "grizzly_bears")], [attacker, blockAll]);
    expect([two.life, two.on("grizzly_bears")]).toEqual([[23, 17], 1]);
    const one = await play([perm(0, "lord_of_the_swamps"), perm(0, "swamp"), perm(1, "grizzly_bears")], [attacker, blockAll]);
    expect([one.life, one.on("grizzly_bears")]).toEqual([[20, 20], 0]);
  });

  it("blue: with two basic Islands it flies, and attacking draws a card, then discards one; a dual Island does not count", async () => {
    const two = await play([perm(0, "master_of_the_islands"), ...lands(2, "island")], [attacker, passer]);
    const base = await play([perm(0, "master_of_the_islands"), ...lands(2, "island")], [passer, passer]);
    expect(two.life[1]).toBe(17);
    expect([base.library - two.library, two.yard.length - base.yard.length]).toEqual([1, 1]);
    expect(two.seen.at(-1)!.battlefield.find((o) => o.cardId === "master_of_the_islands")!.keywords).toEqual(["flying"]);
    const dual = await play([perm(0, "master_of_the_islands"), perm(0, "island"), perm(0, "volcanic_island")], [attacker, passer]);
    expect([base.library - dual.library, dual.yard.length - base.yard.length]).toEqual([0, 0]);
  });

  it("blue: an Island destroyed in response does not stop the trigger already on the stack (CR 113.7a)", async () => {
    let done = false;
    const breaker: Agent = { chooseAction: async (v, r) => {
      const x = !done && v.stack.some((s) => s.cardId === "master_of_the_islands") ? r.actions.find((a) => a.type === "castSpell") : undefined;
      if (x) { done = true; return x; }
      return pass(r);
    } };
    const g = await play([perm(0, "master_of_the_islands"), ...lands(2, "island")], [attacker, breaker], ["lightning_bolt", "t_unland"]);
    expect(done).toBe(true);
    expect(g.on("island")).toBe(1);
    expect(g.yard.filter((c) => c === "lightning_bolt").length).toBeGreaterThan(0);
    const base = await play([perm(0, "master_of_the_islands"), ...lands(2, "island")], [passer, passer]);
    expect(base.library - g.library).toBe(1);
  });

  it("red: with two basic Mountains the pump is offered and works; with one it is not — and the pilot's view reads the same", async () => {
    let pumps = 0;
    const pump: Agent = { chooseAction: async (v, r) => {
      const x = v.step === "DECLARE_BLOCKERS" ? r.actions.find((a) => a.type === "activateAbility") : undefined;
      if (x) { pumps++; return x; }
      return attacker.chooseAction(v, r);
    } };
    const two = await play([perm(0, "primal_of_the_mountains"), ...lands(2, "mountain")], [pump, passer], ["forest", "forest"]);
    expect([pumps, two.life[1]]).toEqual([2, 15]);
    const read = (v: GameView) => viewAbilityAt(v, cards, v.battlefield.find((o) => o.cardId === "primal_of_the_mountains")!.id, 2);
    expect(read(two.seen.at(-1)!)).toMatchObject({ kind: "activated", cost: { mana: "{R}" } });
    pumps = 0;
    const one = await play([perm(0, "primal_of_the_mountains"), perm(0, "mountain"), perm(0, "badlands")], [pump, passer], ["forest", "forest"]);
    expect([pumps, one.life[1]]).toEqual([0, 17]);
    expect(read(one.seen.at(-1)!)).toBeUndefined();
  });

  it("green: one Snake for one damage event — two blockers' damage together is one, and lethal damage still makes it", async () => {
    const dies = await play([perm(0, "alpha_of_the_forests"), ...lands(2, "forest"), perm(1, "grizzly_bears"), perm(1, "grizzly_bears")], [attacker, blockAll]);
    expect([dies.on("alpha_of_the_forests"), dies.on("snake_1_1_g")]).toEqual([0, 1]);
    const lives = await play([perm(0, "alpha_of_the_forests"), ...lands(4, "forest"), perm(1, "grizzly_bears"), perm(1, "grizzly_bears")], [attacker, blockAll]);
    expect([lives.on("alpha_of_the_forests"), lives.on("snake_1_1_g")]).toEqual([1, 1]);
    const few = await play([perm(0, "alpha_of_the_forests"), perm(0, "forest"), perm(1, "grizzly_bears")], [attacker, blockAll]);
    expect(few.on("snake_1_1_g")).toBe(0);
  });

  it("the shared damage event keeps its total: Daunting Terror double-blocked deals the four it was dealt, once", async () => {
    const g = await play([perm(0, "daunting_terror"), perm(1, "grizzly_bears"), perm(1, "grizzly_bears")], [attacker, blockAll]);
    expect(g.life).toEqual([16, 16]);
  });
});
