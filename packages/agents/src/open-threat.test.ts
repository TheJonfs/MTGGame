import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import type { GameView } from "@shandalar/engine";
import { HeuristicAgent } from "./heuristic-agent.js";
import { viewCreatures } from "./combat-sim.js";
import { COUNTER_USED, STICKY, holdChance, openMana, openThreat } from "./open-threat.js";

const pool = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../../data/cards")).cards;
type O = { id: string; cardId: string; controller: 0 | 1; tapped?: boolean; summoningSick?: boolean; owner?: 0 | 1; token?: boolean };
const view = (battlefield: O[], over: Partial<GameView> = {}): GameView => ({
  you: 0, turn: 5, step: "MAIN1", activePlayer: 0, life: [20, 20], startingLife: 20, hand: [], opponentHandCount: 4, librarySizes: [40, 40], mulliganCount: 0,
  combat: { attackers: [], blocks: [] }, stack: [], graveyards: [[], []], graveyardObjects: [[], []], manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }, pendingEndStepSacrifices: [], pendingCleanupReturns: [],
  battlefield: battlefield.map((o) => { const d = pool.get(o.cardId)!, c = d.types.includes("Creature"); return { damage: 0, attachedTo: null, tapped: false, power: c ? d.power ?? 0 : null, toughness: c ? d.toughness ?? 0 : null, keywords: [...(d.keywords ?? [])], ...o }; }),
  ...over,
} as unknown as GameView);
const lands = (...ids: string[]): O[] => ids.map((cardId, i) => ({ id: `l${i}`, cardId, controller: 1 }));
const LIST = [{ cardId: "island", count: 40 }, { cardId: "counterspell", count: 4 }, { cardId: "essence_scatter", count: 3 }, { cardId: "mystic_snake", count: 4 }, { cardId: "reapers_forerunner", count: 4 }, { cardId: "restoration_angel", count: 2 }, { cardId: "lightning_bolt", count: 3 }];
const kav = pool.get("flametongue_kavu")!, harm = pool.get("harmonize")!;

describe("S79 Part 1 — openThreat: what the opponent's open mana can do", () => {
  it("the chance of a card in hand: a plain draw is the hypergeometric one; a sticky card is likelier; none unseen or no hand is none", () => {
    expect(holdChance(4, 7, 60)).toBeCloseTo(0.3995, 3);
    expect(holdChance(4, 7, 60, 2.3)).toBeGreaterThan(holdChance(4, 7, 60) + 0.2);
    expect(holdChance(0, 7, 60, 2.3)).toBe(0); expect(holdChance(4, 0, 60, 2.3)).toBe(0); expect(holdChance(4, 4, 4)).toBe(1);
  });
  it("counters: only what the untapped mana pays, and only the spells they take (Essence Scatter a creature, Counterspell anything)", () => {
    const t = openThreat(view(lands("island", "swamp")), pool, LIST); // {1}{U}: Essence Scatter alone
    expect(t.items.map((x) => x.cardId)).toEqual(["essence_scatter"]);
    expect(t.counter(harm)).toBe(0);
    expect(t.counter(kav)).toBeCloseTo(COUNTER_USED.creature * holdChance(3, 4, 44, STICKY.counter), 6);
    const two = openThreat(view(lands("island", "island")), pool, LIST);
    expect(two.counter(harm)).toBeCloseTo(COUNTER_USED.other * holdChance(4, 4, 44, STICKY.counter), 6);
    expect(two.counter(kav)).toBeCloseTo(COUNTER_USED.creature * holdChance(7, 4, 44, STICKY.counter), 6);
    expect(two.counter(pool.get("forest")!)).toBe(0);
    expect(openThreat(view(lands("island", "island").map((o) => ({ ...o, tapped: true }))), pool, LIST).items).toEqual([]);
  });
  it("a flash counter is both a counter and a body; the seen copies are out — battlefield, graveyard, stack, a stolen permanent of theirs; a token and our own copy are not theirs", () => {
    const four = lands("breeding_pool", "breeding_pool", "breeding_pool", "breeding_pool"), n = (v: GameView) => openThreat(v, pool, LIST).items.find((x) => x.kind === "flash" && x.cardId === "mystic_snake")?.copies;
    expect(openThreat(view(four), pool, LIST).items.filter((x) => x.cardId === "mystic_snake").map((x) => x.kind)).toEqual(["counter", "flash"]);
    expect(n(view([...four, { id: "a", cardId: "mystic_snake", controller: 1 }], { graveyards: [["mystic_snake"], ["mystic_snake"]] } as never))).toBe(2);
    expect(n(view([...four, { id: "a", cardId: "mystic_snake", controller: 0, owner: 1 }, { id: "b", cardId: "mystic_snake", controller: 1, owner: 0 }, { id: "c", cardId: "mystic_snake", controller: 1, token: true }]))).toBe(3);
    expect(n(view(four, { stack: [{ id: "s", kind: "spell", cardId: "mystic_snake", controller: 1 }] } as never))).toBe(3);
  });
  it("tricks and what is on the table: a Bolt; the Sower's Sphinx ability with its mana, not without; Siege-Gang needs a Goblin", () => {
    expect(openThreat(view(lands("mountain")), pool, LIST).items.map((x) => [x.kind, x.cardId])).toEqual([["trick", "lightning_bolt"]]);
    const sower: O = { id: "sw", cardId: "the_sower", controller: 1 }, five = lands("island", "plains", "forest", "forest", "forest");
    expect(openThreat(view([sower, ...five]), pool, []).chance("ability")).toBe(1);
    expect(openThreat(view([sower, ...five.slice(0, 4)]), pool, []).chance("ability")).toBe(0);
    const siege: O = { id: "sg", cardId: "siege_gang_commander", controller: 1 };
    const goblin = pool.get("siege_gang_commander")!.subtypes?.includes("Goblin");
    expect(openThreat(view([siege, ...lands("mountain", "mountain")]), pool, []).chance("ability")).toBe(goblin ? 1 : 0);
  });
  it("mana: a sick mana creature makes none; the Manaba's Snakes make any colour", () => {
    expect(openMana(view([{ id: "b", cardId: "birds_of_paradise", controller: 1, summoningSick: true }]), pool, 1)).toEqual([]);
    expect(openMana(view([{ id: "m", cardId: "manaba", controller: 1 }]), pool, 1)[0]!.colors).toHaveLength(5);
  });
  it("no list known: the colours and the mana alone, and it says so", () => {
    const t = openThreat(view(lands("island", "island")), pool, []);
    expect(t.known).toBe(false); expect(t.counter(kav)).toBeGreaterThan(0.3); expect(t.chance("trick")).toBe(0);
    expect(openThreat(view(lands("mountain", "mountain")), pool, []).counter(kav)).toBe(0);
  });
});

describe("S79 Part 2 — the ambush: a flash creature cast as a blocker", () => {
  const mk = (trial: string[], off: string[] = []) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "grizzly_bears", count: 20 }], temperature: 0.35, ...(trial.length ? { trial } : {}), ...(off.length ? { off } : {}) });
  const mine = (...ids: string[]): O[] => ids.map((cardId, i) => ({ id: `m${i}`, cardId, controller: 0 }));
  const attack = (hand: string, foe: string[], land: string[], over: Partial<GameView> = {}) => view([...mine(...land), ...foe.map((cardId, i) => ({ id: `a${i}`, cardId, controller: 1 as const, tapped: true }))], { activePlayer: 1, step: "DECLARE_ATTACKERS", hand: [{ objectId: "h", cardId: hand }], combat: { attackers: foe.map((_, i) => `a${i}`), blocks: [] }, ...over } as never);
  const cast = { type: "castSpell" as const, objectId: "h", targets: [] }, pass = { type: "pass" as const };
  const W4 = ["plains", "plains", "plains", "plains"];
  it("Restoration Angel eats a Grizzly Bears that attacks; the old pilot waits for the end step", () => {
    const v = attack("restoration_angel", ["grizzly_bears"], W4), a = mk([]);
    expect(a.ambushWorth(v, cast)).toBeGreaterThan(1);
    expect(a.scorePriorityAction(v, cast)).toBeGreaterThan(a.scorePriorityAction(v, pass) + 1);
    expect(mk([], ["ambush"]).scorePriorityAction(v, cast)).toBe(-Infinity);
  });
  it("not for a block that only loses the body; not before attackers, not once blocks are in", () => {
    const a = mk([]);
    expect(a.scorePriorityAction(attack("little_bear", ["pelakka_wurm"], ["forest", "forest", "forest"]), cast)).toBe(-Infinity);
    expect(a.ambushWorth(attack("restoration_angel", ["grizzly_bears"], W4, { step: "COMBAT_BEGIN" }), cast)).toBe(0);
    expect(a.ambushWorth(attack("restoration_angel", ["grizzly_bears"], W4, { combat: { attackers: ["a0"], blocks: [{ blocker: "x", attacker: "a0" }] } } as never), cast)).toBe(0);
  });
  it("Mystic Snake is a counter first: not for a small gain, but to live", () => {
    const a = mk([]), land = ["breeding_pool", "breeding_pool", "breeding_pool", "breeding_pool"];
    expect(a.scorePriorityAction(attack("mystic_snake", ["savannah_lions"], land), cast)).toBe(-Infinity);
    const dying = attack("mystic_snake", ["pelakka_wurm", "grizzly_bears"], land, { life: [8, 20] });
    expect(a.ambushTaken(dying, cast)).toBeGreaterThan(10);
  });
  it("snakebody (on trial): a second Snake comes down at their end step; the only counter in hand is kept", () => {
    const a = mk(["snakebody"]), land = mine("breeding_pool", "breeding_pool", "breeding_pool", "breeding_pool");
    const end = (hand: string[]) => view(land, { activePlayer: 1, step: "END", hand: hand.map((cardId, i) => ({ objectId: i ? `h${i}` : "h", cardId })) } as never);
    expect(a.counterAsBody(end(["mystic_snake", "mystic_snake"]), cast)).toBe(true);
    expect(a.counterAsBody(end(["mystic_snake", "forest"]), cast)).toBe(false);
    expect(mk([]).scorePriorityAction(end(["mystic_snake", "mystic_snake"]), cast)).toBe(-Infinity);
  });
});

describe("S79 Part 3 (book 213): our own casts into their counter mana — order, the wait; bait on trial", () => {
  const FOE = [{ cardId: "island", count: 20 }, { cardId: "counterspell", count: 4 }, { cardId: "essence_scatter", count: 4 }, { cardId: "undermine", count: 4 }, { cardId: "mystic_snake", count: 4 }, { cardId: "flametongue_kavu", count: 4 }];
  const mk = (archetype: "midrange" | "aggro" = "midrange", foe = FOE, trial: string[] = []) => new HeuristicAgent(1, pool, { archetype, opponentDecklist: foe, temperature: 0.12, ...(trial.length ? { trial } : {}) });
  const mine = (n: number, land = "forest"): O[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, cardId: land, controller: 0 as const }));
  const blue = lands("island", "island"), hand = (...ids: string[]) => ids.map((cardId, i) => ({ objectId: `h${i}`, cardId }));
  const cast = (i: number) => ({ type: "castSpell" as const, objectId: `h${i}`, targets: [] }), pass = { type: "pass" as const };
  const top = (r: { scores: number[] }) => r.scores.indexOf(Math.max(...r.scores));
  it("order: with both payable the lesser creature leads, and the better one's cost is kept open; nothing changes against tapped lands", () => {
    const v = view([...mine(8), ...blue], { hand: hand("grizzly_bears", "rampaging_baloths"), opponentHandCount: 6 } as never), acts = [cast(0), cast(1), pass];
    const r = mk().openManaRead(v, acts, [2, 5, 0]);
    expect(top(r)).toBe(0); expect(r.orderHold).toBe(pool.get("rampaging_baloths")!.manaCost);
    const open = view([...mine(8), ...blue.map((o) => ({ ...o, tapped: true }))], { hand: hand("grizzly_bears", "rampaging_baloths"), opponentHandCount: 6 } as never);
    expect(mk().openManaRead(open, acts, [2, 5, 0]).scores).toEqual([2, 5, 0]);
  });
  it("bait (on trial; off in play the better spell goes): with one payable the lesser leads only when a counter is likely, and never in a losing race", () => {
    const at = (n: number, life = 20, foe: O[] = [], trial = ["openmana:bait"]) => mk("midrange", FOE, trial).openManaRead(view([...mine(6), ...blue, ...foe], { hand: hand("grizzly_bears", "rampaging_baloths"), opponentHandCount: n, life: [life, 20] } as never), [cast(0), cast(1), pass], [2, 5, 0]);
    expect(top(at(7))).toBe(0); expect(at(7).orderHold).toBeNull();
    expect(top(at(1))).toBe(1); expect(top(at(7, 20, [], []))).toBe(1);
    expect(top(at(7, 6, [{ id: "w", cardId: "pelakka_wurm", controller: 1 }]))).toBe(1);
  });
  it("a spell their counters cannot take draws nothing: Harmonize does not go first against Essence Scatter alone", () => {
    const foe = [{ cardId: "island", count: 40 }, { cardId: "essence_scatter", count: 12 }];
    const r = mk("midrange", foe).openManaRead(view([...mine(12), ...blue], { hand: hand("harmonize", "rampaging_baloths"), opponentHandCount: 7 } as never), [cast(0), cast(1), pass], [2, 5, 0]);
    expect(top(r)).toBe(1);
  });
  it("the wait: a lone spell into a likely counter is held when they will likely tap low — not by an aggressive list, not when their list never taps out", () => {
    const four = lands("island", "island", "island", "island"), v = view([...mine(6), ...four], { hand: hand("rampaging_baloths"), opponentHandCount: 7 } as never), acts = [cast(0), pass];
    const taps = [{ cardId: "island", count: 24 }, { cardId: "counterspell", count: 12 }, { cardId: "flametongue_kavu", count: 24 }], never = [{ cardId: "island", count: 40 }, { cardId: "counterspell", count: 12 }];
    expect(top(mk("midrange", taps).openManaRead(v, acts, [5, 0]))).toBe(1);
    expect(top(mk("aggro", taps).openManaRead(v, acts, [5, 0]))).toBe(0);
    expect(top(mk("midrange", never).openManaRead(v, acts, [5, 0]))).toBe(0);
  });
});

describe("S79 Part 4 (on trial): the attack into open flash mana", () => {
  const mk = (foe: { cardId: string; count: number }[], trial = ["openattack"]) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: foe, temperature: 0.12, trial });
  const FOE = [{ cardId: "forest", count: 30 }, { cardId: "reapers_forerunner", count: 12 }];
  const v = (foeLands: O[], hand = 6) => view([{ id: "k", cardId: "goblin_chieftain", controller: 0 }, ...foeLands], { step: "DECLARE_ATTACKERS", opponentHandCount: hand } as never);
  const three = lands("forest", "forest", "forest");
  it("a lone Chieftain into three open Forests of a Forerunner list is worth less than into three tapped; the reading is the flash body and its chance", async () => {
    const a = mk(FOE), open = v(three), shut = v(three.map((o) => ({ ...o, tapped: true })));
    expect(a.flashBlocker(open)).toMatchObject({ body: { id: "foe_reapers_forerunner", power: 1 } }); expect(a.flashBlocker(shut)).toBeNull();
    const at = (ag: HeuristicAgent, w: GameView) => ag.scoreAttackSet(w, viewCreatures(w), 0, ["k"]);
    expect(await at(mk(FOE), open)).toBeLessThan((await at(mk(FOE), shut)) - 0.1);
    expect(await at(mk(FOE, []), open)).toBeCloseTo(await at(mk(FOE, []), shut), 6); // off the trial the mana is not read
  });
  it("a lethal swing into a Bears and a possible Forerunner: the defender's chump search sees the body on the board (it crashed when it did not)", async () => {
    const w = view([...["k", "k2", "k3"].map((id) => ({ id, cardId: "pelakka_wurm", controller: 0 as const })), { id: "b", cardId: "grizzly_bears", controller: 1 }, ...three], { step: "DECLARE_ATTACKERS", opponentHandCount: 6, life: [20, 8] } as never);
    expect(Number.isFinite(await mk(FOE).scoreAttackSet(w, viewCreatures(w), 0, ["k", "k2", "k3"]))).toBe(true);
  });
  it("the Sower's Sphinx ability is read off the table; an empty hand holds no flash body", () => {
    const sower: O = { id: "sw", cardId: "the_sower", controller: 1 };
    expect(mk([{ cardId: "island", count: 40 }]).flashBlocker(v([sower, ...lands("island", "plains", "forest", "forest", "forest")]))).toMatchObject({ body: { power: 4, toughness: 4 } });
    expect(mk(FOE).flashBlocker(v(three, 0))).toBeNull();
  });
});
