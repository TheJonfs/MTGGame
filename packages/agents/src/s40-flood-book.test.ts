import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import type { Action, ActionRequest, GameView } from "@shandalar/engine";
import { HeuristicAgent } from "./heuristic-agent.js";
import { viewCreatures } from "./combat-sim.js";

const pool = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../../data/cards")).cards;
const agent = () => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35 });

interface Obj { id: string; cardId: string; controller: 0 | 1; tapped?: boolean; power?: number; toughness?: number; cantBlock?: boolean; cantAttack?: boolean }
function mkView(o: { hand?: string[]; bf?: Obj[]; life?: [number, number]; step?: string; active?: 0 | 1; yards?: [string[], string[]]; stack?: GameView["stack"]; combat?: GameView["combat"]; librarySizes?: [number, number] }): GameView {
  const yards = o.yards ?? [[], []];
  return {
    you: 0, turn: 6, step: o.step ?? "MAIN1", activePlayer: o.active ?? 0, life: o.life ?? [20, 20], startingLife: 20,
    hand: (o.hand ?? []).map((cardId, i) => ({ objectId: `h_${cardId}_${i}`, cardId })), opponentHandCount: 3, librarySizes: o.librarySizes ?? [20, 20], mulliganCount: 0,
    combat: o.combat ?? { attackers: [], blocks: [] },
    battlefield: (o.bf ?? []).map((b) => { const d = pool.get(b.cardId)!; const c = d.types.includes("Creature"); return { id: b.id, ...(b.cantBlock ? { cantBlock: true } : {}), ...(b.cantAttack ? { cantAttack: true } : {}), cardId: b.cardId, controller: b.controller, tapped: b.tapped ?? false, damage: 0, attachedTo: null, power: c ? (b.power ?? d.power ?? 0) : null, toughness: c ? (b.toughness ?? d.toughness ?? 0) : null, keywords: [...(d.keywords ?? [])] }; }),
    stack: o.stack ?? [],
    graveyards: [yards[0], yards[1]],
    graveyardObjects: [yards[0].map((cardId, i) => ({ objectId: `g0_${cardId}_${i}`, cardId })), yards[1].map((cardId, i) => ({ objectId: `g1_${cardId}_${i}`, cardId }))],
    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }, pendingEndStepSacrifices: [], pendingCleanupReturns: [],
  } as GameView;
}
const lands = (n: number, cardId: string, controller: 0 | 1 = 0): Obj[] => Array.from({ length: n }, (_, i) => ({ id: `${cardId}_${controller}_${i}`, cardId, controller }));
const act = (objectId: string, abilityIndex: number, targets: Action extends infer A ? (A extends { targets?: infer T } ? T : never) : never = []): Action => ({ type: "activateAbility", objectId, abilityIndex, targets } as Action);
const obj = (id: string) => ({ kind: "object" as const, id });
const face = (player: 0 | 1) => ({ kind: "player" as const, player });

/** S40 (ADR-128, brief Part 3): the flood's AI pins — books 57–66. Every gate is keyed on an ability's SHAPE. */
describe("the book of shame, S40 — the flood's legends and grounds", () => {
  it("book 57 (the Bailiff): the attack trigger bounces their most valuable TAPPED creature; a 'may' whose only targets are ours is declined", async () => {
    const a = agent();
    const v = mkView({ bf: [{ id: "bailiff", cardId: "the_bailiff", controller: 0 }, { id: "angel", cardId: "serra_angel", controller: 1, tapped: true }, { id: "bear", cardId: "grizzly_bears", controller: 1, tapped: true }, { id: "mine", cardId: "man_o_war", controller: 0, tapped: true }] });
    const effects = pool.get("the_bailiff")!.abilities!.flatMap((x) => (x.kind === "triggered" ? x.effects : []));
    const req = { player: 0, purpose: "chooseTarget", actions: ["angel", "bear", "mine"].map((id) => ({ type: "chooseTriggerTargets", targets: [obj(id)] })), source: { cardId: "the_bailiff", effects } } as unknown as ActionRequest;
    expect(await a.chooseAction(v, req)).toEqual({ type: "chooseTriggerTargets", targets: [obj("angel")] });
    const onlyOurs = mkView({ bf: v.battlefield.map((b) => ({ id: b.id, cardId: b.cardId, controller: b.controller, tapped: b.tapped })), stack: [{ id: "s1", kind: "trigger", cardId: "the_bailiff", controller: 0, targets: [obj("mine")] }] });
    const opt = { player: 0, purpose: "optionalTrigger", actions: [{ type: "acceptOptional" }, { type: "declineOptional" }] } as unknown as ActionRequest;
    expect((await a.chooseAction(onlyOurs, opt)).type).toBe("declineOptional");
    const theirs = mkView({ bf: v.battlefield.map((b) => ({ id: b.id, cardId: b.cardId, controller: b.controller, tapped: b.tapped })), stack: [{ id: "s1", kind: "trigger", cardId: "the_bailiff", controller: 0, targets: [obj("angel")] }] });
    expect((await a.chooseAction(theirs, opt)).type).toBe("acceptOptional");
  });

  it("book 58 (Static Sphere): the mark goes on their best creature — never on a permanent of ours", async () => {
    const a = agent();
    const v = mkView({ bf: [{ id: "sphere", cardId: "static_sphere", controller: 0 }, { id: "mine", cardId: "serra_angel", controller: 0 }, { id: "angel", cardId: "air_elemental", controller: 1 }, { id: "bear", cardId: "grizzly_bears", controller: 1 }, ...lands(2, "island", 1)] });
    const effects = pool.get("static_sphere")!.abilities!.flatMap((x) => (x.kind === "triggered" && x.event === "ENTERS_BATTLEFIELD" ? x.effects : []));
    const req = { player: 0, purpose: "chooseTarget", actions: v.battlefield.map((b) => ({ type: "chooseTriggerTargets", targets: [obj(b.id)] })), source: { cardId: "static_sphere", effects } } as unknown as ActionRequest;
    for (let i = 0; i < 5; i++) expect(await a.chooseAction(v, req)).toEqual({ type: "chooseTriggerTargets", targets: [obj("angel")] });
  });

  it("book 59 (Sacred Helix): X for the kill beats X short of it; X for lethal beats everything; the life is priced (face at low life beats passing)", () => {
    const a = agent();
    const v = mkView({ hand: ["sacred_helix"], life: [6, 6], bf: [...lands(4, "mountain"), ...lands(4, "plains"), { id: "wurm", cardId: "pelakka_wurm", controller: 1 }] });
    const cast = (x: number, t: unknown) => a.scorePriorityAction(v, { type: "castSpell", objectId: "h_sacred_helix_0", x, targets: [t] } as Action);
    expect(cast(3, obj("wurm"))).toBeGreaterThan(cast(2, obj("wurm"))); // 7 kills the 7/7; 6 does not
    expect(cast(2, face(1))).toBeGreaterThan(cast(3, obj("wurm"))); // 6 to the face is lethal
    expect(cast(1, face(1))).toBeGreaterThan(a.scorePriorityAction(v, { type: "pass" }));
    expect(cast(1, face(0))).toBeLessThan(a.scorePriorityAction(v, { type: "pass" })); // never our own face
  });

  it("book 60 (the grounds' sinks; the Fordkeeper's pings): gated on our own turn, open at their end step; a ping that kills is always open; at their end step the ping takes a kill, else the face — never a creature it cannot kill", () => {
    const a = agent();
    const court = (step: string, active: 0 | 1) => a.scorePriorityAction(mkView({ step, active, bf: [{ id: "court", cardId: "tallyflame_court", controller: 0 }, ...lands(4, "island")] }), act("court", 2));
    expect(court("MAIN1", 0)).toBe(-Infinity);
    expect(court("END", 1)).toBeGreaterThan(-Infinity);
    const ford = (step: string, active: 0 | 1, t: unknown) => a.scorePriorityAction(mkView({ step, active, bf: [{ id: "ford", cardId: "the_fordkeeper", controller: 0 }, ...lands(4, "mountain"), { id: "lion", cardId: "savannah_lions", controller: 1 }, { id: "giant", cardId: "hill_giant", controller: 1 }] }), act("mountain_0_0", 1, [t] as never));
    expect(ford("MAIN1", 0, face(1))).toBe(-Infinity);
    expect(ford("MAIN1", 0, obj("lion"))).toBeGreaterThan(-Infinity); // the X/1 dies: any time
    expect(ford("END", 1, obj("giant"))).toBe(-Infinity);
    expect(ford("END", 1, face(1))).toBe(-Infinity); // a kill is available: the Lions first
    const noKill = mkView({ step: "END", active: 1, bf: [{ id: "ford", cardId: "the_fordkeeper", controller: 0 }, ...lands(4, "mountain"), { id: "giant", cardId: "hill_giant", controller: 1 }] });
    expect(a.scorePriorityAction(noKill, act("mountain_0_0", 1, [face(1)] as never))).toBeGreaterThan(a.scorePriorityAction(noKill, { type: "pass" })); // the burn is priced WITH the gain
    // Shevelport and Wrackroot and the Observatory.
    const shev = (step: string, active: 0 | 1) => a.scorePriorityAction(mkView({ step, active, yards: [["pacifism"], []], bf: [{ id: "shev", cardId: "shevelport", controller: 0 }, ...lands(4, "forest")] }), act("shev", 2, [obj("g0_pacifism_0")] as never));
    expect(shev("MAIN1", 0)).toBe(-Infinity);
    expect(shev("END", 1)).toBeGreaterThan(-Infinity);
    const wrack = (combat: GameView["combat"], step: string, t: string) => a.scorePriorityAction(mkView({ step, active: 1, combat, bf: [{ id: "wr", cardId: "wrackroot", controller: 0 }, ...lands(5, "island"), { id: "angel", cardId: "serra_angel", controller: 1 }, { id: "bear", cardId: "grizzly_bears", controller: 1 }] }), act("wr", 2, [obj(t)] as never));
    expect(wrack({ attackers: ["bear"], blocks: [] }, "DECLARE_ATTACKERS", "bear")).toBeGreaterThan(-Infinity); // an attacker
    expect(wrack({ attackers: [], blocks: [] }, "END", "angel")).toBeGreaterThan(-Infinity); // their best, at their end step
    expect(wrack({ attackers: [], blocks: [] }, "END", "bear")).toBe(-Infinity);
    const obs = (n: number) => a.scorePriorityAction(mkView({ bf: [{ id: "obs", cardId: "obsidian_observatory", controller: 0 }, ...lands(4, "plains"), ...Array.from({ length: n }, (_, i) => ({ id: `c${i}`, cardId: "grizzly_bears", controller: 0 as const }))] }), act("obs", 2));
    expect(obs(2)).toBe(-Infinity);
    expect(obs(3)).toBeGreaterThan(-Infinity);
  });

  it("book 61 (Isaura): −1/−1 only where it kills, at their end step or in combat; the team counters on our own main phase with three or more creatures (post-S69: or at their end step, any team)", () => {
    const a = agent();
    const base = (step: string, active: 0 | 1, extra: Obj[] = [], combat: GameView["combat"] = { attackers: [], blocks: [] }) => mkView({ step, active, combat, bf: [{ id: "isa", cardId: "isaura_the_levy", controller: 0 }, ...lands(4, "swamp"), { id: "lion", cardId: "savannah_lions", controller: 1 }, { id: "giant", cardId: "hill_giant", controller: 1 }, ...extra] });
    expect(a.scorePriorityAction(base("END", 1), act("isa", 0, [obj("lion")] as never))).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(base("END", 1), act("isa", 0, [obj("giant")] as never))).toBe(-Infinity);
    expect(a.scorePriorityAction(base("MAIN1", 0), act("isa", 0, [obj("lion")] as never))).toBe(-Infinity);
    expect(a.scorePriorityAction(base("DECLARE_BLOCKERS", 1, [], { attackers: ["lion"], blocks: [] }), act("isa", 0, [obj("lion")] as never))).toBeGreaterThan(-Infinity);
    const two: Obj[] = [{ id: "b1", cardId: "grizzly_bears", controller: 0 }];
    const three: Obj[] = [...two, { id: "b2", cardId: "grizzly_bears", controller: 0 }];
    expect(a.scorePriorityAction(base("MAIN1", 0, two), act("isa", 1))).toBe(-Infinity);
    expect(a.scorePriorityAction(base("MAIN1", 0, three), act("isa", 1))).toBeGreaterThan(-Infinity);
    // post-S69 (book 149): the counter is permanent — their end step's spare mana buys it (S40's refusal under off: teamcounters)
    expect(a.scorePriorityAction(base("END", 1, three), act("isa", 1))).toBeGreaterThan(-Infinity);
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["teamcounters"] });
    expect(old.scorePriorityAction(base("END", 1, three), act("isa", 1))).toBe(-Infinity);
  });

  it("book 62 (the Reaper): the harvest only for a lethal or near-lethal alpha, before combat; the pick is the body that makes the team biggest, never the Reaper; never down to the last body while behind", async () => {
    const a = agent();
    const snakes = (n: number, p: number): Obj[] => Array.from({ length: n }, (_, i) => ({ id: `sn${i}`, cardId: "snake_1_1_g", controller: 0 as const, power: p + (i === 0 ? 2 : 0), toughness: p + (i === 0 ? 2 : 0) }));
    const v = (life: number, n: number, p: number, step = "MAIN1", theirs: Obj[] = []) => mkView({ step, life: [20, life], bf: [{ id: "reaper", cardId: "the_reaper", controller: 0 }, ...lands(3, "forest"), ...snakes(n, p), ...theirs] });
    expect(a.scorePriorityAction(v(20, 1, 1), act("reaper", 1))).toBe(-Infinity); // 7 through against 20: short of half (S41: the rule is half)
    expect(a.scorePriorityAction(v(20, 2, 1), act("reaper", 1))).toBeGreaterThan(-Infinity); // 7 + 4: past half
    expect(a.scorePriorityAction(v(12, 4, 2), act("reaper", 1))).toBeGreaterThan(-Infinity); // the oldest snake (4) onto 4+2+2+2: lethal
    expect(a.scorePriorityAction(v(12, 4, 2, "MAIN2"), act("reaper", 1))).toBe(-Infinity); // after combat: never
    const view = v(12, 4, 2);
    const req = { player: 0, purpose: "chooseSacrifice", actions: ["reaper", "sn0", "sn1", "sn2", "sn3"].map((objectId) => ({ type: "sacrifice", objectId })), source: { cardId: "the_reaper", effects: (pool.get("the_reaper")!.abilities![1] as { effects: unknown[] }).effects } } as unknown as ActionRequest;
    expect(await a.chooseAction(view, req)).toEqual({ type: "sacrifice", objectId: "sn0" }); // the oldest (largest) snake
    const behind = mkView({ life: [20, 3], bf: [{ id: "reaper", cardId: "the_reaper", controller: 0 }, ...lands(3, "forest"), ...snakes(1, 1), { id: "t1", cardId: "hill_giant", controller: 1, tapped: true }, { id: "t2", cardId: "hill_giant", controller: 1, tapped: true }] });
    expect(a.scorePriorityAction(behind, act("reaper", 1))).toBe(-Infinity);
  });

  it("post-S71a (Chris's Bodies Snakes): the harvest is also a lifelink swing — wide into a wall of blockers it fires; the haste counts a creature cast this turn; Snakes tapped for its mana stay home", () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["harvestswing"] });
    const bears: Obj[] = [1, 2, 3, 4].map((n) => ({ id: `gb${n}`, cardId: "grizzly_bears", controller: 1 as const }));
    const snakes = (sick: boolean): Obj[] => Array.from({ length: 4 }, (_, i) => ({ id: `sn${i}`, cardId: "snake_1_1_g", controller: 0 as const, power: i === 0 ? 3 : 1, toughness: i === 0 ? 3 : 1, ...(sick ? { summoningSick: true } : {}) }));
    const v = (nLands: number, sick = false) => mkView({ life: [20, 20], bf: [{ id: "reaper", cardId: "the_reaper", controller: 0 }, ...lands(nLands, "forest"), ...snakes(sick), ...bears] });
    // the 3/3 onto the Reaper and three 1/1s: 7+4+4+4 swinging, none through four Bears, 19 life gained
    expect(a.scorePriorityAction(v(3), act("reaper", 1))).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(v(3), act("reaper", 1))).toBeGreaterThan(a.scorePriorityAction(v(3), { type: "pass" })); // taken, not merely allowed
    expect(old.scorePriorityAction(v(3), act("reaper", 1))).toBe(-Infinity); // the half-their-life rule alone holds it
    expect(a.scorePriorityAction(v(3, true), act("reaper", 1))).toBeGreaterThan(-Infinity); // sick Snakes: the pump's haste
    expect(a.scorePriorityAction(v(1), act("reaper", 1))).toBe(-Infinity); // one land: two Snakes pay, two attackers left
  });

  it("post-S71a (Chris: out of Pyroclasm and Flametongue range): Rage Cobra's counter lifts a body out of the opponent's damage reach before it piles onto one already past it; against no damage, the best body", async () => {
    const burn = [{ cardId: "pyroclasm", count: 4 }, { cardId: "flametongue_kavu", count: 4 }, { cardId: "mountain", count: 20 }];
    const mk = (deck: { cardId: string; count: number }[], off: string[] = []) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: deck, temperature: 0.35, off });
    const v = mkView({ bf: [{ id: "cobra", cardId: "rage_cobra", controller: 0, power: 6, toughness: 6 }, { id: "tok", cardId: "snake_1_1_g", controller: 0, power: 2, toughness: 2 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }] });
    const effects = (pool.get("rage_cobra")!.abilities![0] as { effects: unknown[] }).effects;
    const req = { player: 0, purpose: "chooseTarget", actions: ["cobra", "tok"].map((id) => ({ type: "chooseTriggerTargets", targets: [obj(id)] })), source: { cardId: "rage_cobra", effects } } as unknown as ActionRequest;
    expect(await mk(burn).chooseAction(v, req)).toEqual({ type: "chooseTriggerTargets", targets: [obj("tok")] }); // the 2/2 to 3/3: out of Pyroclasm
    expect(await mk(burn, ["counterreach"]).chooseAction(v, req)).toEqual({ type: "chooseTriggerTargets", targets: [obj("cobra")] });
    expect(await mk([{ cardId: "swamp", count: 17 }], ["counterspread"]).chooseAction(v, req)).toEqual({ type: "chooseTriggerTargets", targets: [obj("cobra")] });
    // Book 197 (counterspread — Chris's Bant Flash Snakes final: 48 counters on one Cobra, 50/50 behind a deathtouch blocker):
    // the 6/6 already out-sizes the Bears, so the counter builds the next body; a body the table still out-sizes takes it first
    expect(await mk([{ cardId: "swamp", count: 17 }]).chooseAction(v, req)).toEqual({ type: "chooseTriggerTargets", targets: [obj("tok")] });
    const big = mkView({ bf: [{ id: "cobra", cardId: "rage_cobra", controller: 0, power: 6, toughness: 6 }, { id: "tok", cardId: "snake_1_1_g", controller: 0, power: 2, toughness: 2 }, { id: "bw", cardId: "rampaging_baloths", controller: 1 }] });
    expect(await mk([{ cardId: "swamp", count: 17 }]).chooseAction(big, req)).toEqual({ type: "chooseTriggerTargets", targets: [obj("cobra")] }); // 6/6 against a 6/6: not yet past it
    const all = mkView({ bf: [{ id: "cobra", cardId: "rage_cobra", controller: 0, power: 9, toughness: 9 }, { id: "tok", cardId: "snake_1_1_g", controller: 0, power: 7, toughness: 7 }, { id: "bw", cardId: "rampaging_baloths", controller: 1 }] });
    expect(await mk([{ cardId: "swamp", count: 17 }]).chooseAction(all, req)).toEqual({ type: "chooseTriggerTargets", targets: [obj("tok")] }); // both past it: the smaller
  });

  it("book 63 (Meliyan; the Cobra): a blocker that dies is worth its power under her; a creature that destroys what it damages trades like deathtouch", () => {
    const a = agent();
    const mk = (withMeliyan: boolean) => mkView({ active: 1, step: "DECLARE_BLOCKERS", bf: [...(withMeliyan ? [{ id: "mel", cardId: "meliyan_the_torment", controller: 0 as const }] : []), { id: "b", cardId: "grizzly_bears", controller: 0, power: 4, toughness: 4 }, { id: "att", cardId: "pelakka_wurm", controller: 1 }] });
    const gain = (v: GameView) => { const cs = viewCreatures(v); return a.blockGain(v, cs.find((c) => c.id === "b")!, cs.find((c) => c.id === "att")!); };
    expect(gain(mk(true))).toBeGreaterThan(gain(mk(false)));
    const cobra = mkView({ active: 1, step: "DECLARE_BLOCKERS", bf: [{ id: "cobra", cardId: "voracious_cobra", controller: 0 }, { id: "att", cardId: "pelakka_wurm", controller: 1 }] });
    const cs = viewCreatures(cobra);
    expect(a.blockGain(cobra, cs.find((c) => c.id === "cobra")!, cs.find((c) => c.id === "att")!)).toBeGreaterThan(0); // first strike + the destroy: the Wurm dies, the Cobra lives
  });

  it("book 64 (the Dredger): the rebuy spends a SPARE land only, takes the dearest spell, at their end step", () => {
    const a = agent();
    const v = (n: number, hand: string[], step = "END", active: 0 | 1 = 1) => mkView({ step, active, hand, yards: [["shock", "wrath_of_god"], []], bf: [{ id: "dr", cardId: "the_dredger", controller: 0 }, ...lands(n, "island")] });
    expect(a.scorePriorityAction(v(7, ["serra_angel"]), act("dr", 0, [obj("g0_wrath_of_god_1")] as never))).toBeGreaterThan(a.scorePriorityAction(v(7, ["serra_angel"]), { type: "pass" })); // 7 > 5 + 1: taken, not merely allowed
    expect(a.scorePriorityAction(v(6, ["serra_angel"]), act("dr", 0, [obj("g0_wrath_of_god_1")] as never))).toBe(-Infinity); // no spare land
    expect(a.scorePriorityAction(v(7, ["serra_angel"]), act("dr", 0, [obj("g0_shock_0")] as never))).toBe(-Infinity); // the Wrath, not the Shock
    expect(a.scorePriorityAction(v(7, ["serra_angel"], "MAIN1", 0), act("dr", 0, [obj("g0_wrath_of_god_1")] as never))).toBe(-Infinity);
  });

  it("book 65 (the Reeve; Cairnbrand): reanimation takes the BEST creature card — in either graveyard for the Reeve; the pyre only when the card beats the cheapest body by two; the Reeve's mill at their end step, at them", () => {
    const a = agent();
    const reeve = (t: string, step = "MAIN1", active: 0 | 1 = 0) => a.scorePriorityAction(mkView({ step, active, yards: [["grizzly_bears"], ["artisan_of_kozilek", "savannah_lions"]], bf: [{ id: "reeve", cardId: "the_reeve", controller: 0 }, ...lands(6, "swamp")] }), act("reeve", 1, [obj(t)] as never));
    expect(reeve("g1_artisan_of_kozilek_0")).toBeGreaterThan(-Infinity);
    expect(reeve("g0_grizzly_bears_0")).toBe(-Infinity);
    const mill = (step: string, active: 0 | 1, p: 0 | 1) => a.scorePriorityAction(mkView({ step, active, bf: [{ id: "reeve", cardId: "the_reeve", controller: 0 }, ...lands(6, "island")] }), act("reeve", 0, [face(p)] as never));
    expect(mill("END", 1, 1)).toBeGreaterThan(-Infinity);
    expect(mill("MAIN1", 0, 1)).toBe(-Infinity);
    expect(mill("END", 1, 0)).toBeLessThan(a.scorePriorityAction(mkView({ step: "END", active: 1 }), { type: "pass" })); // self-mill: never (the evaluator cannot price the larder)
    const pyre = (yard: string, body: string) => a.scorePriorityAction(mkView({ yards: [[yard], []], bf: [{ id: "cb", cardId: "cairnbrand", controller: 0 }, ...lands(6, "swamp"), { id: "body", cardId: body, controller: 0 }] }), act("cb", 2, [obj(`g0_${yard}_0`)] as never));
    expect(pyre("pelakka_wurm", "typhoid_rats")).toBeGreaterThan(-Infinity);
    expect(pyre("grizzly_bears", "serra_angel")).toBe(-Infinity);
  });

  it("book 66 (Ovna): with her on the table an enchantment spell is a cantrip — it outscores the same cast without her by most of a card, and a creature cast gains nothing", () => {
    const a = agent();
    const v = (withOvna: boolean) => mkView({ hand: ["glorious_anthem", "grizzly_bears"], bf: [...(withOvna ? [{ id: "ovna", cardId: "ovna_the_enchantress", controller: 0 as const }] : []), ...lands(4, "plains"), { id: "c", cardId: "savannah_lions", controller: 0 }], step: "MAIN2" }); // (second main: book 198 holds a body behind a ready attacker in the first)
    const d = (card: string, i: number) => { const s = (w: boolean) => a.scorePriorityAction(v(w), { type: "castSpell", objectId: `h_${card}_${i}`, targets: [] } as Action) - a.scorePriorityAction(v(w), { type: "pass" }); return s(true) - s(false); };
    expect(d("glorious_anthem", 0)).toBeGreaterThan(0.7);
    expect(Math.abs(d("grizzly_bears", 1))).toBeLessThan(0.2);
  });

  it("book 67 (S42a, the Cinquefont — the Manafleur master's policy carries by SHAPE): the turn-one fount off five roots clears the pass by a body's worth and comes before another five-drop; a 7/7 at high life swings into three 2/2s; a second copy is never cast; a counter answers a Control Magic aimed at it", async () => {
    const a = agent();
    const roots: Obj[] = ["plains", "island", "swamp", "mountain", "forest"].map((cardId, i) => ({ id: `r${i}`, cardId, controller: 0 as const }));
    const bloom = mkView({ hand: ["the_cinquefont", "faerie_formation"], bf: roots });
    const cast = (v: GameView, id: string) => a.scorePriorityAction(v, { type: "castSpell", objectId: id, targets: [] } as Action);
    expect(cast(bloom, "h_the_cinquefont_0")).toBeGreaterThan(a.scorePriorityAction(bloom, { type: "pass" }) + 2);
    expect(cast(bloom, "h_the_cinquefont_0")).toBeGreaterThan(cast(bloom, "h_faerie_formation_1"));
    const second = mkView({ hand: ["the_cinquefont"], bf: [...roots, { id: "cf", cardId: "the_cinquefont", controller: 0 }] });
    expect(cast(second, "h_the_cinquefont_0")).toBe(-Infinity);
    const swing = mkView({ life: [50, 20], step: "DECLARE_ATTACKERS", bf: [{ id: "cf", cardId: "the_cinquefont", controller: 0 }, ...[1, 2, 3].map((n) => ({ id: `b${n}`, cardId: "grizzly_bears", controller: 1 as const }))] });
    expect(await a.scoreAttackSet(swing, viewCreatures(swing) as never, 0, ["cf"])).toBeGreaterThan(0);
    // Their Control Magic on the stack, aimed at the fount, a Counterspell in hand with the mana up: the counter outscores passing.
    const theft = mkView({ active: 1, step: "MAIN1", hand: ["counterspell"], bf: [...roots, { id: "cf", cardId: "the_cinquefont", controller: 0 }], stack: [{ id: "s1", kind: "spell", cardId: "control_magic", controller: 1, targets: [obj("cf")] }] });
    expect(a.scorePriorityAction(theft, { type: "castSpell", objectId: "h_counterspell_0", targets: [{ kind: "stackItem", id: "s1" }] } as Action)).toBeGreaterThan(a.scorePriorityAction(theft, { type: "pass" }));
  });

  it("book 68 (S42a, Time Walk): the extra turn is a play, priced by the board it buys another attack for — above passing always; above a fresh two-drop once three attackers stand; on an empty board the body comes first", () => {
    const a = agent();
    const v = (n: number) => mkView({ hand: ["time_walk", "wind_drake"], bf: [...lands(3, "island"), ...Array.from({ length: n }, (_, i) => ({ id: `c${i}`, cardId: "wind_drake", controller: 0 as const }))] });
    const walk = (n: number) => a.scorePriorityAction(v(n), { type: "castSpell", objectId: "h_time_walk_0", targets: [] } as Action);
    const drake = (n: number) => a.scorePriorityAction(v(n), { type: "castSpell", objectId: "h_wind_drake_1", targets: [] } as Action);
    for (const n of [0, 1, 3]) expect(walk(n), `${n} creatures`).toBeGreaterThan(a.scorePriorityAction(v(n), { type: "pass" }) + 1);
    expect(walk(0)).toBeLessThan(drake(0));
    expect(walk(3)).toBeGreaterThan(drake(3));
  });

  it("book 69 (post-S43, Chris: the Lions that would not swing): a 2/1 attacks into a lone 5/5 that CANNOT block (Pacified) with the opponent's hand empty — the blocker model skips a public can't-block; the same 5/5 unpacified holds the Lions home", async () => {
    const a = agent(), b = agent(); // two agents: the attack-set memo is keyed on attackers + life, not the board
    const bf = (pacified: boolean): Obj[] => [{ id: "lion", cardId: "savannah_lions", controller: 0 }, { id: "usher", cardId: "the_usher", controller: 1, ...(pacified ? { cantBlock: true, cantAttack: true } : {}) }];
    const walled = mkView({ life: [20, 20], step: "DECLARE_ATTACKERS", bf: bf(false) });
    const open = mkView({ life: [20, 20], step: "DECLARE_ATTACKERS", bf: bf(true) });
    (open as { opponentHandCount: number }).opponentHandCount = 0;
    expect(await a.scoreAttackSet(walled, viewCreatures(walled) as never, 0, ["lion"])).toBeLessThan(0); // into an untapped 5/5: the Lions die for nothing
    expect(await b.scoreAttackSet(open, viewCreatures(open) as never, 0, ["lion"])).toBeGreaterThan(0); // the wall cannot stand: two damage for free
    const req = { player: 0, purpose: "declareAttacker", actions: [{ type: "doneDeclaringAttackers" }, { type: "declareAttacker", objectId: "lion" }] } as unknown as ActionRequest;
    expect(await b.chooseAction(open, req)).toEqual({ type: "declareAttacker", objectId: "lion" });
  });
});
