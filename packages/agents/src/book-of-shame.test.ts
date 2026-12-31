import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import type { Action, ActionRequest, GameView } from "@shandalar/engine";
import { readdirSync, readFileSync } from "node:fs";
import { HeuristicAgent, RETURN_SWING } from "./heuristic-agent.js";
import { viewAbilityAt } from "./granted-view.js";
import { bounceColorChoice, predictAction } from "./view-sim.js";
import { DEFAULT_CONSTANTS } from "./evaluator.js";
import { payableBy, reserveTaps } from "./reserve.js";
import { deterrence, difficultyProfile, legendLoopNet, LOOP_GAIN_WORTH, LOOP_WORTH, objectValue } from "./evaluator.js";
import { PLANS } from "./plans.generated.js";
import { viewCreatures, type SimObject } from "./combat-sim.js";

const CARDS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../data/cards");
const pool = loadCardPool(CARDS_DIR).cards;
// S66: the cards under study (data/cards-proposed — Hallowed Rites and the Sextons) for book 140's pin
for (const f of readdirSync(join(CARDS_DIR, "../cards-proposed")).filter((x) => x.endsWith(".json"))) { const d = JSON.parse(readFileSync(join(CARDS_DIR, "../cards-proposed", f), "utf8")); pool.set(d.id, d); }

/**
 * The book of shame (ADR-049): known-dumb moves pinned as score-ordering
 * assertions over the evaluator/policy. Orderings are noise-immune by
 * design — ADR-050's softmax perturbs selection, never scores.
 */

function agent(archetype: "aggro" | "midrange" | "control" = "midrange"): HeuristicAgent {
  return new HeuristicAgent(1, pool, {
    archetype,
    opponentDecklist: [{ cardId: "swamp", count: 17 }],
    temperature: 0.35,
  });
}

interface Obj {
  id: string;
  cardId: string;
  controller: 0 | 1;
  tapped?: boolean;
  attachedTo?: string | null;
  /** S45 follow-up: entered this turn without haste (the view's flag). */
  summoningSick?: boolean;
}

function mkView(opts: {
  hand?: { objectId: string; cardId: string }[];
  battlefield?: Obj[];
  life?: [number, number];
  /** S22 playtest r3 additions: the new gates read these. */
  stack?: { id: string; kind: string; cardId: string; controller: 0 | 1 }[];
  opponentHandCount?: number;
  combat?: { attackers: string[]; blocks: { blocker: string; attacker: string }[] };
  step?: string;
  activePlayer?: 0 | 1;
  /** S25: the Cleric's library-floor pin reads it. */
  librarySizes?: [number, number];
}): GameView {
  return {
    you: 0,
    turn: 5,
    step: opts.step ?? "MAIN1",
    activePlayer: opts.activePlayer ?? 0,
    life: opts.life ?? [20, 20],
    startingLife: 20,
    hand: opts.hand ?? [],
    opponentHandCount: opts.opponentHandCount ?? 3,
    librarySizes: opts.librarySizes ?? [20, 20],
    mulliganCount: 0,
    combat: opts.combat ?? { attackers: [], blocks: [] },
    battlefield: (opts.battlefield ?? []).map((o) => {
      const def = pool.get(o.cardId)!;
      const isCreature = def.types.includes("Creature");
      return {
        id: o.id,
        cardId: o.cardId,
        controller: o.controller,
        tapped: o.tapped ?? false,
        damage: 0,
        attachedTo: o.attachedTo ?? null,
        power: isCreature ? (def.power ?? 0) : null,
        toughness: isCreature ? (def.toughness ?? 0) : null,
        keywords: [...(def.keywords ?? [])],
        ...(o.summoningSick ? { summoningSick: true } : {}),
      };
    }),
    stack: opts.stack ?? [],
    graveyards: [[], []],
    graveyardObjects: [[], []],
    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    pendingEndStepSacrifices: [], pendingCleanupReturns: [],
  };
}

describe("book of shame (permanent; ADR-049/-050 score orderings)", () => {
  it("self-Control-Magic ≈ 0 gain: own-creature steal scores below opponent steal and no better than passing", () => {
    const a = agent();
    const view = mkView({
      hand: [{ objectId: "h_cm", cardId: "control_magic" }],
      battlefield: [
        { id: "mine", cardId: "grizzly_bears", controller: 0 },
        { id: "theirs", cardId: "pelakka_wurm", controller: 1 },
      ],
    });
    const stealTheirs = a.scorePriorityAction(view, { type: "castSpell", objectId: "h_cm", targets: [{ kind: "object", id: "theirs" }] });
    const stealMine = a.scorePriorityAction(view, { type: "castSpell", objectId: "h_cm", targets: [{ kind: "object", id: "mine" }] });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    expect(stealTheirs).toBeGreaterThan(stealMine);
    expect(stealMine).toBeLessThanOrEqual(pass + 0.05);
  });

  it("re-equipping the same host ≈ 0: scores strictly below passing", () => {
    const a = agent();
    const view = mkView({
      battlefield: [
        { id: "sword", cardId: "bonesplitter", controller: 0, attachedTo: "bear" },
        { id: "bear", cardId: "grizzly_bears", controller: 0 },
      ],
    });
    const reEquip = a.scorePriorityAction(view, { type: "activateAbility", objectId: "sword", abilityIndex: 1, targets: [{ kind: "object", id: "bear" }] });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    expect(reEquip).toBeLessThan(pass);
  });

  it("burn at own face scores below every other use of the burn spell", () => {
    const a = agent("aggro");
    const view = mkView({
      hand: [{ objectId: "h_bolt", cardId: "lightning_bolt" }],
      battlefield: [
        { id: "mine", cardId: "grizzly_bears", controller: 0 },
        { id: "theirs", cardId: "centaur_courser", controller: 1 }, // S68 (burnkills): a creature the Bolt kills — a 4/4 is no longer a use of it
      ],
    });
    const bolt = (target: { kind: "object"; id: string } | { kind: "player"; player: number }) =>
      a.scorePriorityAction(view, { type: "castSpell", objectId: "h_bolt", targets: [target] });
    const ownFace = bolt({ kind: "player", player: 0 });
    expect(bolt({ kind: "player", player: 1 })).toBeGreaterThan(ownFace);
    expect(bolt({ kind: "object", id: "theirs" })).toBeGreaterThan(ownFace);
    expect(bolt({ kind: "object", id: "mine" })).toBeGreaterThan(ownFace); // even friendly fire beats your own face
  });

  it("Hymn at own head: targeted discard at yourself scores below targeting the opponent and below passing", () => {
    // S11, from Chris's playtest (seed 43, E vs D): master cast Hymn to
    // Tourach on itself. view-sim's discard case ignored the chosen target,
    // so both aims predicted the same view — an exact tie softmax coin-flips.
    const a = agent("midrange");
    const view = mkView({
      hand: [
        { objectId: "h_hymn", cardId: "hymn_to_tourach" },
        { objectId: "h_other", cardId: "swamp" },
        { objectId: "h_other2", cardId: "child_of_night" },
      ],
    });
    const hymn = (player: number) =>
      a.scorePriorityAction(view, { type: "castSpell", objectId: "h_hymn", targets: [{ kind: "player", player }] });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    expect(hymn(1)).toBeGreaterThan(hymn(0));
    expect(hymn(0)).toBeLessThan(pass);
    expect(hymn(1)).toBeGreaterThan(pass);
  });

  it("Blaze for X=0 is never a play (S13 playtest): scores −∞ below passing, while X=1 is a real option", () => {
    const a = agent("aggro");
    const view = mkView({
      hand: [{ objectId: "h_blaze", cardId: "blaze" }],
      battlefield: [{ id: "theirs", cardId: "grizzly_bears", controller: 1 }, { id: "m1", cardId: "mountain", controller: 0 }, { id: "m2", cardId: "mountain", controller: 0 }],
    });
    const zero = a.scorePriorityAction(view, { type: "castSpell", objectId: "h_blaze", x: 0, targets: [{ kind: "player", player: 1 }] });
    const one = a.scorePriorityAction(view, { type: "castSpell", objectId: "h_blaze", x: 1, targets: [{ kind: "player", player: 1 }] });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    expect(zero).toBe(-Infinity);
    expect(Number.isFinite(one)).toBe(true);
    expect(one).toBeGreaterThan(pass - 5); // a real candidate, not a dead one
  });

  it("Demonic Tutor never fetches a land while the hand holds ≥3 lands (S15 tutor policy); Growth picks the colour we need", () => {
    const a = agent("midrange");
    const view = mkView({
      hand: [{ objectId: "h1", cardId: "swamp" }, { objectId: "h2", cardId: "swamp" }, { objectId: "h3", cardId: "swamp" }, { objectId: "h4", cardId: "vampire_nighthawk" }],
      battlefield: [{ id: "l1", cardId: "swamp", controller: 0 }, { id: "l2", cardId: "swamp", controller: 0 }],
    });
    const req = {
      player: 0 as const, purpose: "searchLibrary" as const,
      actions: [{ type: "declineSearch" }, { type: "searchPick", objectId: "L1" }, { type: "searchPick", objectId: "L2" }, { type: "searchPick", objectId: "L3" }] as never[],
      revealed: [{ objectId: "L1", cardId: "swamp" }, { objectId: "L2", cardId: "typhoid_rats" }, { objectId: "L3", cardId: "nekrataal" }],
    };
    const pick = a.searchChoice(view, req as never) as { type: string; objectId?: string };
    expect(pick.type).toBe("searchPick");
    expect(pick.objectId).not.toBe("L1"); // not the land
    expect(pick.objectId).toBe("L2"); // castable soon (2 lands + 1 ≥ mv 2) beats the 4-drop
    // Growth: a Simic hand short on blue picks the Island.
    const g = mkView({ hand: [{ objectId: "h", cardId: "cloudkin_seer" }], battlefield: [{ id: "f", cardId: "forest", controller: 0 }] });
    const greq = { player: 0 as const, purpose: "searchLibrary" as const, actions: [{ type: "declineSearch" }, { type: "searchPick", objectId: "F" }, { type: "searchPick", objectId: "I" }] as never[], revealed: [{ objectId: "F", cardId: "forest" }, { objectId: "I", cardId: "island" }] };
    expect((a.searchChoice(g, greq as never) as { objectId?: string }).objectId).toBe("I");
    // Lotus is never popped proactively by the AI (S15 v1 rule).
    const lv = mkView({ battlefield: [{ id: "lotus", cardId: "black_lotus", controller: 0 }] });
    expect(a.scorePriorityAction(lv, { type: "activateAbility", objectId: "lotus", abilityIndex: 0, targets: [], color: "G" })).toBe(-Infinity);
  });

  it("chump-block into nothing has negative gain: no block beats losing the blocker for free", () => {
    const a = agent();
    const view = mkView({
      battlefield: [
        { id: "chump", cardId: "goblin_piker", controller: 0 },
        { id: "wurm", cardId: "pelakka_wurm", controller: 1 },
      ],
    });
    const chump: SimObject = { id: "chump", controller: 0, power: 2, toughness: 1, keywords: [], tapped: false, damage: 0 };
    const wurm: SimObject = { id: "wurm", controller: 1, power: 7, toughness: 7, keywords: ["trample"], tapped: false, damage: 0 };
    expect(a.blockGain(view, chump, wurm)).toBeLessThan(0);
  });

  it("deterrence (ADR-060.1): a deathtouch 1/1 facing a bigger board holds rather than attacking to die for nothing", async () => {
    const a = agent("midrange");
    const view = mkView({
      battlefield: [
        { id: "rats", cardId: "typhoid_rats", controller: 0 },
        { id: "courser", cardId: "centaur_courser", controller: 1 },
        { id: "bears", cardId: "grizzly_bears", controller: 1 },
      ],
    });
    // Attacking scores below the empty attack set (0): the rat's deterrence
    // as a stay-home deathtouch blocker exceeds its 1 unblocked damage.
    expect(await a.scoreAttackSet(view, viewCreatures(view), 0, ["rats"])).toBeLessThan(0);
    // With no opposing creatures there is nothing to deter — attack freely.
    // (Fresh agent: the sim memo keys by turn/set/life, not board — sound in
    // live play where the board is stable across one combat's declarations.)
    const open = mkView({ battlefield: [{ id: "rats", cardId: "typhoid_rats", controller: 0 }] });
    expect(await agent("midrange").scoreAttackSet(open, viewCreatures(open), 0, ["rats"])).toBeGreaterThan(0);
  });

  it("book of shame 10 (S16): the Cathartic Adept mills the OPPONENT, never its own controller — self-mill scores below passing, opponent-mill above it", () => {
    const a = agent("control");
    const view = mkView({
      // book 176: a creature's {T} mill is spent at the opponent's end step — the window this ordering is read in
      activePlayer: 1, step: "END",
      battlefield: [
        { id: "adept", cardId: "cathartic_adept", controller: 0 },
        { id: "island", cardId: "island", controller: 0 },
      ],
    });
    const millThem = a.scorePriorityAction(view, { type: "activateAbility", objectId: "adept", abilityIndex: 0, targets: [{ kind: "player", player: 1 }] });
    const millMe = a.scorePriorityAction(view, { type: "activateAbility", objectId: "adept", abilityIndex: 0, targets: [{ kind: "player", player: 0 }] });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    expect(millThem).toBeGreaterThan(millMe);
    expect(millMe).toBeLessThan(pass);
    expect(millThem).toBeGreaterThan(pass);
  });

  it("book of shame 11 (S16, Chris's playtest): at 5 life facing 3/3 + 3/3 + 1/1 with one 2/2, block a 3/3 and live — not the 1/1 for value and die", () => {
    const a = agent("midrange");
    const view = mkView({
      life: [5, 20],
      battlefield: [
        { id: "manowar", cardId: "man_o_war", controller: 0 },
        { id: "c1", cardId: "centaur_courser", controller: 1 },
        { id: "c2", cardId: "centaur_courser", controller: 1 },
        { id: "p1", cardId: "llanowar_elves", controller: 1 }, // the 1/1 — a free kill for a 2/2
      ],
    });
    const plan = a.planBlocks(view, ["c1", "c2", "p1"]);
    expect(plan).toHaveLength(1);
    expect(["c1", "c2"]).toContain(plan[0]!.attacker); // 7 − 3 = 4 < 5: live at 1; blocking the 1/1 leaves 6 — dead
    // Life 6, same board: still a Courser (5 < 6 vs 6 — dead).
    const view6 = mkView({ life: [6, 20], battlefield: view.battlefield.map((o) => ({ id: o.id, cardId: o.cardId, controller: o.controller })) });
    const plan6 = a.planBlocks(view6, ["c1", "c2", "p1"]);
    expect(plan6).toHaveLength(1);
    expect(["c1", "c2"]).toContain(plan6[0]!.attacker);
    // Not lethal (life 20): the value block (kill the Elves, survive) is the right call.
    const view20 = mkView({ life: [20, 20], battlefield: view.battlefield.map((o) => ({ id: o.id, cardId: o.cardId, controller: o.controller })) });
    expect(a.planBlocks(view20, ["c1", "c2", "p1"])[0]!.attacker).toBe("p1");
    // Two blockers, still lethal after one: both go to the big attackers.
    const view2 = mkView({ life: [4, 20], battlefield: [...view.battlefield.map((o) => ({ id: o.id, cardId: o.cardId, controller: o.controller })), { id: "bear", cardId: "grizzly_bears", controller: 0 as const }] });
    const plan2 = a.planBlocks(view2, ["c1", "c2", "p1"]);
    expect(plan2.map((b) => b.attacker).sort()).toEqual(["c1", "c2"]); // 7 − 3 − 3 = 1 < 4
  });

  it("book of shame 12 (S17): Dark Ritual into nothing is never cast; Ritual that enables a Specter this step is; Skirk Prospector's sacrifice follows the same rule", () => {
    const a = agent("midrange");
    // One Swamp, Ritual + Specter ({1}{B}{B}) in hand: Ritual enables the Specter → a play.
    const enabling = mkView({ hand: [{ objectId: "rit", cardId: "dark_ritual" }, { objectId: "spec", cardId: "hypnotic_specter" }], battlefield: [{ id: "sw", cardId: "swamp", controller: 0 }] });
    const castRitual = a.scorePriorityAction(enabling, { type: "castSpell", objectId: "rit", targets: [] });
    const pass = a.scorePriorityAction(enabling, { type: "pass" });
    expect(castRitual).toBeGreaterThan(pass);
    // Ritual with nothing to cast after it: never.
    const nothing = mkView({ hand: [{ objectId: "rit", cardId: "dark_ritual" }], battlefield: [{ id: "sw", cardId: "swamp", controller: 0 }] });
    expect(a.scorePriorityAction(nothing, { type: "castSpell", objectId: "rit", targets: [] })).toBe(-Infinity);
    // Ritual when the Specter is castable anyway (three Swamps): never — it would burn a card.
    const affordable = mkView({ hand: [{ objectId: "rit", cardId: "dark_ritual" }, { objectId: "spec", cardId: "hypnotic_specter" }], battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, { id: "s3", cardId: "swamp", controller: 0 }] });
    expect(a.scorePriorityAction(affordable, { type: "castSpell", objectId: "rit", targets: [] })).toBe(-Infinity);
    // Prospector: sacrifice a Goblin for {R} only when it enables a cast (Mountain + Prospector + a Goblin; Piker {1}{R} in hand).
    const pros = mkView({ hand: [{ objectId: "pk", cardId: "goblin_piker" }], battlefield: [{ id: "m", cardId: "mountain", controller: 0 }, { id: "pr", cardId: "skirk_prospector", controller: 0 }, { id: "rg", cardId: "raging_goblin", controller: 0 }] });
    expect(a.scorePriorityAction(pros, { type: "activateAbility", objectId: "pr", abilityIndex: 0, targets: [] })).toBeGreaterThan(a.scorePriorityAction(pros, { type: "pass" }));
    const prosIdle = mkView({ hand: [], battlefield: pros.battlefield.map((o) => ({ id: o.id, cardId: o.cardId, controller: o.controller })) });
    expect(a.scorePriorityAction(prosIdle, { type: "activateAbility", objectId: "pr", abilityIndex: 0, targets: [] })).toBe(-Infinity);
  });

  it("book of shame 13 (S17): cycling Airship Crash while a flier/artifact/enchantment is on the board is never a play; with nothing to crash it is a cantrip above passing", () => {
    const a = agent("midrange");
    const live = mkView({ hand: [{ objectId: "ac", cardId: "airship_crash" }], battlefield: [{ id: "f1", cardId: "forest", controller: 0 }, { id: "f2", cardId: "forest", controller: 0 }, { id: "wd", cardId: "wind_drake", controller: 1 }] });
    const cycleIdx = 1; // the loader appends the compiled cycling ability after the card's own abilities (Crash has none → index 0? it has none, so 0)
    void cycleIdx;
    const cycle = { type: "activateAbility" as const, objectId: "ac", abilityIndex: 0, targets: [] };
    expect(a.scorePriorityAction(live, cycle)).toBe(-Infinity);
    const dead = mkView({ hand: [{ objectId: "ac", cardId: "airship_crash" }], battlefield: [{ id: "f1", cardId: "forest", controller: 0 }, { id: "f2", cardId: "forest", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }] });
    expect(a.scorePriorityAction(dead, cycle)).toBeGreaterThan(a.scorePriorityAction(dead, { type: "pass" }));
  });

  it("book of shame 14 (S17): Aether Channeler bounces a Serra Angel, draws into an empty board, and never picks the bird over a bounce of a real threat", () => {
    const a = agent("control");
    const req = (modes: number[]) => ({ player: 0 as const, purpose: "chooseMode" as const, actions: modes.map((m) => ({ type: "chooseMode" as const, mode: m, label: ["Create a 1/1 white Bird creature token with flying", "Return another target nonland permanent to its owner's hand", "Draw a card"][m]! })) });
    const serra = mkView({ battlefield: [{ id: "ch", cardId: "aether_channeler", controller: 0 }, { id: "sa", cardId: "serra_angel", controller: 1 }] });
    expect((a.modeChoice(serra, req([0, 1, 2])) as { mode: number }).mode).toBe(1);
    const empty = mkView({ battlefield: [{ id: "ch", cardId: "aether_channeler", controller: 0 }] });
    expect((a.modeChoice(empty, req([0, 2])) as { mode: number }).mode).toBe(2);
    const chaff = mkView({ battlefield: [{ id: "ch", cardId: "aether_channeler", controller: 0 }, { id: "rg", cardId: "raging_goblin", controller: 1 }] });
    expect((a.modeChoice(chaff, req([0, 1, 2])) as { mode: number }).mode).toBe(2); // a 1/1 isn't worth the bounce
  });

  it("book of shame 15 (S18, Chris's Nighthawk game): the Aristocrat's sacrifice takes the Typhoid Rats, never the Blood Artist (an engine AND a Vampire that would get the counter)", () => {
    const a = agent("midrange");
    const src = { cardId: "indulgent_aristocrat", effects: [{ type: "addCounters" as const, kind: "+1/+1" as const, count: 1, scope: "creaturesYouControl" as const, subtype: "Vampire" }] };
    const req = (ids: string[]) => ({ player: 0 as const, purpose: "chooseSacrifice" as const, actions: ids.map((objectId) => ({ type: "sacrifice" as const, objectId })), source: src as never });
    const v = mkView({ battlefield: [{ id: "ar", cardId: "indulgent_aristocrat", controller: 0 }, { id: "ba", cardId: "blood_artist", controller: 0 }, { id: "rats", cardId: "typhoid_rats", controller: 0 }] });
    expect((a.sacrificeChoice(v, req(["ar", "ba", "rats"])) as { objectId: string }).objectId).toBe("rats");
    // Without the source (an unknown sacrifice), the Rats still beat the Artist: the engine bonus alone does it.
    expect((a.sacrificeChoice(v, { ...req(["ba", "rats"]), source: undefined } as never) as { objectId: string }).objectId).toBe("rats");
  });

  it("book of shame 16 (S18, Chris's Nighthawk game): three X/1s facing one untapped 1/1 swing (two get through) — greedy addition found nothing, the swarm search does; one lone 2/1 into the 1/1 still stays home", async () => {
    const a = agent("midrange");
    const swarm = mkView({
      life: [20, 20],
      battlefield: [
        { id: "c1", cardId: "child_of_night", controller: 0 }, // 2/1 lifelink
        { id: "c2", cardId: "child_of_night", controller: 0 },
        { id: "c3", cardId: "typhoid_rats", controller: 0 }, // 1/1 deathtouch
        { id: "ad", cardId: "cathartic_adept", controller: 1 }, // their lone 1/1
      ],
    });
    const req = (ids: string[]) => ({ player: 0 as const, purpose: "declareAttacker" as const, actions: [...ids.map((objectId) => ({ type: "declareAttacker" as const, objectId })), { type: "doneDeclaringAttackers" as const }] });
    const pick = await a.attackChoice(swarm, req(["c1", "c2", "c3"]));
    expect(pick.type).toBe("declareAttacker"); // something attacks
    // Score check: the full swarm beats staying home; a lone Child does not.
    expect(await a.scoreAttackSet(swarm, viewCreatures(swarm), 0, ["c1", "c2", "c3"])).toBeGreaterThan(0);
    expect(await a.scoreAttackSet(swarm, viewCreatures(swarm), 0, ["c1"])).toBeLessThan(0.01);
    const lone = mkView({ battlefield: [{ id: "c1", cardId: "child_of_night", controller: 0 }, { id: "ad", cardId: "cathartic_adept", controller: 1 }] });
    expect((await a.attackChoice(lone, req(["c1"]))).type).toBe("doneDeclaringAttackers");
  });

  it("book of shame 17 (S20): never pay 2 life at or below the floor — a shock at life ≤ 4 always enters tapped; at healthy life it pays exactly when the untapped source enables a cast this main phase", () => {
    const a = agent("midrange");
    const req = { player: 0 as const, purpose: "entersChoice" as const, actions: [{ type: "acceptOptional" as const }, { type: "declineOptional" as const }] };
    const board = (life: number, hand: string[], lands = 1) => {
      const v = mkView({ life: [life, 20], hand: hand.map((cardId, i) => ({ objectId: `h${i}`, cardId })), battlefield: Array.from({ length: lands }, (_, i) => ({ id: `l${i}`, cardId: "plains", controller: 0 as const })) });
      return v;
    };
    // Life 2 (the engine's minimum ask): paying is paying to 0 — never.
    expect(a.entersChoice(board(2, ["savannah_lions"]), req as never).type).toBe("declineOptional");
    // Life 4 (the floor): still no.
    expect(a.entersChoice(board(4, ["grizzly_bears"]), req as never).type).toBe("declineOptional");
    // Life 10, a two-drop in hand, one untapped land: the shock closes the gap this main → pay.
    expect(a.entersChoice(board(10, ["grizzly_bears"]), req as never).type).toBe("acceptOptional");
    // Life 10 but nothing the extra mana enables → keep the life.
    expect(a.entersChoice(board(10, ["serra_angel"]), req as never).type).toBe("declineOptional");
  });

  it("tapping an own creature with the Tactician for no benefit scores below passing", () => {
    const a = agent();
    const view = mkView({
      battlefield: [
        { id: "tact", cardId: "cunning_tactician", controller: 0 },
        { id: "bear", cardId: "grizzly_bears", controller: 0 },
        { id: "plains", cardId: "plains", controller: 0 },
      ],
    });
    const tapOwn = a.scorePriorityAction(view, { type: "activateAbility", objectId: "tact", abilityIndex: 0, targets: [{ kind: "object", id: "bear" }] });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    expect(tapOwn).toBeLessThan(pass);
  });

  // ---------- S22 playtest r3 (Chris's hard seed-42 run: the misplay cluster) ----------

  it("book of shame 18 (r3): countering your OWN spell falls off the misaim cliff; countering theirs does not", () => {
    const a = agent("control");
    const view = mkView({
      hand: [{ objectId: "h_cs", cardId: "counterspell" }],
      stack: [
        { id: "stk_mine", kind: "spell", cardId: "swords_to_plowshares", controller: 0 },
        { id: "stk_theirs", kind: "spell", cardId: "serra_angel", controller: 1 },
      ],
    });
    const counterTheirs = a.scorePriorityAction(view, { type: "castSpell", objectId: "h_cs", targets: [{ kind: "stackItem", id: "stk_theirs" }] });
    const counterMine = a.scorePriorityAction(view, { type: "castSpell", objectId: "h_cs", targets: [{ kind: "stackItem", id: "stk_mine" }] });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    expect(counterTheirs).toBeGreaterThan(counterMine);
    expect(counterMine).toBeLessThan(pass - 50); // the cliff: unreachable at any temperature
  });

  it("book of shame 19 (r3): removal at your own creature falls off the misaim cliff (Swords, Boomerang-own-Island, Mind-Rot-self)", () => {
    const a = agent();
    const view = mkView({
      hand: [
        { objectId: "h_swords", cardId: "swords_to_plowshares" },
        { objectId: "h_boom", cardId: "boomerang" },
        { objectId: "h_rot", cardId: "mind_rot" },
      ],
      battlefield: [
        { id: "mine", cardId: "grizzly_bears", controller: 0 },
        { id: "my_island", cardId: "island", controller: 0 },
        { id: "theirs", cardId: "serra_angel", controller: 1 },
        { id: "their_island", cardId: "island", controller: 1 },
      ],
    });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    const cast = (objectId: string, target: { kind: "object"; id: string } | { kind: "player"; player: 0 | 1 }) =>
      a.scorePriorityAction(view, { type: "castSpell", objectId, targets: [target] });
    // Swords: own creature is a cliff, theirs is a fine play.
    expect(cast("h_swords", { kind: "object", id: "mine" })).toBeLessThan(pass - 50);
    expect(cast("h_swords", { kind: "object", id: "theirs" })).toBeGreaterThan(pass);
    // Boomerang: our own Island (the seed-42 tempo suicide) is a cliff.
    expect(cast("h_boom", { kind: "object", id: "my_island" })).toBeLessThan(pass - 50);
    expect(cast("h_boom", { kind: "object", id: "my_island" })).toBeLessThan(cast("h_boom", { kind: "object", id: "their_island" }));
    // Mind Rot at our own head is a cliff; at theirs it is a play.
    expect(cast("h_rot", { kind: "player", player: 0 })).toBeLessThan(pass - 50);
    expect(cast("h_rot", { kind: "player", player: 1 })).toBeGreaterThan(cast("h_rot", { kind: "player", player: 0 }));
  });

  it("book of shame 20 (r3): a helpful aura on the OPPONENT's creature falls off the misaim cliff (the Rancor gift)", () => {
    const a = agent();
    const view = mkView({
      hand: [{ objectId: "h_rancor", cardId: "rancor" }],
      battlefield: [
        { id: "mine", cardId: "grizzly_bears", controller: 0 },
        { id: "theirs", cardId: "serra_angel", controller: 1 },
      ],
    });
    const onMine = a.scorePriorityAction(view, { type: "castSpell", objectId: "h_rancor", targets: [{ kind: "object", id: "mine" }] });
    const onTheirs = a.scorePriorityAction(view, { type: "castSpell", objectId: "h_rancor", targets: [{ kind: "object", id: "theirs" }] });
    const pass = a.scorePriorityAction(view, { type: "pass" });
    expect(onMine).toBeGreaterThan(onTheirs);
    expect(onTheirs).toBeLessThan(pass - 50);
  });

  it("book of shame 21 (r3): all-discard spells at an empty hand are gated at -Infinity (Duress/Mind Rot into nothing)", () => {
    const a = agent();
    const empty = mkView({
      hand: [
        { objectId: "h_duress", cardId: "duress" },
        { objectId: "h_rot", cardId: "mind_rot" },
      ],
      opponentHandCount: 0,
    });
    expect(a.scorePriorityAction(empty, { type: "castSpell", objectId: "h_duress", targets: [{ kind: "player", player: 1 }] })).toBe(-Infinity);
    expect(a.scorePriorityAction(empty, { type: "castSpell", objectId: "h_rot", targets: [{ kind: "player", player: 1 }] })).toBe(-Infinity);
    // With a card to take, the gate lifts.
    const full = mkView({ hand: [{ objectId: "h_duress", cardId: "duress" }], opponentHandCount: 2 });
    expect(a.scorePriorityAction(full, { type: "castSpell", objectId: "h_duress", targets: [{ kind: "player", player: 1 }] })).toBeGreaterThan(-Infinity);
  });

  it("book of shame 23 (S23): the Thundersnake casts only on its own MAIN1 with no wall standing — MAIN2, the opponent's turn, and a 5-toughness untapped defender all gate at -Infinity", () => {
    const a = agent("aggro");
    const base = { hand: [{ objectId: "h_snake", cardId: "thundersnake" }], battlefield: [{ id: "m1", cardId: "mountain", controller: 0 as const }, { id: "m2", cardId: "mountain", controller: 0 as const }] };
    const cast = (view: GameView) => a.scorePriorityAction(view, { type: "castSpell", objectId: "h_snake", targets: [] });
    expect(Number.isFinite(cast(mkView(base)))).toBe(true); // own MAIN1, clear road: a real play
    expect(cast(mkView({ ...base, step: "MAIN2" }))).toBe(-Infinity); // the haste evaporates at END
    expect(cast(mkView({ ...base, activePlayer: 1 }))).toBe(-Infinity); // not our turn
    // A 5/5 untapped defender eats the whole 4/1 for nothing (toughness ≥ power blanks the trample).
    const walled = mkView({ ...base, battlefield: [...base.battlefield, { id: "wall", cardId: "gallows_djinn", controller: 1 as const }] });
    expect(cast(walled)).toBe(-Infinity);
    // The same wall TAPPED cannot block: the window is open.
    const tappedWall = mkView({ ...base, battlefield: [...base.battlefield, { id: "wall", cardId: "gallows_djinn", controller: 1 as const, tapped: true }] });
    expect(Number.isFinite(cast(tappedWall))).toBe(true);
  });

  it("book of shame 24 (S23): the Gallows Djinn never attacks or blocks at life 1 (the tax is lethal); at healthy life both are priced, not banned", async () => {
    const a = agent("midrange");
    const req = { player: 0 as const, purpose: "declareAttacker" as const, actions: [{ type: "doneDeclaringAttackers" as const }, { type: "declareAttacker" as const, objectId: "djinn" }] };
    const board = (life: number) => mkView({ life: [life, 20], battlefield: [{ id: "djinn", cardId: "gallows_djinn", controller: 0 }] });
    expect((await a.attackChoice(board(1), req as never)).type).toBe("doneDeclaringAttackers"); // never
    expect((await a.attackChoice(board(20), req as never)).type).toBe("declareAttacker"); // free 5 damage, priced tax
    // Blocks: at life 1 the Djinn stands aside even against lethal-looking swarms; at 20 it eats a bear.
    const blockBoard = (life: number) => mkView({ life: [life, 20], battlefield: [{ id: "djinn", cardId: "gallows_djinn", controller: 0 }, { id: "bear", cardId: "grizzly_bears", controller: 1 }], combat: { attackers: ["bear"], blocks: [] } });
    expect(a.planBlocks(blockBoard(1), ["bear"])).toEqual([]);
    expect(a.planBlocks(blockBoard(20), ["bear"])).toEqual([{ blocker: "djinn", attacker: "bear" }]);
  });

  it("book of shame 22 (r3): Giant Growth outside combat with an empty stack is gated at -Infinity; in combat it is a real trick", () => {
    const a = agent();
    const base = {
      hand: [{ objectId: "h_gg", cardId: "giant_growth" }],
      battlefield: [
        { id: "mine", cardId: "grizzly_bears", controller: 0 as const },
        { id: "theirs", cardId: "serra_angel", controller: 1 as const },
      ],
    };
    const idle = mkView(base); // main phase, empty stack — the "maximize mana usage" waste
    expect(a.scorePriorityAction(idle, { type: "castSpell", objectId: "h_gg", targets: [{ kind: "object", id: "mine" }] })).toBe(-Infinity);
    // Combat live, our bear attacking, the blocks declared (r9: the DECLARE_BLOCKERS round): pumping it beats passing.
    const combat = mkView({ ...base, step: "DECLARE_BLOCKERS", combat: { attackers: ["mine"], blocks: [{ blocker: "theirs", attacker: "mine" }] } });
    const pumpAttacker = a.scorePriorityAction(combat, { type: "castSpell", objectId: "h_gg", targets: [{ kind: "object", id: "mine" }] });
    const pass = a.scorePriorityAction(combat, { type: "pass" });
    expect(pumpAttacker).toBeGreaterThan(pass);
    // An opponent spell on the stack lifts the gate too (the save is a legitimate window).
    const threatened = mkView({ ...base, stack: [{ id: "stk_bolt", kind: "spell", cardId: "lightning_bolt", controller: 1 }] });
    expect(a.scorePriorityAction(threatened, { type: "castSpell", objectId: "h_gg", targets: [{ kind: "object", id: "mine" }] })).toBeGreaterThan(-Infinity);
  });

  it("book of shame 54 (deploy playtest r9): a second Pacifism on a pacified creature, or a Spirit Link on one, scores below passing; a fresh Pacifism on an unenchanted creature does not; a steal aura on a pacified creature still steals", () => {
    const a = agent();
    const pass = (v: ReturnType<typeof mkView>) => a.scorePriorityAction(v, { type: "pass" });
    const cast = (v: ReturnType<typeof mkView>, card: string, host: string) => a.scorePriorityAction(v, { type: "castSpell", objectId: card, targets: [{ kind: "object", id: host }] });
    const pacified = mkView({
      hand: [{ objectId: "h_pac", cardId: "pacifism" }, { objectId: "h_link", cardId: "spirit_link" }, { objectId: "h_cm", cardId: "control_magic" }],
      battlefield: [
        { id: "plains1", cardId: "plains", controller: 0 }, { id: "plains2", cardId: "plains", controller: 0 }, { id: "island1", cardId: "island", controller: 0 }, { id: "island2", cardId: "island", controller: 0 },
        { id: "angel", cardId: "serra_angel", controller: 1 }, { id: "pac_on", cardId: "pacifism", controller: 0, attachedTo: "angel" },
        { id: "bear", cardId: "grizzly_bears", controller: 1 },
      ],
    });
    expect(cast(pacified, "h_pac", "angel")).toBeLessThan(pass(pacified)); // the same aura twice: nothing
    expect(cast(pacified, "h_link", "angel")).toBeLessThan(pass(pacified)); // a lifelink aura on a creature that cannot deal damage: nothing
    expect(cast(pacified, "h_pac", "bear")).toBeGreaterThan(pass(pacified)); // the Bears are unenchanted: a real Pacifism
    expect(cast(pacified, "h_cm", "angel")).toBeGreaterThan(pass(pacified)); // a steal takes the body, pacified or not
  });

  it("book of shame 55 (deploy playtest r9): Giant Growth at DECLARE_ATTACKERS (blocks not yet declared) is gated at -Infinity; at DECLARE_BLOCKERS it is the trick, as the attacker or the blocker; the damage step keeps the window", () => {
    const a = agent();
    const gg = { type: "castSpell" as const, objectId: "h_gg", targets: [{ kind: "object" as const, id: "mine" }] };
    const base = { hand: [{ objectId: "h_gg", cardId: "giant_growth" }], battlefield: [{ id: "mine", cardId: "grizzly_bears", controller: 0 as const }, { id: "theirs", cardId: "grizzly_bears", controller: 1 as const }, { id: "f1", cardId: "forest", controller: 0 as const }] };
    const attackersDeclared = mkView({ ...base, step: "DECLARE_ATTACKERS", combat: { attackers: ["mine"], blocks: [] } });
    expect(a.scorePriorityAction(attackersDeclared, gg)).toBe(-Infinity);
    const beginCombat = mkView({ ...base, step: "COMBAT_BEGIN", combat: { attackers: [], blocks: [] } });
    expect(a.scorePriorityAction(beginCombat, gg)).toBe(-Infinity);
    const blocked = mkView({ ...base, step: "DECLARE_BLOCKERS", combat: { attackers: ["mine"], blocks: [{ blocker: "theirs", attacker: "mine" }] } });
    expect(a.scorePriorityAction(blocked, gg)).toBeGreaterThan(a.scorePriorityAction(blocked, { type: "pass" }));
    // Their turn: their Bears attack, ours blocks — the pump on the blocker at DECLARE_BLOCKERS.
    const blocking = mkView({ ...base, step: "DECLARE_BLOCKERS", activePlayer: 1, combat: { attackers: ["theirs"], blocks: [{ blocker: "mine", attacker: "theirs" }] } });
    expect(a.scorePriorityAction(blocking, gg)).toBeGreaterThan(-Infinity);
    const damage = mkView({ ...base, step: "COMBAT_DAMAGE", combat: { attackers: ["mine"], blocks: [{ blocker: "theirs", attacker: "mine" }] } });
    expect(a.scorePriorityAction(damage, gg)).toBeGreaterThan(-Infinity);
  });

  it("book of shame 56 (deploy playtest r9): a castable Hedron Crab in hand withholds the land drop from the decision (the Crab first, then the landfall); no Crab, the land competes; the Crab already out, the land competes", () => {
    const a = agent();
    const land = { type: "playLand" as const, objectId: "h_isl" };
    const crab = { type: "castSpell" as const, objectId: "h_crab", targets: [] };
    const pass = { type: "pass" as const };
    const v = mkView({ hand: [{ objectId: "h_isl", cardId: "island" }, { objectId: "h_crab", cardId: "hedron_crab" }], battlefield: [{ id: "i1", cardId: "island", controller: 0 }] });
    expect(a.landfallFirstCandidates(v, [land, crab, pass])).toEqual([crab, pass]);
    expect(a.landfallFirstCandidates(v, [land, pass])).toBeNull(); // the Crab not castable (turn one, no mana): the land goes first
    const out = mkView({ hand: [{ objectId: "h_isl", cardId: "island" }, { objectId: "h_bolt", cardId: "lightning_bolt" }], battlefield: [{ id: "i1", cardId: "island", controller: 0 }, { id: "c1", cardId: "hedron_crab", controller: 0 }] });
    expect(a.landfallFirstCandidates(out, [land, { type: "castSpell", objectId: "h_bolt", targets: [{ kind: "player", player: 1 }] }, pass])).toBeNull();
    // Through the choice itself: forty picks never take the land while the Crab is castable.
    for (let i = 0; i < 40; i++) expect((a as unknown as { priorityChoice(v: unknown, r: unknown): { type: string } }).priorityChoice(v, { player: 0, purpose: "priority", actions: [land, crab, pass] }).type).not.toBe("playLand");
  });

  it("book of shame 29 (S27 r2, the Manafleur that never swung): a 7/7 at 35 life attacks into three 2/2s; the same 7/7 at 6 life holds (the counter-swing is the whole deterrence)", async () => {
    const a = agent("midrange");
    const board = (life: number) => mkView({
      life: [life, 20], step: "DECLARE_ATTACKERS", activePlayer: 0,
      battlefield: [{ id: "mf", cardId: "the_manafleur", controller: 0 }, { id: "b1", cardId: "grizzly_bears", controller: 1 }, { id: "b2", cardId: "grizzly_bears", controller: 1 }, { id: "b3", cardId: "grizzly_bears", controller: 1 }],
    });
    const creaturesOf = (v: GameView) => v.battlefield.filter((o) => o.power !== null).map((o) => ({ id: o.id, controller: o.controller, power: o.power!, toughness: o.toughness!, keywords: o.keywords, damage: 0 }));
    const high = board(35);
    const low = board(6);
    expect(await a.scoreAttackSet(high, creaturesOf(high) as never, 0, ["mf"])).toBeGreaterThan(0);
    expect(await a.scoreAttackSet(low, creaturesOf(low) as never, 0, ["mf"])).toBeLessThan(await a.scoreAttackSet(high, creaturesOf(high) as never, 0, ["mf"]));
  });

  it("book of shame 30 (S27 r2): a second copy of a legend we control is never cast (insurance in hand beats the legend rule); the first copy still casts", () => {
    const a = agent();
    const hand = [{ objectId: "h1", cardId: "the_manafleur" }];
    const withOne = mkView({ hand, battlefield: [{ id: "mf", cardId: "the_manafleur", controller: 0 }, ...(["plains", "island", "swamp", "mountain", "forest"] as const).map((c, i) => ({ id: `l${i}`, cardId: c, controller: 0 as const }))] });
    const withNone = mkView({ hand, battlefield: (["plains", "island", "swamp", "mountain", "forest"] as const).map((c, i) => ({ id: `l${i}`, cardId: c, controller: 0 as const })) });
    const cast = { type: "castSpell" as const, objectId: "h1", targets: [] };
    expect(a.scorePriorityAction(withOne, cast)).toBe(-Infinity);
    expect(a.scorePriorityAction(withNone, cast)).toBeGreaterThan(-Infinity);
  });

  it("book of shame 31 (S27 r2, the Witch's discipline): life-for-cards only with a thin hand, only with life to spare over the opposing board, never as a faucet", () => {
    const a = agent();
    const witch = (opts: { life: number; hand: number; oppPower: number }) => mkView({
      life: [opts.life, 20],
      hand: Array.from({ length: opts.hand }, (_, i) => ({ objectId: `h${i}`, cardId: "swamp" })),
      battlefield: [{ id: "witch", cardId: "the_jet_witch", controller: 0 }, ...Array.from({ length: opts.oppPower / 2 }, (_, i) => ({ id: `ob${i}`, cardId: "grizzly_bears", controller: 1 as const }))],
    });
    const draw = { type: "activateAbility" as const, objectId: "witch", abilityIndex: 0, targets: [] };
    expect(a.scorePriorityAction(witch({ life: 18, hand: 1, oppPower: 4 }), draw)).toBeGreaterThan(-Infinity); // thin hand, life to spare
    expect(a.scorePriorityAction(witch({ life: 18, hand: 4, oppPower: 4 }), draw)).toBe(-Infinity); // hand is stocked
    expect(a.scorePriorityAction(witch({ life: 8, hand: 1, oppPower: 6 }), draw)).toBe(-Infinity); // 6 after paying < 6 power + 3
  });

  it("book of shame 32 (S27 r2, Glare of Subdual): a tap-a-creature cost never fires on our own turn (it spends an attacker); it fires on the opponent's upkeep", () => {
    const a = agent();
    const view = (activePlayer: 0 | 1, step: string) => mkView({
      activePlayer, step,
      battlefield: [{ id: "glare", cardId: "glare_of_subdual", controller: 0 }, { id: "bear", cardId: "grizzly_bears", controller: 0 }, { id: "ob", cardId: "grizzly_bears", controller: 1 }],
    });
    const tap = { type: "activateAbility" as const, objectId: "glare", abilityIndex: 0, targets: [{ kind: "object" as const, id: "ob" }] };
    expect(a.scorePriorityAction(view(0, "MAIN1"), tap)).toBe(-Infinity);
    expect(a.scorePriorityAction(view(1, "UPKEEP"), tap)).toBeGreaterThan(-Infinity);
  });

  it("book of shame 41–44 (S30, the floor): Thought Scour mills the opponent, not us; Buried Alive waits for a reanimator in hand; the Skeleton returns on their turn, or when behind, never over a spell the mana wants; Pyroclasm holds with our Pyromancer and Elementals out and fires into their X/2s; Wood Elves takes the Breeding Pool when a blue pip waits", () => {
    const a = agent();
    // 41 Thought Scour: the opponent's library, never our own.
    const scour = mkView({ step: "END", activePlayer: 1, hand: [{ objectId: "h_ts", cardId: "thought_scour" }], battlefield: [{ id: "i1", cardId: "island", controller: 0 }] });
    expect(a.scorePriorityAction(scour, { type: "castSpell", objectId: "h_ts", targets: [{ kind: "player", player: 1 }] })).toBeGreaterThan(a.scorePriorityAction(scour, { type: "castSpell", objectId: "h_ts", targets: [{ kind: "player", player: 0 }] }));
    // 42 Buried Alive: only with Zombify (or Unearth) in hand.
    const buried = (extra: { objectId: string; cardId: string }[]) => mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_ba", cardId: "buried_alive" }, ...extra], battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, { id: "s3", cardId: "swamp", controller: 0 }] });
    const cast = { type: "castSpell" as const, objectId: "h_ba", targets: [] };
    expect(a.scorePriorityAction(buried([]), cast)).toBe(-Infinity);
    expect(a.scorePriorityAction(buried([{ objectId: "h_z", cardId: "zombify" }]), cast)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(buried([{ objectId: "h_u", cardId: "unearth" }]), cast)).toBeGreaterThan(-Infinity);
    // 43 the Skeleton: on our MAIN1 with a castable Bears wanting the mana and an even board, hold; behind, return; on their turn, return.
    const sk = (opts: { activePlayer: 0 | 1; step: string; theirs: number; hand?: { objectId: string; cardId: string }[] }) =>
      mkView({ step: opts.step, activePlayer: opts.activePlayer, hand: opts.hand ?? [], battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, ...Array.from({ length: opts.theirs }, (_, i) => ({ id: `t${i}`, cardId: "grizzly_bears", controller: 1 as const }))] });
    const ret = { type: "activateAbility" as const, objectId: "g_sk", abilityIndex: 0, targets: [] };
    const withYard = (v: GameView): GameView => ({ ...v, graveyardObjects: [[{ objectId: "g_sk", cardId: "reassembling_skeleton" }], []] , graveyards: [["reassembling_skeleton"], []] });
    expect(a.scorePriorityAction(withYard(sk({ activePlayer: 0, step: "MAIN1", theirs: 0, hand: [{ objectId: "h_c", cardId: "child_of_night" }] })), ret)).toBe(-Infinity); // the Child wants the two mana
    expect(a.scorePriorityAction(withYard(sk({ activePlayer: 0, step: "MAIN1", theirs: 2, hand: [{ objectId: "h_c", cardId: "child_of_night" }] })), ret)).toBeGreaterThan(-Infinity); // behind: the blocker
    expect(a.scorePriorityAction(withYard(sk({ activePlayer: 1, step: "END", theirs: 0, hand: [{ objectId: "h_c", cardId: "child_of_night" }] })), ret)).toBeGreaterThan(-Infinity); // their end step
    // Pyroclasm: with our Pyromancer + two Elementals out against one Bears, the sweep is a loss; against three X/2s with nothing of ours, a gain.
    const pyro = (mine: { id: string; cardId: string }[], theirs: { id: string; cardId: string }[]) =>
      mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_p", cardId: "pyroclasm" }], battlefield: [{ id: "m1", cardId: "mountain", controller: 0 }, { id: "m2", cardId: "mountain", controller: 0 }, ...mine.map((o) => ({ ...o, controller: 0 as const })), ...theirs.map((o) => ({ ...o, controller: 1 as const }))] });
    const clasm = { type: "castSpell" as const, objectId: "h_p", targets: [] };
    const ours = pyro([{ id: "yp", cardId: "young_pyromancer" }, { id: "e1", cardId: "elemental_1_1_r" }, { id: "e2", cardId: "elemental_1_1_r" }], [{ id: "b", cardId: "grizzly_bears" }]);
    expect(a.scorePriorityAction(ours, clasm)).toBeLessThan(a.scorePriorityAction(ours, { type: "pass" }));
    const theirs = pyro([], [{ id: "b1", cardId: "grizzly_bears" }, { id: "b2", cardId: "grizzly_bears" }, { id: "r1", cardId: "typhoid_rats" }]);
    expect(a.scorePriorityAction(theirs, clasm)).toBeGreaterThan(a.scorePriorityAction(theirs, { type: "pass" }));
    // 44 Wood Elves: the Pool over the Forest with a blue pip in hand.
    const req = { player: 0 as const, purpose: "searchLibrary" as const, actions: [{ type: "declineSearch" as const }, { type: "searchPick" as const, objectId: "l_f" }, { type: "searchPick" as const, objectId: "l_bp" }], revealed: [{ objectId: "l_f", cardId: "forest" }, { objectId: "l_bp", cardId: "breeding_pool" }] };
    const elves = mkView({ hand: [{ objectId: "h_cs", cardId: "counterspell" }], battlefield: [{ id: "f1", cardId: "forest", controller: 0 }, { id: "f2", cardId: "forest", controller: 0 }] });
    expect(a.searchChoice(elves, req as never)).toEqual({ type: "searchPick", objectId: "l_bp" });
  });

  it("book of shame 45 (S31, the Traumatizer — ADR-107): with a Traumatizer out the Adept attacks into an empty board and is worth more than without one; the Traumatizer is cast before a second Crab when the board has attackers; a Terror at the Traumatizer is countered rather than passed", async () => {
    const a = agent("control");
    const lands = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, cardId: "island", controller: 0 as const }));
    const theirLands = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, cardId: "forest", controller: 1 as const }));
    // The attack: 1/1 Adept into their empty board, library 20 — under the Traumatizer the swing mills two.
    const board = (trauma: boolean) => mkView({ librarySizes: [20, 20], battlefield: [...lands(4), ...theirLands(3), { id: "adept", cardId: "cathartic_adept", controller: 0 }, ...(trauma ? [{ id: "tr", cardId: "traumatizer", controller: 0 as const }] : [])] });
    const withT = await a.scoreAttackSet(board(true), viewCreatures(board(true)), 0, ["adept"]);
    const without = await agent("control").scoreAttackSet(board(false), viewCreatures(board(false)), 0, ["adept"]);
    expect(withT).toBeGreaterThan(without);
    expect(withT).toBeGreaterThan(0);
    // An attack that EMPTIES their library outscores one that does not (the win next draw).
    const thin = mkView({ librarySizes: [20, 2], battlefield: [...lands(4), ...theirLands(3), { id: "adept", cardId: "cathartic_adept", controller: 0 }, { id: "tr", cardId: "traumatizer", controller: 0 }] });
    expect(await agent("control").scoreAttackSet(thin, viewCreatures(thin), 0, ["adept"])).toBeGreaterThan(withT);
    // The cast: Traumatizer over a second Crab with two Adepts on the board and four Islands.
    const hand = mkView({ hand: [{ objectId: "h_tr", cardId: "traumatizer" }, { objectId: "h_crab", cardId: "hedron_crab" }], battlefield: [...lands(4), { id: "c1", cardId: "hedron_crab", controller: 0 }, { id: "a1", cardId: "cathartic_adept", controller: 0 }, { id: "a2", cardId: "cathartic_adept", controller: 0 }] });
    expect(a.scorePriorityAction(hand, { type: "castSpell", objectId: "h_tr", targets: [] })).toBeGreaterThan(a.scorePriorityAction(hand, { type: "castSpell", objectId: "h_crab", targets: [] }));
    // The counter: their Terror aims at our Traumatizer with two Islands up — Counterspell beats pass.
    const threat = mkView({ step: "MAIN1", activePlayer: 1, hand: [{ objectId: "h_cs", cardId: "counterspell" }], battlefield: [...lands(2), { id: "tr", cardId: "traumatizer", controller: 0 }, { id: "a1", cardId: "cathartic_adept", controller: 0 }, { id: "a2", cardId: "cathartic_adept", controller: 0 }, ...theirLands(2)], stack: [{ id: "s1", kind: "spell", cardId: "terror", controller: 1, targets: [{ kind: "object", id: "tr" }] } as never] });
    expect(a.scorePriorityAction(threat, { type: "castSpell", objectId: "h_cs", targets: [{ kind: "stackItem", id: "s1" }] })).toBeGreaterThan(a.scorePriorityAction(threat, { type: "pass" }));
  });

  it("book of shame 46 (S31, Artisan of Kozilek — R-094 word 1): the 10/9 attacks into a board of Bears and lands, holds against untapped deathtouch Rats; as the DEFENDER under annihilator the token goes first, the land last", async () => {
    const a = agent("midrange");
    const theirs = (extra: { id: string; cardId: string }[]) => mkView({ battlefield: [{ id: "art", cardId: "artisan_of_kozilek", controller: 0 }, { id: "f1", cardId: "forest", controller: 1 }, { id: "f2", cardId: "forest", controller: 1 }, { id: "f3", cardId: "forest", controller: 1 }, ...extra.map((o) => ({ ...o, controller: 1 as const }))] });
    const bears = theirs([{ id: "b", cardId: "grizzly_bears" }]);
    expect(await a.scoreAttackSet(bears, viewCreatures(bears), 0, ["art"])).toBeGreaterThan(0);
    const rats = theirs([{ id: "r", cardId: "typhoid_rats" }]);
    expect(await agent("midrange").scoreAttackSet(rats, viewCreatures(rats), 0, ["art"])).toBeLessThan(0);
    // The defender's choice: the Artisan's edict asks us — token, then Bears, never the Forest first.
    const mine = mkView({ battlefield: [{ id: "tok", cardId: "elemental_1_1_r", controller: 0 }, { id: "bear", cardId: "grizzly_bears", controller: 0 }, { id: "land", cardId: "forest", controller: 0 }, { id: "art", cardId: "artisan_of_kozilek", controller: 1 }] });
    const req = (ids: string[]) => ({ player: 0 as const, purpose: "chooseSacrifice" as const, actions: ids.map((objectId) => ({ type: "sacrifice" as const, objectId })), source: { cardId: "artisan_of_kozilek", effects: [{ type: "sacrifice" as const, who: "opponent" as const, count: 2, predicate: "permanent" as const }] } });
    expect(a.sacrificeChoice(mine, req(["tok", "bear", "land"]) as never)).toEqual({ type: "sacrifice", objectId: "tok" });
    expect(a.sacrificeChoice(mine, req(["bear", "land"]) as never)).toEqual({ type: "sacrifice", objectId: "bear" });
  });

  it("book of shame 47 (S31, Buried Alive under the Artisan): a search TO THE GRAVEYARD takes the best reanimation target — the Artisan over the Serra over the Gravedigger — where the Tutor's chooser would take the castable Gravedigger", () => {
    const a = agent("midrange");
    const view = mkView({ hand: [{ objectId: "h_z", cardId: "zombify" }], battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, { id: "s3", cardId: "swamp", controller: 0 }] });
    const actions = [{ type: "declineSearch" as const }, { type: "searchPick" as const, objectId: "l_gd" }, { type: "searchPick" as const, objectId: "l_serra" }, { type: "searchPick" as const, objectId: "l_art" }];
    const revealed = [{ objectId: "l_gd", cardId: "gravedigger" }, { objectId: "l_serra", cardId: "serra_angel" }, { objectId: "l_art", cardId: "artisan_of_kozilek" }];
    const buried = { player: 0 as const, purpose: "searchLibrary" as const, actions, revealed, source: { cardId: "buried_alive", effects: [{ type: "searchLibrary" as const, predicate: "creatureCard" as const, to: "graveyard" as const, count: 3 }] } };
    expect(a.searchChoice(view, buried as never)).toEqual({ type: "searchPick", objectId: "l_art" });
    const tutor = { player: 0 as const, purpose: "searchLibrary" as const, actions, revealed, source: { cardId: "demonic_tutor", effects: [{ type: "searchLibrary" as const, predicate: "anyCard" as const, to: "hand" as const }] } };
    expect(a.searchChoice(view, tutor as never)).toEqual({ type: "searchPick", objectId: "l_gd" });
  });

  it("book of shame 48 (S31, Zombify the Artisan): a targeted return is priced by its target — Zombify at the Artisan outscores Zombify at the Serra outscores Zombify at the Aristocrat (they used to tie at a flat 0.6)", () => {
    const a = agent("midrange");
    const yard = [{ objectId: "g_art", cardId: "artisan_of_kozilek" }, { objectId: "g_serra", cardId: "serra_angel" }, { objectId: "g_ari", cardId: "indulgent_aristocrat" }];
    const view: GameView = { ...mkView({ hand: [{ objectId: "h_z", cardId: "zombify" }], battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, { id: "s3", cardId: "swamp", controller: 0 }, { id: "s4", cardId: "swamp", controller: 0 }] }), graveyardObjects: [yard, []], graveyards: [yard.map((g) => g.cardId), []] };
    const z = (id: string) => a.scorePriorityAction(view, { type: "castSpell", objectId: "h_z", targets: [{ kind: "object", id }] });
    expect(z("g_art")).toBeGreaterThan(z("g_serra"));
    expect(z("g_serra")).toBeGreaterThan(z("g_ari"));
  });

  it("book of shame 51 (S35, the apprentice's first land): a land drop with no competing play is taken at every profile, every time — the softmax never sees it; with a castable spell beside it the choice is the softmax's", async () => {
    for (const profile of ["apprentice", "journeyman", "master"] as const) {
      const a = new HeuristicAgent(7, pool, difficultyProfile(profile, "midrange", []));
      const view = mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_pl", cardId: "plains" }, { objectId: "h_sw", cardId: "soul_warden" }], battlefield: [] });
      const req = { player: 0 as const, purpose: "priority" as const, actions: [{ type: "pass" as const }, { type: "playLand" as const, objectId: "h_pl" }] };
      for (let i = 0; i < 40; i++) expect((await a.chooseAction(view, req as never)).type, profile).toBe("playLand");
      expect(a.landOnlyCandidates(req.actions as never)).toEqual([{ type: "playLand", objectId: "h_pl" }]);
      // A competing play (a castable spell) leaves the choice to the softmax — no forcing.
      expect(a.landOnlyCandidates([{ type: "pass" }, { type: "playLand", objectId: "h_pl" }, { type: "castSpell", objectId: "h_sw", targets: [] }] as never)).toBeNull();
      // Two land drops offered: WHICH land is a real choice; passing still is not.
      expect(a.landOnlyCandidates([{ type: "pass" }, { type: "playLand", objectId: "h_pl" }, { type: "playLand", objectId: "h_pl2" }] as never)).toHaveLength(2);
      const two = mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_pl", cardId: "plains" }, { objectId: "h_pl2", cardId: "secluded_steppe" }], battlefield: [] });
      const req2 = { player: 0 as const, purpose: "priority" as const, actions: [{ type: "pass" as const }, { type: "playLand" as const, objectId: "h_pl" }, { type: "playLand" as const, objectId: "h_pl2" }] };
      for (let i = 0; i < 40; i++) expect((await a.chooseAction(two, req2 as never)).type, profile).toBe("playLand");
    }
  });

  it("book of shame 52 (S36, Thawing Glaciers): with another land in hand and no reason, the real land is played; the Glaciers is the drop as the only land, with a Crab out, or when the lands already meet the hand's curve; the fetch waits for their end step or a colour we lack", () => {
    const a = agent("control");
    const hand = (extra: { objectId: string; cardId: string }[] = []) => [{ objectId: "h_gl", cardId: "thawing_glaciers" }, { objectId: "h_is", cardId: "island" }, { objectId: "h_tr", cardId: "traumatizer" }, ...extra];
    const dropGl = { type: "playLand" as const, objectId: "h_gl" }, dropIs = { type: "playLand" as const, objectId: "h_is" };
    // No reason (an Island in hand, the Traumatizer wants four, one land out): the Island is played, the Glaciers gated.
    const plain = mkView({ step: "MAIN1", activePlayer: 0, hand: hand(), battlefield: [{ id: "i1", cardId: "island", controller: 0 }] });
    expect(a.glaciersDropGated(plain, dropGl)).toBe(true);
    expect(a.glaciersDropGated(plain, dropIs)).toBe(false);
    // The only land in hand: the Glaciers plays.
    const only = mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_gl", cardId: "thawing_glaciers" }, { objectId: "h_tr", cardId: "traumatizer" }], battlefield: [{ id: "i1", cardId: "island", controller: 0 }] });
    expect(a.glaciersDropGated(only, dropGl)).toBe(false);
    // A landfall permanent (a Crab) on our board: the Glaciers is the drop and the Island yields.
    const crab = mkView({ step: "MAIN1", activePlayer: 0, hand: hand(), battlefield: [{ id: "i1", cardId: "island", controller: 0 }, { id: "c1", cardId: "hedron_crab", controller: 0 }] });
    expect(a.glaciersDropGated(crab, dropGl)).toBe(false);
    expect(a.glaciersDropGated(crab, dropIs)).toBe(true);
    // Lands in play already meet the hand's top mana value: the drop is spare — the Glaciers.
    const spare = mkView({ step: "MAIN1", activePlayer: 0, hand: hand(), battlefield: [1, 2, 3, 4].map((i) => ({ id: `i${i}`, cardId: "island", controller: 0 as const })) });
    expect(a.glaciersDropGated(spare, dropGl)).toBe(false);
    // The activation: their end step yes; their main phase no; our turn only when a colour is lacking.
    const act = { type: "activateAbility" as const, objectId: "gl", abilityIndex: 0, targets: [] };
    const onBoard = (step: string, active: 0 | 1, handCards: { objectId: string; cardId: string }[]) => mkView({ step, activePlayer: active, hand: handCards, battlefield: [{ id: "gl", cardId: "thawing_glaciers", controller: 0 }, { id: "i1", cardId: "island", controller: 0 }, { id: "i2", cardId: "island", controller: 0 }] });
    expect(a.glaciersActivationGated(onBoard("END", 1, [{ objectId: "h_tr", cardId: "traumatizer" }]), act)).toBe(false);
    expect(a.glaciersActivationGated(onBoard("MAIN1", 1, [{ objectId: "h_tr", cardId: "traumatizer" }]), act)).toBe(true);
    expect(a.glaciersActivationGated(onBoard("MAIN1", 0, [{ objectId: "h_tr", cardId: "traumatizer" }]), act)).toBe(true); // blue is covered
    expect(a.glaciersActivationGated(onBoard("MAIN1", 0, [{ objectId: "h_rg", cardId: "rampant_growth" }]), act)).toBe(false); // green is not
  });

  it("book of shame 53 (S36, Angel of the Ruins): plainscycling with a Zombify in hand, or short on lands by turn three; never with seven lands coming and no reanimator; the ETB aims at their Control Magic on our creature before their other enchantments and never at our own", async () => {
    const a = agent("midrange");
    const cyc = { type: "activateAbility" as const, objectId: "h_an", abilityIndex: 1, targets: [] };
    const v = (hand: { objectId: string; cardId: string }[], lands: number, turn: number) => ({ ...mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_an", cardId: "angel_of_the_ruins" }, ...hand], battlefield: Array.from({ length: lands }, (_, i) => ({ id: `p${i}`, cardId: "plains", controller: 0 as const })) }), turn });
    expect(a.plainscyclingGated(v([{ objectId: "h_z", cardId: "zombify" }], 4, 5), cyc)).toBe(false); // a reanimator in hand: cycle
    // S37 Part 3: the reanimator must be able to RETURN a seven-drop — Unearth's ceiling (≤ 3) does not count.
    expect(a.plainscyclingGated(v([{ objectId: "h_u", cardId: "unearth" }], 6, 6), cyc)).toBe(true); // Unearth cannot return the Angel: hold it
    expect(a.plainscyclingGated(v([{ objectId: "h_u", cardId: "unearth" }, { objectId: "h_z", cardId: "zombify" }], 6, 6), cyc)).toBe(false); // the Zombify beside it can
    expect(a.plainscyclingGated(v([], 2, 2), cyc)).toBe(false); // two lands on turn two: cycle
    expect(a.plainscyclingGated(v([], 6, 6), cyc)).toBe(true); // six lands, no reanimator: hold the Angel
    // The gate reaches the scorer: the cycling rule above it (S17) used to answer first, and only a dead Angel cycled.
    expect(a.scorePriorityAction(v([{ objectId: "h_z", cardId: "zombify" }], 4, 5), cyc)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(v([], 2, 2), cyc)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(v([], 6, 6), cyc)).toBe(-Infinity);
    // The ETB's target choice.
    const board = mkView({ step: "MAIN1", activePlayer: 0, battlefield: [
      { id: "ours", cardId: "serra_angel", controller: 0 }, { id: "cm", cardId: "control_magic", controller: 1, attachedTo: "ours" },
      { id: "anthem", cardId: "glorious_anthem", controller: 1 }, { id: "myanthem", cardId: "glorious_anthem", controller: 0 },
    ] as never });
    const t = (ids: string[]) => ({ type: "chooseTriggerTargets" as const, targets: ids.map((id) => ({ kind: "object" as const, id })) });
    const req = { player: 0 as const, purpose: "chooseTarget" as const, actions: [t([]), t(["cm"]), t(["anthem"]), t(["myanthem"]), t(["cm", "anthem"]), t(["cm", "myanthem"]), t(["anthem", "myanthem"])], source: { cardId: "angel_of_the_ruins", effects: [{ type: "exile" as const, targetSpec: 0 }] } };
    const pick = await a.chooseAction(board, req as never);
    expect(pick).toEqual(t(["cm", "anthem"]));
  });

  it("S36 (the Collector): the name is the most-duplicated card in hand — four Crabs and a land names the Crab; the activation waits for their end step unless the hand is one card", async () => {
    const a = agent("control");
    const view = mkView({ step: "END", activePlayer: 1, hand: [1, 2, 3, 4].map((i) => ({ objectId: `c${i}`, cardId: "hedron_crab" })).concat([{ objectId: "l1", cardId: "island" }]), battlefield: [{ id: "ac", cardId: "arcane_collector", controller: 0 }, { id: "i1", cardId: "island", controller: 0 }, { id: "i2", cardId: "island", controller: 0 }] });
    const req = { player: 0 as const, purpose: "chooseName" as const, actions: [{ type: "nameCard" as const, cardId: "island", name: "Island" }, { type: "nameCard" as const, cardId: "hedron_crab", name: "Hedron Crab" }], source: { cardId: "arcane_collector", effects: [] } };
    expect(await a.chooseAction(view, req as never)).toEqual({ type: "nameCard", cardId: "hedron_crab", name: "Hedron Crab" });
    const act = { type: "activateAbility" as const, objectId: "ac", abilityIndex: 0, targets: [] };
    expect(a.collectorGated(view, act)).toBe(false); // their end step
    expect(a.collectorGated({ ...view, step: "MAIN1", activePlayer: 0 }, act)).toBe(true); // our main phase, five cards
    expect(a.collectorGated({ ...view, step: "MAIN1", activePlayer: 0, hand: [{ objectId: "c1", cardId: "hedron_crab" }] }, act)).toBe(false); // one card: every turn
  });

  it("book of shame 49 (S32, Plumecreed Escort): a flash creature waits for the opponent's end step, flashes in against a Bolt at our Traumatizer (and its trigger picks the creature under fire), and on our own turn goes only when nothing else uses the mana", async () => {
    const a = agent("control");
    const lands = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, cardId: "island", controller: 0 as const }));
    const v = (opts: { step: string; activePlayer: 0 | 1; hand?: { objectId: string; cardId: string }[]; stack?: unknown[]; extra?: { id: string; cardId: string; controller: 0 | 1 }[] }) =>
      mkView({ step: opts.step, activePlayer: opts.activePlayer, hand: [{ objectId: "h_esc", cardId: "plumecreed_escort" }, ...(opts.hand ?? [])], battlefield: [...lands(2), { id: "tr", cardId: "traumatizer", controller: 0 }, ...(opts.extra ?? [])], stack: (opts.stack ?? []) as never });
    const cast = { type: "castSpell" as const, objectId: "h_esc", targets: [] };
    expect(a.scorePriorityAction(v({ step: "MAIN1", activePlayer: 1 }), cast)).toBe(-Infinity); // their main phase, nothing to answer
    expect(a.scorePriorityAction(v({ step: "END", activePlayer: 1 }), cast)).toBeGreaterThan(-Infinity); // their end step
    expect(a.scorePriorityAction(v({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_crab", cardId: "hedron_crab" }] }), cast)).toBe(-Infinity); // our turn, the Crab wants the mana
    expect(a.scorePriorityAction(v({ step: "MAIN1", activePlayer: 0 }), cast)).toBe(-Infinity); // book 115: our turn, idle mana — it still waits for their end step
    expect(new HeuristicAgent(1, pool, { ...difficultyProfile("master", "control", []), off: ["flashend"] }).scorePriorityAction(v({ step: "MAIN1", activePlayer: 0 }), cast)).toBeGreaterThan(-Infinity); // the rule as it was (S32)
    expect(a.scorePriorityAction(v({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_crab", cardId: "hedron_crab" }], stack: [{ id: "s0", kind: "spell", cardId: "hedron_crab", controller: 0 }] }), cast)).toBe(-Infinity); // S34: our own spell on the stack is not "in response"
    // The save: their Bolt at our Traumatizer — flash in (beats pass) and the ETB aims at the Traumatizer, not the untargeted Bears.
    const bolt = { id: "s1", kind: "spell", cardId: "lightning_bolt", controller: 1, targets: [{ kind: "object", id: "tr" }] };
    const threat = v({ step: "MAIN1", activePlayer: 1, stack: [bolt], extra: [{ id: "bear", cardId: "grizzly_bears", controller: 0 }] });
    expect(a.scorePriorityAction(threat, cast)).toBeGreaterThan(a.scorePriorityAction(threat, { type: "pass" }));
    const req = { player: 0 as const, purpose: "chooseTarget" as const, actions: [{ type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id: "bear" }] }, { type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id: "tr" }] }], source: { cardId: "plumecreed_escort", effects: [{ type: "grantKeyword" as const, keyword: "hexproof" as const, target: 0, duration: "UNTIL_END_OF_TURN" as const }] } };
    expect(await a.chooseAction(threat, req as never)).toEqual({ type: "chooseTriggerTargets", targets: [{ kind: "object", id: "tr" }] });
  });

  it("book of shame 50 (S32, Diabolic Edict): never into no creatures, never into a 5/5 shielded by two Goblin tokens, never at our own face; a lone Serra is the play", () => {
    const a = agent("midrange");
    const v = (theirs: { id: string; cardId: string }[]) => mkView({ hand: [{ objectId: "h_ed", cardId: "diabolic_edict" }], battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, { id: "mine", cardId: "grizzly_bears", controller: 0 }, ...theirs.map((o) => ({ ...o, controller: 1 as const }))] });
    const at = (player: 0 | 1) => ({ type: "castSpell" as const, objectId: "h_ed", targets: [{ kind: "player" as const, player }] });
    expect(a.scorePriorityAction(v([]), at(1))).toBe(-Infinity);
    expect(a.scorePriorityAction(v([{ id: "w", cardId: "pelakka_wurm" }, { id: "g1", cardId: "goblin_1_1" }, { id: "g2", cardId: "goblin_1_1" }]), at(1))).toBe(-Infinity);
    const serra = v([{ id: "serra", cardId: "serra_angel" }]);
    expect(a.scorePriorityAction(serra, at(0))).toBe(-Infinity);
    expect(a.scorePriorityAction(serra, at(1))).toBeGreaterThan(a.scorePriorityAction(serra, { type: "pass" }));
  });

  it("book of shame 37 (S29, the Altar of Dementia): lethal mill takes the biggest body; otherwise the outlet holds unless a creature is doomed; Quill's Pelakka Wurm closes a seven-card library", () => {
    const a = agent();
    const view = (lib: number, extra: { id: string; cardId: string; controller: 0 | 1 }[] = [], stack: { id: string; kind: string; cardId: string; controller: 0 | 1; targets?: unknown[] }[] = []) =>
      mkView({ librarySizes: [30, lib], stack: stack as never, battlefield: [{ id: "altar", cardId: "altar_of_dementia", controller: 0 }, { id: "wurm", cardId: "pelakka_wurm", controller: 0 }, { id: "bear", cardId: "grizzly_bears", controller: 0 }, ...extra] });
    const mill = { type: "activateAbility" as const, objectId: "altar", abilityIndex: 0, targets: [{ kind: "player" as const, player: 1 as const }] };
    expect(a.scorePriorityAction(view(20), mill)).toBe(-Infinity); // nothing lethal, nothing dying: hold
    expect(a.scorePriorityAction(view(7), mill)).toBeGreaterThan(a.scorePriorityAction(view(7), { type: "pass" })); // the Wurm's seven empties seven
    // The chooser feeds the biggest body when it is lethal.
    const req = { player: 0 as const, purpose: "chooseSacrifice" as const, actions: [{ type: "sacrifice" as const, objectId: "bear" }, { type: "sacrifice" as const, objectId: "wurm" }], source: { cardId: "altar_of_dementia", effects: [{ type: "mill" as const, count: { ref: "sacrificedPower" as const }, who: "target" as const }] } };
    expect(a.sacrificeChoice(view(7), req as never)).toEqual({ type: "sacrifice", objectId: "wurm" });
    // A creature targeted by their Terror is cashed instead of lost.
    const doomed = view(20, [], [{ id: "s1", kind: "spell", cardId: "terror", controller: 1, targets: [{ kind: "object", id: "bear" }] }]);
    expect(a.scorePriorityAction(doomed, mill)).toBeGreaterThan(-Infinity);
    expect(a.sacrificeChoice(doomed, req as never)).toEqual({ type: "sacrifice", objectId: "bear" });
    // Post-S43 (Chris): a LONE creature under their Terror is cashed too (it was our last blocker — and it is dying
    // either way); a Pyroclasm on the stack dooms the 2/2 (the Wurm shrugs it); a Wrath dooms them all.
    const lone = mkView({ librarySizes: [30, 20], battlefield: [{ id: "altar", cardId: "altar_of_dementia", controller: 0 }, { id: "bear", cardId: "grizzly_bears", controller: 0 }, { id: "ob1", cardId: "grizzly_bears", controller: 1 }, { id: "ob2", cardId: "grizzly_bears", controller: 1 }], stack: [{ id: "s1", kind: "spell", cardId: "terror", controller: 1, targets: [{ kind: "object", id: "bear" }] }] as never });
    expect(a.scorePriorityAction(lone, mill)).toBeGreaterThan(-Infinity);
    const clasm = view(20, [], [{ id: "s1", kind: "spell", cardId: "pyroclasm", controller: 1 }]);
    expect(a.scorePriorityAction(clasm, mill)).toBeGreaterThan(-Infinity);
    expect(a.sacrificeChoice(clasm, req as never)).toEqual({ type: "sacrifice", objectId: "bear" }); // the Wurm survives two; the bear does not
    const wrath = view(20, [], [{ id: "s1", kind: "spell", cardId: "wrath_of_god", controller: 1 }]);
    expect(a.sacrificeChoice(wrath, req as never)).toEqual({ type: "sacrifice", objectId: "wurm" }); // both doomed: the biggest body mills the most
    expect(a.scorePriorityAction(view(20, [], [{ id: "s1", kind: "spell", cardId: "terror", controller: 0, targets: [{ kind: "object", id: "bear" }] }]), mill)).toBe(-Infinity); // our own spell dooms nothing
  });

  it("book of shame 38 (S29, Vael's Wrath): a board wipe with our Blood Artist out counts the drain — it outscores the same Wrath without the Artist", () => {
    const a = agent("control");
    const theirs = ["b1", "b2", "b3"].map((id) => ({ id, cardId: "grizzly_bears", controller: 1 as const }));
    const view = (artist: boolean) => mkView({ hand: [{ objectId: "h_w", cardId: "wrath_of_god" }], battlefield: [{ id: "p1", cardId: "plains", controller: 0 }, { id: "p2", cardId: "plains", controller: 0 }, { id: "p3", cardId: "plains", controller: 0 }, { id: "p4", cardId: "plains", controller: 0 }, ...(artist ? [{ id: "art", cardId: "blood_artist", controller: 0 as const }] : []), ...theirs] });
    const wrath = { type: "castSpell" as const, objectId: "h_w", targets: [] };
    expect(a.scorePriorityAction(view(true), wrath)).toBeGreaterThan(a.scorePriorityAction(view(false), wrath));
  });

  it("book of shame 39 (S29, the Wardener): the Armor goes on the hexproof Scout, not the Birds; book 40 (the Sparkwright): the Pyromancer comes down before the cheap spells it feeds", () => {
    const a = agent();
    const armor = mkView({ hand: [{ objectId: "h_a", cardId: "blanchwood_armor" }], battlefield: [{ id: "f1", cardId: "forest", controller: 0 }, { id: "f2", cardId: "forest", controller: 0 }, { id: "f3", cardId: "forest", controller: 0 }, { id: "scout", cardId: "gladecover_scout", controller: 0 }, { id: "birds", cardId: "birds_of_paradise", controller: 0 }] });
    const on = (id: string) => a.scorePriorityAction(armor, { type: "castSpell", objectId: "h_a", targets: [{ kind: "object", id }] });
    expect(on("scout")).toBeGreaterThan(on("birds"));
    const spark = mkView({ hand: [{ objectId: "h_p", cardId: "young_pyromancer" }, { objectId: "h_b", cardId: "lightning_bolt" }, { objectId: "h_s", cardId: "shock" }], battlefield: [{ id: "m1", cardId: "mountain", controller: 0 }, { id: "m2", cardId: "mountain", controller: 0 }, { id: "ob", cardId: "grizzly_bears", controller: 1 }] });
    const pyro = a.scorePriorityAction(spark, { type: "castSpell", objectId: "h_p", targets: [] });
    const boltFace = a.scorePriorityAction(spark, { type: "castSpell", objectId: "h_b", targets: [{ kind: "player", player: 1 }] });
    expect(pyro).toBeGreaterThan(boltFace);
  });

  it("S29 (the Sparkwright's Arc Mage): two damage kills a 2-toughness creature over face; one-and-one splits over two X/1s; with no creatures, the face", () => {
    const a = agent();
    const view = (theirs: { id: string; cardId: string }[]) =>
      mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_l", cardId: "forest" }], battlefield: [{ id: "arc", cardId: "arc_mage", controller: 0 }, { id: "m1", cardId: "mountain", controller: 0 }, { id: "m2", cardId: "mountain", controller: 0 }, { id: "m3", cardId: "mountain", controller: 0 }, ...theirs.map((t) => ({ ...t, controller: 1 as const }))] });
    const act = (mode: 0 | 1, targets: { kind: "object"; id: string }[] | { kind: "player"; player: 1 }[]) => ({ type: "activateAbility" as const, objectId: "arc", abilityIndex: 0, targets: targets as never, mode });
    const bears = view([{ id: "bear", cardId: "grizzly_bears" }]);
    expect(a.scorePriorityAction(bears, act(0, [{ kind: "object", id: "bear" }]))).toBeGreaterThan(a.scorePriorityAction(bears, act(0, [{ kind: "player", player: 1 }])));
    const two = view([{ id: "r1", cardId: "typhoid_rats" }, { id: "g1", cardId: "raging_goblin" }]);
    expect(a.scorePriorityAction(two, act(1, [{ kind: "object", id: "r1" }, { kind: "object", id: "g1" }]))).toBeGreaterThan(a.scorePriorityAction(two, act(0, [{ kind: "object", id: "r1" }])));
    const empty = view([]);
    // S65 (book 135): with no creature to kill, the face waits for the opponent's end step (the Mage untaps for our turn)
    expect(a.scorePriorityAction(empty, act(0, [{ kind: "player", player: 1 }]))).toBe(-Infinity);
    expect(a.scorePriorityAction({ ...empty, step: "END", activePlayer: 1 }, act(0, [{ kind: "player", player: 1 }]))).toBeGreaterThan(-Infinity);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["pingtiming"] });
    expect(old.scorePriorityAction(empty, act(0, [{ kind: "player", player: 1 }]))).toBeGreaterThan(-Infinity);
  });

  it("book of shame 136 (post-S65, Chris's Naya quarterfinal — his Helix's life became their Mentor's counters): a life-gained payoff is read by whose gain it watches; our gain is a cost while THEIR Cobra watches it", () => {
    const a = agent();
    const lands = ["mountain", "mountain", "plains", "plains", "forest", "forest"].map((cardId, i) => ({ id: `l${i}`, cardId, controller: 0 as const }));
    const v = (extra: { id: string; cardId: string; controller: 0 | 1 }[]) => mkView({ hand: [{ objectId: "hx", cardId: "sacred_helix" }, { objectId: "lu", cardId: "lumen_the_hearth_fire" }, { objectId: "sw", cardId: "soul_warden" }], battlefield: [...lands, { id: "ob", cardId: "grizzly_bears", controller: 1 }, ...extra] });
    const helix = { type: "castSpell" as const, objectId: "hx", targets: [{ kind: "object" as const, id: "ob" }], x: 2 };
    const lumen = { type: "castSpell" as const, objectId: "lu", targets: [] };
    const theirCobra = v([{ id: "rc", cardId: "rage_cobra", controller: 1 }]);
    expect(a.lifegainPayoffBonus(theirCobra, helix)).toBeCloseTo(-0.4 * 6); // the mana spent: {X}{R}{R}{W}{W} with X = 2
    expect(a.lifegainPayoffBonus(theirCobra, lumen)).toBeCloseTo(-0.6);
    expect(a.scorePriorityAction(theirCobra, helix)).toBeLessThan(a.scorePriorityAction(v([]), helix));
    // Our own Cobra watches THEIR gain: our Lumen is no longer paid for it; Vitalist (ours, on our gain) still pays.
    expect(a.lifegainPayoffBonus(v([{ id: "rc", cardId: "rage_cobra", controller: 0 }]), lumen)).toBe(0);
    expect(a.lifegainPayoffBonus(v([{ id: "vt", cardId: "vitalist", controller: 0 }]), helix)).toBeCloseTo(0.4 * 6);
    expect(a.lifegainPayoffBonus(v([{ id: "vt", cardId: "vitalist", controller: 1 }]), helix)).toBe(0); // their Vitalist watches their own gain
    // Both sides' payoffs: they cancel. The old pilot: our Cobra paid our Lumen; their Cobra cost nothing.
    expect(a.lifegainPayoffBonus(v([{ id: "vt", cardId: "vitalist", controller: 0 }, { id: "rc", cardId: "rage_cobra", controller: 1 }]), lumen)).toBe(0);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["cobrafeed"] });
    expect(old.lifegainPayoffBonus(v([{ id: "rc", cardId: "rage_cobra", controller: 0 }]), lumen)).toBeCloseTo(0.6);
    expect(old.lifegainPayoffBonus(theirCobra, helix)).toBe(0);
  });

  it("post-S65 (Foxglove Dose, R-112; book 137): the predictor reads the kill after the pump; their three-power creature is the target; their one-power one is refused (1 + 3 = 4), our own Courser is not pumped", () => {
    const a = agent();
    const v = (extra: Parameters<typeof mkView>[0] = {}) => mkView({ hand: [{ objectId: "fd", cardId: "foxglove_dose" }], battlefield: [{ id: "m1", cardId: "mountain", controller: 0 }, { id: "m2", cardId: "mountain", controller: 0 }, { id: "oc", cardId: "centaur_courser", controller: 1 }, { id: "ob", cardId: "llanowar_elves", controller: 1 }, { id: "mc", cardId: "centaur_courser", controller: 0 }, { id: "mb", cardId: "llanowar_elves", controller: 0 }], ...extra });
    const at = (id: string) => ({ type: "castSpell" as const, objectId: "fd", targets: [{ kind: "object" as const, id }] });
    const base = v();
    expect(a.scorePriorityAction(base, at("oc"))).toBeGreaterThan(a.scorePriorityAction(base, { type: "pass" })); // removal
    expect(a.scorePriorityAction(base, at("oc"))).toBeGreaterThan(a.scorePriorityAction(base, at("ob")));
    // Book 137: +3 power to their Elves and nothing else — refused outright (it sat under passing, but a held instant
    // meets many windows); the old pilot only scored it lower.
    expect(a.scorePriorityAction(base, at("ob"))).toBe(-Infinity);
    expect(a.scorePriorityAction({ ...base, step: "UPKEEP" }, at("ob"))).toBe(-Infinity);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["misfire"] });
    expect(old.scorePriorityAction(base, at("ob"))).toBeGreaterThan(-Infinity);
    expect(old.scorePriorityAction(base, at("ob"))).toBeLessThan(old.scorePriorityAction(base, { type: "pass" }));
    // In combat, our attacking Courser would die to its own pump; our attacking Elves are pumped and live.
    const combat = v({ step: "DECLARE_BLOCKERS", combat: { attackers: ["mc", "mb"], blocks: [] } });
    // The trick (book 137's aim, on trial): in combat on our one-power attacker; never past the line, never idle.
    const t = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), trial: ["conditionaim"] });
    expect(t.scorePriorityAction(combat, at("mc"))).toBe(-Infinity); // 3 + 3: our own Courser would die
    expect(t.scorePriorityAction(combat, at("mb"))).toBeGreaterThan(t.scorePriorityAction(combat, { type: "pass" }) - 50); // the trick: no misaim cliff
    expect(t.scorePriorityAction(base, at("mb"))).toBe(-Infinity); // outside combat the pump evaporates
    expect(a.scorePriorityAction(combat, at("mb"))).toBeLessThan(a.scorePriorityAction(combat, { type: "pass" }) - 50); // by default: the misaim cliff
  });

  it("book of shame 138 (post-S65, Tidal Shackle): the stun is spent on their attacker before attacks, on their blocker before ours, or in answer — no other window", () => {
    const a = agent();
    const v = (o: Parameters<typeof mkView>[0] = {}, extra: Obj[] = []) => mkView({ battlefield: [{ id: "sh", cardId: "tidal_shackle", controller: 0 }, { id: "oc", cardId: "centaur_courser", controller: 1 }, ...extra], ...o });
    const act = { type: "activateAbility" as const, objectId: "sh", abilityIndex: 0, targets: [{ kind: "object" as const, id: "oc" }] };
    const ok = (x: GameView) => a.scorePriorityAction(x, act) > -Infinity;
    expect(ok(v({ activePlayer: 1, step: "UPKEEP" }))).toBe(true); // their turn, before attacks
    expect(ok(v({ activePlayer: 1, step: "COMBAT_BEGIN" }))).toBe(true);
    expect(ok(v({ activePlayer: 1, step: "DECLARE_BLOCKERS" }))).toBe(false); // it is attacking already (CR 506.4)
    expect(ok(v({ activePlayer: 1, step: "END" }))).toBe(false);
    const bear: Obj = { id: "mb", cardId: "grizzly_bears", controller: 0 };
    expect(ok(v({ activePlayer: 0, step: "MAIN1" }, [bear]))).toBe(true); // our turn: their blocker, our attacker ready
    expect(ok(v({ activePlayer: 0, step: "MAIN1" }))).toBe(false); // no attacker of ours
    expect(ok(v({ activePlayer: 0, step: "MAIN2" }, [bear]))).toBe(false);
    expect(ok(mkView({ activePlayer: 1, step: "UPKEEP", battlefield: [{ id: "sh", cardId: "tidal_shackle", controller: 0 }, { id: "oc", cardId: "centaur_courser", controller: 1, tapped: true }] }))).toBe(false); // already tapped
    // Amended: the best of the role, power two or more; on our turn, a creature that can block one of ours.
    expect(ok(v({ activePlayer: 1, step: "UPKEEP" }, [{ id: "ow", cardId: "pelakka_wurm", controller: 1 }]))).toBe(false); // the Wurm is the attacker to stop
    expect(ok(mkView({ activePlayer: 1, step: "UPKEEP", battlefield: [{ id: "sh", cardId: "tidal_shackle", controller: 0 }, { id: "oc", cardId: "llanowar_elves", controller: 1 }] }))).toBe(false); // a 1/1 is not worth the card
    const hawk: Obj = { id: "mh", cardId: "wind_drake", controller: 0 };
    expect(ok(v({ activePlayer: 0, step: "MAIN1" }, [hawk]))).toBe(false); // our attack flies; their Courser cannot block it
    const answered = v({ activePlayer: 1, step: "END", stack: [{ id: "s1", kind: "spell", cardId: "abrade", controller: 1, targets: [{ kind: "object", id: "sh" }] }] as never });
    expect(ok(answered)).toBe(true); // in answer to their removal of the Shackle
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["stuntiming"] });
    expect(old.scorePriorityAction(v({ activePlayer: 1, step: "END" }), act)).toBeGreaterThan(-Infinity);
  });

  it("book of shame 139 (post-S65, Chris's Open run): no swing that hands them a lethal crackback — the Nighthawk stays home before a 13/13, the 1/1 before exactly seven", async () => {
    const a = agent();
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["crackback"] });
    // Game 12: the pilot at 10 with its only creature, a Nighthawk; Chris's Rage Cobra 13/13 (counters).
    const g12 = mkView({ step: "DECLARE_ATTACKERS", activePlayer: 0, life: [10, 14], battlefield: [{ id: "nh", cardId: "vampire_nighthawk", controller: 0 }, { id: "rc", cardId: "rage_cobra", controller: 1 }] });
    for (const o of g12.battlefield) if (o.id === "rc") { o.power = 13; o.toughness = 13; }
    expect(a.crackbackLethal(g12, ["nh"], { dead: new Set(), playerDamage: [-2, 2] })).toBe(true); // 10 + 2 lifelink = 12 against 13
    expect(a.crackbackLethal(g12, [], null)).toBe(false); // home, the Nighthawk chumps the Cobra
    expect(await a.scoreAttackSet(g12, viewCreatures(g12), 0, ["nh"])).toBeLessThan(0);
    expect(await old.scoreAttackSet(g12, viewCreatures(g12), 0, ["nh"])).toBeGreaterThan(await a.scoreAttackSet(g12, viewCreatures(g12), 0, ["nh"]));
    // Game 17: at 7 with a 1/1; Manaba 1/1, Rage Cobra 3/3 and Elvish Visionary 3/3 across — exactly seven.
    const g17 = mkView({ step: "DECLARE_ATTACKERS", activePlayer: 0, life: [7, 14], battlefield: [{ id: "ac", cardId: "arcane_collector", controller: 0 }, { id: "mn", cardId: "manaba", controller: 1 }, { id: "rc", cardId: "rage_cobra", controller: 1 }, { id: "ev", cardId: "elvish_visionary", controller: 1 }] });
    for (const o of g17.battlefield) if (o.id === "rc" || o.id === "ev") { o.power = 3; o.toughness = 3; }
    expect(a.crackbackLethal(g17, ["ac"], { dead: new Set(), playerDamage: [0, 1] })).toBe(true);
    expect(a.crackbackLethal(g17, [], null)).toBe(false);
    // Not a refusal of every attack: at 20 the same swing is free; and a swing that wins is taken whatever comes back.
    expect(a.crackbackLethal({ ...g17, life: [20, 14] }, ["ac"], { dead: new Set(), playerDamage: [0, 1] })).toBe(false);
    const wins = { ...g17, life: [7, 1] as [number, number], battlefield: g17.battlefield.map((o) => (o.controller === 1 ? { ...o, tapped: true } : o)) };
    expect(await a.scoreAttackSet(wins, viewCreatures(wins), 0, ["ac"])).toBeGreaterThan(500); // they untap to a lethal swing — but they are dead first
    // A flier their ground board cannot block does not count as a blocker we keep — and a ground blocker cannot stop their flier.
    const air = mkView({ step: "DECLARE_ATTACKERS", activePlayer: 0, life: [4, 20], battlefield: [{ id: "gb", cardId: "grizzly_bears", controller: 0 }, { id: "wd", cardId: "wind_drake", controller: 1 }, { id: "w2", cardId: "wind_drake", controller: 1 }] });
    expect(a.crackbackLethal(air, [], null)).toBe(true); // two Drakes over a Bear: four — dead either way, so no penalty
  });

  it("post-S65 (R-114, an Aura entering attached — pinned as it stands): Pacifism's host is their best creature, Rancor's ours; an Aura with no host is worth nothing to return, Pacifism before a small body when they have a threat", async () => {
    const a = agent();
    const board = mkView({ battlefield: [{ id: "mb", cardId: "grizzly_bears", controller: 0 }, { id: "ow", cardId: "pelakka_wurm", controller: 1 }, { id: "ob", cardId: "grizzly_bears", controller: 1 }] });
    const req = (cardId: string) => ({ player: 0 as const, purpose: "chooseAttachHost" as const, source: { cardId, effects: [] }, actions: ["mb", "ow", "ob"].map((objectId) => ({ type: "chooseAttachHost" as const, objectId })) });
    expect((a.attachHostChoice(board, req("pacifism") as never) as { objectId: string }).objectId).toBe("ow");
    expect((a.attachHostChoice(board, req("rancor") as never) as { objectId: string }).objectId).toBe("mb");
    expect(a.auraReturnWorth(mkView({ battlefield: [] }), "pacifism")).toBeLessThan(0);
    expect(a.auraReturnWorth(board, "pacifism")).toBeGreaterThan(a.auraReturnWorth(mkView({ battlefield: [{ id: "mb", cardId: "grizzly_bears", controller: 0 }, { id: "ob", cardId: "grizzly_bears", controller: 1 }] }), "pacifism"));
    // The Mentor's pick from the graveyard: Pacifism over a Savannah Lions while their Wurm stands; the Lions with no creature of theirs.
    const pick = async (bf: Obj[]) => {
      const v = { ...mkView({ battlefield: bf }), graveyardObjects: [[{ objectId: "gp", cardId: "pacifism" }, { objectId: "gl", cardId: "savannah_lions" }], []] } as unknown as GameView;
      const r = { player: 0 as const, purpose: "chooseTarget" as const, source: { cardId: "karmic_mentor", effects: [{ type: "returnFromGraveyard" as const, target: 0, to: "battlefield" as const }] }, actions: ["gp", "gl"].map((id) => ({ type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id }] })) };
      return ((await a.chooseAction(v, r as never)) as { targets: { id: string }[] }).targets[0]!.id;
    };
    expect(await pick([{ id: "mb", cardId: "grizzly_bears", controller: 0 }, { id: "ow", cardId: "pelakka_wurm", controller: 1 }])).toBe("gp");
    expect(await pick([{ id: "mb", cardId: "grizzly_bears", controller: 0 }])).toBe("gl");
  });

  it("book of shame 140 (S66, R-115 — Hallowed Rites and the Sexton): a hallowing answers a return on its target; a tap Sexton is spent at their end step; a one-shot is kept against a list that reanimates", () => {
    const reanimating = new HeuristicAgent(1, pool, difficultyProfile("master", "midrange", [{ cardId: "zombify", count: 4 }, { cardId: "swamp", count: 56 }]));
    const fair = new HeuristicAgent(2, pool, difficultyProfile("master", "midrange", [{ cardId: "grizzly_bears", count: 4 }, { cardId: "forest", count: 56 }]));
    const lands = [{ id: "p1", cardId: "plains", controller: 0 as const }, { id: "p2", cardId: "plains", controller: 0 as const }];
    const yard = (v: GameView): GameView => ({ ...v, graveyardObjects: [[], [{ objectId: "gw", cardId: "pelakka_wurm" }, { objectId: "gb", cardId: "grizzly_bears" }]], graveyards: [[], ["pelakka_wurm", "grizzly_bears"]] });
    const rites = (id: string) => ({ type: "castSpell" as const, objectId: "hr", targets: [{ kind: "object" as const, id }] });
    const tap = (id: string) => ({ type: "activateAbility" as const, objectId: "sx", abilityIndex: 0, targets: [{ kind: "object" as const, id }] });
    // their Zombify aimed at the Wurm: the Rites on the Wurm, never the Bear; the answer is worth the Wurm
    const zomb = yard(mkView({ step: "MAIN1", activePlayer: 1, hand: [{ objectId: "hr", cardId: "hallowed_rites" }], battlefield: lands, stack: [{ id: "z", kind: "spell", cardId: "zombify", controller: 1, targets: [{ kind: "object", id: "gw" }] }] as never }));
    expect(reanimating.hallowGated(zomb, rites("gw"))).toBe(false);
    expect(reanimating.hallowGated(zomb, rites("gb"))).toBe(true);
    expect(reanimating.hallowAnswerBonus(zomb, rites("gw"))).toBeGreaterThan(0);
    expect(reanimating.scorePriorityAction(zomb, rites("gw"))).toBeGreaterThan(reanimating.scorePriorityAction(zomb, { type: "pass" }));
    // nothing aimed: the Rites are kept against a reanimator; cast at their end step for the Spirit against a fair list
    const quiet = (step: string, active: 0 | 1) => yard(mkView({ step, activePlayer: active, hand: [{ objectId: "hr", cardId: "hallowed_rites" }], battlefield: lands }));
    expect(reanimating.hallowGated(quiet("END", 1), rites("gb"))).toBe(true); // a Bear is not worth the answer
    expect(reanimating.hallowGated(quiet("END", 1), rites("gw"))).toBe(false); // amended: the Wurm is (worth four or more)
    expect(reanimating.hallowGated(quiet("MAIN1", 0), rites("gw"))).toBe(true); // and only at their end step
    expect(fair.hallowGated(quiet("END", 1), rites("gw"))).toBe(false);
    expect(fair.hallowGated(quiet("MAIN1", 0), rites("gw"))).toBe(true);
    // the tap Sexton: at their end step on their best creature card (the Wurm), not the Bear, and not in our main
    const sx = (step: string, active: 0 | 1) => yard(mkView({ step, activePlayer: active, battlefield: [...lands, { id: "sx", cardId: "sexton_tap", controller: 0 }] }));
    expect(reanimating.hallowGated(sx("END", 1), tap("gw"))).toBe(false);
    expect(reanimating.hallowGated(sx("END", 1), tap("gb"))).toBe(true);
    expect(reanimating.hallowGated(sx("MAIN1", 0), tap("gw"))).toBe(true);
    expect(reanimating.scorePriorityAction(sx("END", 1), tap("gw"))).toBeGreaterThan(reanimating.scorePriorityAction(sx("END", 1), { type: "pass" })); // amended: the denial and the life are counted
    const off = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["hallow"] });
    expect(off.hallowGated(sx("MAIN1", 0), tap("gb"))).toBe(false);
  });

  it("book of shame 35 (S28, Spirit Link — the neutralizer fork): on our best evasive creature by default; on THEIR biggest when it out-powers ours", () => {
    const a = agent();
    const view = (ours: { id: string; cardId: string }[], theirs: { id: string; cardId: string }[]) =>
      mkView({ hand: [{ objectId: "h_sl", cardId: "spirit_link" }], battlefield: [{ id: "p1", cardId: "plains", controller: 0 }, ...ours.map((o) => ({ ...o, controller: 0 as const })), ...theirs.map((o) => ({ ...o, controller: 1 as const }))] });
    const cast = (id: string) => ({ type: "castSpell" as const, objectId: "h_sl", targets: [{ kind: "object" as const, id }] });
    // Our 2/2 flyer vs their 2/2: ours.
    const even = view([{ id: "hawk", cardId: "wind_drake" }], [{ id: "bear", cardId: "grizzly_bears" }]);
    expect(a.scorePriorityAction(even, cast("hawk"))).toBeGreaterThan(a.scorePriorityAction(even, cast("bear")));
    // Their 4/4 vs our 2/2: theirs — the damage it deals heals us.
    const outgunned = view([{ id: "bear", cardId: "grizzly_bears" }], [{ id: "baloth", cardId: "rumbling_baloth" }]);
    expect(a.scorePriorityAction(outgunned, cast("baloth"))).toBeGreaterThan(a.scorePriorityAction(outgunned, cast("bear")));
    expect(a.scorePriorityAction(outgunned, cast("baloth"))).toBeGreaterThan(-Infinity); // neutral to rule 8: no misaim cliff
  });

  it("book of shame 36 (S28, Brainstorm's window): a draw-only instant waits for the opponent's end step or a spell to answer — never our own main phase", () => {
    const a = agent();
    const view = (step: string, activePlayer: 0 | 1, stack: { id: string; kind: string; cardId: string; controller: 0 | 1 }[] = []) =>
      mkView({ step, activePlayer, stack, hand: [{ objectId: "h_bs", cardId: "brainstorm" }], battlefield: [{ id: "i1", cardId: "island", controller: 0 }] });
    const cast = { type: "castSpell" as const, objectId: "h_bs", targets: [] };
    expect(a.scorePriorityAction(view("MAIN1", 0), cast)).toBe(-Infinity);
    expect(a.scorePriorityAction(view("MAIN2", 0), cast)).toBe(-Infinity);
    expect(a.scorePriorityAction(view("DECLARE_ATTACKERS", 1), cast)).toBe(-Infinity);
    expect(a.scorePriorityAction(view("END", 1), cast)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(view("MAIN1", 1, [{ id: "s1", kind: "spell", cardId: "grizzly_bears", controller: 1 }]), cast)).toBeGreaterThan(-Infinity); // in response
    // S34 (the second S28 erratum): our OWN spell on the stack on our own turn is not a window.
    expect(a.scorePriorityAction(view("MAIN1", 0, [{ id: "s2", kind: "spell", cardId: "hedron_crab", controller: 0 }]), cast)).toBe(-Infinity);
  });

  it("S28 (ADR-096, the Heart's roots + the sixty): the master casts a turn-one Manafleur off five roots and nothing else; Disenchant never points at its own law (the misaim cliff); Prey Upon with the flower prices as removal", () => {
    const a = agent("midrange");
    // Five roots, the flower in hand, no other land: the cast is offered and clears the pass by a body's worth.
    const roots = ["plains", "island", "swamp", "mountain", "forest"].map((cardId, i) => ({ id: `r${i}`, cardId, controller: 0 as const }));
    const bloom = mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_mf", cardId: "the_manafleur" }], battlefield: roots });
    const cast = { type: "castSpell" as const, objectId: "h_mf", targets: [] };
    const castScore = a.scorePriorityAction(bloom, cast);
    expect(castScore).toBeGreaterThan(-Infinity);
    expect(castScore).toBeGreaterThan(a.scorePriorityAction(bloom, { type: "pass" }) + 2);
    // The flower FIRST: beside another five-drop in hand (heart-sim seed 510 bloomed a turn late behind Faerie Formation), the law engine outprices the body-only cast.
    const crowded = mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_mf", cardId: "the_manafleur" }, { objectId: "h_ff", cardId: "faerie_formation" }, { objectId: "h_pc", cardId: "the_pearl_cleric" }], battlefield: roots });
    const flower = a.scorePriorityAction(crowded, cast);
    expect(flower).toBeGreaterThan(a.scorePriorityAction(crowded, { type: "castSpell", objectId: "h_ff", targets: [] }));
    expect(flower).toBeGreaterThan(a.scorePriorityAction(crowded, { type: "castSpell", objectId: "h_pc", targets: [] }));
    // Disenchant: its own law is on the wrong side of rule 8 (harmful → own side = the cliff); their Pacifism is fair game.
    const dis = mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_dis", cardId: "disenchant" }], battlefield: [...roots, { id: "law", cardId: "law_intake", controller: 0 }, { id: "pac", cardId: "pacifism", controller: 1 }, { id: "bear", cardId: "grizzly_bears", controller: 0 }] });
    const aim = (id: string) => a.scorePriorityAction(dis, { type: "castSpell", objectId: "h_dis", targets: [{ kind: "object", id }] });
    expect(aim("pac") - aim("law")).toBeGreaterThan(50);
    // Prey Upon: the 7/7 flower fights their 4/4 — removal, the flower survives; against a 7/7 deathtouch-free 8-toughness wall it is not.
    const prey = (theirs: string) => mkView({ step: "MAIN1", activePlayer: 0, hand: [{ objectId: "h_pu", cardId: "prey_upon" }], battlefield: [...roots, { id: "mf", cardId: "the_manafleur", controller: 0 }, { id: "t", cardId: theirs, controller: 1 }] });
    const fight = (v: GameView) => a.scorePriorityAction(v, { type: "castSpell", objectId: "h_pu", targets: [{ kind: "object", id: "mf" }, { kind: "object", id: "t" }] });
    expect(fight(prey("rumbling_baloth"))).toBeGreaterThan(a.scorePriorityAction(prey("rumbling_baloth"), { type: "pass" }));
  });

  it("book of shame 33 (deploy playtest r1, the Scepter pointed at lands): the tapper holds when the opponent has no untapped creature, and prefers the creature to a land when it fires", () => {
    const a = agent();
    const view = (oppCreatureTapped: boolean) =>
      mkView({
        step: "UPKEEP", activePlayer: 1,
        battlefield: [
          { id: "scep", cardId: "scepter_of_dominance", controller: 0 }, { id: "p1", cardId: "plains", controller: 0 }, { id: "p2", cardId: "plains", controller: 0 },
          { id: "ob", cardId: "grizzly_bears", controller: 1, tapped: oppCreatureTapped }, { id: "of", cardId: "forest", controller: 1 },
        ],
      });
    const tap = (id: string) => ({ type: "activateAbility" as const, objectId: "scep", abilityIndex: 0, targets: [{ kind: "object" as const, id }] });
    expect(a.scorePriorityAction(view(true), tap("of"))).toBe(-Infinity); // their only creature is already tapped: nothing worth the mana
    const creature = a.scorePriorityAction(view(false), tap("ob"));
    const land = a.scorePriorityAction(view(false), tap("of"));
    expect(creature).toBeGreaterThan(-Infinity);
    expect(creature).toBeGreaterThan(land); // the creature is the prize
  });

  it("book of shame 34 (deploy playtest r1, the Rager at 1 life): a mandatory ETB that costs us life is paid in the prediction — the suicide cast prices as a loss; at 5 life it is a fine card", () => {
    const a = agent();
    const view = (life: number) =>
      mkView({
        life: [life, 20], step: "MAIN1", activePlayer: 0,
        hand: [{ objectId: "h1", cardId: "phyrexian_rager" }],
        battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, { id: "s3", cardId: "swamp", controller: 0 }],
      });
    const cast = { type: "castSpell" as const, objectId: "h1", targets: [] };
    expect(a.scorePriorityAction(view(1), cast)).toBeLessThan(-100);
    expect(a.scorePriorityAction(view(5), cast)).toBeGreaterThan(-100);
  });

  it("book of shame 28 (S26 r3, the tapper discipline): Scepter of Dominance holds on our own turn with nothing to swing; fires in MAIN1 with an attacker; fires on the opponent's upkeep and beginning of combat, never after their attackers are declared", () => {
    const a = agent();
    const view = (opts: { step: string; activePlayer: 0 | 1; swing?: boolean }) =>
      mkView({
        step: opts.step, activePlayer: opts.activePlayer,
        battlefield: [
          { id: "scep", cardId: "scepter_of_dominance", controller: 0 }, { id: "p1", cardId: "plains", controller: 0 }, { id: "p2", cardId: "plains", controller: 0 },
          ...(opts.swing ? [{ id: "bear", cardId: "grizzly_bears", controller: 0 as const }] : []),
          { id: "ob", cardId: "grizzly_bears", controller: 1 },
        ],
      });
    const tap = { type: "activateAbility" as const, objectId: "scep", abilityIndex: 0, targets: [{ kind: "object" as const, id: "ob" }] };
    expect(a.scorePriorityAction(view({ step: "UPKEEP", activePlayer: 0 }), tap)).toBe(-Infinity); // our upkeep: hold
    expect(a.scorePriorityAction(view({ step: "MAIN1", activePlayer: 0 }), tap)).toBe(-Infinity); // nothing to swing with
    expect(a.scorePriorityAction(view({ step: "MAIN1", activePlayer: 0, swing: true }), tap)).toBeGreaterThan(-Infinity); // a blocker tapped down cashes
    expect(a.scorePriorityAction(view({ step: "UPKEEP", activePlayer: 1 }), tap)).toBeGreaterThan(-Infinity); // their turn, before attackers
    expect(a.scorePriorityAction(view({ step: "COMBAT_BEGIN", activePlayer: 1 }), tap)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(view({ step: "DECLARE_BLOCKERS", activePlayer: 1 }), tap)).toBe(-Infinity); // too late to matter
  });

  it("book of shame 27 (S26, the Mirror's honesty): the Lotus pops only when its three mana enable a cast this step, and only in a colour that cast wants — idle windows and wrong colours stay gated", () => {
    const a = agent();
    // Two Islands untapped, Air Elemental ({3}{U}{U}) in hand: the Lotus for blue enables it; for red it does not; with nothing to enable it stays shut.
    const view = (hand: { objectId: string; cardId: string }[]) =>
      mkView({ hand, battlefield: [{ id: "lotus", cardId: "black_lotus", controller: 0 }, { id: "i1", cardId: "island", controller: 0 }, { id: "i2", cardId: "island", controller: 0 }] });
    const pop = (color: "W" | "U" | "B" | "R" | "G") => ({ type: "activateAbility" as const, objectId: "lotus", abilityIndex: 0, targets: [], color });
    const elemental = view([{ objectId: "h1", cardId: "air_elemental" }]);
    expect(a.scorePriorityAction(elemental, pop("U"))).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(elemental, pop("R"))).toBe(-Infinity);
    expect(a.scorePriorityAction(view([{ objectId: "h1", cardId: "counterspell" }]), pop("U"))).toBe(-Infinity); // already castable off two Islands
    expect(a.scorePriorityAction(view([]), pop("U"))).toBe(-Infinity); // nothing to enable
  });

  it("book of shame 26 (S26, the Corolla's pins): Lumen steals only on her own MAIN1 (the swing must cash); Clio holds the burst while the hand is stocked and the board threatens, spends when either runs thin", () => {
    const a = agent();
    const lumen = (step: string, activePlayer: 0 | 1 = 0) =>
      mkView({ step, activePlayer, battlefield: [{ id: "lumen", cardId: "lumen_the_hearth_fire", controller: 0 }, { id: "bear", cardId: "hill_giant", controller: 1 }] }); // book 161: a body as big as Lumen (a Bear she out-hits)
    const steal = { type: "activateAbility" as const, objectId: "lumen", abilityIndex: 0, targets: [{ kind: "object" as const, id: "bear" }] };
    expect(a.scorePriorityAction(lumen("MAIN1"), steal)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(lumen("MAIN2"), steal)).toBe(-Infinity);
    expect(a.scorePriorityAction(lumen("MAIN1", 1), steal)).toBe(-Infinity); // the opponent's turn: nothing to cash
    // Clio: the enumerator withholds the burst under three counters; the pin decides the rest.
    const clio = (hand: number, oppCreatures: number) =>
      mkView({
        hand: Array.from({ length: hand }, (_, i) => ({ objectId: `h${i}`, cardId: "island" })),
        battlefield: [
          { id: "clio", cardId: "clio_lady_of_the_depths", controller: 0 }, { id: "i", cardId: "island", controller: 0 }, { id: "s", cardId: "swamp", controller: 0 },
          ...Array.from({ length: oppCreatures }, (_, i) => ({ id: `b${i}`, cardId: "grizzly_bears", controller: 1 as const })),
        ],
      });
    const burst = { type: "activateAbility" as const, objectId: "clio", abilityIndex: 2, targets: [] };
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["cliohold"] }); // book 116 replaced this pin; it stands behind the switch
    expect(old.scorePriorityAction(clio(3, 2), burst)).toBe(-Infinity); // hold: stocked hand, threatening board
    expect(old.scorePriorityAction(clio(1, 2), burst)).toBeGreaterThan(-Infinity); // the hand ran low
    expect(old.scorePriorityAction(clio(4, 1), burst)).toBeGreaterThan(-Infinity); // the board is thin
    // Book 116 (post-S58 — Chris's Countersnake games): the spend is read against the board it leaves, and waits for their end step.
    const end = (v: GameView) => ({ ...v, activePlayer: 1 as const, step: "END" as const });
    const shrunk = (powers: number[], hand = 1) => { const v = clio(hand, powers.length); return { ...v, battlefield: v.battlefield.map((o) => (o.id.startsWith("b") ? { ...o, power: powers[Number(o.id.slice(1))]! } : o)) }; };
    expect(a.scorePriorityAction(clio(1, 0), burst)).toBe(-Infinity); // our own turn: never (the counter comes back at our end step)
    expect(a.scorePriorityAction(end(clio(1, 0)), burst)).toBeGreaterThan(-Infinity); // their end step, nothing across
    expect(a.scorePriorityAction(end(shrunk([-4, -3])), burst)).toBeGreaterThan(-Infinity); // both stay at nothing with three fewer counters
    expect(a.scorePriorityAction(end(shrunk([-1, -1], 3)), burst)).toBe(-Infinity); // two 2/2s come back: the counters are doing the work
    expect(a.scorePriorityAction(end(shrunk([-1, -1], 1)), burst)).toBeGreaterThan(-Infinity); // …unless the hand is down to a card and four power is little against twenty life
    expect(a.scorePriorityAction(end(shrunk([-1], 3)), burst)).toBeGreaterThan(-Infinity); // one creature gets two back: within the slack
    const doomed = { ...shrunk([-1, -1]), stack: [{ id: "s1", kind: "spell", cardId: "terror", controller: 1 as const, targets: [{ kind: "object" as const, id: "clio" }] }] as never };
    expect(a.scorePriorityAction(doomed, burst)).toBeGreaterThan(-Infinity); // she is about to die: take the cards
  });

  it("book of shame 25 (S25, the court's floors — the pin-17 family): the Witch stops at life 2, the Tyrant never pulls a lethal recoil, the Cleric never walks the library under 3", () => {
    const a = agent();
    // The Witch: pay 2 life, draw — legal to exactly 0 (CR 118.4), gated at life ≤ 2.
    const witch = (life: number) => mkView({ life: [life, 20], battlefield: [{ id: "witch", cardId: "the_jet_witch", controller: 0 }] });
    expect(a.scorePriorityAction(witch(2), { type: "activateAbility", objectId: "witch", abilityIndex: 0, targets: [] })).toBe(-Infinity);
    expect(a.scorePriorityAction(witch(12), { type: "activateAbility", objectId: "witch", abilityIndex: 0, targets: [] })).toBeGreaterThan(-Infinity);
    // The Tyrant: the recoil (1 to you) never meets-or-beats current life (the Djinn's sibling).
    const tyrant = (life: number) => mkView({ life: [life, 20], battlefield: [{ id: "tyrant", cardId: "the_ruby_tyrant", controller: 0 }, { id: "bear", cardId: "grizzly_bears", controller: 1 }] });
    expect(a.scorePriorityAction(tyrant(1), { type: "activateAbility", objectId: "tyrant", abilityIndex: 0, targets: [{ kind: "object", id: "bear" }] })).toBe(-Infinity);
    expect(a.scorePriorityAction(tyrant(10), { type: "activateAbility", objectId: "tyrant", abilityIndex: 0, targets: [{ kind: "object", id: "bear" }] })).toBeGreaterThan(-Infinity);
    // The Cleric: an exile-top cost that leaves the library under 3 is the DECKED walk.
    // Post-S43: the Cleric's life is an idle-mana sink — read at the opponent's end step, its open window (book 73).
    const cleric = (lib: number) => mkView({ librarySizes: [lib, 20], step: "END", activePlayer: 1, battlefield: [{ id: "cleric", cardId: "the_pearl_cleric", controller: 0 }] });
    expect(a.scorePriorityAction(cleric(3), { type: "activateAbility", objectId: "cleric", abilityIndex: 0, targets: [] })).toBe(-Infinity);
    expect(a.scorePriorityAction(cleric(12), { type: "activateAbility", objectId: "cleric", abilityIndex: 0, targets: [] })).toBeGreaterThan(-Infinity);
  });

  it("book of shame 70 (post-S43, Chris: a Dark Ritual and then nothing): the burst's card must be castable in THIS step, payable by colour, and one we would cast", () => {
    const a = agent("midrange");
    const rit = { type: "castSpell" as const, objectId: "rit", targets: [] };
    const sw = (id: string) => ({ id, cardId: "swamp", controller: 0 as const });
    const fo = (id: string) => ({ id, cardId: "forest", controller: 0 as const });
    // The S17 pin's board (Swamp, Ritual + Specter) in our upkeep: the mana would empty before the main phase.
    const specter = { hand: [{ objectId: "rit", cardId: "dark_ritual" }, { objectId: "spec", cardId: "hypnotic_specter" }], battlefield: [sw("s1")] };
    expect(a.scorePriorityAction(mkView({ ...specter, step: "UPKEEP" }), rit)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ ...specter, step: "MAIN1", stack: [{ id: "x", kind: "spell", cardId: "shock", controller: 1 }] }), rit)).toBe(-Infinity); // in response: a sorcery-speed card waits
    expect(a.scorePriorityAction(mkView(specter), rit)).toBeGreaterThan(a.scorePriorityAction(mkView(specter), { type: "pass" }));
    // Pelakka Wurm ({4}{G}{G}{G}) off five Swamps: seven mana, none of it green — never; off three Forests and two Swamps: a play.
    const wurm = (lands: { id: string; cardId: string; controller: 0 }[]) => mkView({ hand: [{ objectId: "rit", cardId: "dark_ritual" }, { objectId: "pw", cardId: "pelakka_wurm" }], battlefield: lands });
    expect(a.scorePriorityAction(wurm([sw("s1"), sw("s2"), sw("s3"), sw("s4"), sw("s5")]), rit)).toBe(-Infinity);
    const green = wurm([fo("f1"), fo("f2"), fo("f3"), sw("s1"), sw("s2")]);
    expect(a.scorePriorityAction(green, rit)).toBeGreaterThan(a.scorePriorityAction(green, { type: "pass" }));
    // Buried Alive with no reanimator in hand: our own gate refuses it, so the Ritual enables nothing.
    expect(a.scorePriorityAction(mkView({ hand: [{ objectId: "rit", cardId: "dark_ritual" }, { objectId: "ba", cardId: "buried_alive" }], battlefield: [sw("s1")] }), rit)).toBe(-Infinity);
  });

  it("book of shame 71 (post-S43, Chris: Graceful Restoration \"with nothing happening\"): the up-to-two mode cast at no targets is never a play; with a body to return it is", () => {
    const a = agent("midrange");
    const lands = [{ id: "p1", cardId: "plains", controller: 0 as const }, ...["s1", "s2", "s3", "s4"].map((id) => ({ id, cardId: "swamp", controller: 0 as const }))];
    const empty = mkView({ hand: [{ objectId: "gr", cardId: "graceful_restoration" }], battlefield: lands });
    expect(a.scorePriorityAction(empty, { type: "castSpell", objectId: "gr", targets: [], mode: 1 })).toBe(-Infinity);
    const yard = [{ objectId: "g_b", cardId: "grizzly_bears" }];
    const stocked: GameView = { ...empty, graveyardObjects: [yard, []], graveyards: [["grizzly_bears"], []] };
    expect(a.scorePriorityAction(stocked, { type: "castSpell", objectId: "gr", targets: [{ kind: "object", id: "g_b" }], mode: 1 })).toBeGreaterThan(-Infinity);
  });

  it("book of shame 72 (post-S43, Chris — the Cinquefont fight): Mystic Snake is never cast with only our own spell on the stack (its mandatory trigger would counter it); in response to theirs it is", () => {
    const a = agent("midrange");
    const lands = ["i1", "i2", "i3", "f1"].map((id, k) => ({ id, cardId: k < 3 ? "island" : "forest", controller: 0 as const }));
    const snake = { type: "castSpell" as const, objectId: "sn", targets: [] };
    const ours = mkView({ hand: [{ objectId: "sn", cardId: "mystic_snake" }], battlefield: lands, stack: [{ id: "ty", kind: "spell", cardId: "the_ruby_tyrant", controller: 0 }] });
    expect(a.scorePriorityAction(ours, snake)).toBe(-Infinity);
    const theirs = mkView({ hand: [{ objectId: "sn", cardId: "mystic_snake" }], battlefield: lands, stack: [{ id: "sa", kind: "spell", cardId: "serra_angel", controller: 1 }], activePlayer: 1, step: "MAIN1" });
    expect(a.scorePriorityAction(theirs, snake)).toBeGreaterThan(-Infinity);
  });

  it("book of shame 73 (post-S43, Chris: the Pearl Cleric and Faerie Formation spent every mana on untap): a value sink spends only idle mana — never in our upkeep or first main; at their end step, or in our second main with nothing to cast", () => {
    const a = agent("midrange");
    const islands = ["i1", "i2", "i3", "i4"].map((id) => ({ id, cardId: "island", controller: 0 as const }));
    const ff = { type: "activateAbility" as const, objectId: "ff", abilityIndex: 0, targets: [] };
    const board = [...islands, { id: "ff", cardId: "faerie_formation", controller: 0 as const }];
    const drake = [{ objectId: "wd", cardId: "wind_drake" }];
    expect(a.scorePriorityAction(mkView({ battlefield: board, step: "UPKEEP" }), ff)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ battlefield: board, step: "MAIN1" }), ff)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ battlefield: board, step: "MAIN2", hand: drake }), ff)).toBe(-Infinity); // the Drake wants the mana
    expect(a.scorePriorityAction(mkView({ battlefield: board, step: "MAIN2" }), ff)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(mkView({ battlefield: board, step: "END", activePlayer: 1, hand: drake }), ff)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(mkView({ battlefield: board, step: "UPKEEP", activePlayer: 1 }), ff)).toBe(-Infinity);
    // The Cleric's life, the same rule.
    const cl = { type: "activateAbility" as const, objectId: "pc", abilityIndex: 0, targets: [] };
    const clBoard = [{ id: "p1", cardId: "plains", controller: 0 as const }, { id: "pc", cardId: "the_pearl_cleric", controller: 0 as const }];
    expect(a.scorePriorityAction(mkView({ battlefield: clBoard, step: "MAIN1" }), cl)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ battlefield: clBoard, step: "END", activePlayer: 1 }), cl)).toBeGreaterThan(-Infinity);
  });

  it("book of shame 74 (S45, Dread Presence — the draw 95 of 95): the damage mode for a creature it kills or a lethal point or low life; the draw while the hand is short; the face once it is full", () => {
    const a = agent("midrange");
    const req = { player: 0 as const, purpose: "chooseMode" as const, actions: [{ type: "chooseMode" as const, mode: 0, label: "You draw a card and you lose 1 life" }, { type: "chooseMode" as const, mode: 1, label: "Dread Presence deals 2 damage to any target and you gain 2 life" }] };
    const dp = { id: "dp", cardId: "dread_presence", controller: 0 as const };
    const pick = (v: GameView) => (a.modeChoice(v, req) as { mode: number }).mode;
    expect(pick(mkView({ battlefield: [dp, { id: "bears", cardId: "grizzly_bears", controller: 1 }] }))).toBe(1); // kills the Bears
    expect(pick(mkView({ battlefield: [dp, { id: "wurm", cardId: "pelakka_wurm", controller: 1 }], hand: [{ objectId: "h1", cardId: "island" }] }))).toBe(0); // nothing dies, hand short: draw
    expect(pick(mkView({ battlefield: [dp], life: [20, 2] }))).toBe(1); // lethal
    expect(pick(mkView({ battlefield: [dp], life: [4, 20] }))).toBe(1); // our life low: the heal, not the life-cost draw
    const full = [1, 2, 3, 4, 5].map((n) => ({ objectId: `h${n}`, cardId: "island" }));
    expect(pick(mkView({ battlefield: [dp, { id: "wurm", cardId: "pelakka_wurm", controller: 1 }], hand: full }))).toBe(1); // hand full: the face
  });

  it("book of shame 78 (S45, the planner's restated Dragon Mage line — spend before the wheel): in our MAIN1 with the wheel ready to attack, the Shock in hand is cast (it would be discarded); without the wheel, or after combat, no such credit", () => {
    const a = agent("aggro");
    const lands = [{ id: "m1", cardId: "mountain", controller: 0 as const }];
    const shock = { type: "castSpell" as const, objectId: "sh", targets: [{ kind: "player" as const, player: 1 }] };
    const hand = [{ objectId: "sh", cardId: "shock" }];
    const withMage = mkView({ hand, battlefield: [...lands, { id: "dm", cardId: "dragon_mage", controller: 0 }] });
    const noMage = mkView({ hand, battlefield: [...lands, { id: "hg", cardId: "hill_giant", controller: 0 }] });
    expect(a.wheelSpendBonus(withMage, shock)).toBe(1);
    expect(a.wheelSpendBonus(noMage, shock)).toBe(0);
    expect(a.wheelSpendBonus(mkView({ hand, step: "MAIN2", battlefield: withMage.battlefield.map((o) => ({ id: o.id, cardId: o.cardId, controller: o.controller })) }), shock)).toBe(0); // after combat: the wheel has turned or will not
    expect(a.scorePriorityAction(withMage, shock) - a.scorePriorityAction(withMage, { type: "pass" })).toBeGreaterThan(a.scorePriorityAction(noMage, shock) - a.scorePriorityAction(noMage, { type: "pass" }));
  });

  it("book of shame 75 (S45, the Tidewall): a safe block that hands back a spell is worth the card (and costs the attacker it); the return takes the dearest spell — Counterspell over Brainstorm", async () => {
    const a = agent("control");
    const board = (yard: string[]): GameView => ({ ...mkView({ battlefield: [{ id: "tw", cardId: "tidewall", controller: 0 }, { id: "gi", cardId: "hill_giant", controller: 1 }] }), graveyardObjects: [yard.map((c, i) => ({ objectId: `g${i}`, cardId: c })), []], graveyards: [yard, []] });
    const gain = (v: GameView) => { const cs = viewCreatures(v); return a.blockGain(v, cs.find((c) => c.id === "tw")!, cs.find((c) => c.id === "gi")!); };
    expect(gain(board(["counterspell"]))).toBeGreaterThan(gain(board([])));
    expect(gain(board([]))).toBeGreaterThan(0); // prevented damage alone: 0 power never trades, the block is safe
    // The attacker's side: swinging a Hill Giant into the Tidewall with a spell in its yard scores below the same swing without.
    const atk = (yard: string[]): GameView => ({ ...mkView({ step: "DECLARE_ATTACKERS", activePlayer: 1, battlefield: [{ id: "tw", cardId: "tidewall", controller: 0 }, { id: "gi", cardId: "hill_giant", controller: 1 }] }), you: 1, graveyardObjects: [yard.map((c, i) => ({ objectId: `g${i}`, cardId: c })), []], graveyards: [yard, []] });
    const cs = (v: GameView) => viewCreatures(v);
    // (a fresh agent per board: the attack scorer memoizes by attacker set and life within a turn)
    expect(await agent("aggro").scoreAttackSet(atk(["counterspell"]), cs(atk(["counterspell"])) as never, 1, ["gi"])).toBeLessThan(await agent("aggro").scoreAttackSet(atk([]), cs(atk([])) as never, 1, ["gi"]));
    // The trigger's target: the dearest spell.
    const v = board(["brainstorm", "counterspell", "grizzly_bears"]);
    const req = { player: 0 as const, purpose: "chooseTarget" as const, source: { cardId: "tidewall", effects: [{ type: "returnFromGraveyard" as const, target: 0, to: "hand" as const }] }, actions: ["g0", "g1"].map((id) => ({ type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id }] })) };
    const picked = (await a.chooseAction(v, req as never)) as { targets: { id: string }[] };
    expect(picked.targets[0]!.id).toBe("g1");
  });

  it("book of shame 76 (S45, the Guttersnipe — 69 of 90 spells cast while it waited): a cheap spell at the face waits for the payoff in hand; removal, a lethal point, low life and a payoff already out do not wait", () => {
    const a = agent("aggro");
    const lands = [{ id: "m1", cardId: "mountain", controller: 0 as const }, { id: "m2", cardId: "mountain", controller: 0 as const }];
    const hand = [{ objectId: "sh", cardId: "shock" }, { objectId: "gs", cardId: "guttersnipe" }];
    const face = { type: "castSpell" as const, objectId: "sh", targets: [{ kind: "player" as const, player: 1 }] };
    expect(a.scorePriorityAction(mkView({ hand, battlefield: lands }), face)).toBe(-Infinity);
    const withBears = mkView({ hand, battlefield: [...lands, { id: "bears", cardId: "grizzly_bears", controller: 1 }] });
    expect(a.scorePriorityAction(withBears, { type: "castSpell", objectId: "sh", targets: [{ kind: "object", id: "bears" }] })).toBeGreaterThan(-Infinity); // removal
    expect(a.scorePriorityAction(mkView({ hand, battlefield: lands, life: [20, 2] }), face)).toBeGreaterThan(-Infinity); // lethal
    expect(a.scorePriorityAction(mkView({ hand, battlefield: lands, life: [5, 20] }), face)).toBeGreaterThan(-Infinity); // our life low
    expect(a.scorePriorityAction(mkView({ hand: [hand[0]!], battlefield: [...lands, { id: "gso", cardId: "guttersnipe", controller: 0 }] }), face)).toBeGreaterThan(-Infinity); // it is out
    expect(a.scorePriorityAction(mkView({ hand, battlefield: [lands[0]!] }), face)).toBeGreaterThan(-Infinity); // one land: the Guttersnipe cannot land by next turn
  });

  it("book of shame 77 (S45, Seedborn Muse): under the Muse the attack pays no deterrence — every attacker untaps in their untap step to block", async () => {
    const a = agent("midrange");
    const board = (muse: boolean) => mkView({
      life: [8, 20], step: "DECLARE_ATTACKERS", activePlayer: 0,
      battlefield: [{ id: "bal", cardId: "rumbling_baloth", controller: 0 }, ...(muse ? [{ id: "muse", cardId: "seedborn_muse", controller: 0 as const }] : []), { id: "b1", cardId: "grizzly_bears", controller: 1 }, { id: "b2", cardId: "grizzly_bears", controller: 1 }],
    });
    const creaturesOf = (v: GameView) => v.battlefield.filter((o) => o.power !== null).map((o) => ({ id: o.id, controller: o.controller, power: o.power!, toughness: o.toughness!, keywords: o.keywords, damage: 0 }));
    const on = board(true), off = board(false);
    void a; // a fresh agent per board: the attack scorer memoizes by attacker set and life within a turn
    expect(await agent("midrange").scoreAttackSet(on, creaturesOf(on) as never, 0, ["bal"])).toBeGreaterThan(await agent("midrange").scoreAttackSet(off, creaturesOf(off) as never, 0, ["bal"]));
  });

  it("book of shame 79 (S45 follow-up, the Warden's Scepter — 18 of 100 games): the tapper fires in MAIN1 only for a swing that can happen — a creature cast this turn is no swing; the wheel's spend bonus waits for a wheel that can attack", () => {
    const a = agent("midrange");
    const scepter = { type: "activateAbility" as const, objectId: "sc", abilityIndex: 0, targets: [{ kind: "object" as const, id: "their" }] };
    const board = (sick: boolean) => mkView({ step: "MAIN1", battlefield: [{ id: "sc", cardId: "scepter_of_dominance", controller: 0 }, ...["p1", "p2", "p3"].map((id) => ({ id, cardId: "plains", controller: 0 as const })), { id: "lions", cardId: "savannah_lions", controller: 0, summoningSick: sick }, { id: "their", cardId: "grizzly_bears", controller: 1 }] });
    expect(a.tapperGated(board(true), scepter)).toBe(true); // the Lions came down this turn: nothing swings
    expect(a.tapperGated(board(false), scepter)).toBe(false); // a ready Lions: the tap clears the way
    const shock = { type: "castSpell" as const, objectId: "sh", targets: [{ kind: "player" as const, player: 1 }] };
    const wheel = (sick: boolean) => mkView({ hand: [{ objectId: "sh", cardId: "shock" }], battlefield: [{ id: "m1", cardId: "mountain", controller: 0 }, { id: "dm", cardId: "dragon_mage", controller: 0, summoningSick: sick }] });
    expect(a.wheelSpendBonus(wheel(true), shock)).toBe(0);
    expect(a.wheelSpendBonus(wheel(false), shock)).toBe(1);
  });

  it("book of shame 80 (S45 follow-up — 17 Rituals refused on a sick Elf's mana): a mana creature cast this turn is no mana, so the Ritual that enables the two-drop IS a play; with the Elf ready, the two-drop is already affordable and the Ritual waits", () => {
    const a = agent("midrange");
    const rit = { type: "castSpell" as const, objectId: "rit", targets: [] };
    const board = (sick: boolean) => mkView({ hand: [{ objectId: "rit", cardId: "dark_ritual" }, { objectId: "cn", cardId: "child_of_night" }], battlefield: [{ id: "sw", cardId: "swamp", controller: 0 }, { id: "elf", cardId: "llanowar_elves", controller: 0, summoningSick: sick }] });
    expect(a.manaBurst(board(true), rit)).toEqual({ enables: true });
    expect(a.scorePriorityAction(board(true), rit)).toBeGreaterThan(a.scorePriorityAction(board(true), { type: "pass" }));
    expect(a.manaBurst(board(false), rit)).toEqual({ enables: false });
  });

  it("book of shame 81 (S46, Entomb): never without a reanimator — in hand OR on our board (the Reeve's activation); with one, a play; its search takes the best body to bring back", async () => {
    const a = agent("midrange");
    const ent = { type: "castSpell" as const, objectId: "en", targets: [] };
    const sw = { id: "s1", cardId: "swamp", controller: 0 as const };
    expect(a.scorePriorityAction(mkView({ hand: [{ objectId: "en", cardId: "entomb" }], battlefield: [sw] }), ent)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand: [{ objectId: "en", cardId: "entomb" }, { objectId: "zo", cardId: "zombify" }], battlefield: [sw] }), ent)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand: [{ objectId: "en", cardId: "entomb" }], battlefield: [sw, { id: "rv", cardId: "the_reeve", controller: 0 }] }), ent)).toBeGreaterThan(-Infinity);
    const req = { player: 0 as const, purpose: "searchLibrary" as const, source: { cardId: "entomb", effects: [{ type: "searchLibrary" as const, predicate: "anyCard" as const, to: "graveyard" as const, count: 1 }] }, revealed: [{ objectId: "l1", cardId: "grizzly_bears" }, { objectId: "l2", cardId: "artisan_of_kozilek" }, { objectId: "l3", cardId: "island" }], actions: [{ type: "searchPick" as const, objectId: "l1" }, { type: "searchPick" as const, objectId: "l2" }, { type: "searchPick" as const, objectId: "l3" }, { type: "declineSearch" as const }] };
    expect(((await a.chooseAction(mkView({}), req as never)) as { objectId: string }).objectId).toBe("l2");
  });

  it("book of shame 82 (S46, Ponder): short of lands the land goes on top; with lands enough the castable spell; the shuffle only when all three are poor", async () => {
    const a = agent("midrange");
    const rev = [{ objectId: "x1", cardId: "island" }, { objectId: "x2", cardId: "counterspell" }, { objectId: "x3", cardId: "pelakka_wurm" }];
    const order = { player: 0 as const, purpose: "orderTop" as const, revealed: rev, actions: rev.map((r) => ({ type: "putOnTop" as const, objectId: r.objectId })) };
    const islands = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, cardId: "island", controller: 0 as const }));
    expect(((await a.chooseAction(mkView({ battlefield: islands(2) }), order as never)) as { objectId: string }).objectId).toBe("x1"); // two lands: the Island
    expect(((await a.chooseAction(mkView({ battlefield: islands(5), hand: [{ objectId: "h", cardId: "island" }] }), order as never)) as { objectId: string }).objectId).toBe("x2"); // five lands and one in hand: Counterspell
    const shuffle = (r: typeof rev) => ({ player: 0 as const, purpose: "mayShuffle" as const, revealed: r, actions: [{ type: "acceptOptional" as const }, { type: "declineOptional" as const }] });
    const poor = [{ objectId: "y1", cardId: "island" }, { objectId: "y2", cardId: "island" }, { objectId: "y3", cardId: "artisan_of_kozilek" }];
    expect(((await a.chooseAction(mkView({ battlefield: islands(5), hand: [{ objectId: "h", cardId: "island" }] }), shuffle(poor) as never)) as { type: string }).type).toBe("acceptOptional"); // flooded: lands poor, the 10-drop far off
    expect(((await a.chooseAction(mkView({ battlefield: islands(2) }), shuffle(rev) as never)) as { type: string }).type).toBe("declineOptional");
  });

  it("book of shame 83 (S46, Vitalist): the counters go on our evasive creature, never theirs; lifegain plays are worth more while she is out", async () => {
    const a = agent("midrange");
    const v = mkView({ battlefield: [{ id: "vt", cardId: "vitalist", controller: 0 }, { id: "hawk", cardId: "suntail_hawk", controller: 0 }, { id: "bears", cardId: "grizzly_bears", controller: 0 }, { id: "wurm", cardId: "pelakka_wurm", controller: 1 }] });
    const req = { player: 0 as const, purpose: "chooseTarget" as const, source: { cardId: "vitalist", effects: [{ type: "addCounters" as const, kind: "+1/+1", count: { ref: "eventLife" as const }, target: 0 }] }, actions: ["hawk", "bears", "wurm"].map((id) => ({ type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id }] })) };
    expect(((await a.chooseAction(v, req as never)) as { targets: { id: string }[] }).targets[0]!.id).toBe("hawk");
    const warden = { type: "castSpell" as const, objectId: "sw", targets: [] };
    expect(a.lifegainPayoffBonus(mkView({ hand: [{ objectId: "sw", cardId: "soul_warden" }], battlefield: [{ id: "vt", cardId: "vitalist", controller: 0 }] }), warden)).toBeGreaterThan(0);
    expect(a.lifegainPayoffBonus(mkView({ hand: [{ objectId: "sw", cardId: "soul_warden" }], battlefield: [] }), warden)).toBe(0);
  });

  it("book of shame 84 (S46, Angelic Destiny and the Baloths): the Aura prefers the hexproof host (S29's rule, unchanged); a landfall creature is cast before the land drop (book 56's rule reaches the Baloths)", () => {
    const a = agent("aggro");
    const plains = ["p1", "p2", "p3", "p4"].map((id) => ({ id, cardId: "plains", controller: 0 as const }));
    const v = mkView({ hand: [{ objectId: "ad", cardId: "angelic_destiny" }], battlefield: [...plains, { id: "scout", cardId: "gladecover_scout", controller: 0 }, { id: "bears", cardId: "grizzly_bears", controller: 0 }] });
    const on = (id: string) => a.scorePriorityAction(v, { type: "castSpell", objectId: "ad", targets: [{ kind: "object", id }] });
    expect(on("scout")).toBeGreaterThan(on("bears"));
    const forests = Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, cardId: "forest", controller: 0 as const }));
    const cands = [{ type: "playLand" as const, objectId: "land" }, { type: "castSpell" as const, objectId: "rb", targets: [] }, { type: "pass" as const }];
    expect(a.landfallFirstCandidates(mkView({ hand: [{ objectId: "land", cardId: "forest" }, { objectId: "rb", cardId: "rampaging_baloths" }], battlefield: forests }), cands)?.some((x) => x.type === "playLand")).toBe(false);
  });

  it("book of shame 85 (post-S48, Chris — Tendrils for two at a three-toughness creature): a counted amount is counted — the spell is no play when its damage would not kill, and a play when it would", () => {
    const a = agent();
    const swamps = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, cardId: "swamp", controller: 0 as const }));
    const cast = { type: "castSpell" as const, objectId: "t", targets: [{ kind: "object" as const, id: "x" }] };
    const at = (n: number, who: string, step = "MAIN1") => { const v = mkView({ step, hand: [{ objectId: "t", cardId: "tendrils_of_corruption" }], battlefield: [...swamps(n), { id: "p0", cardId: "plains", controller: 0 }, { id: "p1", cardId: "plains", controller: 0 }, { id: "x", cardId: who, controller: 1 }] }); return a.scorePriorityAction(v, cast) - a.scorePriorityAction(v, { type: "pass" }); };
    expect(at(2, "hill_giant")).toBeLessThan(0); // two Swamps, a 3/3: the reported cast
    expect(at(2, "hill_giant", "UPKEEP")).toBeLessThan(0);
    expect(at(3, "hill_giant")).toBeGreaterThan(0); // the third Swamp makes it removal
    expect(at(2, "grizzly_bears")).toBeGreaterThan(0);
  });

  it("book of shame 86 (post-S48, Chris — the Warhammer passed back and forth until the mana ran out): equipment on a creature of ours does not move to another unless the move puts it to work this turn", () => {
    const a = agent();
    const lands = Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, cardId: "swamp", controller: 0 as const }));
    const equip = (to: string) => ({ type: "activateAbility" as const, objectId: "wh", abilityIndex: 1, targets: [{ kind: "object" as const, id: to }] });
    const board = (b1: Partial<Obj>, b2: Partial<Obj>, on: string | null = "b1") => mkView({ battlefield: [...lands, { id: "wh", cardId: "loxodon_warhammer", controller: 0, attachedTo: on }, { id: "b1", cardId: "grizzly_bears", controller: 0, ...b1 }, { id: "b2", cardId: "grizzly_bears", controller: 0, ...b2 }] });
    const gain = (v: GameView, to: string) => a.scorePriorityAction(v, equip(to)) - a.scorePriorityAction(v, { type: "pass" });
    expect(gain(board({}, {}), "b2")).toBeLessThan(0); // two ready hosts: the churn
    expect(gain(board({}, {}), "b1")).toBeLessThan(0); // the same host (the S14 rule, unchanged)
    expect(gain(board({}, { summoningSick: true }), "b2")).toBeLessThan(0); // onto a creature that cannot swing
    expect(gain(board({ tapped: true }, {}), "b2")).toBeGreaterThan(0); // off a tapped host onto a ready one, before combat
    expect(gain(board({ summoningSick: true }, {}), "b2")).toBeGreaterThan(0);
    expect(gain(board({}, {}, null), "b2")).toBeGreaterThan(0); // unattached: equipping is a play, as before
  });

  it("book of shame 87 (post-S48, Chris — a creature cast before the Soul Warden, the life missed): with mana for both, the creature-watcher is cast first; short of mana for both, the choice stays open", () => {
    const a = agent();
    const cast = (id: string) => ({ type: "castSpell" as const, objectId: id, targets: [] });
    const hand = [{ objectId: "sw", cardId: "soul_warden" }, { objectId: "gb", cardId: "grizzly_bears" }, { objectId: "sh", cardId: "shock" }];
    const lands = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, cardId: i % 2 ? "plains" : "forest", controller: 0 as const }));
    const all = [cast("sw"), cast("gb"), cast("sh"), { type: "pass" as const }];
    const three = a.watcherFirstCandidates(mkView({ hand, battlefield: lands(3) }), all)!;
    expect(three.map((x) => (x as { objectId?: string }).objectId ?? "pass")).toEqual(["sw", "sh", "pass"]); // the Bears wait; the Shock and the pass stay
    expect(a.watcherFirstCandidates(mkView({ hand, battlefield: lands(2) }), all)).toBeNull(); // two lands: Warden + Bears is three mana
    expect(a.watcherFirstCandidates(mkView({ hand, battlefield: lands(3) }), [cast("gb"), cast("sh"), { type: "pass" as const }])).toBeNull(); // no watcher among the plays
    // a watcher of OPPONENTS' creatures only is no reason to hurry (the shape reads the controller)
    expect(a.watcherFirstCandidates(mkView({ hand: [{ objectId: "gb", cardId: "grizzly_bears" }, { objectId: "hg", cardId: "hill_giant" }], battlefield: lands(6) }), [cast("gb"), cast("hg")])).toBeNull();
  });

  it("book of shame 88 (post-S49 — the Sealed probe: 69 of 195 Lightning Bolts at the face of an empty board, thirteen life or more): removal is not thrown at a healthy face — it waits for a creature, for lethal, or for an opponent within reach; the aggro deck's burn is reach, as before", () => {
    const bolt = (to: "face" | string) => ({ type: "castSpell" as const, objectId: "lb", targets: [to === "face" ? { kind: "player" as const, player: 1 as const } : { kind: "object" as const, id: to }] });
    const v = (life: [number, number], theirs: Obj[] = []) => mkView({ life, hand: [{ objectId: "lb", cardId: "lightning_bolt" }], battlefield: [{ id: "m", cardId: "mountain", controller: 0 }, ...theirs] });
    const mid = agent("midrange"), ctl = agent("control"), agg = agent("aggro");
    expect(mid.faceBurnHoldGated(v([20, 20]), bolt("face"))).toBe(true); // the reported cast: turn one, an empty board
    expect(ctl.faceBurnHoldGated(v([20, 14]), bolt("face"))).toBe(true);
    expect(mid.scorePriorityAction(v([20, 20]), bolt("face"))).toBe(-Infinity);
    expect(mid.faceBurnHoldGated(v([20, 8]), bolt("face"))).toBe(false); // within reach: the burn is closing
    expect(mid.faceBurnHoldGated(v([20, 3]), bolt("face"))).toBe(false); // lethal
    expect(agg.faceBurnHoldGated(v([20, 20]), bolt("face"))).toBe(false); // the race is the plan
    const bears: Obj[] = [{ id: "x", cardId: "grizzly_bears", controller: 1 }];
    expect(mid.faceBurnHoldGated(v([20, 20], bears), bolt("x"))).toBe(false); // at a creature: removal, never held
    expect(mid.scorePriorityAction(v([20, 20], bears), bolt("x"))).toBeGreaterThan(mid.scorePriorityAction(v([20, 20], bears), { type: "pass" }));
    // a VARIABLE amount (X / mana spent — Sacred Helix, Blaze) was outside the rule; book 172 reads it at the X cast (four at twenty: held)
    const drain = mkView({ hand: [{ objectId: "h", cardId: "sacred_helix" }], battlefield: [] });
    expect(mid.faceBurnHoldGated(drain, { type: "castSpell", objectId: "h", targets: [{ kind: "player", player: 1 }] })).toBe(true);
    expect(agent("midrange").faceBurnHoldGated(drain, { type: "castSpell", objectId: "h", targets: [{ kind: "player", player: 1 }] })).toBe(true);
  });

  it("book of shame 89 (S50, Flametongue Kavu): the four goes at the best creature it KILLS before the biggest it only wounds; with only our own side to hit, at the one that survives or costs least; the cast waits when its trigger can only hurt us, and is worth more when it kills", async () => {
    const a = agent();
    const L = Array.from({ length: 4 }, (_, i) => ({ id: `l${i}`, cardId: "mountain", controller: 0 as const }));
    const req = (ids: string[]) => ({ player: 0 as const, purpose: "chooseTarget" as const, source: { cardId: "flametongue_kavu", effects: [{ type: "damage" as const, amount: 4, target: 0 }] }, actions: ids.map((id) => ({ type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id }] })) });
    const pick = async (v: GameView, ids: string[]) => ((await a.chooseAction(v, req(ids) as never)) as { targets: { id: string }[] }).targets[0]!.id;
    const board = mkView({ battlefield: [{ id: "k", cardId: "flametongue_kavu", controller: 0 }, { id: "angel", cardId: "serra_angel", controller: 0 }, { id: "wurm", cardId: "pelakka_wurm", controller: 0 }, { id: "g", cardId: "hill_giant", controller: 1 }, { id: "w", cardId: "pelakka_wurm", controller: 1 }, { id: "b", cardId: "grizzly_bears", controller: 1 }] });
    expect(await pick(board, ["k", "angel", "g", "w", "b"])).toBe("g"); // the 3/3 dies; the 7/7 would not (it took the Wurm before)
    expect(await pick(board, ["k", "angel", "w"])).toBe("w"); // nothing dies: the biggest
    expect(await pick(board, ["k", "angel", "wurm"])).toBe("wurm"); // only ours: the one that survives four
    expect(["k", "angel"]).toContain(await pick(board, ["k", "angel"])); // only ours, both die: the lesser loss
    expect(await pick(mkView({ battlefield: [{ id: "k", cardId: "flametongue_kavu", controller: 0 }, { id: "angel", cardId: "serra_angel", controller: 0 }] }), ["k", "angel"])).toBe("k"); // a 4/2 for {3}{R} before a 4/4 flier
    const cast = { type: "castSpell" as const, objectId: "h", targets: [] };
    const hand = [{ objectId: "h", cardId: "flametongue_kavu" }];
    expect(a.entersHarmGated(mkView({ hand, battlefield: L }), cast)).toBe(true); // an empty table: it would shoot itself
    expect(a.entersHarmGated(mkView({ hand, battlefield: [...L, { id: "b", cardId: "grizzly_bears", controller: 0 }] }), cast)).toBe(true); // or our Bears
    expect(a.entersHarmGated(mkView({ hand, battlefield: [...L, { id: "wurm", cardId: "pelakka_wurm", controller: 0 }] }), cast)).toBe(false); // our Wurm shrugs it off
    expect(a.entersHarmGated(mkView({ hand, battlefield: [...L, { id: "w", cardId: "pelakka_wurm", controller: 1 }] }), cast)).toBe(false); // theirs to hit, even unkillable: the body is the point
    expect(a.scorePriorityAction(mkView({ hand, battlefield: L }), cast)).toBe(-Infinity);
    const kill = mkView({ hand, battlefield: [...L, { id: "g", cardId: "hill_giant", controller: 1 }] }), noKill = mkView({ hand, battlefield: [...L, { id: "w", cardId: "pelakka_wurm", controller: 1 }] });
    expect(a.entersKillBonus(kill, cast)).toBeGreaterThan(0);
    expect(a.entersKillBonus(noKill, cast)).toBe(0);
    expect(a.entersHarmGated(mkView({ hand: [{ objectId: "h", cardId: "grizzly_bears" }], battlefield: L }), cast)).toBe(false); // any other creature: not the shape
  });

  it("book of shame 119 (post-S59 — the Manaba's first measure: three taps a game, two of them wasted): a mana ability paid by tapping a creature is a burst held to three tests — it enables only a card the pilot would cast now, never an X spell; on our own turn it is refused when the attack the tapped blockers let through takes us to five or less; and at the opponent's end step it is taken for its own sake while a permanent of ours pays on their gaining life", () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["tapburst", "lotuscheck"] });
    const F = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, cardId: "taiga", controller: 0 as const }));
    const tap = (color: "R" | "G") => ({ type: "activateAbility" as const, objectId: "m", abilityIndex: 0, targets: [], color });
    const M = { id: "m", cardId: "manaba", controller: 0 as const };
    const v = (hand: string[], lands: number, extra: { id: string; cardId: string; controller: 0 | 1 }[] = [], o: { life?: [number, number]; step?: string; activePlayer?: 0 | 1 } = {}) => mkView({ hand: hand.map((c, i) => ({ objectId: `h${i}`, cardId: c })), battlefield: [...F(lands), M, ...extra], ...o });
    // the card: one mana short of a Hill Giant — tapped for it; nothing to cast — not tapped
    expect(a.manaBurst(v(["hill_giant"], 3), tap("R"))).toEqual({ enables: true });
    expect(a.manaBurst(v(["forest"], 3), tap("R"))).toEqual({ enables: false });
    expect(a.manaBurst(v(["hill_giant"], 4), tap("R"))).toEqual({ enables: false }); // already payable
    // two short, and a second Snake ready: the first tap is taken
    expect(a.manaBurst(v(["hill_giant"], 2), tap("R"))).toEqual({ enables: false });
    expect(a.manaBurst(v(["hill_giant"], 2, [{ id: "mv", cardId: "moss_viper", controller: 0 }]), tap("R"))).toEqual({ enables: true });
    // a flash creature the pilot will not cast on its own turn (book 115), and an X spell: no tap toward either — the old pilot tapped for both
    expect(a.manaBurst(v(["reapers_forerunner"], 2), tap("G"))).toEqual({ enables: false });
    expect(old.manaBurst(v(["reapers_forerunner"], 2), tap("G"))).toEqual({ enables: true });
    expect(a.manaBurst(v(["savage_twister"], 1), tap("R"))).toEqual({ enables: false });
    expect(old.manaBurst(v(["savage_twister"], 1), tap("R"))).toEqual({ enables: true });
    // …but toward the flash creature at THEIR end step, where it is cast
    expect(a.manaBurst(v(["reapers_forerunner"], 2, [], { activePlayer: 1, step: "END" }), tap("G"))).toEqual({ enables: true });
    // the blockers: the Manaba is our only blocker, two 3/3s across, eight life — tapping it lets six through to two
    const giants = [{ id: "g1", cardId: "hill_giant", controller: 1 as const }, { id: "g2", cardId: "hill_giant", controller: 1 as const }];
    expect(a.manaBurst(v(["hill_giant"], 3, giants, { life: [8, 20] }), tap("R"))).toEqual({ enables: false });
    expect(a.manaBurst(v(["hill_giant"], 3, giants, { life: [20, 20] }), tap("R"))).toEqual({ enables: true }); // at twenty it is a fair trade
    expect(old.manaBurst(v(["hill_giant"], 3, giants, { life: [8, 20] }), tap("R"))).toEqual({ enables: true });
    // the payoff: a Rage Cobra beside it, their end step, an empty stack — tapped with nothing to cast (once: the green action, not five alike)
    const cobra = [{ id: "rc", cardId: "rage_cobra", controller: 0 as const }];
    expect(a.manaBurst(v([], 3, cobra, { activePlayer: 1, step: "END" }), tap("G"))).toEqual({ enables: true });
    expect(a.manaBurst(v([], 3, cobra, { activePlayer: 1, step: "END" }), tap("R"))).toEqual({ enables: false });
    expect(a.manaBurst(v([], 3, [], { activePlayer: 1, step: "END" }), tap("G"))).toEqual({ enables: false }); // no Cobra: nothing to gain
    expect(a.manaBurst(v([], 3, cobra), tap("G"))).toEqual({ enables: false }); // our own turn: the Snakes would not untap before their attack
  });

  it("book of shame 120 (post-S59 — Chris: \"I have noticed the AI occasionally crack a Black Lotus and then not use the mana\"; and \"use several snakes to pump up an X spell\"): a Lotus is cracked only toward a card the pilot would cast now — not a flash creature on its own turn, not a Savage Twister with nothing to sweep; and a tap burst pays into an X spell or an activated ability the lands cannot reach when the scorer would take it", () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["lotuscheck", "tapsink"] });
    const lotus = { type: "activateAbility" as const, objectId: "bl", abilityIndex: 0, targets: [], color: "G" as const };
    const L = (hand: string[], extra: { id: string; cardId: string; controller: 0 | 1 }[] = []) => mkView({ hand: hand.map((c, i) => ({ objectId: `h${i}`, cardId: c })), battlefield: [{ id: "bl", cardId: "black_lotus", controller: 0 }, ...extra] });
    expect(a.manaBurst(L(["gray_ogre"]), { ...lotus, color: "R" })).toEqual({ enables: true }); // a card it will cast
    expect(a.manaBurst(L(["reapers_forerunner"]), lotus)).toEqual({ enables: false }); // book 115 holds it for their end step: the Lotus stays
    expect(old.manaBurst(L(["reapers_forerunner"]), lotus)).toEqual({ enables: true }); // …it was cracked, and the mana drained away
    expect(a.manaBurst(L(["savage_twister"]), { ...lotus, color: "R" })).toEqual({ enables: false }); // an empty table: nothing for the Twister to do
    expect(old.manaBurst(L(["savage_twister"]), { ...lotus, color: "R" })).toEqual({ enables: true });
    // the sink: three Forests, a Manaba and a Viper — a Savage Twister at X = 1 reaches only their Elf; two Snakes make it X = 3 for their two 3/3s
    const F = Array.from({ length: 3 }, (_, i) => ({ id: `f${i}`, cardId: "taiga", controller: 0 as const }));
    const tap = { type: "activateAbility" as const, objectId: "m", abilityIndex: 0, targets: [], color: "R" as const };
    const snakes = [{ id: "m", cardId: "manaba", controller: 0 as const }, { id: "mv", cardId: "moss_viper", controller: 0 as const }];
    const giants = [{ id: "g1", cardId: "hill_giant", controller: 1 as const }, { id: "g2", cardId: "hill_giant", controller: 1 as const }];
    const tw = mkView({ hand: [{ objectId: "h0", cardId: "savage_twister" }], battlefield: [...F, ...snakes, ...giants] });
    expect(a.manaBurst(tw, tap)).toEqual({ enables: true });
    expect(old.manaBurst(tw, tap)).toEqual({ enables: false });
    expect(a.manaBurst(mkView({ hand: [{ objectId: "h0", cardId: "savage_twister" }], battlefield: [...F, ...snakes] }), tap)).toEqual({ enables: false }); // nothing across: no X is worth the Snakes
  });

  it("book of shame 121 (post-S59 — Chris: the AI turns down two 1/1 tokens for a 2/2 with abilities; it had no two-on-one block outside menace): an attacker no single blocker would take is offered a pair — two 1/1 tokens kill a Rage Cobra, two Bears kill a Hill Giant and lose one; not when the pair cannot kill it, not when one blocker does it alone, not against first strike; the old pilot blocks none of these", () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["gangblock"] });
    const v = (mine: string[], attacker: string) => mkView({ activePlayer: 1, step: "DECLARE_BLOCKERS", battlefield: [...mine.map((c, i) => ({ id: `b${i}`, cardId: c, controller: 0 as const })), { id: "x", cardId: attacker, controller: 1 as const, tapped: true }], combat: { attackers: ["x"], blocks: [] } });
    const plan = (ag: HeuristicAgent, mine: string[], attacker: string) => ag.planBlocks(v(mine, attacker), ["x"]).map((b) => b.blocker).sort();
    expect(plan(a, ["goblin_1_1", "goblin_1_1"], "rage_cobra")).toEqual(["b0", "b1"]); // two 1/1s for the 2/2
    expect(plan(old, ["goblin_1_1", "goblin_1_1"], "rage_cobra")).toEqual([]);
    expect(plan(a, ["grizzly_bears", "grizzly_bears"], "hill_giant")).toEqual(["b0", "b1"]); // four power into a 3/3; it kills one Bear
    expect(plan(old, ["grizzly_bears", "grizzly_bears"], "hill_giant").length).toBeLessThan(2); // never the pair
    expect(plan(a, ["goblin_1_1", "goblin_1_1"], "hill_giant").length).toBeLessThan(2); // two power does not kill a 3/3: no pair (one token may still chump, as before)
    expect(plan(a, ["hill_giant", "goblin_1_1"], "grizzly_bears")).toEqual(["b0"]); // the Giant does it alone
    expect(plan(a, ["goblin_1_1", "goblin_1_1", "goblin_1_1"], "rage_cobra")).toHaveLength(2); // a pair, not a crowd
    expect(plan(a, ["grizzly_bears", "grizzly_bears"], "fencing_ace")).toEqual(plan(old, ["grizzly_bears", "grizzly_bears"], "fencing_ace")); // double strike: as it was
  });

  it("book of shame 122 (post-S59 — Chris: under Clio's counters his Deadly Recluse and Reaper's Forerunner had no power, and the AI's pumped Kavu would not attack into them): deathtouch is damage dealt — a blocker with no power kills nothing, deters nothing, and is worth no more for the keyword; with a point of power it is the trade it always was", () => {
    const a = agent();
    const board = (reclusePower: number) => { const v = mkView({ activePlayer: 0, battlefield: [{ id: "k", cardId: "flametongue_kavu", controller: 0 }, { id: "r", cardId: "deadly_recluse", controller: 1 }] }); return { ...v, battlefield: v.battlefield.map((o) => (o.id === "r" ? { ...o, power: reclusePower } : o)) }; };
    const sim = (v: GameView) => { const cs = viewCreatures(v); return { kavu: cs.find((c) => c.id === "k")!, recluse: cs.find((c) => c.id === "r")! }; };
    // as the AI's model of THEIR block of our Kavu (the attack sim asks blockGain from the blocker's side)
    const live = board(1), shrunk = board(0), under = board(-2);
    expect(a.blockGain(live, sim(live).recluse, sim(live).kavu)).toBeGreaterThan(0); // a 1/2 deathtouch eats the Kavu: they block, we hold
    const eats = a.blockGain(live, sim(live).recluse, sim(live).kavu);
    expect(a.blockGain(shrunk, sim(shrunk).recluse, sim(shrunk).kavu)).toBeLessThan(eats - 1.5); // no power: a chump that kills nothing (the Kavu's value is not in it)
    expect(a.blockGain(under, sim(under).recluse, sim(under).kavu)).toBeLessThan(eats - 1.5);
    const recluseOf = (v: GameView) => v.battlefield.find((o) => o.id === "r")!, kavuOf = (v: GameView) => v.battlefield.filter((o) => o.id === "k");
    expect(deterrence(pool, recluseOf(live), kavuOf(live))).toBeGreaterThan(0);
    expect(deterrence(pool, recluseOf(shrunk), kavuOf(shrunk))).toBe(0); // it neither kills nor walls a 4/2
    expect(objectValue(pool, recluseOf(live))).toBeGreaterThan(objectValue(pool, recluseOf(shrunk)) * 2); // and the keyword is not counted on a body that cannot use it
  });

  it("book of shame 118 (post-S58 — Chris, a Limited match: a Nekrataal cast with only black creatures across the table destroyed its caster's own creature): a mandatory enters-destroy counts LEGAL targets — not cast when only our side has one; cast into an empty table (the body is worth the wasted trigger), and whenever theirs has one", () => {
    const a = agent();
    const L = Array.from({ length: 4 }, (_, i) => ({ id: `l${i}`, cardId: "swamp", controller: 0 as const }));
    const cast = { type: "castSpell" as const, objectId: "h", targets: [] }, hand = [{ objectId: "h", cardId: "nekrataal" }];
    const v = (...o: { id: string; cardId: string; controller: 0 | 1 }[]) => mkView({ hand, battlefield: [...L, ...o] });
    expect(a.entersHarmGated(v({ id: "b", cardId: "grizzly_bears", controller: 0 }, { id: "n", cardId: "vampire_nighthawk", controller: 1 }), cast)).toBe(true); // theirs is black: only our Bears can be destroyed
    expect(a.scorePriorityAction(v({ id: "b", cardId: "grizzly_bears", controller: 0 }, { id: "n", cardId: "vampire_nighthawk", controller: 1 }), cast)).toBe(-Infinity);
    expect(a.entersHarmGated(v({ id: "b", cardId: "grizzly_bears", controller: 0 }), cast)).toBe(true); // no creature across at all: the same
    expect(a.entersHarmGated(v(), cast)).toBe(false); // an empty table: nothing to destroy, a 2/1 first striker gained
    expect(a.entersHarmGated(v({ id: "n", cardId: "vampire_nighthawk", controller: 1 }), cast)).toBe(false); // only black creatures anywhere: the trigger finds nothing
    expect(a.entersHarmGated(v({ id: "n2", cardId: "vampire_nighthawk", controller: 0 }, { id: "n", cardId: "vampire_nighthawk", controller: 1 }), cast)).toBe(false); // ours is black too
    expect(a.entersHarmGated(v({ id: "b", cardId: "grizzly_bears", controller: 0 }, { id: "g", cardId: "hill_giant", controller: 1 }), cast)).toBe(false); // theirs to destroy
    expect(a.entersKillBonus(v({ id: "n", cardId: "vampire_nighthawk", controller: 1 }), cast)).toBe(0); // and no kill is credited for a creature it cannot target
  });

  it("book of shame 90 (S50, Furnace Whelp — the pump scored +0.2 at any moment and drained the lands): a self-pump is combat damage on an unblocked attacker or a fight it then wins and survives; never idle, never into a fight that kills it anyway", () => {
    const a = agent();
    const L = Array.from({ length: 3 }, (_, i) => ({ id: `l${i}`, cardId: "mountain", controller: 0 as const }));
    const pump = { type: "activateAbility" as const, objectId: "wh", abilityIndex: 0, targets: [] };
    const v = (foe: string, o: Parameters<typeof mkView>[0] = {}) => mkView({ battlefield: [...L, { id: "wh", cardId: "furnace_whelp", controller: 0 }, { id: "x", cardId: foe, controller: 1 }], ...o });
    const blocks = (foe: string) => v(foe, { step: "DECLARE_BLOCKERS", combat: { attackers: ["wh"], blocks: [{ blocker: "x", attacker: "wh" }] } });
    expect(a.selfPumpGated(v("wall_of_air"), pump)).toBe(true); // the first main phase: the reported drain
    expect(a.scorePriorityAction(v("wall_of_air"), pump)).toBe(-Infinity);
    expect(a.selfPumpGated(v("wall_of_air", { step: "MAIN2" }), pump)).toBe(true);
    expect(a.selfPumpGated(v("wall_of_air", { step: "END", activePlayer: 1 }), pump)).toBe(true);
    expect(a.selfPumpGated(v("wall_of_air", { step: "DECLARE_BLOCKERS", combat: { attackers: ["wh"], blocks: [] } }), pump)).toBe(false); // unblocked: each {R} is a point
    expect(a.selfPumpGated(blocks("wall_of_air"), pump)).toBe(false); // a 1/5 in the way: three more power kills it, and it cannot kill a 2/2
    expect(a.selfPumpGated(blocks("serra_angel"), pump)).toBe(true); // a 4/4 kills the Whelp whatever it does
    expect(a.selfPumpGated(blocks("suntail_hawk"), pump)).toBe(true); // a 1/1: two power is already enough
    // blocking: the pump wins the fight against an attacker that cannot kill it
    expect(a.selfPumpGated(v("wall_of_air", { step: "DECLARE_BLOCKERS", activePlayer: 1, combat: { attackers: ["x"], blocks: [{ blocker: "wh", attacker: "x" }] } }), pump)).toBe(false);
    // not the shape: the Warhammer's equip, a mana ability
    expect(a.selfPumpGated(mkView({ battlefield: [...L, { id: "eb", cardId: "llanowar_elves", controller: 0 }] }), { type: "activateAbility", objectId: "eb", abilityIndex: 0, targets: [] })).toBe(false);
  });

  it("book 90, amended (2026-12-26, the basic-land cycle's red card): a pump GRANTED to the creature is gated as a printed one — it was marked with its zone, slipped the gate and drained the lands in our own upkeep", () => {
    const granter = { id: "t_granted_pump", name: "t", source: "custom", manaCost: "{2}{R}{R}", types: ["Creature"], subtypes: ["Elemental"], power: 3, toughness: 3, abilities: [{ kind: "static", effects: [{ type: "grantAbility", zone: "battlefield", scope: "self", ability: { kind: "activated", cost: { mana: "{R}" }, effects: [{ type: "modifyPT", power: 1, toughness: 0, scope: "self", duration: "UNTIL_END_OF_TURN" }] } }] }] } as unknown as Parameters<typeof pool.set>[1];
    pool.set(granter.id, granter);
    const a = agent();
    const pump = { type: "activateAbility" as const, objectId: "p", abilityIndex: 1, targets: [] };
    const v = (o: Parameters<typeof mkView>[0]) => mkView({ battlefield: [{ id: "l", cardId: "mountain", controller: 0 }, { id: "p", cardId: "grizzly_bears", controller: 0 }], ...o });
    const at = (o: Parameters<typeof mkView>[0]) => { const w = v(o); w.battlefield[1] = { ...w.battlefield[1]!, cardId: granter.id, power: 3, toughness: 3 }; return w; };
    expect(a.selfPumpGated(at({ step: "UPKEEP" }), pump)).toBe(true);
    expect(a.selfPumpGated(at({ step: "DECLARE_BLOCKERS", combat: { attackers: ["p"], blocks: [] } }), pump)).toBe(false);
  });

  it("book of shame 91 (S50, Seasoned Pyromancer): our own discard gives up a land first once the mana is comfortable; short of lands it keeps them; the graveyard's two Elementals wait for idle mana", async () => {
    const a = agent();
    const L = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, cardId: "mountain", controller: 0 as const }));
    const hand = [{ objectId: "m", cardId: "mountain" }, { objectId: "s", cardId: "shock" }, { objectId: "k", cardId: "flametongue_kavu" }];
    const req = { player: 0 as const, purpose: "discard" as const, actions: hand.map((h) => ({ type: "discard" as const, objectId: h.objectId })) };
    const pick = async (lands: number) => ((await a.chooseAction(mkView({ hand, battlefield: L(lands) }), req as never)) as { objectId: string }).objectId;
    expect(await pick(5)).toBe("m"); // six lands with this one: it is the free discard (and makes no Elemental — the cost of keeping a spell)
    expect(await pick(2)).not.toBe("m"); // three lands in all: the land stays
    const gv = (o: Parameters<typeof mkView>[0]) => { const v = mkView({ battlefield: L(5), ...o }); (v as { graveyardObjects: unknown }).graveyardObjects = [[{ objectId: "gp", cardId: "seasoned_pyromancer" }], []]; (v as { graveyards: unknown }).graveyards = [["seasoned_pyromancer"], []]; return v; };
    const act = { type: "activateAbility" as const, objectId: "gp", abilityIndex: 1, targets: [] };
    expect(a.graveyardTokensGated(gv({}), act)).toBe(true); // the first main phase: the hand comes first
    expect(a.graveyardTokensGated(gv({ step: "MAIN2" }), act)).toBe(false); // the second, nothing in hand: idle mana
    expect(a.graveyardTokensGated(gv({ step: "MAIN2", hand: [{ objectId: "k", cardId: "flametongue_kavu" }] }), act)).toBe(true); // a castable card first
    expect(a.scorePriorityAction(gv({ step: "MAIN2" }), act)).toBeGreaterThan(a.scorePriorityAction(gv({ step: "MAIN2" }), { type: "pass" }));
  });

  it("book of shame 92 (S50, pinned as they stand): Rage Cobra's counters go on our evasive creature, else our best body, never theirs (Vitalist's rule, book 83); the Sharpshooter is cast before the creature it would watch (book 87)", async () => {
    const a = agent();
    const v = mkView({ battlefield: [{ id: "c", cardId: "rage_cobra", controller: 0 }, { id: "hawk", cardId: "suntail_hawk", controller: 0 }, { id: "gi", cardId: "hill_giant", controller: 0 }, { id: "t", cardId: "pelakka_wurm", controller: 1 }] });
    const req = (ids: string[]) => ({ player: 0 as const, purpose: "chooseTarget" as const, source: { cardId: "rage_cobra", effects: [{ type: "addCounters" as const, kind: "+1/+1", count: { ref: "eventLife" as const }, target: 0 }] }, actions: ids.map((id) => ({ type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id }] })) });
    const pick = async (ids: string[]) => ((await a.chooseAction(v, req(ids) as never)) as { targets: { id: string }[] }).targets[0]!.id;
    expect(await pick(["c", "hawk", "gi", "t"])).toBe("hawk");
    expect(await pick(["c", "gi", "t"])).toBe("gi");
    expect(await pick(["c", "t"])).toBe("c");
    const cast = (id: string) => ({ type: "castSpell" as const, objectId: id, targets: [] });
    const w = mkView({ hand: [{ objectId: "ss", cardId: "shocking_sharpshooter" }, { objectId: "gp", cardId: "goblin_piker" }], battlefield: Array.from({ length: 4 }, (_, i) => ({ id: `l${i}`, cardId: "mountain", controller: 0 as const })) });
    expect(a.watcherFirstCandidates(w, [cast("ss"), cast("gp")])!.map((x) => (x as { objectId: string }).objectId)).toEqual(["ss"]);
  });

  it("book of shame 93 (post-S52, Chris — a Bonesplitter passed back and forth to use up the mana): an equip the predictor calls unchanged is REFUSED, not merely scored a quarter-point under passing (the softmax still picked it one window in ten)", () => {
    const a = agent();
    const lands = Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, cardId: "swamp", controller: 0 as const }));
    const equip = (to: string) => ({ type: "activateAbility" as const, objectId: "bs", abilityIndex: 1, targets: [{ kind: "object" as const, id: to }] });
    const board = (o: Parameters<typeof mkView>[0] = {}, b1: Partial<Obj> = {}, b2: Partial<Obj> = {}) => mkView({ battlefield: [...lands, { id: "bs", cardId: "bonesplitter", controller: 0, attachedTo: "b1" }, { id: "b1", cardId: "grizzly_bears", controller: 0, ...b1 }, { id: "b2", cardId: "hill_giant", controller: 0, ...b2 }], ...o });
    expect(a.scorePriorityAction(board(), equip("b2"))).toBe(-Infinity); // two ready creatures, the first main phase
    expect(a.scorePriorityAction(board(), equip("b1"))).toBe(-Infinity); // the same host
    expect(a.scorePriorityAction(board({ step: "MAIN2" }, { tapped: true }), equip("b2"))).toBe(-Infinity); // after combat, onto the one that stayed home
    expect(a.scorePriorityAction(board({ step: "MAIN2" }, {}, { tapped: true }), equip("b2"))).toBe(-Infinity);
    expect(a.scorePriorityAction(board({}, { summoningSick: true }), equip("b2"))).toBeGreaterThan(a.scorePriorityAction(board({}, { summoningSick: true }), { type: "pass" })); // book 86's one real move stands
  });

  it("book of shame 97 (post-S53, Chris — the Levy's wide board under Clio never blocked until lethal): a creature with no power left is cheap to throw in front of an attacker — the locked tokens chump; live 1/1s at healthy life still do not", async () => {
    const board = (depth: number) => {
      const v = mkView({ step: "DECLARE_BLOCKERS", activePlayer: 1, life: [14, 20], combat: { attackers: ["clio"], blocks: [] }, battlefield: [...Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, cardId: "soldier_1_1", controller: 0 as const })), { id: "clio", cardId: "clio_lady_of_the_depths", controller: 1, tapped: true }, { id: "tr", cardId: "traumatizer", controller: 1 }] });
      for (const o of v.battlefield) { if (o.controller === 0 && o.power !== null) o.power = 1 - depth; if (o.id === "clio") o.counters = { depth }; }
      return v;
    };
    const req = { player: 0 as const, purpose: "declareBlocker" as const, actions: [{ type: "doneDeclaringBlockers" as const }, ...[0, 1, 2, 3, 4, 5].map((i) => ({ type: "declareBlocker" as const, blocker: `t${i}`, attacker: "clio" }))] };
    const blocks = async (depth: number) => { let n = 0; for (let k = 0; k < 20; k++) if ((await new HeuristicAgent(k + 1, pool, difficultyProfile("master", "midrange", [])).chooseAction(board(depth), req as never)).type === "declareBlocker") n += 1; return n; };
    expect(await blocks(2)).toBeGreaterThanOrEqual(18); // −1/1 tokens under Clio: chump the 2/4 (and deny the Traumatizer its mill)
    expect(await blocks(0)).toBeLessThanOrEqual(2); // live 1/1s are worth keeping at 14 life
  });

  it("book of shame 96 (post-S53, Chris — the field burned its removal on anything but Clio, whose depth counters locked its board): a removal's prediction lifts the removed permanent's static P/T from what remains, a debuffed creature is worth less, and a lock that grows each end step is worth its next step — Swords takes Clio over Serra Angel against a wide locked board, and still takes the Angel against a narrow one", () => {
    const board = (tokens: number, depth: number) => {
      const v = mkView({ life: [14, 20], hand: [{ objectId: "h", cardId: "swords_to_plowshares" }], battlefield: [{ id: "pl", cardId: "plains", controller: 0 }, ...Array.from({ length: tokens }, (_, i) => ({ id: `t${i}`, cardId: "soldier_1_1", controller: 0 as const })), { id: "clio", cardId: "clio_lady_of_the_depths", controller: 1 }, { id: "serra", cardId: "serra_angel", controller: 1 }] });
      for (const o of v.battlefield) { if (o.controller === 0 && o.power !== null) o.power = 1 - depth; if (o.id === "clio") o.counters = { depth }; } // Clio's lock, as the engine's view shows it
      return v;
    };
    const swords = (v: GameView, id: string) => agent().scorePriorityAction(v, { type: "castSpell", objectId: "h", targets: [{ kind: "object", id }] });
    const wide = board(6, 2), narrow = board(2, 1);
    expect(swords(wide, "clio")).toBeGreaterThan(swords(wide, "serra") + 1); // the lock on six bodies, and its next step
    expect(swords(narrow, "serra")).toBeGreaterThan(swords(narrow, "clio")); // one counter on two bodies: the 4/4 flier is the threat
  });

  it("book of shame 95 (post-S53, Chris — the field kept attacking into Voracious Cobra): a creature that destroys what it deals combat damage to is a deathtoucher in the attack simulation — a 3/3 stays home against it, and still swings into a plain 2/2", async () => {
    const req = { player: 0 as const, purpose: "declareAttacker" as const, actions: [{ type: "declareAttacker" as const, objectId: "g" }, { type: "doneDeclaringAttackers" as const }] };
    const into = (blocker: string) => mkView({ life: [20, 20], battlefield: [{ id: "g", cardId: "hill_giant", controller: 0 }, { id: "b", cardId: blocker, controller: 1 }] });
    // a fresh agent a board: the attack scores are memoised per turn on the attackers and the lives, not the board
    expect((await agent("midrange").attackChoice(into("voracious_cobra"), req)).type).toBe("doneDeclaringAttackers"); // first strike, then "destroy that creature"
    expect((await agent("midrange").attackChoice(into("grizzly_bears"), req)).type).toBe("declareAttacker"); // a plain 2/2 cannot block it profitably
  });

  it("book of shame 94 (post-S52, Chris — three Essence Scatters at one creature spell, the second creature then walking in): one counter answers one spell; when ours is countered the spell is live again", () => {
    const a = agent("control");
    const lands = Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, cardId: "island", controller: 0 as const }));
    const hand = [{ objectId: "es", cardId: "essence_scatter" }, { objectId: "cs", cardId: "counterspell" }];
    const cast = (id: string, at: string) => ({ type: "castSpell" as const, objectId: id, targets: [{ kind: "stackItem" as const, id: at }] });
    const theirs = { id: "s1", kind: "spell", cardId: "hill_giant", controller: 1 as const };
    const ourFirst = { id: "s2", kind: "spell", cardId: "essence_scatter", controller: 0 as const, targets: [{ kind: "stackItem" as const, id: "s1" }] };
    const theirCounter = { id: "s3", kind: "spell", cardId: "counterspell", controller: 1 as const, targets: [{ kind: "stackItem" as const, id: "s2" }] };
    const v = (stack: unknown[]) => mkView({ hand, battlefield: lands, stack: stack as never, activePlayer: 1 });
    // their creature alone on the stack: a counter is a play
    expect(a.counterWarGated(v([theirs]), cast("es", "s1"))).toBe(false);
    expect(a.scorePriorityAction(v([theirs]), cast("es", "s1"))).toBeGreaterThan(a.scorePriorityAction(v([theirs]), { type: "pass" }));
    // our Scatter is already on it: the second (and the Counterspell) wait
    expect(a.counterWarGated(v([theirs, ourFirst]), cast("es", "s1"))).toBe(true);
    expect(a.scorePriorityAction(v([theirs, ourFirst]), cast("cs", "s1"))).toBe(-Infinity);
    expect(a.stackLive(v([theirs, ourFirst])).get("s1")).toBe(false);
    // they counter our Scatter: their creature is live again — countering it, or their counter, is a play
    const war = v([theirs, ourFirst, theirCounter]);
    expect([...a.stackLive(war)]).toEqual([["s1", true], ["s2", false], ["s3", true]]);
    expect(a.counterWarGated(war, cast("cs", "s3"))).toBe(false);
    expect(a.counterWarGated(war, cast("cs", "s1"))).toBe(false);
    expect(a.counterWarGated(war, cast("cs", "s2"))).toBe(true); // never our own doomed counter
    // and once we have answered their counter, the creature is answered again: no third spell at it
    const ourSecond = { id: "s4", kind: "spell", cardId: "counterspell", controller: 0 as const, targets: [{ kind: "stackItem" as const, id: "s3" }] };
    expect(a.counterWarGated(v([theirs, ourFirst, theirCounter, ourSecond]), cast("es", "s1"))).toBe(true);
    // not a counter: untouched
    expect(a.counterWarGated(v([theirs]), { type: "castSpell", objectId: "x", targets: [] })).toBe(false);
  });

  it("book of shame 98 (post-S54, Chris — a Reassembling Skeleton activated three times in one upkeep): a graveyard card's own return resolves once — while ours from that card is on the stack, a second activation is refused; another Skeleton's is not", () => {
    const a = agent();
    const lands = Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, cardId: "swamp", controller: 0 as const }));
    const ret = (id: string) => ({ type: "activateAbility" as const, objectId: id, abilityIndex: 0, targets: [] });
    const board = (stack: { id: string; kind: string; cardId: string; controller: 0 | 1; sourceId?: string }[]): GameView => ({ ...mkView({ step: "UPKEEP", activePlayer: 1, battlefield: lands }), stack, graveyardObjects: [[{ objectId: "g1", cardId: "reassembling_skeleton" }, { objectId: "g2", cardId: "reassembling_skeleton" }], []], graveyards: [["reassembling_skeleton", "reassembling_skeleton"], []] });
    const pending = [{ id: "stk1", kind: "ability", cardId: "reassembling_skeleton", controller: 0 as const, sourceId: "g1" }];
    expect(a.scorePriorityAction(board([]), ret("g1"))).toBeGreaterThan(-Infinity); // the first is a fine buy on their turn
    expect(a.scorePriorityAction(board(pending), ret("g1"))).toBe(-Infinity); // the same card again: mana for nothing
    expect(a.scorePriorityAction(board(pending), ret("g2"))).toBeGreaterThan(-Infinity); // the other Skeleton is its own return
    expect(a.scorePriorityAction(board([{ ...pending[0]!, controller: 1 }]), ret("g1"))).toBeGreaterThan(-Infinity); // not ours on the stack
  });

  it("book of shame 99 (post-S54, Chris — the Usher mirror's loop, found by the field): a legendary reanimator that drains on a death loops with a second copy of itself, so its return takes the other Usher over any body, from either graveyard; a reanimation spell takes the Usher when one of ours stands; an opposing Usher only slows it (4 a pass against 2); not when the opponent's drain matches ours", async () => {
    const a = agent();
    const t = (id: string) => ({ type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id }] });
    const usherEtb = pool.get("the_usher")!.abilities!.find((x) => x.kind === "triggered" && x.event === "ENTERS_BATTLEFIELD")!;
    const req = (ids: string[]) => ({ player: 0 as const, purpose: "chooseTarget" as const, actions: ids.map(t), source: { cardId: "the_usher", effects: (usherEtb as { effects: unknown[] }).effects } });
    const yards = (mine: string[], theirs: string[], bf: Obj[] = []): GameView => ({ ...mkView({ battlefield: [{ id: "u1", cardId: "the_usher", controller: 0 }, ...bf] }), graveyardObjects: [mine.map((c, i) => ({ objectId: `m${i}`, cardId: c })), theirs.map((c, i) => ({ objectId: `t${i}`, cardId: c }))], graveyards: [mine, theirs] });
    // without a second Usher the best body comes back (the Artisan); with one — ours or theirs — the Usher does
    for (let i = 0; i < 20; i++) {
      expect(await a.chooseAction(yards(["artisan_of_kozilek", "serra_angel"], []), req(["m0", "m1"]) as never)).toEqual(t("m0"));
      expect(await a.chooseAction(yards(["artisan_of_kozilek", "the_usher"], []), req(["m0", "m1"]) as never)).toEqual(t("m1"));
      expect(await a.chooseAction(yards(["artisan_of_kozilek"], ["the_usher"]), req(["m0", "t0"]) as never)).toEqual(t("t0"));
      expect(await a.chooseAction(yards(["artisan_of_kozilek", "the_usher"], [], [{ id: "x1", cardId: "the_usher", controller: 1 }]), req(["m0", "m1"]) as never)).toEqual(t("m1"));
      // the opponent's drains (an Usher and two Blood Artists: 4 a death) match ours: the loop gains nothing and never ends — the Artisan
      expect(await a.chooseAction(yards(["artisan_of_kozilek", "the_usher"], [], [{ id: "x1", cardId: "the_usher", controller: 1 }, { id: "x2", cardId: "blood_artist", controller: 1 }, { id: "x3", cardId: "blood_artist", controller: 1 }]), req(["m0", "m1"]) as never)).toEqual(t("m0"));
    }
    // Zombify with our Usher on the battlefield: the Usher in the graveyard before the Artisan
    const z: GameView = { ...yards(["artisan_of_kozilek", "the_usher"], [], Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, cardId: "swamp", controller: 0 as const }))), hand: [{ objectId: "h_z", cardId: "zombify" }] };
    const cast = (id: string) => ({ type: "castSpell" as const, objectId: "h_z", targets: [{ kind: "object" as const, id }] });
    expect(a.scorePriorityAction(z, cast("m1"))).toBeGreaterThan(a.scorePriorityAction(z, cast("m0")));
  });

  // ---------- S55 (ADR-161): the combo archetype — books 100–106 ----------
  // (the agents package does not import the sim: the Pall straight from the lists' data; plain sixties across)
  const PALL = (JSON.parse(readFileSync(join(CARDS_DIR, "../convocation/formats/open/contributed.json"), "utf8")) as { lists: { key: string; decklist: { cardId: string; count: number }[] }[] }).lists.find((l) => l.key === "pall")!.decklist;
  const MUSTER = [{ cardId: "savannah_lions", count: 4 }, { cardId: "grizzly_bears", count: 32 }, { cardId: "plains", count: 24 }];
  const LOCKS = [{ cardId: "counterspell", count: 4 }, { cardId: "serra_angel", count: 32 }, { cardId: "island", count: 24 }];
  const combo = () => new HeuristicAgent(1, pool, difficultyProfile("master", "combo", MUSTER, PALL));
  const against = () => new HeuristicAgent(1, pool, difficultyProfile("master", "control", PALL, LOCKS));
  const L = (n: number, card = "badlands") => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, cardId: card, controller: 0 as const }));
  const withYards = (v: GameView, mine: string[], theirs: string[] = []): GameView => ({ ...v, graveyards: [mine, theirs], graveyardObjects: [mine.map((c, i) => ({ objectId: `m${i}`, cardId: c })), theirs.map((c, i) => ({ objectId: `t${i}`, cardId: c }))] });
  const castAt = (id: string, target?: string) => ({ type: "castSpell" as const, objectId: id, targets: target ? [{ kind: "object" as const, id: target }] : [] });

  it("the plan is the list's: a deck that holds the setup, a start and two of the piece has it — the Pall's own sixty, piloted as combo or not; the Muster has none; an opponent on the Pall is read as one", () => {
    expect(difficultyProfile("master", "combo", MUSTER, PALL).plan?.key).toBe("pall");
    expect(difficultyProfile("master", "combo", MUSTER, PALL).archetype).toBe("midrange"); // weighed as midrange, steered by the plan
    expect(difficultyProfile("master", "aggro", PALL, MUSTER).plan).toBeUndefined();
    expect(difficultyProfile("master", "aggro", PALL, MUSTER).opponentPlan?.key).toBe("pall");
    expect(difficultyProfile("master", "combo", MUSTER).plan).toBeUndefined(); // no list given: no plan (as before S55)
    expect(difficultyProfile("apprentice", "combo", MUSTER, PALL).plan).toBeUndefined(); // the apprentice does not read plans
  });

  it("book of shame 100 (S55 — Buried Alive sat in hand until turn six): a combo list casts its setup when a start is in hand, on the battlefield or within reach by the deck's count — without the plan the S30 gate holds; the setup buries three Ushers; a fourth setup is not cast into three", () => {
    const a = combo();
    const v = mkView({ hand: [{ objectId: "h_b", cardId: "buried_alive" }, { objectId: "h_n", cardId: "vampire_nighthawk" }], battlefield: L(3) });
    expect(a.buriedGated(v, castAt("h_b"))).toBe(false); // nine starts and five dig cards in fifty: within two draws
    expect(agent().buriedGated(v, castAt("h_b"))).toBe(true); // a deck with no plan: only with a reanimator in hand
    expect(a.scorePriorityAction(v, castAt("h_b"))).toBeGreaterThan(a.scorePriorityAction(v, castAt("h_n"))); // the setup before the fair body
    expect(a.scorePriorityAction(v, castAt("h_n"))).toBe(-Infinity); // book 102: a fair card waits while the setup is castable
    // what it buries: the Usher, three times, whatever else the library offers
    const pick = (id: string) => ({ type: "searchPick" as const, objectId: id });
    const req = { player: 0 as const, purpose: "searchLibrary" as const, actions: [{ type: "declineSearch" as const }, pick("x_a"), pick("x_u"), pick("x_n")], revealed: [{ objectId: "x_a", cardId: "blood_artist" }, { objectId: "x_u", cardId: "the_usher" }, { objectId: "x_n", cardId: "vampire_nighthawk" }], source: { cardId: "buried_alive", effects: pool.get("buried_alive")!.spellEffect! } };
    for (const yard of [[], ["the_usher"], ["the_usher", "the_usher"]]) expect(a.searchChoice(withYards(v, yard), req as never)).toEqual(pick("x_u"));
    expect(a.planGated(withYards(v, ["the_usher", "the_usher", "the_usher"]), castAt("h_b"))).toBe(true);
    // and the second Usher cast beside the first IS the loop — the S27 "never a second copy of a legend" rule steps aside
    const two = mkView({ hand: [{ objectId: "h_u", cardId: "the_usher" }], battlefield: [...L(6), { id: "u1", cardId: "the_usher", controller: 0 }] });
    expect(a.legendDuplicateGated(two, castAt("h_u"))).toBe(false);
    expect(a.loopCastBonus(two, castAt("h_u"))).toBeGreaterThan(40);
    const witch = mkView({ hand: [{ objectId: "h_w", cardId: "the_jet_witch" }], battlefield: [...L(6), { id: "w1", cardId: "the_jet_witch", controller: 0 }] });
    expect(a.legendDuplicateGated(witch, castAt("h_w"))).toBe(true); // a legend that does not loop is still never doubled
  });

  it("book of shame 101 (S55 — 220 of 338 Zombifies brought back a Nighthawk, the Rats, a Witch): the plan's start is aimed at the plan's piece; a fair return waits while the plan is live", () => {
    const a = combo();
    const board = (yard: string[], life: [number, number] = [20, 20], hand: { objectId: string; cardId: string }[] = []) => withYards(mkView({ hand: [{ objectId: "h_z", cardId: "zombify" }, ...hand], battlefield: L(4), life }), yard);
    const v = board(["vampire_nighthawk", "the_usher", "the_usher"]);
    expect(a.planGated(v, castAt("h_z", "m0"))).toBe(true);
    expect(a.planGated(v, castAt("h_z", "m1"))).toBe(false);
    expect(a.scorePriorityAction(v, castAt("h_z", "m1"))).toBeGreaterThan(a.scorePriorityAction(v, { type: "pass" }) + 20); // the loop
    expect(a.planGated(board(["vampire_nighthawk"], [20, 20], [{ objectId: "h_b", cardId: "buried_alive" }]), castAt("h_z", "m0"))).toBe(true); // the setup is in hand: wait
    expect(a.planGated(board(["vampire_nighthawk"], [20, 20]), castAt("h_z", "m0"))).toBe(true); // healthy, nothing buried: still held
    expect(a.planGated(board(["vampire_nighthawk"], [8, 20]), castAt("h_z", "m0"))).toBe(false); // at eight life with nothing set up: the body
  });

  it("book of shame 102 (S55 — no draw from the Jet Witch in 58% of games): a combo list digs while its plan is not assembled — the Witch's draw whatever the hand holds, to a floor over the opponent's power; it stops when the plan is assembled", () => {
    const a = combo();
    const draw = { type: "activateAbility" as const, objectId: "w", abilityIndex: 0, targets: [] };
    const board = (o: { life?: [number, number]; hand?: { objectId: string; cardId: string }[]; yard?: string[]; theirs?: Obj[] } = {}) => withYards(mkView({ step: "MAIN2", hand: o.hand ?? Array.from({ length: 5 }, (_, i) => ({ objectId: `h${i}`, cardId: "badlands" })), battlefield: [...L(3), { id: "w", cardId: "the_jet_witch", controller: 0 }, ...(o.theirs ?? [])], life: o.life ?? [20, 20] }), o.yard ?? []);
    expect(a.lifeForCardsGated(board(), draw)).toBe(false); // five cards in hand, nothing assembled: dig
    expect(new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["witchearly"] }).lifeForCardsGated(board(), draw)).toBe(true); // the S27 discipline, for a deck with no plan (S68: book 145's witchearly replaces it)
    expect(a.lifeForCardsGated(board({ life: [6, 20] }), draw)).toBe(true); // never under five
    expect(a.lifeForCardsGated(board({ life: [12, 20], theirs: [{ id: "g1", cardId: "hill_giant", controller: 1 }, { id: "g2", cardId: "hill_giant", controller: 1 }, { id: "g3", cardId: "hill_giant", controller: 1 }] }), draw)).toBe(true); // nine power across: the floor is thirteen
    expect(a.lifeForCardsGated(board({ yard: ["the_usher", "the_usher"], hand: [{ objectId: "h_z", cardId: "zombify" }] }), draw)).toBe(true); // assembled: stop paying
    // the Tutor fetches the missing half
    const pick = (id: string) => ({ type: "searchPick" as const, objectId: id });
    const req = { player: 0 as const, purpose: "searchLibrary" as const, actions: [{ type: "declineSearch" as const }, pick("x_n"), pick("x_b"), pick("x_z")], revealed: [{ objectId: "x_n", cardId: "vampire_nighthawk" }, { objectId: "x_b", cardId: "buried_alive" }, { objectId: "x_z", cardId: "zombify" }], source: { cardId: "demonic_tutor", effects: pool.get("demonic_tutor")!.spellEffect! } };
    expect(a.searchChoice(board({ hand: [{ objectId: "h_z", cardId: "zombify" }] }), req as never)).toEqual(pick("x_b")); // a start in hand: the setup
    expect(a.searchChoice(board({ hand: [{ objectId: "h_b", cardId: "buried_alive" }] }), req as never)).toEqual(pick("x_z")); // the setup in hand: a start
  });

  it("book of shame 103 (S55 — Dark Ritual paid for a Nighthawk 81 times and for nothing 77): fuel is spent only to make a wanted plan card castable — by colour as well as count, and on our own main phase", () => {
    const a = combo();
    const ritual = castAt("h_r");
    const board = (o: { lands?: number; land?: string; hand: string[]; yard?: string[]; step?: string; activePlayer?: 0 | 1 }) => withYards(mkView({ step: o.step ?? "MAIN1", activePlayer: o.activePlayer ?? 0, hand: [{ objectId: "h_r", cardId: "dark_ritual" }, ...o.hand.map((c, i) => ({ objectId: `h${i}`, cardId: c }))], battlefield: L(o.lands ?? 1, o.land ?? "badlands") }), o.yard ?? []);
    expect(a.scorePriorityAction(board({ hand: ["buried_alive"] }), ritual)).toBeGreaterThan(-Infinity); // one land: the Ritual makes the setup
    expect(a.scorePriorityAction(board({ hand: ["vampire_nighthawk", "blood_artist"] }), ritual)).toBe(-Infinity); // only fair cards: it stays in hand
    expect(a.scorePriorityAction(board({ hand: ["buried_alive"], lands: 3 }), ritual)).toBe(-Infinity); // the setup is castable without it
    expect(a.scorePriorityAction(board({ hand: ["buried_alive"], activePlayer: 1, step: "END" }), ritual)).toBe(-Infinity); // not on their turn: the mana floats away
    // colour: the Usher wants white and red — two Barren Moors and a Ritual make five black mana, not an Usher
    expect(a.scorePriorityAction(board({ hand: ["the_usher"], yard: ["the_usher"], lands: 3, land: "barren_moor" }), ritual)).toBe(-Infinity);
    expect(a.scorePriorityAction(withYards(mkView({ hand: [{ objectId: "h_r", cardId: "dark_ritual" }, { objectId: "h0", cardId: "the_usher" }], battlefield: [{ id: "a", cardId: "scrubland", controller: 0 }, { id: "b", cardId: "badlands", controller: 0 }, { id: "c", cardId: "blood_crypt", controller: 0 }] }), ["the_usher"]), ritual)).toBeGreaterThan(-Infinity); // white from the Scrubland, red from the Badlands
  });

  it("book of shame 104 (S55 — playing against a plan): a counterspell is worth the game at the plan's setup or start and a little less than usual at anything else while the plan stands", () => {
    const a = against();
    const board = (cardId: string) => mkView({ activePlayer: 1, hand: [{ objectId: "h_c", cardId: "counterspell" }], battlefield: [{ id: "i1", cardId: "island", controller: 0 }, { id: "i2", cardId: "island", controller: 0 }], stack: [{ id: "s1", kind: "spell", cardId, controller: 1 }] });
    const counter = { type: "castSpell" as const, objectId: "h_c", targets: [{ kind: "stackItem" as const, id: "s1" }] };
    expect(a.againstPlanBonus(board("buried_alive"), counter)).toBeGreaterThan(20);
    expect(a.againstPlanBonus(board("zombify"), counter)).toBeGreaterThan(20);
    expect(a.againstPlanBonus(board("vampire_nighthawk"), counter)).toBeLessThan(0);
    expect(a.scorePriorityAction(board("buried_alive"), counter)).toBeGreaterThan(a.scorePriorityAction(board("vampire_nighthawk"), counter) + 20);
    expect(agent("control").againstPlanBonus(board("buried_alive"), counter)).toBe(0); // no plan across: nothing changes
  });

  it("book of shame 105 (S55 — graveyard exile is spent once): the Crypt waits for the opponent's graveyard to hold the plan's piece, or for something aimed at that graveyard; the Macabre is used only in response, on the card aimed at, with the next piece as its second; it is not cast as a 2/2 while the plan stands", () => {
    const a = against();
    const crypt = (player: 0 | 1) => ({ type: "activateAbility" as const, objectId: "tc", abilityIndex: 0, targets: [{ kind: "player" as const, player }] });
    const base = (theirs: string[], stack: { id: string; kind: string; cardId: string; controller: 0 | 1; targets?: { kind: "object"; id: string }[] }[] = [], hand: { objectId: string; cardId: string }[] = []) => withYards(mkView({ activePlayer: 1, hand, battlefield: [{ id: "tc", cardId: "tormods_crypt", controller: 0 }], stack }), ["grizzly_bears"], theirs);
    expect(a.scorePriorityAction(base(["vampire_nighthawk", "badlands"]), crypt(1))).toBe(-Infinity); // nothing there worth it yet
    expect(a.scorePriorityAction(base(["the_usher", "the_usher", "the_usher"]), crypt(1))).toBeGreaterThan(a.scorePriorityAction(base(["the_usher", "the_usher", "the_usher"]), { type: "pass" })); // the setup has resolved
    expect(a.scorePriorityAction(base(["the_usher", "the_usher", "the_usher"]), crypt(0))).toBe(-Infinity); // never our own
    const zomb = [{ id: "s1", kind: "spell", cardId: "zombify", controller: 1 as const, targets: [{ kind: "object" as const, id: "t0" }] }];
    expect(agent("control").scorePriorityAction(base(["serra_angel"], zomb), crypt(1))).toBeGreaterThan(-Infinity); // with no plan across: in response to the return
    expect(agent("control").scorePriorityAction(base(["serra_angel"]), crypt(1))).toBe(-Infinity);
    // the Macabre, from the hand
    const mac = (...ids: string[]) => ({ type: "activateAbility" as const, objectId: "h_m", abilityIndex: 0, targets: ids.map((id) => ({ kind: "object" as const, id })) });
    const hand = [{ objectId: "h_m", cardId: "faerie_macabre" }];
    const idle = base(["the_usher", "the_usher"], [], hand);
    expect(a.scorePriorityAction(idle, mac("t0", "t1"))).toBe(-Infinity); // nothing on the stack: held
    expect(a.scorePriorityAction(idle, mac())).toBe(-Infinity);
    expect(a.scorePriorityAction({ ...idle, activePlayer: 0, battlefield: [...idle.battlefield, ...mkView({ battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, { id: "s3", cardId: "swamp", controller: 0 }] }).battlefield] }, castAt("h_m"))).toBe(-Infinity); // not a 2/2 flyer today
    const trig = [{ id: "s1", kind: "trigger", cardId: "the_usher", controller: 1 as const, targets: [{ kind: "object" as const, id: "t1" }] }];
    const live = base(["vampire_nighthawk", "the_usher", "the_usher"], trig, hand);
    expect(a.scorePriorityAction(live, mac("t1", "t2"))).toBeGreaterThan(a.scorePriorityAction(live, { type: "pass" }) + 20); // the trigger's target, and the next Usher
    expect(a.scorePriorityAction(live, mac("t1", "t0"))).toBe(-Infinity); // not the Nighthawk while an Usher remains
    expect(a.scorePriorityAction(live, mac("t0", "t2"))).toBe(-Infinity); // it must take the card aimed at
    expect(a.scorePriorityAction(live, mac("t1"))).toBe(-Infinity); // and not leave the second Usher behind
  });

  it("book of shame 114 (post-S58 — Reaper's Forerunner): the mode is the board's — the graveyard when their plan's piece lies in it or something is aimed at it, the fight for a creature worth the snake (anything it kills and survives), the two tokens otherwise; against a list a graveyard exile answers it is held until there is a graveyard to take, and then cast at once, on our turn or in response", () => {
    const a = against(), fair = agent("midrange");
    const labels = pool.get("reapers_forerunner")!.abilities!.flatMap((ab) => (ab.kind === "triggered" ? ab.modes ?? [] : [])).map((m) => m.label);
    const req = (ms: number[]) => ({ player: 0, purpose: "chooseMode", actions: ms.map((m) => ({ type: "chooseMode" as const, mode: m, label: labels[m]! })), source: { cardId: "reapers_forerunner", effects: [] } }) as never;
    const mode = (ag: HeuristicAgent, v: GameView, ms = [0, 1, 2]) => (ag.modeChoice(v, req(ms)) as { mode: number }).mode;
    const board = (...theirs: string[]) => mkView({ battlefield: theirs.map((c, i) => ({ id: `o${i}`, cardId: c, controller: 1 as const })) });
    expect(mode(fair, board("serra_angel"))).toBe(0); // a 4/4 flier for a 1/1: the fight
    expect(mode(fair, board("llanowar_elves"))).toBe(2); // an Elf is not worth the snake: two tokens
    expect(mode(fair, board("wall_of_blossoms"))).toBe(0); // it kills the 0/4 and lives
    expect(mode(fair, board(), [1, 2])).toBe(2); // nothing to fight, nothing in a graveyard: tokens
    expect(mode(a, withYards(board("serra_angel"), [], ["the_usher", "the_usher"]))).toBe(1); // the plan's piece is in their graveyard
    const zomb = [{ id: "s1", kind: "spell", cardId: "zombify", controller: 1 as const, targets: [{ kind: "object" as const, id: "t0" }] }];
    expect(mode(fair, withYards({ ...board("serra_angel"), stack: zomb as never }, [], ["serra_angel"]))).toBe(1); // no plan across, but a Zombify aimed at it
    expect(mode(fair, withYards(board("llanowar_elves"), [], ["serra_angel"]))).toBe(2); // a graveyard nobody is using is left alone
    // the cast
    const F = L(3, "forest"), hand = [{ objectId: "h_f", cardId: "reapers_forerunner" }];
    const at = (theirYard: string[], extra: Partial<GameView> = {}) => ({ ...withYards(mkView({ hand, battlefield: F, activePlayer: 0, step: "MAIN1" }), [], theirYard), ...extra });
    expect(a.scorePriorityAction(at([]), castAt("h_f"))).toBe(-Infinity); // held: the answer, not a body
    expect(a.scorePriorityAction(at(["vampire_nighthawk"]), castAt("h_f"))).toBe(-Infinity);
    expect(a.scorePriorityAction(at(["the_usher", "the_usher"]), castAt("h_f"))).toBeGreaterThan(a.scorePriorityAction(at(["the_usher", "the_usher"]), { type: "pass" }) + 3); // the setup has resolved: now
    expect(a.scorePriorityAction(at(["the_usher"], { activePlayer: 1, stack: zomb as never }), castAt("h_f"))).toBeGreaterThan(a.scorePriorityAction(at(["the_usher"], { activePlayer: 1, stack: zomb as never }), { type: "pass" }) + 20); // in response to the return
    expect(new HeuristicAgent(1, pool, { ...difficultyProfile("master", "control", PALL, LOCKS), off: ["yardhold"] }).scorePriorityAction(at([], { activePlayer: 1, step: "END" as never }), castAt("h_f"))).toBeGreaterThan(-Infinity); // the switch
    expect(fair.scorePriorityAction(at([], { activePlayer: 1, step: "END" as never }), castAt("h_f"))).toBeGreaterThan(-Infinity); // no plan across: a flash creature like any other (their end step, book 115)
    expect(fair.scorePriorityAction(at([]), castAt("h_f"))).toBe(-Infinity); // book 115: not on our own turn
    expect(fair.entersModesBonus({ ...at([]), battlefield: mkView({ battlefield: [...F, { id: "o0", cardId: "serra_angel", controller: 1 }] }).battlefield }, castAt("h_f"))).toBeGreaterThan(fair.entersModesBonus(at([]), castAt("h_f"))); // a kill is worth more than the tokens
  });

  it("book of shame 117 (post-S58 — Chris held a Swords on 51 turns the pilot would have cast it): one-for-one creature removal waits for a creature worth it — not a token, not a one-drop — unless the opponent's list has nothing better, their board is half our life, or the hand is full", () => {
    const big = [{ cardId: "serra_angel", count: 4 }, { cardId: "llanowar_elves", count: 16 }, { cardId: "plains", count: 20 }], small = [{ cardId: "llanowar_elves", count: 20 }, { cardId: "forest", count: 20 }];
    const mk = (opp: { cardId: string; count: number }[], off?: string[]) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", opp), ...(off ? { off } : {}) });
    const v = (theirs: string[], life = 20, hand = 1) => mkView({ life: [life, 20], hand: [{ objectId: "h_s", cardId: "swords_to_plowshares" }, ...Array.from({ length: hand - 1 }, (_, i) => ({ objectId: `h${i}`, cardId: "plains" }))], battlefield: [{ id: "p", cardId: "plains", controller: 0 }, ...theirs.map((c, i) => ({ id: `o${i}`, cardId: c, controller: 1 as const }))] });
    const at = (id: string) => ({ type: "castSpell" as const, objectId: "h_s", targets: [{ kind: "object" as const, id }] });
    expect(mk(big).removalHoldGated(v(["llanowar_elves"]), at("o0"))).toBe(true); // an Elf, with Serras to come: held
    expect(mk(big, ["removalmatchup"]).removalHoldGated(v(["grizzly_bears"]), at("o0"))).toBe(false); // a Bear is worth the floor (two): not held (book 117 alone)
    expect(mk(big).removalHoldGated(v(["grizzly_bears"]), at("o0"))).toBe(true); // book 129: with four Serras in their list, a Bear waits
    expect(mk(big).removalHoldGated(v(["llanowar_elves", "serra_angel"]), at("o1"))).toBe(false); // the Serra: now
    expect(mk(small).removalHoldGated(v(["llanowar_elves"]), at("o0"))).toBe(false); // nothing better in their list
    expect(mk(big).removalHoldGated(v(["llanowar_elves", "serra_angel"], 8), at("o0"))).toBe(false); // five power at eight life
    expect(mk(big).removalHoldGated(v(["llanowar_elves"], 20, 7), at("o0"))).toBe(false); // a full hand
    expect(mk(big, ["removalhold"]).removalHoldGated(v(["llanowar_elves"]), at("o0"))).toBe(false); // the switch
  });

  it("book of shame 106 (S55): against a plan, discard is worth most before the turn the plan names", () => {
    const a = against();
    const hymn = { type: "castSpell" as const, objectId: "h_h", targets: [{ kind: "player" as const, player: 1 }] };
    const v = (turn: number) => ({ ...mkView({ hand: [{ objectId: "h_h", cardId: "hymn_to_tourach" }], battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }] }), turn });
    expect(a.againstPlanBonus(v(3), hymn)).toBeGreaterThan(0);
    expect(a.againstPlanBonus(v(9), hymn)).toBe(0);
    expect(agent().againstPlanBonus(v(3), hymn)).toBe(0);
  });

  it("book of shame 107 (post-S55, Chris's Coin study — 42 of the Coin's 48 loop wins began from the Pall's own graveyard): a plan's OPTION, `holdSetupAgainstPiece` — against a list that holds the piece too and has the mana for it, the setup is held until the start can follow the same turn; a Ritual that pays for both releases it; against any other list nothing changes. Measured and left off for the Pall (it lost the race for the first Usher): the Pall's own plan is never held", () => {
    const COIN = [{ cardId: "the_usher", count: 4 }, { cardId: "blood_artist", count: 32 }, { cardId: "swamp", count: 24 }];
    const withHold = (opp: typeof COIN) => { const p = difficultyProfile("master", "combo", opp, PALL); return new HeuristicAgent(1, pool, { ...p, plan: { ...p.plan!, holdSetupAgainstPiece: true } }); };
    const vsUsher = withHold(COIN), vsOther = withHold(MUSTER);
    // (the opponent stands on five lands: an Usher of theirs could come next turn)
    const board = (lands: number, hand: string[], theirLands = 5) => mkView({ hand: hand.map((c, i) => ({ objectId: `h${i}`, cardId: c })), battlefield: [...L(lands), ...Array.from({ length: theirLands }, (_, i) => ({ id: `o${i}`, cardId: "swamp", controller: 1 as const }))] });
    const ba = castAt("h0");
    // three lands, Buried Alive and Zombify in hand: against the Muster it is cast; against the Usher deck it waits
    expect(vsOther.buriedGated(board(3, ["buried_alive", "zombify"]), ba)).toBe(false);
    expect(vsUsher.buriedGated(board(3, ["buried_alive", "zombify"]), ba)).toBe(true);
    expect(vsUsher.setupHeld(board(3, ["buried_alive", "zombify"]))).toBe(true);
    expect(vsUsher.scorePriorityAction(board(3, ["buried_alive", "zombify"]), ba)).toBe(-Infinity);
    // seven lands: Buried Alive and then Zombify this turn — go
    expect(vsUsher.buriedGated(board(7, ["buried_alive", "zombify"]), ba)).toBe(false);
    expect(vsUsher.scorePriorityAction(board(7, ["buried_alive", "zombify"]), ba)).toBeGreaterThan(vsUsher.scorePriorityAction(board(7, ["buried_alive", "zombify"]), { type: "pass" }));
    // with no start in hand it waits however much mana there is (a setup with nothing to follow only arms them)
    expect(vsUsher.buriedGated(board(8, ["buried_alive", "vampire_nighthawk"]), ba)).toBe(true);
    // the Usher itself as the start needs eight, and its colours: eight Badlands make no white
    expect(vsUsher.buriedGated(board(8, ["buried_alive", "the_usher"]), ba)).toBe(true);
    const eight = board(6, ["buried_alive", "the_usher"]);
    expect(vsUsher.buriedGated({ ...eight, battlefield: [...eight.battlefield, ...mkView({ battlefield: [{ id: "w1", cardId: "scrubland", controller: 0 }, { id: "w2", cardId: "scrubland", controller: 0 }] }).battlefield] }, ba)).toBe(false);
    // while they are short of the mana for an Usher of their own, the race is on: set up
    expect(vsUsher.buriedGated(board(3, ["buried_alive", "zombify"], 2), ba)).toBe(false);
    // five lands and a Ritual: the Ritual makes seven — it is fuel for the setup AND the start, so it is cast, and then the setup is free
    const five = board(5, ["buried_alive", "zombify", "dark_ritual"]);
    expect(vsUsher.buriedGated(five, ba)).toBe(true);
    expect(vsUsher.scorePriorityAction(five, castAt("h2"))).toBeGreaterThan(-Infinity);
    expect(vsUsher.buriedGated({ ...five, hand: five.hand.filter((c) => c.cardId !== "dark_ritual"), manaPool: { ...five.manaPool, B: 3 }, battlefield: five.battlefield.map((o, i) => (i === 0 ? { ...o, tapped: true } : o)) }, ba)).toBe(false);
    // three lands and a Ritual make five: not enough for both — the Ritual stays in hand
    expect(vsUsher.scorePriorityAction(board(3, ["buried_alive", "zombify", "dark_ritual"]), castAt("h2"))).toBe(-Infinity);
    // the Pall's own plan does not carry the option (measured: it loses the race), so the Pall is never held
    const plain = new HeuristicAgent(1, pool, difficultyProfile("master", "combo", COIN, PALL));
    expect(plain.buriedGated(board(3, ["buried_alive", "zombify"]), ba)).toBe(false);
  });

  it("book of shame 108 (S56 — the counter rule; the probe: counters were lost to COLOUR and to tapping out, not to declining): with a counterspell held, a cast is paid from the lands the counter does not need; a play that leaves the counter payable keeps the hold; a control deck weighs the hold three times as much on its own turn", async () => {
    // the pure solver: Vindicate {1}{W}{B} from two Tundras, two Scrublands and a Swamp, holding Counterspell {U}{U}
    const src = [{ id: "t1", colors: ["W", "U"], creature: false }, { id: "t2", colors: ["W", "U"], creature: false }, { id: "s1", colors: ["W", "B"], creature: false }, { id: "s2", colors: ["W", "B"], creature: false }, { id: "sw", colors: ["B"], creature: false }];
    const taps = reserveTaps(src, "{1}{W}{B}", 0, "{U}{U}")!;
    expect(taps.map((t) => t.id).sort()).toEqual(["s1", "s2", "sw"]); // both Tundras stay
    expect(reserveTaps(src, "{1}{W}{B}", 0, "{W}{U}{U}")).toBeNull(); // Absorb cannot be kept: nothing to arrange
    expect(payableBy(src.slice(0, 2), "{U}{U}")).toBe(true);
    expect(payableBy([src[0]!, src[4]!], "{U}{U}")).toBe(false);
    // the agent: the same board — it answers with a tap of a land the Counterspell does not need, then the rest, then the cast
    const a = agent("control");
    const lands = [["t1", "tundra"], ["t2", "tundra"], ["s1", "scrubland"], ["s2", "scrubland"], ["sw", "swamp"]].map(([id, cardId]) => ({ id: id!, cardId: cardId!, controller: 0 as const }));
    const v = mkView({ hand: [{ objectId: "h_v", cardId: "vindicate" }, { objectId: "h_c", cardId: "counterspell" }], battlefield: [...lands, { id: "o1", cardId: "serra_angel", controller: 1 }] });
    const cast = { type: "castSpell" as const, objectId: "h_v", targets: [{ kind: "object" as const, id: "o1" }] };
    const tapsOffered = [{ type: "tapForMana" as const, objectId: "t1", color: "W" as const }, { type: "tapForMana" as const, objectId: "t1", color: "U" as const }, { type: "tapForMana" as const, objectId: "t2", color: "W" as const }, { type: "tapForMana" as const, objectId: "t2", color: "U" as const }, { type: "tapForMana" as const, objectId: "s1", color: "W" as const }, { type: "tapForMana" as const, objectId: "s1", color: "B" as const }, { type: "tapForMana" as const, objectId: "s2", color: "W" as const }, { type: "tapForMana" as const, objectId: "s2", color: "B" as const }, { type: "tapForMana" as const, objectId: "sw" }];
    const request = { purpose: "priority" as const, player: 0 as const, actions: [{ type: "pass" as const }, cast, ...tapsOffered] };
    const first = a.reservePayment(v, request as never, cast)!;
    expect(first.type).toBe("tapForMana");
    expect(["s1", "s2", "sw"]).toContain((first as { objectId: string }).objectId);
    const second = await a.chooseAction(v, request as never), third = await a.chooseAction(v, request as never), then = await a.chooseAction(v, request as never);
    expect(new Set([first, second, third].map((x) => (x as { objectId: string }).objectId))).toEqual(new Set(["s1", "s2", "sw"]));
    expect(then).toEqual(cast);
    // the old pilot (the rule off) lets the engine pay
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "control", []), off: ["counter"] });
    expect(old.reservePayment(v, request as never, cast)).toBeNull();
    // the hold is kept by a play that leaves the counter payable, and given up by one that does not
    const threats = [{ cardId: "serra_angel", count: 4 }, { cardId: "hill_giant", count: 4 }];
    const c = new HeuristicAgent(1, pool, difficultyProfile("master", "control", threats)), m = new HeuristicAgent(1, pool, difficultyProfile("master", "midrange", threats));
    const quiet = mkView({ hand: [{ objectId: "h_v", cardId: "vindicate" }, { objectId: "h_c", cardId: "counterspell" }, { objectId: "h_a", cardId: "serra_angel" }], battlefield: [...lands, { id: "l1", cardId: "plains", controller: 1 }, { id: "l2", cardId: "plains", controller: 1 }, { id: "l3", cardId: "plains", controller: 1 }, { id: "l4", cardId: "plains", controller: 1 }] });
    const vind = { type: "castSpell" as const, objectId: "h_v", targets: [{ kind: "object" as const, id: "l1" }] }, angel = { type: "castSpell" as const, objectId: "h_a", targets: [] };
    expect(c.holdKeptBonus(quiet, vind)).toBeGreaterThan(0);
    expect(c.holdKeptBonus(quiet, angel)).toBe(0); // five lands, a five-drop: the counter is given up
    expect(c.holdKeptBonus(quiet, vind)).toBeCloseTo(3 * m.holdKeptBonus(quiet, vind), 5);
    expect(old.holdKeptBonus(quiet, vind)).toBe(0);
  });

  it("book of shame 110 (S56 — Protocol, a steal conditional on the host's power): on a creature its shrink brings to 0 it is priced as a steal; on a bigger one as the share of power it takes; never worth casting on our own", () => {
    const a = agent("control");
    const v = mkView({ hand: [{ objectId: "h_p", cardId: "protocol" }], battlefield: [{ id: "i1", cardId: "island", controller: 0 }, { id: "i2", cardId: "island", controller: 0 }, { id: "b", cardId: "grizzly_bears", controller: 1 }, { id: "g", cardId: "hill_giant", controller: 1 }, { id: "w", cardId: "pelakka_wurm", controller: 1 }, { id: "m", cardId: "grizzly_bears", controller: 0 }] });
    const at = (id: string) => a.scorePriorityAction(v, { type: "castSpell", objectId: "h_p", targets: [{ kind: "object", id }] });
    const pass = a.scorePriorityAction(v, { type: "pass" });
    expect(at("b")).toBeGreaterThan(at("g")); // the 2/2 is taken; the 3/3 only shrinks
    expect(at("b")).toBeGreaterThan(pass + 1);
    expect(at("b")).toBeGreaterThan(at("w"));
    expect(at("m")).toBeLessThan(pass); // our own creature
  });

  it("book of shame 111 (S57 — the Larder's plan, `goal: once`): one piece in the graveyard is set up; the setup is wanted with none there and refused with one; the start is aimed at a piece, never a fair body; a start beside a buried piece is the plan assembled; the opponent's Crypt reads any piece; `fuelKeptForStart` is on no plan", () => {
    const LARDER = [{ cardId: "artisan_of_kozilek", count: 2 }, { cardId: "angel_of_the_ruins", count: 2 }, { cardId: "pelakka_wurm", count: 2 }, { cardId: "buried_alive", count: 4 }, { cardId: "entomb", count: 4 }, { cardId: "zombify", count: 4 }, { cardId: "graceful_restoration", count: 3 }, { cardId: "dark_ritual", count: 4 }, { cardId: "demonic_tutor", count: 1 }, { cardId: "swamp", count: 34 }];
    const profile = difficultyProfile("master", "combo", [{ cardId: "grizzly_bears", count: 30 }, { cardId: "forest", count: 30 }], LARDER);
    expect(profile.plan).toMatchObject({ key: "larder", goal: "once", pieces: ["artisan_of_kozilek", "angel_of_the_ruins"] });
    expect(PLANS.every((p) => !p.fuelKeptForStart)).toBe(true); // measured: no change for the Pall or the Larder
    const a = new HeuristicAgent(1, pool, profile);
    const lands = Array.from({ length: 4 }, (_, i) => ({ id: `l${i}`, cardId: "swamp", controller: 0 as const }));
    const board = (hand: string[], mine: string[] = []) => withYards(mkView({ hand: hand.map((c, i) => ({ objectId: `h${i}`, cardId: c })), battlefield: lands }), mine);
    const cast = (i: number, t?: string) => ({ type: "castSpell" as const, objectId: `h${i}`, targets: t ? [{ kind: "object" as const, id: t }] : [] });
    const facts = (v: ReturnType<typeof board>) => (a as unknown as { plans: { planFacts(v: unknown): { setUp: boolean; assembled: boolean } } }).plans.planFacts(v);
    expect(facts(board(["zombify"]))).toMatchObject({ setUp: false, assembled: false });
    expect(facts(board(["zombify"], ["angel_of_the_ruins"]))).toMatchObject({ setUp: true, assembled: true }); // one piece is enough
    expect(facts(board(["zombify"], ["pelakka_wurm"]))).toMatchObject({ setUp: false }); // a fair body is not a piece
    // the setup: wanted with nothing buried, refused once a piece is there
    expect(a.planGated(board(["buried_alive", "zombify"]), cast(0))).toBe(false);
    expect(a.planBonus(board(["buried_alive", "zombify"]), cast(0))).toBeGreaterThan(0);
    expect(a.planGated(board(["buried_alive", "zombify"], ["artisan_of_kozilek"]), cast(0))).toBe(true);
    // the start: at the piece, not at the Wurm beside it (m0 is the first card of our graveyard, m1 the second)
    const two = board(["zombify"], ["artisan_of_kozilek", "pelakka_wurm"]);
    expect(a.planGated(two, cast(0, "m0"))).toBe(false);
    expect(a.planGated(two, cast(0, "m1"))).toBe(true);
    // playing against it: the Crypt is used once ANY piece is in their graveyard
    const hater = new HeuristicAgent(1, pool, difficultyProfile("master", "control", LARDER, [{ cardId: "island", count: 60 }]));
    const crypt = { type: "activateAbility" as const, objectId: "tc", abilityIndex: 0, targets: [{ kind: "player" as const, player: 1 as const }] };
    const yard = (theirs: string[]) => withYards(mkView({ activePlayer: 1, battlefield: [{ id: "tc", cardId: "tormods_crypt", controller: 0 }] }), [], theirs);
    expect(hater.graveyardHateGated(yard(["pelakka_wurm"]), crypt)).toBe(true);
    expect(hater.graveyardHateGated(yard(["angel_of_the_ruins"]), crypt)).toBe(false);
  });

  it("book of shame 112 (S58 — from Chris's recorded Cinder: his burn went face at a median of 6 life, the pilot's at 17): an aggro deck holds its face burn too, until the opponent is at twelve or less or the spell is lethal — unless their list holds ten creatures or fewer; at a creature it is as before", () => {
    const creatures = [{ cardId: "grizzly_bears", count: 20 }, { cardId: "forest", count: 20 }], few = [{ cardId: "serra_angel", count: 6 }, { cardId: "island", count: 34 }];
    const agg = (opp: { cardId: string; count: number }[], off?: string[]) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "aggro", opp), ...(off ? { off } : {}) });
    const v = (life: number) => mkView({ hand: [{ objectId: "h_b", cardId: "lightning_bolt" }], battlefield: [{ id: "m1", cardId: "mountain", controller: 0 }, { id: "g", cardId: "grizzly_bears", controller: 1 }], life: [20, life] });
    const face = { type: "castSpell" as const, objectId: "h_b", targets: [{ kind: "player" as const, player: 1 as const }] }, bear = { type: "castSpell" as const, objectId: "h_b", targets: [{ kind: "object" as const, id: "g" }] };
    expect(agg(creatures).faceBurnHoldGated(v(20), face)).toBe(true); // a healthy face: held
    expect(agg(creatures).faceBurnHoldGated(v(13), face)).toBe(true);
    expect(agg(creatures).faceBurnHoldGated(v(12), face)).toBe(false); // within reach
    expect(agg(creatures).faceBurnHoldGated(v(3), face)).toBe(false); // lethal
    expect(agg(creatures).faceBurnHoldGated(v(20), bear)).toBe(false); // removal is removal
    expect(agg(few).faceBurnHoldGated(v(20), face)).toBe(false); // nothing else to aim it at: the face
    expect(agg(creatures, ["faceburn"]).faceBurnHoldGated(v(20), face)).toBe(false); // the old pilot
    expect(agent("midrange").faceBurnHoldGated(v(9), face)).toBe(true); // the others' reach is still eight
  });

  it("book of shame 113 (S58 — Chris: the Pall put itself in burn distance with the Jet Witch): against a list with eight or more burn spells, life is not paid for cards below ten — a combo deck digging or not; against any other list the floors are as they were", () => {
    const burn = [{ cardId: "lightning_bolt", count: 4 }, { cardId: "shock", count: 4 }, { cardId: "char", count: 4 }, { cardId: "mountain", count: 20 }], fair = [{ cardId: "lightning_bolt", count: 4 }, { cardId: "grizzly_bears", count: 20 }, { cardId: "forest", count: 20 }];
    const draw = { type: "activateAbility" as const, objectId: "w", abilityIndex: 0, targets: [] };
    const v = (life: number) => mkView({ hand: [{ objectId: "h0", cardId: "swamp" }], battlefield: [{ id: "w", cardId: "the_jet_witch", controller: 0 }], life: [life, 20] });
    const mk = (opp: { cardId: string; count: number }[], off?: string[]) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", opp), ...(off ? { off } : {}) });
    expect(mk(burn).burnAcross()).toBe(12);
    expect(mk(fair).burnAcross()).toBe(4);
    expect(mk(burn).lifeForCardsGated(v(14), draw)).toBe(false); // 12 after paying: above the floor
    expect(mk(burn).lifeForCardsGated(v(11), draw)).toBe(true); // 9 after paying: within burn's reach
    expect(mk(fair).lifeForCardsGated(v(11), draw)).toBe(false); // no burn deck across: the S27 discipline alone
    expect(mk(burn, ["burnfloor"]).lifeForCardsGated(v(11), draw)).toBe(false); // the old pilot
  });

  it("book of shame 123 (post-S60 — Chris's Mardu list: four Phyrexian Purges, none cast in 5,490 simulated games): a spell whose targets are picked after the cast is priced as the cast it will be — the picks the loop would make and the life they cost — and is not cast when nothing is worth a pick", () => {
    const a = agent("midrange"), lands = ["badlands", "badlands", "swamp", "mountain"].map((c, i) => ({ id: "l" + i, cardId: c, controller: 0 as const }));
    const cast = { type: "castSpell" as const, objectId: "p", targets: [] };
    const v = (theirs: string[], life: number) => mkView({ hand: [{ objectId: "p", cardId: "phyrexian_purge" }], battlefield: [...lands, ...theirs.map((c, i) => ({ id: "t" + i, cardId: c, controller: 1 as const }))], life: [life, 20] });
    const two = v(["serra_angel", "grizzly_bears"], 20);
    expect(a.laterPicks(two, cast)).toEqual({ picks: [{ kind: "object", id: "t0" }, { kind: "object", id: "t1" }], life: 6 }); // the Angel first
    expect(a.scorePriorityAction(two, cast)).toBeGreaterThan(a.scorePriorityAction(two, { type: "pass" }));
    expect(a.laterPicks(v(["serra_angel", "grizzly_bears"], 9), cast)!.picks).toHaveLength(1); // the floor of four: one pick at nine life
    expect(a.scorePriorityAction(v([], 20), cast)).toBe(-Infinity); // nothing across: not cast
    expect(a.scorePriorityAction(v(["serra_angel"], 6), cast)).toBe(-Infinity); // no pick leaves us at four
    expect(a.laterPicks(mkView({ hand: [{ objectId: "p", cardId: "vindicate" }], battlefield: lands }), cast)).toBeNull(); // a spell aimed at the cast is not this
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["laterpicks"] });
    expect(old.scorePriorityAction(two, cast)).toBe(-Infinity); // the old pilot
  });

  it("book of shame 124 (S61 — the Hearth game that never ended, and the probe: eight loops in 24,000 games ran to the engine's draw): a legend's loop is priced by what a pass does to both life totals, lifegain read; a loop that only gains is stopped after ten passes; a cast that would start a bad loop with nothing else to return is held", () => {
    const a = agent("midrange"), usher = pool.get("the_usher")!;
    const v = (mine: string[], theirs: string[], yard: string[] = ["the_usher"], life: [number, number] = [20, 20], hand: string[] = []): GameView => ({ ...mkView({ life, hand: hand.map((c, i) => ({ objectId: "h" + i, cardId: c })),
      battlefield: [...mine.map((c, i) => ({ id: "m" + i, cardId: c, controller: 0 as const })), ...theirs.map((c, i) => ({ id: "t" + i, cardId: c, controller: 1 as const }))] }), graveyardObjects: [yard.map((c, i) => ({ objectId: "g" + i, cardId: c })), []] as GameView["graveyardObjects"] });
    expect(legendLoopNet(v(["the_usher"], []), pool, usher)).toEqual({ us: 4, them: -4 }); // both copies at each death
    expect(a.loopWorth(v(["the_usher"], []), usher)).toBe(LOOP_WORTH);
    expect(legendLoopNet(v(["the_usher"], ["the_usher"]), pool, usher)).toEqual({ us: 2, them: -2 }); // an opposing Usher halves it
    // the Hearth game: their Usher and three Blood Artists take five a death, our Soul Warden gives one back — we go nowhere, they climb
    const hearth = v(["the_usher", "soul_warden"], ["the_usher", "blood_artist", "blood_artist", "blood_artist"]);
    expect(legendLoopNet(hearth, pool, usher)).toEqual({ us: 0, them: 1 });
    expect(a.loopWorth(hearth, usher)).toBe(-LOOP_WORTH);
    // their Soul Wardens give back what our drain takes (each copy returned is a creature entering): it only gains
    const gains = v(["the_usher"], ["soul_warden", "soul_warden", "soul_warden", "soul_warden"]);
    expect(legendLoopNet(gains, pool, usher)).toEqual({ us: 4, them: 0 });
    expect(a.loopWorth(gains, usher)).toBe(LOOP_GAIN_WORTH);
    const ten = agent("midrange"); Object.assign(ten as unknown as { loopTurn: number; loopPasses: number }, { loopTurn: gains.turn, loopPasses: 10 });
    expect(ten.loopWorth(gains, usher)).toBe(-LOOP_WORTH); // ten passes in: enough — the return is aimed elsewhere
    expect(ten.loopWorth(v(["the_usher"], []), usher)).toBe(LOOP_WORTH); // a loop that kills is never stopped
    // both bleed: the one who dies first decides it
    const race = v(["the_usher"], ["blood_artist", "blood_artist", "blood_artist", "blood_artist", "blood_artist", "blood_artist"]);
    expect(legendLoopNet(race, pool, usher)).toEqual({ us: -2, them: 2 });
    expect(a.loopWorth(race, usher)).toBe(-LOOP_WORTH);
    expect(a.loopWorth(v([], [], []), usher)).toBe(0); // no second copy: no loop
    // the old read ("loopnet" off) saw only the drains: four against four Wardens' none — the game
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["loopnet"] });
    expect(old.loopWorth(gains, usher)).toBe(LOOP_WORTH);
    // the cast that would start the Hearth loop with nothing else in a graveyard: held; with another creature card there, the return has somewhere to go
    const cast = { type: "castSpell" as const, objectId: "h0", targets: [] };
    const held = v(["soul_warden"], ["the_usher", "blood_artist", "blood_artist", "blood_artist"], ["the_usher"], [20, 20], ["the_usher"]);
    expect(a.legendDuplicateGated(held, cast)).toBe(true);
    expect(a.legendDuplicateGated(v(["soul_warden"], ["the_usher", "blood_artist", "blood_artist", "blood_artist"], ["the_usher", "grizzly_bears"], [20, 20], ["the_usher"]), cast)).toBe(false);
    expect(old.legendDuplicateGated(held, cast)).toBe(false); // the old pilot cast it
  });

  it("book of shame 125 (S62 — Sign in Blood was aimed at the opponent: its life loss read as harm, and mono-black was sixteen points better without the card): a spell that makes its target draw and lose life is cards bought with life — taken ourselves while it leaves us at four or more, and aimed at an opponent only for the last of their life", () => {
    const a = agent("midrange"), lands = [{ id: "l1", cardId: "swamp", controller: 0 as const }, { id: "l2", cardId: "swamp", controller: 0 as const }];
    const v = (life: [number, number]) => mkView({ hand: [{ objectId: "s", cardId: "sign_in_blood" }], battlefield: lands, life });
    const me = { type: "castSpell" as const, objectId: "s", targets: [{ kind: "player" as const, player: 0 as const }] }, them = { type: "castSpell" as const, objectId: "s", targets: [{ kind: "player" as const, player: 1 as const }] };
    expect(a.misaimPenalty(v([20, 20]), me)).toBe(0);
    expect(a.misaimPenalty(v([20, 20]), them)).toBe(100); // two cards for the opponent is not burn
    expect(a.scorePriorityAction(v([20, 20]), me)).toBeGreaterThan(a.scorePriorityAction(v([20, 20]), { type: "pass" }));
    expect(a.scorePriorityAction(v([20, 20]), me)).toBeGreaterThan(a.scorePriorityAction(v([20, 20]), them));
    expect(a.misaimPenalty(v([5, 20]), me)).toBe(100); // it would leave us at three
    expect(a.misaimPenalty(v([20, 2]), them)).toBe(0); // the last two of theirs
    expect(a.scorePriorityAction(v([20, 2]), them)).toBeGreaterThan(a.scorePriorityAction(v([20, 2]), me));
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["drawforlife"] });
    expect(old.misaimPenalty(v([20, 20]), me)).toBe(100); // the old pilot
  });

  it("book of shame 126 (S62 — Chris's Peasant games: a Flametongue Kavu cast when the one creature across the table was a hexproof Dungrove Elder shot itself): a creature we cannot target is not a target for a mandatory enters trigger — an opponent's hexproof, anyone's shroud", () => {
    const a = agent("midrange"), lands = ["mountain", "mountain", "mountain", "mountain"].map((c, i) => ({ id: "l" + i, cardId: c, controller: 0 as const }));
    const cast = { type: "castSpell" as const, objectId: "k", targets: [] };
    const v = (theirs: { cardId: string }[], mine: string[] = []) => mkView({ hand: [{ objectId: "k", cardId: "flametongue_kavu" }], battlefield: [...lands, ...theirs.map((c, i) => ({ id: "t" + i, cardId: c.cardId, controller: 1 as const })), ...mine.map((c, i) => ({ id: "m" + i, cardId: c, controller: 0 as const }))] });
    expect(a.entersHarmGated(v([{ cardId: "dungrove_elder"}]), cast)).toBe(true); // only the Kavu itself could be shot
    expect(a.entersHarmGated(v([{ cardId: "blurred_mongoose"}]), cast)).toBe(true);
    expect(a.entersHarmGated(v([{ cardId: "dungrove_elder"}, { cardId: "grizzly_bears" }]), cast)).toBe(false); // a target across the table
    expect(a.entersKillBonus(v([{ cardId: "dungrove_elder"}, { cardId: "grizzly_bears" }]), cast)).toBeGreaterThan(0);
    expect(a.entersHarmGated(v([{ cardId: "grizzly_bears" }]), cast)).toBe(false);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["untargetable"] });
    expect(old.entersHarmGated(v([{ cardId: "dungrove_elder"}]), cast)).toBe(false); // the old pilot cast it
  });

  it("book of shame 127 (S62 — Chris's Peasant games: Rancor on a Wall of Blossoms beside a Rumbling Baloth): an Aura that adds power and no toughness is never put on a creature of ours that cannot attack; an Aura that adds toughness too may be", () => {
    const a = agent("aggro"), lands = ["forest", "forest", "forest"].map((c, i) => ({ id: "l" + i, cardId: c, controller: 0 as const }));
    const v = (card: string) => mkView({ hand: [{ objectId: "r", cardId: card }], battlefield: [...lands, { id: "w", cardId: "wall_of_blossoms", controller: 0 }, { id: "b", cardId: "rumbling_baloth", controller: 0 }] });
    const on = (id: string) => ({ type: "castSpell" as const, objectId: "r", targets: [{ kind: "object" as const, id }] });
    expect(a.attackAuraOnNonAttackerGated(v("rancor"), on("w"))).toBe(true);
    expect(a.attackAuraOnNonAttackerGated(v("rancor"), on("b"))).toBe(false);
    expect(a.scorePriorityAction(v("rancor"), on("w"))).toBe(-Infinity);
    expect(a.scorePriorityAction(v("rancor"), on("b"))).toBeGreaterThan(a.scorePriorityAction(v("rancor"), { type: "pass" }));
    expect(a.attackAuraOnNonAttackerGated(v("blanchwood_armor"), on("w"))).toBe(false); // it adds toughness: a bigger wall is a use
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "aggro", []), off: ["attackaura"] });
    expect(old.attackAuraOnNonAttackerGated(v("rancor"), on("w"))).toBe(false);
  });

  it("book of shame 128 (post-S62 — Chris's Basilisk Collar: 29 of some 55 Collars attached in 40 games, four to a Wall of Reverence): an equip is priced with the equipment's keywords and size on THIS host — a Collar on a first striker over a Wall with one power, never better on a creature with no power than on one with some", () => {
    const a = agent("midrange"), lands = ["plains", "plains"].map((c, i) => ({ id: "l" + i, cardId: c, controller: 0 as const }));
    const v = mkView({ battlefield: [...lands, { id: "c", cardId: "basilisk_collar", controller: 0 }, { id: "arch", cardId: "longbow_archer", controller: 0 }, { id: "wall", cardId: "wall_of_reverence", controller: 0 }, { id: "moan", cardId: "moaning_wall", controller: 0 }, { id: "e", cardId: "penumbra_wurm", controller: 1 }] });
    const eq = (id: string) => ({ type: "activateAbility" as const, objectId: "c", abilityIndex: 1, targets: [{ kind: "object" as const, id }] });
    expect(a.scorePriorityAction(v, eq("arch"))).toBeGreaterThan(a.scorePriorityAction(v, eq("wall"))); // a 6/6 across the table: the first striker kills it and lives (CR 510.4), the 1/6 Wall trades
    expect(a.scorePriorityAction(v, eq("wall"))).toBeGreaterThan(a.scorePriorityAction(v, eq("moan"))); // deathtouch without power is nothing
    expect(a.scorePriorityAction(v, eq("arch"))).toBeGreaterThan(a.scorePriorityAction(v, { type: "pass" }));
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["equiphost"] });
    expect(old.scorePriorityAction(v, eq("arch"))).toBe(old.scorePriorityAction(v, eq("moan"))); // the old pilot: any host alike
  });

  it("S63 (Part 0, ADR-167's note — the \"target player\" family audited once): every spell and ability in the pool whose target is a player scores higher at the head it is for — harm (discard, mill, an edict) at the opponent, Sign in Blood (cards for life) at ourselves", () => {
    const a = agent("midrange");
    const lands = (c: string) => Array.from({ length: 5 }, (_, i) => ({ id: "l" + i, cardId: c, controller: 0 as const }));
    const bodies = [{ id: "m1", cardId: "grizzly_bears", controller: 0 as const }, { id: "t1", cardId: "grizzly_bears", controller: 1 as const }, { id: "t2", cardId: "serra_angel", controller: 1 as const }];
    const at = (v: GameView, act: { type: "castSpell" | "activateAbility"; objectId: string; abilityIndex?: number }, p: 0 | 1) => a.scorePriorityAction(v, { ...act, targets: [{ kind: "player", player: p }] } as never);
    const spells: [string, string, 0 | 1][] = [["diabolic_edict", "swamp", 1], ["glimpse_the_unthinkable", "island", 1], ["hymn_to_tourach", "swamp", 1], ["mind_rot", "swamp", 1], ["sign_in_blood", "swamp", 0], ["thought_scour", "island", 1], ["tome_scour", "island", 1]];
    for (const [c, l, want] of spells) {
      const v = mkView({ hand: [{ objectId: "h", cardId: c }], battlefield: [...lands(l), ...bodies] });
      expect(at(v, { type: "castSpell", objectId: "h" }, want), c).toBeGreaterThan(at(v, { type: "castSpell", objectId: "h" }, (1 - want) as 0 | 1));
    }
    const v = mkView({ activePlayer: 1, step: "END", battlefield: [...lands("island"), ...bodies, { id: "p", cardId: "cathartic_adept", controller: 0 }] }); // book 176: its window
    expect(at(v, { type: "activateAbility", objectId: "p", abilityIndex: 0 }, 1)).toBeGreaterThan(at(v, { type: "activateAbility", objectId: "p", abilityIndex: 0 }, 0));
  });

  it("book of shame 132 (S64, ADR-180 — Mentor of the Meek's {1}): a paid draw is paid with idle mana only — declined when the {1} would leave a spell in hand we could cast now uncastable; paid when nothing waits for it; a sorcery-speed card waits only in our main phase", () => {
    const a = agent("midrange");
    const v = (lands: number, hand: string[], step = "MAIN1", active: 0 | 1 = 0) => mkView({ step, activePlayer: active, hand: hand.map((c, i) => ({ objectId: "h" + i, cardId: c })), battlefield: [...Array.from({ length: lands }, (_, i) => ({ id: "l" + i, cardId: "plains", controller: 0 as const })), { id: "m", cardId: "mentor_of_the_meek", controller: 0 }] });
    expect(a.paidDrawBlocksCast(v(3, ["dazzling_angel"]), "mentor_of_the_meek")).toBe(true); // three open: the Angel or the card
    expect(a.paidDrawBlocksCast(v(4, ["dazzling_angel"]), "mentor_of_the_meek")).toBe(false); // four: both
    expect(a.paidDrawBlocksCast(v(2, ["wall_of_reverence"]), "mentor_of_the_meek")).toBe(false); // the Wall could not be cast anyway
    expect(a.paidDrawBlocksCast(v(3, ["dazzling_angel"], "END", 1), "mentor_of_the_meek")).toBe(false); // their turn: a creature waits for ours
    expect(a.paidDrawBlocksCast(v(2, ["swords_to_plowshares"], "END", 1), "mentor_of_the_meek")).toBe(false); // {W} still open after the {1}
    expect(a.paidDrawBlocksCast(v(1, ["swords_to_plowshares"], "END", 1), "mentor_of_the_meek")).toBe(true); // the only mana is the Swords'
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["optionalpay"] });
    expect(old.paidDrawBlocksCast(v(3, ["dazzling_angel"]), "mentor_of_the_meek")).toBe(false);
  });

  it("book of shame 129 (S64 Part 1 — Chris held his Swords against Auras' Coursers and spent one on a Goblin token racing the Rabble): one-for-one removal waits for a creature worth three quarters of the opponent's LIST'S Nth-best answerable creature — the Wurms against Dungrove Auras, a Chieftain against the Rabble; Pacifism the same", () => {
    const D = (ids: Record<string, number>) => Object.entries(ids).map(([cardId, count]) => ({ cardId, count }));
    const auras = D({ dungrove_elder: 4, gladecover_scout: 4, llanowar_elves: 4, wall_of_blossoms: 4, reapers_forerunner: 3, centaur_courser: 2, gaean_wurm: 4, penumbra_wurm: 2, rancor: 4, forest: 22 });
    const rabble = D({ raging_goblin: 4, goblin_piker: 2, goblin_matron: 4, goblin_chieftain: 4, boggart_brute: 2, flametongue_kavu: 4, mountain: 20 });
    const ours = D({ swords_to_plowshares: 4, plains: 23 });
    const pilot = (opp: typeof auras) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", opp, ours) });
    const v = (card: string, target: string) => mkView({ hand: [{ objectId: "h", cardId: card }], life: [20, 20], battlefield: [{ id: "p1", cardId: "plains", controller: 0 }, { id: "p2", cardId: "plains", controller: 0 }, { id: "t", cardId: target, controller: 1 }] });
    const cast = { type: "castSpell" as const, objectId: "h", targets: [{ kind: "object" as const, id: "t" }] };
    const a = pilot(auras), r = pilot(rabble);
    expect(a.matchupFloor()).toBeGreaterThan(3); expect(r.matchupFloor()).toBeLessThanOrEqual(3.3);
    expect(a.removalHoldGated(v("swords_to_plowshares", "centaur_courser"), cast)).toBe(true);
    expect(a.removalHoldGated(v("swords_to_plowshares", "gaean_wurm"), cast)).toBe(false);
    expect(a.removalHoldGated(v("pacifism", "centaur_courser"), cast)).toBe(true);
    expect(r.removalHoldGated(v("swords_to_plowshares", "goblin_chieftain"), cast)).toBe(false);
    expect(r.removalHoldGated(v("swords_to_plowshares", "raging_goblin"), cast)).toBe(true);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", auras, ours), off: ["removalmatchup"] });
    expect(old.removalHoldGated(v("swords_to_plowshares", "centaur_courser"), cast)).toBe(false); // book 117's floor of two: a Courser earned it
  });

  it("book of shame 130 (S64 Part 1 — Chris held Plumecreed Escort 23 times to protect his best creature): a flash creature whose entering protects one of ours is held past the opponent's end step while we have a creature worth more than its body and their list holds four or more answers; held, it answers only a threat to one of ours", () => {
    const D = (ids: Record<string, number>) => Object.entries(ids).map(([cardId, count]) => ({ cardId, count }));
    const removal = D({ doom_blade: 4, terror: 4, nekrataal: 4, swamp: 20 }), none = D({ grizzly_bears: 20, forest: 20 });
    const pilot = (opp: typeof none, off?: string[]) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", opp), ...(off ? { off } : {}) });
    const lands = ["island", "island", "plains"].map((c, i) => ({ id: "l" + i, cardId: c, controller: 0 as const }));
    const v = (stack: { id: string; kind: string; cardId: string; controller: 0 | 1; targets?: unknown[] }[] = []) => ({ ...mkView({ step: "END", activePlayer: 1, hand: [{ objectId: "e", cardId: "plumecreed_escort" }], battlefield: [...lands, { id: "big", cardId: "serra_angel", controller: 0 }] }), stack } as GameView);
    const cast = { type: "castSpell" as const, objectId: "e", targets: [] };
    expect(pilot(removal).flashTimingGated(v(), cast)).toBe(true); // held as protection
    expect(pilot(none).flashTimingGated(v(), cast)).toBe(false); // nothing in their list to protect against: book 115's end step
    expect(pilot(removal, ["flashguard"]).flashTimingGated(v(), cast)).toBe(false); // the old pilot
    expect(pilot(removal).flashTimingGated(v([{ id: "s", kind: "spell", cardId: "grizzly_bears", controller: 1 }]), cast)).toBe(true); // their creature spell: not a threat to ours
    expect(pilot(removal).flashTimingGated(v([{ id: "s", kind: "spell", cardId: "doom_blade", controller: 1, targets: [{ kind: "object", id: "big" }] }]), cast)).toBe(false); // their Doom Blade at our Serra: now
  });

  it("book of shame 131 (S64 Part 1 — Chris passed on Dawnwing Marshal's pump 51 times where the pilot spent it): a team pump is activated only after blocks with an attack live, or in answer to an opponent's stack item", () => {
    const a = agent("midrange");
    const bf = [...["plains", "plains", "plains", "plains", "plains"].map((c, i) => ({ id: "l" + i, cardId: c, controller: 0 as const })), { id: "m", cardId: "dawnwing_marshal", controller: 0 as const }];
    const pump = { type: "activateAbility" as const, objectId: "m", abilityIndex: 0, targets: [] };
    expect(a.teamPumpGated(mkView({ step: "MAIN1", battlefield: bf }), pump)).toBe(true);
    expect(a.teamPumpGated(mkView({ step: "END", activePlayer: 1, battlefield: bf }), pump)).toBe(true);
    expect(a.teamPumpGated(mkView({ step: "DECLARE_BLOCKERS", battlefield: bf, combat: { attackers: ["m"], blocks: [] } }), pump)).toBe(false);
    expect(a.teamPumpGated({ ...mkView({ step: "MAIN1", activePlayer: 1, battlefield: bf }), stack: [{ id: "s", kind: "spell", cardId: "pyroclasm", controller: 1 }] } as GameView, pump)).toBe(false);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["pumpwin"] });
    expect(old.teamPumpGated(mkView({ step: "MAIN1", battlefield: bf }), pump)).toBe(false);
  });

  it("book of shame 57, fixed (S65 — as book 132 was): the optional trigger asking is read from the REQUEST, not the stack's top — a resolving trigger has left the stack the view shows; a harmful \"may\" aimed only at ours is declined, one aimed at theirs is not", () => {
    const a = agent("midrange");
    const v = mkView({ battlefield: [{ id: "mine", cardId: "grizzly_bears", controller: 0 }, { id: "theirs", cardId: "grizzly_bears", controller: 1 }] }); // the stack is empty: the trigger is resolving
    const bounce = [{ type: "bounce" as const, target: 0 }];
    expect(a.optionalHarmsOnlyUs(v, { cardId: "x", effects: bounce, targets: [{ kind: "object", id: "mine" }] })).toBe(true);
    expect(a.optionalHarmsOnlyUs(v, { cardId: "x", effects: bounce, targets: [{ kind: "object", id: "theirs" }] })).toBe(false);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["optionalsource"] });
    expect(old.optionalHarmsOnlyUs(v, { cardId: "x", effects: bounce, targets: [{ kind: "object", id: "mine" }] })).toBe(false); // the old read: an empty stack, nothing seen
  });

  it("book of shame 133 (S65 — Chris's Esper games: two Doom Blades at one Dawnwing Marshal): no second answer at a creature our own pending spell already kills; one at another creature is fine", () => {
    const a = agent("midrange");
    const v = { ...mkView({ hand: [{ objectId: "h", cardId: "doom_blade" }], battlefield: [{ id: "s1", cardId: "swamp", controller: 0 }, { id: "s2", cardId: "swamp", controller: 0 }, { id: "m", cardId: "dawnwing_marshal", controller: 1 }, { id: "b", cardId: "grizzly_bears", controller: 1 }] }), stack: [{ id: "st", kind: "spell", cardId: "doom_blade", controller: 0, targets: [{ kind: "object", id: "m" }] }] } as GameView;
    const at = (id: string) => ({ type: "castSpell" as const, objectId: "h", targets: [{ kind: "object" as const, id }] });
    expect(a.secondAnswerGated(v, at("m"))).toBe(true);
    expect(a.secondAnswerGated(v, at("b"))).toBe(false);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["oneanswer"] });
    expect(old.secondAnswerGated(v, at("m"))).toBe(false);
  });

  it("book of shame 134 (S65 — two Tidewalls' triggers returned the same Doom Blade): a trigger's target already chosen by one of our pending items is taken last", async () => {
    const a = agent("midrange");
    const yard = [{ objectId: "g1", cardId: "doom_blade" }, { objectId: "g2", cardId: "counterspell" }];
    const v = { ...mkView({ battlefield: [{ id: "t1", cardId: "tidewall", controller: 0 }, { id: "t2", cardId: "tidewall", controller: 0 }] }), graveyards: [yard.map((y) => y.cardId), []], graveyardObjects: [yard, []], stack: [{ id: "st", kind: "trigger", cardId: "tidewall", controller: 0, targets: [{ kind: "object", id: "g1" }] }] } as unknown as GameView;
    const pick = (id: string) => ({ type: "chooseTriggerTargets" as const, targets: [{ kind: "object" as const, id }] });
    const req = { player: 0, purpose: "chooseTarget", actions: [pick("g1"), pick("g2")], source: { cardId: "tidewall", effects: [{ type: "returnFromGraveyard", target: 0, to: "hand" }] } } as never;
    const chosen = await a.chooseAction(v, req) as { targets: { id: string }[] };
    expect(chosen.targets[0]!.id).toBe("g2");
  });

  it("book of shame 135 (S65 — Chris's draft games: Arc Mage's damage split between itself and him, in its own upkeep): a modal activation is read by its mode, so damage at our own creature is a misaim; a tap-and-discard pinger waits for the main phase, and at a player for the opponent's end step", () => {
    const a = agent("midrange");
    const bf = [...["mountain", "mountain", "mountain"].map((c, i) => ({ id: "l" + i, cardId: c, controller: 0 as const })), { id: "am", cardId: "arc_mage", controller: 0 as const }, { id: "b", cardId: "grizzly_bears", controller: 1 as const }];
    const split = { type: "activateAbility" as const, objectId: "am", abilityIndex: 0, mode: 1, targets: [{ kind: "object" as const, id: "am" }, { kind: "player" as const, player: 1 as const }] };
    expect(a.misaimPenalty(mkView({ hand: [{ objectId: "x", cardId: "mountain" }], battlefield: bf }), split)).toBe(100);
    const face = { type: "activateAbility" as const, objectId: "am", abilityIndex: 0, mode: 0, targets: [{ kind: "player" as const, player: 1 as const }] };
    const bear = { type: "activateAbility" as const, objectId: "am", abilityIndex: 0, mode: 0, targets: [{ kind: "object" as const, id: "b" }] };
    expect(a.pingTimingGated(mkView({ step: "UPKEEP", battlefield: bf }), bear)).toBe(true);
    expect(a.pingTimingGated(mkView({ step: "MAIN1", battlefield: bf }), face)).toBe(true);
    expect(a.pingTimingGated(mkView({ step: "MAIN1", battlefield: bf }), bear)).toBe(false);
    expect(a.pingTimingGated(mkView({ step: "END", activePlayer: 1, battlefield: bf }), face)).toBe(false);
  });

  it("book of shame 141 (S68 — Chris's Jeskai runs: 210 of 260 attackers the pilot sent into his Powerstone Minefield died to its trigger before blocks): an attacker the defender's ATTACKS triggers kill as it is declared deals nothing and is lost; one that survives them still swings; off: triggercharge", async () => {
    const a = agent("aggro");
    const v = mkView({ battlefield: [{ id: "b", cardId: "grizzly_bears", controller: 0 }, { id: "c", cardId: "centaur_courser", controller: 0 }, { id: "mf", cardId: "powerstone_minefield", controller: 1 }] });
    expect(a.declarationCharge(v, "b", "ATTACKS")).toBe(2);
    expect(await a.scoreAttackSet(v, viewCreatures(v), 0, ["b"])).toBeLessThan(0); // the 2/2 dies on the way in
    expect(await a.scoreAttackSet(v, viewCreatures(v), 0, ["c"])).toBeGreaterThan(0); // the 3/3 takes 2 and connects
    const old = new HeuristicAgent(1, pool, { archetype: "aggro", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["triggercharge"] });
    expect(await old.scoreAttackSet(v, viewCreatures(v), 0, ["b"])).toBeGreaterThan(0);
  });

  it("book of shame 142 (S68 — the brief's death triggers): our creature dying in combat costs us what the opponent's death triggers drain (Blood Artist 1, the Usher 2); ours do not count; off: deathcharge", async () => {
    const a = agent("midrange");
    // (the attacker dies for certain: their Minefield's 2 on the way in)
    const v = mkView({ battlefield: [{ id: "b", cardId: "grizzly_bears", controller: 0 }, { id: "mf", cardId: "powerstone_minefield", controller: 1 }, { id: "ba", cardId: "blood_artist", controller: 1 }, { id: "u", cardId: "the_usher", controller: 1 }, { id: "mine", cardId: "blood_artist", controller: 0 }] });
    expect(a.deathCharge(v, 0)).toBe(3);
    const bare = mkView({ battlefield: [{ id: "b", cardId: "grizzly_bears", controller: 0 }, { id: "mf", cardId: "powerstone_minefield", controller: 1 }, { id: "mine", cardId: "blood_artist", controller: 0 }] });
    expect(a.deathCharge(bare, 0)).toBe(0);
    // (a fresh agent for each: the attack sim memoises by attack set within a turn)
    expect(await a.scoreAttackSet(v, viewCreatures(v), 0, ["b"])).toBeLessThan(await agent("midrange").scoreAttackSet(bare, viewCreatures(bare), 0, ["b"]));
  });

  it("book of shame 143 (S68 — Chris's Grixis run: 9 of 23 burn spells at his creatures did not kill alone): a burn spell aims at a creature only when it kills, alone or with combat damage already committed; off: burnkills", () => {
    const a = agent("aggro");
    const hand = [{ objectId: "s", cardId: "shock" }, { objectId: "lb", cardId: "lightning_bolt" }];
    const v = mkView({ hand, battlefield: [{ id: "n", cardId: "vampire_nighthawk", controller: 1 }, { id: "g", cardId: "grizzly_bears", controller: 0 }] });
    const at = (o: string, id: string) => ({ type: "castSpell" as const, objectId: o, targets: [{ kind: "object" as const, id }] });
    expect(a.burnKillsGated(v, at("s", "n"))).toBe(true); // 2 into a 2/3
    expect(a.burnKillsGated(v, at("lb", "n"))).toBe(false); // 3 kills it
    const blocked = { ...mkView({ hand, step: "DECLARE_BLOCKERS", activePlayer: 1, battlefield: [{ id: "n", cardId: "vampire_nighthawk", controller: 1 }, { id: "g", cardId: "grizzly_bears", controller: 0 }], combat: { attackers: ["n"], blocks: [{ blocker: "g", attacker: "n" }] } }) };
    expect(a.burnKillsGated(blocked, at("s", "n"))).toBe(false); // the Bears' 2 and the Shock's 2 kill it
    const old = new HeuristicAgent(1, pool, { archetype: "aggro", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["burnkills"] });
    expect(old.burnKillsGated(v, at("s", "n"))).toBe(false);
  });

  it("book of shame 144 (S68 — Chris's Grixis run: the Ruby Tyrant pinged a 2-toughness Witch twice, and never stacked two on his Clio): a ping counts our pings already on the stack, and one short of a kill is spent only when the mana at hand pays for the rest of it; off: pingplan", () => {
    const a = agent("midrange");
    const lands = (n: number) => Array.from({ length: n }, (_, i) => ({ id: "m" + i, cardId: "mountain", controller: 0 as const }));
    const ping = (id: string) => ({ type: "activateAbility" as const, objectId: "t", abilityIndex: 0, targets: [{ kind: "object" as const, id }] });
    const bf = (n: number) => [{ id: "t", cardId: "the_ruby_tyrant", controller: 0 as const }, { id: "c", cardId: "centaur_courser", controller: 1 as const }, { id: "b", cardId: "grizzly_bears", controller: 1 as const }, ...lands(n)];
    expect(a.floodSinkGated(mkView({ battlefield: bf(6) }), ping("c"))).toBe(false); // two pings' mana: the 3/3 dies
    expect(a.floodSinkGated(mkView({ battlefield: bf(3) }), ping("c"))).toBe(true); // one ping's mana: it lives
    const stacked = { ...mkView({ battlefield: bf(6) }), stack: [{ id: "p1", kind: "ability", cardId: "the_ruby_tyrant", controller: 0 as const, targets: [{ kind: "object" as const, id: "b" }] }] };
    expect(a.floodSinkGated(stacked as never, ping("b"))).toBe(true); // the first ping already kills the Bears
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["pingplan"] });
    expect(old.floodSinkGated(stacked as never, ping("b"))).toBe(false);
  });

  it("book of shame 145 (S68 — the Witch probe: the pilot's first draw on turn 10.2 against Chris's 6.6): the Witch draws from the turn it is safe, not when the hand runs out — not into a racer it cannot block, not with a full hand; off: witchearly", () => {
    const a = agent("midrange");
    const hand = ["swamp", "swamp", "dark_ritual", "hymn_to_tourach", "doom_blade"].map((c, i) => ({ objectId: "h" + i, cardId: c }));
    const draw = { type: "activateAbility" as const, objectId: "w", abilityIndex: 0, targets: [] };
    const empty = mkView({ hand, battlefield: [{ id: "w", cardId: "the_jet_witch", controller: 0 }] });
    expect(a.lifeForCardsGated(empty, draw)).toBe(false); // twenty life, nothing across: draw
    const racer = mkView({ hand, battlefield: [{ id: "w", cardId: "the_jet_witch", controller: 0 }, { id: "s", cardId: "serra_angel", controller: 1 }] });
    expect(a.lifeForCardsGated(racer, draw)).toBe(true); // a 4/4 flier we cannot block: hold (the old rule's hand of two)
    const full = mkView({ hand: [...hand, { objectId: "h5", cardId: "swamp" }, { objectId: "h6", cardId: "swamp" }], battlefield: [{ id: "w", cardId: "the_jet_witch", controller: 0 }] });
    expect(a.lifeForCardsGated(full, draw)).toBe(true);
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["witchearly"] });
    expect(old.lifeForCardsGated(empty, draw)).toBe(true);
  });

  it("book of shame 146 (S69 — the racing probe: the pilot's extra blocks won 3.6% to Chris's 32.1% for holding back): a block that spends the blocker for no dearer attacker waits while the race does not ask for it; it stands when we are dying — ON TRIAL (measured −0.6 to −3.1 against the Rabble; trial: blockloss)", () => {
    const a = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, trial: ["blockloss"] });
    const sim = (v: GameView) => viewCreatures(v);
    const board = (life: [number, number]) => mkView({ life, battlefield: [{ id: "b", cardId: "grizzly_bears", controller: 0 }, { id: "x", cardId: "grizzly_bears", controller: 1 }, { id: "y", cardId: "hill_giant", controller: 1 }] });
    const gain = (v: GameView) => a.blockGain(v, sim(v).find((c) => c.id === "b")!, sim(v).find((c) => c.id === "x")!);
    expect(gain(board([20, 20]))).toBe(-1); // an even trade at twenty: keep the body
    expect(gain(board([4, 20]))).toBeGreaterThan(-1); // five power across at four life: the race asks for it
    const old = agent("midrange"); // the trial off: the default pilot
    expect(old.blockGain(board([20, 20]), sim(board([20, 20])).find((c) => c.id === "b")!, sim(board([20, 20])).find((c) => c.id === "x")!)).toBeGreaterThan(-1);
  });

  it("book of shame 147 (S69 — the sweeps probe: the pilot's Jeskai Sweepers swept a board of one creature or none 64% of the time): a sweeper waits for a board worth half its card unless the race forces it (three turns); off: sweepwait", () => {
    const a = agent("control");
    const hand = [{ objectId: "w", cardId: "wrath_of_god" }];
    const wrath = { type: "castSpell" as const, objectId: "w", targets: [] };
    expect(a.sweepWaitGated(mkView({ hand, battlefield: [{ id: "x", cardId: "raging_goblin", controller: 1 }] }), wrath)).toBe(true);
    expect(a.sweepWaitGated(mkView({ hand, battlefield: [1, 2, 3].map((i) => ({ id: "g" + i, cardId: "hill_giant", controller: 1 as const })) }), wrath)).toBe(false);
    expect(a.sweepWaitGated(mkView({ hand, life: [3, 20], battlefield: [{ id: "x", cardId: "raging_goblin", controller: 1 }] }), wrath)).toBe(false); // dying: sweep now
    const old = new HeuristicAgent(1, pool, { archetype: "control", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["sweepwait"] });
    expect(old.sweepWaitGated(mkView({ hand, battlefield: [{ id: "x", cardId: "raging_goblin", controller: 1 }] }), wrath)).toBe(false);
  });

  it("book of shame 148 (S69 — Chris's Massacrats final: at 1 life the Rabble Grenaded his Meliyan under his Meathook Massacre and died to the drain): a kill of theirs under their death payoff, or a sacrifice of ours under it, is refused when the drain is the game; off: payoffcost", () => {
    const a = agent("aggro");
    const hand = [{ objectId: "lb", cardId: "lightning_bolt" }, { objectId: "gg", cardId: "goblin_grenade" }];
    const bf = [{ id: "m", cardId: "meliyan_the_torment", controller: 1 as const }, { id: "mm", cardId: "the_meathook_massacre", controller: 1 as const }, { id: "ba", cardId: "blood_artist", controller: 1 as const }, { id: "g", cardId: "raging_goblin", controller: 0 as const }];
    const bolt = { type: "castSpell" as const, objectId: "lb", targets: [{ kind: "object" as const, id: "m" }] };
    const grenade = { type: "castSpell" as const, objectId: "gg", targets: [{ kind: "player" as const, player: 1 as const }] };
    expect(a.payoffDrain(mkView({ battlefield: bf }), 1)).toBe(2); // the Massacre's 1 and Blood Artist's 1
    expect(a.payoffCostGated(mkView({ life: [1, 20], hand, battlefield: bf }), bolt)).toBe(true);
    expect(a.payoffCostGated(mkView({ life: [5, 20], hand, battlefield: bf }), bolt)).toBe(false);
    expect(a.payoffCostGated(mkView({ life: [1, 20], hand, battlefield: bf }), grenade)).toBe(true); // our Goblin sacrificed: their Blood Artist drains the last point
    const old = new HeuristicAgent(1, pool, { archetype: "aggro", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["payoffcost"] });
    expect(old.payoffCostGated(mkView({ life: [1, 20], hand, battlefield: bf }), bolt)).toBe(false);
  });

  it("book of shame 149 (post-S69 — Chris's Abzan run: a lone Isaura sat eight turns beside seven untapped lands and never bought a counter): a team +1/+1 counter is bought with the mana left at their end step, for a team of any size; off: teamcounters", () => {
    const a = agent("midrange");
    const lands = Array.from({ length: 4 }, (_, i) => ({ id: "p" + i, cardId: "plains", controller: 1 as const }));
    const bf = [{ id: "i", cardId: "isaura_the_levy", controller: 1 as const }, ...lands];
    const counter = { type: "activateAbility" as const, objectId: "i", abilityIndex: 1, targets: [] };
    const theirEnd = mkView({ battlefield: bf, step: "END", activePlayer: 0 });
    // the agent is seat 1 here: its view is the mirror
    const view = { ...theirEnd, you: 1 as const };
    expect(a.floodSinkGated(view, counter)).toBe(false);
    expect(a.scorePriorityAction(view, counter)).toBeGreaterThan(a.scorePriorityAction(view, { type: "pass" }));
    expect(a.floodSinkGated({ ...view, step: "MAIN1", activePlayer: 1 }, counter)).toBe(true); // our main with one creature: the mana may yet cast something
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["teamcounters"] });
    expect(old.floodSinkGated(view, counter)).toBe(true);
  });

  it("book of shame 150 (post-S69 — Chris's Abzan run: Isaura shrank his 1/1 Soul Warden twice, the second in response to the first): a shrink counts our shrinks already on the stack at the target; off: shrinkplan", () => {
    const a = agent("midrange");
    const bf = [{ id: "i", cardId: "isaura_the_levy", controller: 1 as const }, { id: "sw", cardId: "soul_warden", controller: 0 as const }, ...Array.from({ length: 4 }, (_, i) => ({ id: "s" + i, cardId: "swamp", controller: 1 as const }))];
    const shrink = { type: "activateAbility" as const, objectId: "i", abilityIndex: 0, targets: [{ kind: "object" as const, id: "sw" }] };
    const view = { ...mkView({ battlefield: bf, step: "END", activePlayer: 0 }), you: 1 as const };
    expect(a.floodSinkGated(view, shrink)).toBe(false); // the first shrink kills the 1/1
    const stacked = { ...view, stack: [{ id: "x1", kind: "ability", cardId: "isaura_the_levy", controller: 1 as const, targets: [{ kind: "object" as const, id: "sw" }] }] };
    expect(a.floodSinkGated(stacked as never, shrink)).toBe(true); // the one on the stack already does
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["shrinkplan"] });
    expect(old.floodSinkGated(stacked as never, shrink)).toBe(false);
  });

  it("book of shame 151 (post-S69 — Chris's Abzan run: the pilot's Massacres killed 26 of its own creatures to 15 of theirs, one at X=1 into an empty board): a −X/−X sweep is predicted — the deaths, and the payoffs they drain", () => {
    const a = agent("midrange");
    const hand = [{ objectId: "mm", cardId: "the_meathook_massacre" }];
    const cast = (x: number) => ({ type: "castSpell" as const, objectId: "mm", targets: [], x });
    const sc = (v: GameView) => [0, 1, 2, 3, 4].map((x) => a.scorePriorityAction(v, cast(x)));
    const wardens = mkView({ hand, battlefield: [{ id: "n", cardId: "vampire_nighthawk", controller: 0 }, ...["w1", "w2", "w3"].map((id) => ({ id, cardId: "soul_warden", controller: 1 as const }))] });
    const tokens = (life: number) => mkView({ hand, life: [20, life], battlefield: [{ id: "ba", cardId: "blood_artist", controller: 0 }, ...["t1", "t2", "t3"].map((id) => ({ id, cardId: "soul_warden", controller: 0 as const }))] });
    const [w0, w1, , w3] = sc(wardens);
    expect(w1).toBeGreaterThan(w0!); // X=1 kills their three Wardens
    expect(w1).toBeGreaterThan(w3!); // X=3 takes our Nighthawk with them
    const [e0, e1] = sc(tokens(20));
    expect(e0).toBeGreaterThan(e1!); // nothing of theirs to kill: the engine without the sweep (X=0 no longer refused)
    expect(sc(tokens(8))[1]).toBeGreaterThan(100); // at 8 the four deaths drain 8 (the Massacre's own and Blood Artist's): lethal
  });

  it("book of shame 152 (S70 — the still-pair High Grounds: Burnfallow fired in its own upkeep 98 times in 114, the turn's mana spent before its main phase; Chris: their end step unless it must die sooner): a land's kill, search or copy waits for the opponent's end step; an attacker dies now, a blocker before our attack; off: groundtiming", () => {
    const a = agent("midrange");
    const lands = (pre: string, n: number, cardId: string, c: 0 | 1) => Array.from({ length: n }, (_, i) => ({ id: pre + i, cardId, controller: c }));
    // Hearthspire at their Bears: our upkeep no; their end step yes; while the Bears attack, yes
    const bf = [{ id: "hs", cardId: "hearthspire", controller: 0 as const }, ...lands("m", 2, "mountain", 0), ...lands("p", 2, "plains", 0), { id: "gb", cardId: "grizzly_bears", controller: 1 as const }];
    const shot = { type: "activateAbility" as const, objectId: "hs", abilityIndex: 2, targets: [{ kind: "object" as const, id: "gb" }] };
    expect(a.floodSinkGated(mkView({ battlefield: bf, step: "UPKEEP", activePlayer: 0 }), shot)).toBe(true);
    expect(a.floodSinkGated(mkView({ battlefield: bf, step: "END", activePlayer: 1 }), shot)).toBe(false);
    expect(a.floodSinkGated(mkView({ battlefield: bf, step: "DECLARE_BLOCKERS", activePlayer: 1, combat: { attackers: ["gb"], blocks: [] } }), shot)).toBe(false);
    // before our attack: the untapped Bears could block our ready Lion — yes; with no attacker of ours, no
    const withLion = [...bf, { id: "sl", cardId: "savannah_lions", controller: 0 as const }];
    expect(a.floodSinkGated(mkView({ battlefield: withLion, step: "MAIN1", activePlayer: 0 }), shot)).toBe(false);
    expect(a.floodSinkGated(mkView({ battlefield: bf, step: "MAIN1", activePlayer: 0 }), shot)).toBe(true);
    // Nightbower at a noncreature (a Mox): their end step only
    const nb = [{ id: "nb", cardId: "nightbower", controller: 0 as const }, ...lands("s", 2, "swamp", 0), ...lands("f", 2, "forest", 0), { id: "mx", cardId: "mox_ruby", controller: 1 as const }];
    const kill = { type: "activateAbility" as const, objectId: "nb", abilityIndex: 2, targets: [{ kind: "object" as const, id: "mx" }], x: 0 };
    expect(a.floodSinkGated(mkView({ battlefield: nb, step: "MAIN1", activePlayer: 0 }), kill)).toBe(true);
    expect(a.floodSinkGated(mkView({ battlefield: nb, step: "END", activePlayer: 1 }), kill)).toBe(false);
    expect(a.scorePriorityAction(mkView({ battlefield: nb, step: "END", activePlayer: 1 }), kill)).toBeGreaterThan(-Infinity); // X=0 at a Mox is a real kill (R-119)
    // Burnfallow (b): their end step, never with its land a colour's last, never with no basic left in the library
    const bfw = [{ id: "bf", cardId: "burnfallow", controller: 0 as const }, ...lands("f", 3, "forest", 0), ...lands("m", 2, "mountain", 0)];
    const ramp = { type: "activateAbility" as const, objectId: "bf", abilityIndex: 2, targets: [] };
    const deckOf = (basics: number) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, decklist: [{ cardId: "forest", count: basics }, { cardId: "grizzly_bears", count: 60 - basics }] } as never);
    expect(deckOf(16).floodSinkGated(mkView({ battlefield: bfw, step: "UPKEEP", activePlayer: 0 }), ramp)).toBe(true);
    expect(deckOf(16).floodSinkGated(mkView({ battlefield: bfw, step: "END", activePlayer: 1 }), ramp)).toBe(false);
    expect(deckOf(3).floodSinkGated(mkView({ battlefield: bfw, step: "END", activePlayer: 1 }), ramp)).toBe(true); // the three Forests are all on the battlefield
    expect(deckOf(16).spareLandToSacrifice(mkView({ battlefield: bfw }), "bf")).toMatch(/^f/); // a Forest — the colour we hold most of
    expect(deckOf(16).spareLandToSacrifice(mkView({ battlefield: [{ id: "bf", cardId: "burnfallow", controller: 0 as const }, { id: "f0", cardId: "forest", controller: 0 as const }, { id: "m0", cardId: "mountain", controller: 0 as const }] }), "bf")).toBeUndefined(); // each the last of its colour
    // the old reading: the shot any time it kills
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["groundtiming"] });
    expect(old.floodSinkGated(mkView({ battlefield: bf, step: "UPKEEP", activePlayer: 0 }), shot)).toBe(false);
  });

  it("book of shame 153 (post-S70 — Chris's Thought Replacement: the discard is replaced by a draw, so the hand counts net to nothing and the cast read as a card thrown away): the caster's pick from their hand is worth more than a random discard — cast at the opponent, never at our own head", () => {
    const a = agent("midrange");
    const bf = [{ id: "s0", cardId: "swamp", controller: 0 as const }];
    const view = mkView({ hand: [{ objectId: "tr", cardId: "thought_replacement" }], battlefield: bf, opponentHandCount: 4 });
    const atThem = { type: "castSpell" as const, objectId: "tr", targets: [{ kind: "player" as const, player: 1 as const }] };
    const atUs = { type: "castSpell" as const, objectId: "tr", targets: [{ kind: "player" as const, player: 0 as const }] };
    expect(a.scorePriorityAction(view, atThem)).toBeGreaterThan(a.scorePriorityAction(view, atUs));
    expect(a.scorePriorityAction(view, atThem)).toBeGreaterThan(a.scorePriorityAction(view, { type: "pass" }));
    const empty = { ...view, opponentHandCount: 0 };
    expect(a.scorePriorityAction(empty, atThem)).toBeLessThan(a.scorePriorityAction(empty, { type: "pass" })); // an empty hand: nothing to pick, and they draw
  });

  it("book of shame 154 (post-S70 — Balance and Wheel of Fortune, LEB): the predictor reads Balance's three counts (R-121) and Wheel's two hands — Balance from behind, never from ahead; the Wheel empty-handed, never with a full hand into an empty one", () => {
    const a = agent("midrange");
    const lands = (pre: string, k: number, cardId: string, c: 0 | 1) => Array.from({ length: k }, (_, i) => ({ id: pre + i, cardId, controller: c }));
    const bears = (pre: string, k: number, c: 0 | 1) => Array.from({ length: k }, (_, i) => ({ id: pre + i, cardId: "grizzly_bears", controller: c }));
    const bal = { type: "castSpell" as const, objectId: "bal", targets: [] };
    const behind = mkView({ hand: [{ objectId: "bal", cardId: "balance" }], battlefield: [...lands("p", 3, "plains", 0), ...lands("f", 3, "forest", 1), ...bears("b", 3, 1)], opponentHandCount: 3 });
    expect(a.scorePriorityAction(behind, bal)).toBeGreaterThan(a.scorePriorityAction(behind, { type: "pass" }));
    const ahead = mkView({ hand: [{ objectId: "bal", cardId: "balance" }], battlefield: [...lands("p", 3, "plains", 0), ...bears("b", 3, 0), ...lands("f", 3, "forest", 1)], opponentHandCount: 3 });
    expect(a.scorePriorityAction(ahead, bal)).toBeLessThan(a.scorePriorityAction(ahead, { type: "pass" }));
    const wheel = { type: "castSpell" as const, objectId: "wh", targets: [] };
    const empty = mkView({ hand: [{ objectId: "wh", cardId: "wheel_of_fortune" }], battlefield: lands("m", 3, "mountain", 0), opponentHandCount: 5 });
    expect(a.scorePriorityAction(empty, wheel)).toBeGreaterThan(a.scorePriorityAction(empty, { type: "pass" }));
    const full = mkView({ hand: [{ objectId: "wh", cardId: "wheel_of_fortune" }, ...Array.from({ length: 6 }, (_, i) => ({ objectId: "h" + i, cardId: "lightning_bolt" }))], battlefield: lands("m", 3, "mountain", 0), opponentHandCount: 0 });
    expect(a.scorePriorityAction(full, wheel)).toBeLessThan(a.scorePriorityAction(full, { type: "pass" }));
  });

  it("book of shame 155 (post-S70 — Chris's Notion Flayer): a mill on the attack is paid blocked or not, so it counts in the attack's score; off: attackmill", () => {
    const a = agent("midrange");
    const bf = [{ id: "nf", cardId: "notion_flayer", controller: 0 as const }];
    const view = mkView({ battlefield: bf, step: "DECLARE_ATTACKERS", librarySizes: [40, 30] });
    expect(a.millOnAttack(view, "nf")).toBeGreaterThan(0.6); // two cards on the S29 curve
    expect(a.millOnAttack(mkView({ battlefield: bf, step: "DECLARE_ATTACKERS", librarySizes: [40, 2] }), "nf")).toBeGreaterThan(200); // it empties them
    expect(a.millOnAttack(mkView({ battlefield: [{ id: "gb", cardId: "grizzly_bears", controller: 0 as const }] }), "gb")).toBe(0);
  });

  it("book of shame 156 (post-S70 — Chris's Sapwell Dryad): a land is untapped when it pays now — our own tapped land, for a spell the one mana makes castable, or for the land's own ability; off: landuntap", () => {
    const a = agent("midrange");
    const dryad = { id: "sd", cardId: "sapwell_dryad", controller: 0 as const };
    const lands = [{ id: "f0", cardId: "forest", controller: 0 as const, tapped: true }, { id: "f1", cardId: "forest", controller: 0 as const }, { id: "f2", cardId: "forest", controller: 0 as const }];
    const untap = (id: string) => ({ type: "activateAbility" as const, objectId: "sd", abilityIndex: 0, targets: [{ kind: "object" as const, id }] });
    const three = [{ objectId: "h", cardId: "centaur_courser" }]; // mana value three: two open lands, one short
    expect(a.landUntapGated(mkView({ hand: three, battlefield: [dryad, ...lands] }), untap("f0"))).toBe(false);
    expect(a.scorePriorityAction(mkView({ hand: three, battlefield: [dryad, ...lands] }), untap("f0"))).toBeGreaterThan(a.scorePriorityAction(mkView({ hand: three, battlefield: [dryad, ...lands] }), { type: "pass" }));
    expect(a.landUntapGated(mkView({ hand: [], battlefield: [dryad, ...lands] }), untap("f0"))).toBe(true); // nothing to spend it on
    expect(a.landUntapGated(mkView({ hand: three, battlefield: [dryad, ...lands] }), untap("f1"))).toBe(true); // already untapped
    expect(a.landUntapGated(mkView({ hand: three, battlefield: [dryad, ...lands], step: "UPKEEP" }), untap("f0"))).toBe(true); // not our main
    // a High Ground used twice: Hearthspire tapped, four lands open for its second shot, at their end step
    const hs = [dryad, { id: "hs", cardId: "hearthspire", controller: 0 as const, tapped: true }, ...["m0", "m1", "p0", "p1"].map((id, i) => ({ id, cardId: i < 2 ? "mountain" : "plains", controller: 0 as const }))];
    expect(a.landUntapGated(mkView({ battlefield: hs, step: "END", activePlayer: 1 }), untap("hs"))).toBe(false);
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["landuntap"] });
    expect(old.landUntapGated(mkView({ hand: [], battlefield: [dryad, ...lands] }), untap("f0"))).toBe(false);
  });
  it("book of shame 157 (post-S70, Highland Ritual — R-122): the burst reads the Mountains on the board: it pays for a seven-drop on five, not on three, nor in a Forest deck; and it pays into a Blaze for a lethal X that the lands alone do not reach", () => {
    const a = agent();
    const land = (id: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, cardId: id, controller: 0 as const }));
    const rit = { type: "castSpell" as const, objectId: "rit", targets: [] };
    const seven = [{ objectId: "rit", cardId: "highland_ritual" }, { objectId: "dm", cardId: "dragon_mage" }];
    expect(a.scorePriorityAction(mkView({ hand: seven, battlefield: land("mountain", 5) }), rit)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand: seven, battlefield: land("mountain", 3) }), rit)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand: seven, battlefield: [...land("forest", 4), ...land("mountain", 1)] }), rit)).toBe(-Infinity);

    const blaze = [{ objectId: "rit", cardId: "highland_ritual" }, { objectId: "bz", cardId: "blaze" }];
    const face = { type: "castSpell" as const, objectId: "bz", targets: [{ kind: "player" as const, player: 1 as const }] };
    const lethal = mkView({ hand: blaze, battlefield: land("mountain", 5), life: [20, 7] });
    (a as unknown as { offered: unknown[] }).offered = [face];
    expect(a.scorePriorityAction(lethal, rit)).toBeGreaterThan(-Infinity);
    (a as unknown as { profile: { off: string[] } }).profile.off = ["burstx"];
    expect(a.scorePriorityAction(lethal, rit)).toBe(-Infinity);
  });
  it("book of shame 158 (post-S70, Highland Ritual's Mountaincycling): a burst spell cycles for a land with none in hand and under six in play — at their end step, or in our first main under four lands; never with a land in hand, and never at six", () => {
    const a = agent();
    const land = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, cardId: "mountain", controller: 0 as const }));
    const cyc = { type: "activateAbility" as const, objectId: "rit", abilityIndex: 0, targets: [] };
    const hand = [{ objectId: "rit", cardId: "highland_ritual" }];
    expect(a.scorePriorityAction(mkView({ hand, battlefield: land(3) }), cyc)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand, battlefield: land(5), activePlayer: 1, step: "END" }), cyc)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand, battlefield: land(5) }), cyc)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand, battlefield: land(6), activePlayer: 1, step: "END" }), cyc)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand: [...hand, { objectId: "l", cardId: "mountain" }], battlefield: land(3) }), cyc)).toBe(-Infinity);
  });
  it("book of shame 159 (post-S70, Chris's Valakut run): the Witch's draws on the stack count toward a full hand — at six cards with one waiting, no more; a spell of ours on the stack does not count", () => {
    const hand = Array.from({ length: 6 }, (_, i) => ({ objectId: `h${i}`, cardId: "swamp" }));
    const witch = { id: "w", cardId: "the_jet_witch", controller: 0 as const };
    const draw = { type: "activateAbility" as const, objectId: "w", abilityIndex: 0, targets: [] };
    const held = { id: "s1", kind: "ability", cardId: "the_jet_witch", controller: 0 as const };
    const v = (stack: { id: string; kind: string; cardId: string; controller: 0 | 1 }[]) => mkView({ hand, battlefield: [witch], stack });
    const a = agent();
    expect(a.lifeForCardsGated(v([]), draw)).toBe(false);
    expect(a.lifeForCardsGated(v([held]), draw)).toBe(true);
    expect(a.lifeForCardsGated(v([{ id: "s2", kind: "spell", cardId: "the_jet_witch", controller: 0 }]), draw)).toBe(false);
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["pendingdraw"] });
    expect(old.lifeForCardsGated(v([held]), draw)).toBe(false);
  });
  it("book of shame 160 (post-S70, Chris's Valakut run): no burn at a 1/1 body with its enters trigger spent — a Prospector's ability, a Soul Warden, a Piker's two power are still worth it; a list with nothing better, a full hand or being under the gun lets it go", () => {
    const list = [{ cardId: "burnfallow_exuberant", count: 4 }, { cardId: "drakuseth_maw_of_flames", count: 2 }];
    const a = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: list, temperature: 0.35 });
    const bolt = { type: "castSpell" as const, objectId: "b", targets: [{ kind: "object" as const, id: "t" }] };
    const hand = [{ objectId: "b", cardId: "lightning_bolt" }];
    const at = (cardId: string, o: { hand?: { objectId: string; cardId: string }[]; life?: [number, number]; extra?: Obj[] } = {}) => mkView({ hand: o.hand ?? hand, life: o.life ?? [20, 20], battlefield: [{ id: "t", cardId, controller: 1 }, ...(o.extra ?? [])] });
    expect(a.burnHoldGated(at("burnfallow_exuberant"), bolt)).toBe(true);
    expect(a.burnHoldGated(at("skirk_prospector"), bolt)).toBe(false);
    expect(a.burnHoldGated(at("soul_warden"), bolt)).toBe(false);
    expect(a.burnHoldGated(at("goblin_piker"), bolt)).toBe(false);
    expect(a.burnHoldGated(at("burnfallow_exuberant", { hand: [...hand, ...Array.from({ length: 6 }, (_, i) => ({ objectId: `x${i}`, cardId: "swamp" }))] }), bolt)).toBe(false);
    expect(a.burnHoldGated(at("burnfallow_exuberant", { life: [6, 20], extra: [{ id: "g", cardId: "hill_giant", controller: 1 }] }), bolt)).toBe(false);
    const none = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "burnfallow_exuberant", count: 4 }], temperature: 0.35 });
    expect(none.burnHoldGated(at("burnfallow_exuberant"), bolt)).toBe(false);
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: list, temperature: 0.35, off: ["burnhold"] });
    expect(old.burnHoldGated(at("burnfallow_exuberant"), bolt)).toBe(false);
  });

  it("book of shame 161 (post-S70, Chris's Naya Valakut run): Lumen steals a body that swings at least as hard as she does — never a Wall, never a smaller body while she can attack herself, unless it is the blocker between our other attackers and lethal", () => {
    const a = agent();
    const at = (target: string, o: { life?: [number, number]; extra?: Obj[] } = {}) =>
      mkView({ life: o.life ?? [20, 20], battlefield: [{ id: "lumen", cardId: "lumen_the_hearth_fire", controller: 0 }, { id: "t", cardId: target, controller: 1 }, ...(o.extra ?? [])] });
    const steal = { type: "activateAbility" as const, objectId: "lumen", abilityIndex: 0, targets: [{ kind: "object" as const, id: "t" }] };
    expect(a.threatenGated(at("wall_of_blossoms"), steal)).toBe(true); // a defender: no swing
    expect(a.threatenGated(at("grizzly_bears"), steal)).toBe(true); // 2 < Lumen's 3: she attacks instead
    expect(a.threatenGated(at("hill_giant"), steal)).toBe(false); // as hard as she hits: the steal also takes their blocker
    expect(a.threatenGated(at("rumbling_baloth"), steal)).toBe(false);
    // The Wall as the last blocker between two ready Hill Giants and their 6 life.
    const giants: Obj[] = [{ id: "g1", cardId: "hill_giant", controller: 0 }, { id: "g2", cardId: "hill_giant", controller: 0 }];
    expect(a.threatenGated(at("wall_of_blossoms", { life: [20, 6], extra: giants }), steal)).toBe(false);
    expect(a.threatenGated(at("wall_of_blossoms", { life: [20, 7], extra: giants }), steal)).toBe(true);
    // Book 26 stands: MAIN2 is still no steal.
    expect(a.threatenGated(mkView({ step: "MAIN2", battlefield: [{ id: "lumen", cardId: "lumen_the_hearth_fire", controller: 0 }, { id: "t", cardId: "rumbling_baloth", controller: 1 }] }), steal)).toBe(true);
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["threatswing"] });
    expect(old.threatenGated(at("wall_of_blossoms"), steal)).toBe(false);
  });

  it("book of shame 162 (post-S70, the land destruction study): a land destroyed is worth what it does — Valakut, a High Ground or Library over a basic; any land while they hold three or fewer is tempo; never our own", () => {
    const a = agent();
    const lands = (ids: string[], who: 0 | 1 = 1): Obj[] => ids.map((cardId, i) => ({ id: `l${who}${i}`, cardId, controller: who }));
    const v = (theirs: string[]) => mkView({ hand: [{ objectId: "v", cardId: "vindicate" }], battlefield: [...lands(theirs), ...lands(["plains", "swamp", "mountain"], 0)] });
    const at = (id: string) => ({ type: "castSpell" as const, objectId: "v", targets: [{ kind: "object" as const, id }] });
    const four = ["valakut_the_molten_pinnacle", "mountain", "hearthspire", "library_of_alexandria"];
    expect(a.landHitBonus(v(four), at("l10"))).toBeCloseTo(1.5); // Valakut's trigger
    expect(a.landHitBonus(v(four), at("l11"))).toBe(0); // a basic among four: no more than its 0.5
    expect(a.landHitBonus(v(four), at("l12"))).toBeCloseTo(1.5); // the High Ground's ping
    expect(a.landHitBonus(v(four), at("l13"))).toBeCloseTo(1.5); // Library's draw
    expect(a.landHitBonus(v(["taiga", "mountain", "forest"]), at("l10"))).toBeCloseTo(0.4); // a dual's two colours are mana only; three lands: tempo
    expect(a.landHitBonus(v(four), at("l00"))).toBe(0); // our own
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["landhit"] });
    expect(old.landHitBonus(v(four), at("l10"))).toBe(0);
    // Molten Rain (R-123): the predictor reads the 2 off the land the destroy took — at Valakut, not at a Mountain.
    const rain = (theirs: string[]) => mkView({ hand: [{ objectId: "v", cardId: "molten_rain" }], battlefield: [...lands(theirs), ...lands(["mountain", "mountain", "mountain"], 0)] });
    expect(old.scorePriorityAction(rain(four), at("l10")) - old.scorePriorityAction(rain(four), at("l11"))).toBeGreaterThan(0.2);
    expect(Math.abs(old.scorePriorityAction(v(four), at("l10")) - old.scorePriorityAction(v(four), at("l11")))).toBeLessThan(0.2); // Vindicate: no rider, no difference
  });
});

describe("book of shame 163 (post-S70, Chris's greatest-power draw)", () => {
  it("a target only READ — its power and toughness feed our own life and draw, no effect acts on it — is no misaim; Sign in Blood's aim stands", () => {
    const study = pool.get("confession")!;
    const a = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "control", []) });
    const old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "control", []), off: ["readtarget"] });
    const view = mkView({ hand: [{ objectId: "g", cardId: study.id }], battlefield: [{ id: "w", cardId: "wall_of_blossoms", controller: 1 }] });
    const cast = { type: "castSpell" as const, objectId: "g", targets: [{ kind: "object" as const, id: "w" }] };
    expect(a.misaimPenalty(view, cast)).toBe(0);
    expect(old.misaimPenalty(view, cast)).toBe(100); // the old pilot: a draw is "helpful", aimed at their Wall
    const sib = mkView({ hand: [{ objectId: "s", cardId: "sign_in_blood" }] });
    expect(a.misaimPenalty(sib, { type: "castSpell", objectId: "s", targets: [{ kind: "player", player: 1 }] })).toBe(100); // book 125 stands
  });
});

describe("book of shame 164 (S71a, Chris's Earthrise final: the Pall's Witch paid fourteen life into four Sacred Helixes)", () => {
  const OPEN = (JSON.parse(readFileSync(join(CARDS_DIR, "../convocation/formats/open/contributed.json"), "utf8")) as { lists: { key: string; decklist: { cardId: string; count: number }[] }[] }).lists;
  const list = (k: string) => OPEN.find((l) => l.key === k)!.decklist;
  const pall = (opp: string, off: string[] = []) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "combo", list(opp), list("pall")), ...(off.length ? { off } : {}) });
  const witch = { id: "w", cardId: "the_jet_witch", controller: 0 as const };
  const draw = { type: "activateAbility" as const, objectId: "w", abilityIndex: 0, targets: [] };
  const hand = (n: number) => Array.from({ length: n }, (_, i) => ({ objectId: `h${i}`, cardId: "swamp" }));

  it("an X burn spell counts in Bolts at X four: four Helixes clear book 113's eight (they read as none before); Blaze counts 4/3; a list without X burn reads as it did", () => {
    expect((pall("earthrise") as unknown as { profile: { plan?: unknown } }).profile.plan).toBeDefined(); // the Pall plays its plan
    expect(pall("earthrise", ["landburn"]).burnAcross()).toBeCloseTo(32 / 3, 5); // four Helixes at (4 + 4) / 3 (book 171: the spells alone)
    expect(pall("earthrise", ["digburn", "landburn"]).burnAcross()).toBe(0);
    const pin = list("pinnacle"), char = pin.find((e) => e.cardId === "char")!.count, blaze = pin.find((e) => e.cardId === "blaze")!.count;
    expect(pall("pinnacle", ["landburn"]).burnAcross()).toBeCloseTo(char + (blaze * 4) / 3, 5);
    expect(pall("rabble", ["landburn"]).burnAcross()).toBe(pall("rabble", ["digburn", "landburn"]).burnAcross());
  });

  it("the plan's dig: against the Helix list it stops at the burn floor (the old pilot dug to five); and at a full hand, draws on the stack counted, whatever the list", () => {
    const at = (life: number, n: number, stack: { id: string; kind: string; cardId: string; controller: 0 | 1 }[] = []) => mkView({ hand: hand(n), battlefield: [witch], life: [life, 20], stack });
    // eleven life, two to pay: nine is under the floor of ten — the Helix list's reach
    expect(pall("earthrise").lifeForCardsGated(at(11, 2), draw)).toBe(true);
    expect(pall("earthrise", ["digburn"]).lifeForCardsGated(at(11, 2), draw)).toBe(false);
    // a hand of six with a draw waiting: full
    const held = { id: "s1", kind: "ability", cardId: "the_jet_witch", controller: 0 as const };
    expect(pall("rabble").lifeForCardsGated(at(18, 6, [held]), draw)).toBe(true);
    expect(pall("rabble", ["digburn"]).lifeForCardsGated(at(18, 6, [held]), draw)).toBe(false);
    // a thin hand, high life: the dig goes on, as the plan says
    expect(pall("earthrise").lifeForCardsGated(at(18, 3), draw)).toBe(false);
  });
});

describe("book of shame 171 (post-S72, Chris's Grand Prix semifinal: the Witch paid 16 → 8 on its turn three against RUW Spells' sideboarded sixty)", () => {
  // the game-two list as registered after sideboarding: one Char, two Helixes, four Valakuts and a Hearthspire
  const ruw = [{ cardId: "char", count: 1 }, { cardId: "sacred_helix", count: 2 }, { cardId: "valakut_the_molten_pinnacle", count: 4 }, { cardId: "hearthspire", count: 1 }, { cardId: "brainstorm", count: 4 }, { cardId: "volcanic_island", count: 4 }];
  const mk = (off?: string[]) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", ruw), ...(off ? { off } : {}) });
  const draw = { type: "activateAbility" as const, objectId: "w", abilityIndex: 0, targets: [] };
  const v = (life: number) => mkView({ hand: Array.from({ length: 3 }, (_, i) => ({ objectId: `h${i}`, cardId: "swamp" })), battlefield: [{ id: "w", cardId: "the_jet_witch", controller: 0 }], life: [life, 20] });
  it("a land that deals a fixed damage to any target counts as one burn spell a copy; a mana land does not", () => {
    expect(mk().landBurns(pool.get("valakut_the_molten_pinnacle")!)).toBe(true);
    expect(mk().landBurns(pool.get("hearthspire")!)).toBe(true);
    expect(mk().landBurns(pool.get("volcanic_island")!)).toBe(false);
    expect(mk().burnAcross()).toBeCloseTo(1 + 16 / 3 + 5, 5); // Char, two Helixes at 8/3, five burning lands
    expect(mk(["landburn"]).burnAcross()).toBeCloseTo(1 + 16 / 3, 5); // the old read: under eight
  });
  it("the burn floor holds against the list: at ten, two to pay, the Witch does not draw (the old pilot did)", () => {
    expect(mk().lifeForCardsGated(v(10), draw)).toBe(true);
    expect(mk(["landburn"]).lifeForCardsGated(v(10), draw)).toBe(false);
    expect(mk().lifeForCardsGated(v(16), draw)).toBe(false); // fourteen after paying: above the floor
  });
});

describe("book of shame 172 (post-S72, the RUW Spells sim — three pilot leaks Chris's Grand Prix run did not have)", () => {
  const land = (id: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, cardId: id, controller: 0 as const }));
  it("scaledburn: a damage spell the mana sizes is held at a healthy face like any burn — unless it takes half their life, or heals us within reach", () => {
    const a = agent(), helix = (x: number) => ({ type: "castSpell" as const, objectId: "hx", targets: [{ kind: "player" as const, player: 1 as const }], x });
    const v = (me: number, them: number) => mkView({ hand: [{ objectId: "hx", cardId: "sacred_helix" }], battlefield: land("plateau", 6), life: [me, them] });
    expect(a.faceBurnHoldGated(v(20, 18), helix(1))).toBe(true); // five at eighteen: held
    expect(a.faceBurnHoldGated(v(20, 18), helix(5))).toBe(false); // nine: half their life
    expect(a.faceBurnHoldGated(v(6, 18), helix(1))).toBe(false); // we are within reach: the heal is the point
    expect(a.faceBurnHoldGated(v(20, 7), helix(1))).toBe(false); // they are within reach
    const blaze = { type: "castSpell" as const, objectId: "bz", targets: [{ kind: "player" as const, player: 1 as const }], x: 3 };
    expect(a.faceBurnHoldGated(mkView({ hand: [{ objectId: "bz", cardId: "blaze" }], life: [6, 18] }), blaze)).toBe(true); // no heal on Blaze
    (a as unknown as { profile: { off: string[] } }).profile.off = ["scaledburn"];
    expect(a.faceBurnHoldGated(v(20, 18), helix(1))).toBe(false); // the old pilot: an X amount read as no burn
  });
  it("burstaim: a Ritual is not cast for a Char that has nothing worth hitting at a healthy face; it is for one that kills a creature", () => {
    const a = agent(), rit = { type: "castSpell" as const, objectId: "rit", targets: [] };
    const hand = [{ objectId: "rit", cardId: "highland_ritual" }, { objectId: "ch", cardId: "char" }];
    // four Mountains, two of them tapped (a Bolt cast before it — the sim's game): two to pay, four made
    const lands = land("mountain", 4).map((o, i) => ({ ...o, tapped: i < 2 }));
    // their board empty, ours a Young Pyromancer: Char's only targets are our own creature and a healthy face (the sim's games)
    const empty = mkView({ hand, battlefield: [...lands, { id: "yp", cardId: "young_pyromancer", controller: 0 }], life: [20, 19] });
    const bear = mkView({ hand, battlefield: [...lands, { id: "gb", cardId: "grizzly_bears", controller: 1 }], life: [20, 19] });
    expect(a.scorePriorityAction(empty, rit)).toBe(-Infinity);
    expect(a.scorePriorityAction(bear, rit)).toBeGreaterThan(-Infinity);
    (a as unknown as { profile: { off: string[] } }).profile.off = ["burstaim"];
    expect(a.scorePriorityAction(empty, rit)).toBeGreaterThan(-Infinity); // the old pilot: Char "enabled", then held
  });
  it("exchangestatic: an exchange is priced with the statics it moves — Clio taken turns her lock on its owner, and beats taking the Nighthawk", () => {
    const mk = (off?: string[]) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, ...(off ? { off } : {}) });
    const ex = (y: string) => ({ type: "castSpell" as const, objectId: "c", targets: [{ kind: "object" as const, id: "t1" }, { kind: "object" as const, id: y }] });
    const v = mkView({ hand: [{ objectId: "c", cardId: "correspondence" }], battlefield: [...land("volcanic_island", 3), { id: "t1", cardId: "grizzly_bears", controller: 0 }, { id: "t2", cardId: "grizzly_bears", controller: 0 }, { id: "t3", cardId: "grizzly_bears", controller: 0 }, { id: "cl", cardId: "clio_lady_of_the_depths", controller: 1 }, { id: "vn", cardId: "vampire_nighthawk", controller: 1 }, { id: "tr", cardId: "typhoid_rats", controller: 1 }] });
    const clio = v.battlefield.find((o) => o.id === "cl")!; (clio as { counters?: Record<string, number> }).counters = { depth: 2 };
    for (const o of v.battlefield) if (o.controller === 0 && o.power !== null) o.power -= 2; // her lock as the view shows it
    expect(mk().scorePriorityAction(v, ex("cl"))).toBeGreaterThan(mk().scorePriorityAction(v, ex("vn")));
    expect(mk(["exchangestatic"]).scorePriorityAction(v, ex("cl"))).toBeLessThan(mk(["exchangestatic"]).scorePriorityAction(v, ex("vn"))); // the old pilot took the Nighthawk
  });
  it("burstpay: a Ritual cast for a Sacred Helix is paid with the lands the Helix's white does not need (the sim: Sacred Foundry paid, the Helix left one white source)", () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["burstpay"] });
    const lands = [{ id: "sf", cardId: "sacred_foundry", controller: 0 as const }, { id: "sv", cardId: "steam_vents", controller: 0 as const }, { id: "vi", cardId: "volcanic_island", controller: 0 as const }, { id: "pl", cardId: "plateau", controller: 0 as const }];
    const v = mkView({ hand: [{ objectId: "rit", cardId: "highland_ritual" }, { objectId: "hx", cardId: "sacred_helix" }], battlefield: lands });
    const cast = { type: "castSpell" as const, objectId: "rit", targets: [] };
    const taps = lands.flatMap((l) => (pool.get(l.cardId)!.abilities ?? []).flatMap((ab) => ab.kind === "activated" && ab.cost.tap && !ab.cost.mana ? ab.effects.flatMap((e) => ((e as { mana?: string }).mana ?? "").match(/[WUBRG]/g) ?? []).map((color) => ({ type: "tapForMana" as const, objectId: l.id, color })) : []));
    const request = { purpose: "priority" as const, player: 0 as const, actions: [{ type: "pass" as const }, cast, ...taps] };
    expect(a.burstHold(v, cast)).toBe("{W}{W}");
    const first = a.reservePayment(v, request as never, cast) as { objectId: string } | null;
    expect(first).not.toBeNull();
    expect(["sv", "vi"]).toContain(first!.objectId); // a land without white pays first
    expect(old.reservePayment(v, request as never, cast)).toBeNull(); // the old pilot: the engine's payment
  });
  it("exchangestatic: the prune that keeps three swaps for full scoring prices the statics too — Clio is not cut for three bigger bodies (the sim: three Nighthawk swaps kept, Clio's cut)", () => {
    const mk = (off?: string[]) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, ...(off ? { off } : {}) });
    const theirs = ["clio_lady_of_the_depths", "serra_angel", "dread_presence", "vampire_nighthawk", "hypnotic_specter"];
    const v = mkView({ hand: [{ objectId: "c", cardId: "correspondence" }], battlefield: [...land("volcanic_island", 3), ...["t1", "t2", "t3"].map((id) => ({ id, cardId: "grizzly_bears", controller: 0 as const })), ...theirs.map((cardId, i) => ({ id: `o${i}`, cardId, controller: 1 as const }))] });
    (v.battlefield.find((o) => o.id === "o0") as { counters?: Record<string, number> }).counters = { depth: 2 };
    for (const o of v.battlefield) if (o.controller === 0 && o.power !== null) o.power -= 2;
    const swaps = theirs.map((_, i) => ({ type: "castSpell" as const, objectId: "c", targets: [{ kind: "object" as const, id: "t1" }, { kind: "object" as const, id: `o${i}` }] }));
    const kept = (a: HeuristicAgent) => (a as unknown as { pruneExchanges: (v: GameView, x: typeof swaps) => typeof swaps }).pruneExchanges(v, swaps).map((x) => x.targets[1]!.id);
    expect(kept(mk())).toContain("o0");
    expect(kept(mk(["exchangestatic"]))).not.toContain("o0");
  });
});

describe("book of shame 173 (post-S72, Chris's Jeskai Convocation: two answers for one creature)", () => {
  const yp = { id: "yp", cardId: "young_pyromancer", controller: 1 as const }, tok = { id: "tk", cardId: "grizzly_bears", controller: 1 as const }, gb = { id: "gb", cardId: "grizzly_bears", controller: 1 as const };
  const at = (objectId: string, id: string) => ({ type: "castSpell" as const, objectId, targets: [{ kind: "object" as const, id }] });
  const withStack = (hand: { objectId: string; cardId: string }[], item: { id: string; kind: string; cardId: string; target: string }) => {
    const v = mkView({ hand, battlefield: [yp, tok, gb, { id: "m", cardId: "mountain", controller: 0 }, { id: "p", cardId: "plains", controller: 0 }] });
    v.stack = [{ id: item.id, kind: item.kind, cardId: item.cardId, controller: 0, targets: [{ kind: "object", id: item.target }] } as never];
    return v;
  };
  it("doubleaim: no Bolt at the Pyromancer our Control Magic is already taking; a Bolt at another creature is untouched", () => {
    const a = agent(), v = withStack([{ objectId: "lb", cardId: "lightning_bolt" }], { id: "s1", kind: "spell", cardId: "control_magic", target: "yp" });
    expect(a.alreadyAnsweredGated(v, at("lb", "yp"))).toBe(true);
    expect(a.alreadyAnsweredGated(v, at("lb", "gb"))).toBe(false);
    const old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["doubleaim"] });
    expect(old.alreadyAnsweredGated(v, at("lb", "yp"))).toBe(false);
  });
  it("doubleaim: no Swords to Plowshares at the creature our Flametongue Kavu's trigger is already killing; nor a Control Magic at it", () => {
    const a = agent(), v = withStack([{ objectId: "sp", cardId: "swords_to_plowshares" }, { objectId: "cm", cardId: "control_magic" }], { id: "s1", kind: "ability", cardId: "flametongue_kavu", target: "tk" });
    expect(a.alreadyAnsweredGated(v, at("sp", "tk"))).toBe(true);
    expect(a.alreadyAnsweredGated(v, at("cm", "tk"))).toBe(true);
    expect(a.alreadyAnsweredGated(v, at("sp", "gb"))).toBe(false);
  });
  it("doubleaim: a Bolt that does not kill is no answer — a second burn spell to finish the creature is still allowed", () => {
    const a = agent(), v = withStack([{ objectId: "lb", cardId: "lightning_bolt" }], { id: "s1", kind: "spell", cardId: "shock", target: "yp" });
    v.battlefield.find((o) => o.id === "yp")!.toughness = 4;
    expect(a.alreadyAnsweredGated(v, at("lb", "yp"))).toBe(false);
  });
});

describe("book of shame 165 (post-S71a, Correspondence — the exchange is read as the board it leaves)", () => {
  const study = pool; // Correspondence installed ({U/R}{U/R}, post-S71a)
  const a = new HeuristicAgent(1, study, { archetype: "midrange", opponentDecklist: [{ cardId: "serra_angel", count: 4 }], temperature: 0.35 });
  const ex = (x: string, y: string) => ({ type: "castSpell" as const, objectId: "c", targets: [{ kind: "object" as const, id: x }, { kind: "object" as const, id: y }] });
  const lands = ["i1", "i2", "m1"].map((id, i) => ({ id, cardId: i < 2 ? "island" : "mountain", controller: 0 as const }));
  const board = (extra: Obj[], borrowed: string[] = []) => {
    const v = mkView({ hand: [{ objectId: "c", cardId: "correspondence" }], battlefield: [...lands, ...extra] });
    for (const o of v.battlefield) if (borrowed.includes(o.id)) (o as { controlUntilEndOfTurn?: boolean }).controlUntilEndOfTurn = true;
    return v;
  };
  it("our Bears for their Serra Angel: worth more than an exchange between two of theirs, and more than our Angel for their Bears", () => {
    const v = board([{ id: "mb", cardId: "grizzly_bears", controller: 0 }, { id: "ma", cardId: "serra_angel", controller: 0 }, { id: "ts", cardId: "serra_angel", controller: 1 }, { id: "tb", cardId: "grizzly_bears", controller: 1 }]);
    const up = a.scorePriorityAction(v, ex("mb", "ts")), theirs = a.scorePriorityAction(v, ex("tb", "ts")), down = a.scorePriorityAction(v, ex("ma", "tb"));
    expect(up).toBeGreaterThan(theirs);
    expect(up).toBeGreaterThan(down);
  });
  it("a land for a land (the study's first runs: Mountains for duals in its upkeep) is worth less than holding the card", () => {
    const v = board([{ id: "tv", cardId: "volcanic_island", controller: 1 }, { id: "mp", cardId: "plains", controller: 0 }]);
    expect(a.scorePriorityAction(v, ex("mp", "tv"))).toBeLessThan(a.scorePriorityAction(v, { type: "pass" }));
    // and two permanents of one player: nothing happens on resolution
    const w = board([{ id: "tv", cardId: "volcanic_island", controller: 1 }, { id: "tp", cardId: "plains", controller: 1 }, { id: "mp", cardId: "plains", controller: 0 }]);
    expect(a.scorePriorityAction(w, ex("tp", "tv"))).toBeLessThan(a.scorePriorityAction(w, { type: "pass" }));
    expect(a.scorePriorityAction(w, ex("i1", "i2"))).toBeLessThan(a.scorePriorityAction(w, { type: "pass" }));
  });
  it("the Lumen line: the Bears we borrowed until end of turn are the ones to give — they were going home anyway", () => {
    const v = board([{ id: "mb", cardId: "grizzly_bears", controller: 0 }, { id: "lb", cardId: "grizzly_bears", controller: 0 }, { id: "ts", cardId: "serra_angel", controller: 1 }], ["lb"]);
    expect(a.scorePriorityAction(v, ex("lb", "ts"))).toBeGreaterThan(a.scorePriorityAction(v, ex("mb", "ts")));
  });
});

describe("book of shame 166 (post-S71a, Daunting Terror — the recoil to each player is priced; R-128)", () => {
  // The B/R two-drop study's first pass: a pilot blind to the self-damage trigger lost half its losing games to its own creature.
  // The combat sim now counts the damage each creature is dealt; the attack and block scores charge the recoil, and read a recoil
  // that kills a player as the game.
  const a = agent("aggro");
  const req = { player: 0 as const, purpose: "declareAttacker" as const, actions: [{ type: "doneDeclaringAttackers" as const }, { type: "declareAttacker" as const, objectId: "dt" }] };
  it("at 4 life into a Centaur Courser and a Bears it does not attack — their double block deals it 5, and 5 back kills us (the blind pilot attacked)", async () => {
    const into = mkView({ life: [4, 20], battlefield: [{ id: "dt", cardId: "daunting_terror", controller: 0 }, { id: "cc", cardId: "centaur_courser", controller: 1 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }] });
    expect((await a.attackChoice(into, req as never)).type).toBe("doneDeclaringAttackers");
    // nothing to block it: unblocked, it is dealt nothing — it attacks even at 1
    const open = mkView({ life: [1, 20], battlefield: [{ id: "dt", cardId: "daunting_terror", controller: 0 }] });
    expect((await a.attackChoice(open, req as never)).type).toBe("declareAttacker");
  });
  it("their Baloth attacks with them at 4: the Terror's chump is the win (dealt 4, it deals 4 to each player); at 20 it is only a chump", () => {
    const v = (theirs: number) => mkView({ life: [10, theirs], battlefield: [{ id: "dt", cardId: "daunting_terror", controller: 0 }, { id: "rb", cardId: "rumbling_baloth", controller: 1 }], combat: { attackers: ["rb"], blocks: [] } });
    expect(a.planBlocks(v(4), ["rb"])).toEqual([{ blocker: "dt", attacker: "rb" }]);
    expect(a.planBlocks(v(20), ["rb"])).toEqual([]);
  });
  it("concern 37 — from the other side: at 3 life we do not Bolt their Terror (3 back to each player kills us); our two Bears' block of their attacking Terror (menace: a pair) is the win with them at 4 (4 back to them)", () => {
    const burn = mkView({ life: [3, 20], hand: [{ objectId: "lb", cardId: "lightning_bolt" }], battlefield: [{ id: "mt", cardId: "mountain", controller: 0 }, { id: "dt", cardId: "daunting_terror", controller: 1 }] });
    expect(a.scorePriorityAction(burn, { type: "castSpell", objectId: "lb", targets: [{ kind: "object", id: "dt" }] })).toBeLessThan(a.scorePriorityAction(burn, { type: "pass" }));
    const pair = mkView({ life: [6, 4], activePlayer: 1, step: "DECLARE_ATTACKERS", battlefield: [{ id: "g1", cardId: "grizzly_bears", controller: 0 }, { id: "g2", cardId: "grizzly_bears", controller: 0 }, { id: "dt", cardId: "daunting_terror", controller: 1, tapped: true }], combat: { attackers: ["dt"], blocks: [] } });
    expect(a.planBlocks(pair, ["dt"]).map((b) => b.blocker).sort()).toEqual(["g1", "g2"]);
  });
});

describe("book of shame 167 (post-S71a, Discontinuous Flash — the owner-blink is cast when the moment is now; R-129)", () => {
  // Chris's list of its uses: out of combat, an enters trigger again, a stolen permanent home, an untapped blocker, a
  // removal spell left without its target, a cantrip. The predictor prices the board it leaves; the gate keeps the cantrip
  // for the opponent's end step.
  const a = agent();
  const fl = (target: string) => ({ type: "castSpell" as const, objectId: "fl", targets: [{ kind: "object" as const, id: target }] });
  const lands = [{ id: "pl", cardId: "plains", controller: 0 as const, tapped: true }, { id: "is", cardId: "island", controller: 0 as const }];
  const view = (extra: Obj[], o: Parameters<typeof mkView>[0] = {}) => mkView({ hand: [{ objectId: "fl", cardId: "discontinuous_flash" }], battlefield: [...lands, ...extra], ...o });
  const pass = { type: "pass" as const };

  it("the save: their Doom Blade at our Serra Angel — the Angel, over passing and over a land", () => {
    const v = view([{ id: "sa", cardId: "serra_angel", controller: 0 }], { activePlayer: 1, stack: [{ id: "db", kind: "spell", cardId: "doom_blade", controller: 1 }] });
    (v.stack[0] as { targets?: unknown }).targets = [{ kind: "object", id: "sa" }];
    const save = a.scorePriorityAction(v, fl("sa"));
    expect(save).toBeGreaterThan(a.scorePriorityAction(v, pass));
    expect(save).toBeGreaterThan(a.scorePriorityAction(v, fl("pl")));
  });

  it("a cantrip in our main phase with nothing at stake is held; at their end step it is cast", () => {
    expect(a.scorePriorityAction(view([]), fl("pl"))).toBe(-Infinity);
    const end = view([], { activePlayer: 1, step: "END" });
    expect(a.scorePriorityAction(end, fl("pl"))).toBeGreaterThan(a.scorePriorityAction(end, pass));
  });

  it("home: our Serra Angel under their control comes back — and their Bears under ours is not given back", () => {
    const v = view([{ id: "sa", cardId: "serra_angel", controller: 1 }, { id: "gb", cardId: "grizzly_bears", controller: 0 }]);
    (v.battlefield.find((b) => b.id === "sa") as { owner?: number }).owner = 0;
    (v.battlefield.find((b) => b.id === "gb") as { owner?: number }).owner = 1;
    expect(a.scorePriorityAction(v, fl("sa"))).toBeGreaterThan(a.scorePriorityAction(v, pass));
    expect(a.scorePriorityAction(v, fl("gb"))).toBeLessThan(a.scorePriorityAction(v, fl("sa")));
  });

  it("their attacking Serra Angel, before blocks, leaves combat — worth casting on their turn", () => {
    const v = view([{ id: "sa", cardId: "serra_angel", controller: 1, tapped: true }], { activePlayer: 1, step: "DECLARE_ATTACKERS", combat: { attackers: ["sa"], blocks: [] } });
    expect(a.scorePriorityAction(v, fl("sa"))).toBeGreaterThan(a.scorePriorityAction(v, pass));
  });

  it("concern 41 — the cantrip at their end step: our land, not their idle creature (it would return fresh)", () => {
    const v = view([{ id: "gb", cardId: "grizzly_bears", controller: 1 }], { activePlayer: 1, step: "END" });
    expect(a.scorePriorityAction(v, fl("is"))).toBeGreaterThan(a.scorePriorityAction(v, fl("gb")));
  });

  it("their token is gone for good: cast in our main phase", () => {
    const v = view([{ id: "tk", cardId: "grizzly_bears", controller: 1 }]);
    (v.battlefield.find((b) => b.id === "tk") as { token?: boolean }).token = true;
    expect(a.scorePriorityAction(v, fl("tk"))).toBeGreaterThan(a.scorePriorityAction(v, pass));
  });
});

describe("concern 44 (post-S71a): an instant on our own turn before the first main phase, with nothing on the stack, waits", () => {
  // The pilot cast Command of the Depths in its own upkeep and draw step about half the time — spending the mana before the draw
  // and the land drop. Paired: the Open's Rabble +1.6 ± 1.0, the Kiln, Mardu Control and Lumen Clio level (`off: ["upkeepinstant"]`).
  const a = agent();
  const cast = { type: "castSpell" as const, objectId: "lb", targets: [{ kind: "object" as const, id: "gb" }] };
  const bf: Obj[] = [{ id: "mt", cardId: "mountain", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }];
  const hand = [{ objectId: "lb", cardId: "lightning_bolt" }];
  it("our upkeep and draw step: held; our main phase: cast; their turn: unchanged", () => {
    expect(a.scorePriorityAction(mkView({ hand, battlefield: bf, step: "UPKEEP" }), cast)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand, battlefield: bf, step: "DRAW" }), cast)).toBe(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand, battlefield: bf, step: "MAIN1" }), cast)).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(mkView({ hand, battlefield: bf, step: "UPKEEP", activePlayer: 1 }), cast)).toBeGreaterThan(-Infinity);
  });
});

describe("book of shame 168 (post-S71a, Intuitive Mastery — a keyword grant with a debuff is priced as its host would stand)", () => {
  // Chris's flash Aura (−1/−1 and double strike). Classed harmful by its −1/−1, it would have gone on the opponent's creatures; the
  // predictor now reads the host as it would stand, and the flash waits for blocks.
  const a = agent("aggro");
  const m = (t: string) => ({ type: "castSpell" as const, objectId: "im", targets: [{ kind: "object" as const, id: t }] });
  const lands = [{ id: "mt", cardId: "mountain", controller: 0 as const }, { id: "pl", cardId: "plains", controller: 0 as const }];
  const hand = [{ objectId: "im", cardId: "intuitive_mastery" }];
  const pass = { type: "pass" as const };
  it("our Goblin Piker blocked by their Raging Goblin: not on the Piker (1/0, it dies) — on their Goblin (it dies, ours lives)", () => {
    const v = mkView({ hand, step: "DECLARE_BLOCKERS", combat: { attackers: ["pk"], blocks: [{ blocker: "rg", attacker: "pk" }] }, battlefield: [...lands, { id: "pk", cardId: "goblin_piker", controller: 0, tapped: true }, { id: "rg", cardId: "raging_goblin", controller: 1 }] });
    expect(a.scorePriorityAction(v, m("pk"))).toBeLessThan(a.scorePriorityAction(v, pass));
    expect(a.scorePriorityAction(v, m("rg"))).toBeGreaterThan(a.scorePriorityAction(v, pass));
  });
  it("our unblocked Serra Angel after blocks: worth it (3 twice); in our first main phase, with the Angel able to attack, held", () => {
    const v = mkView({ hand, step: "DECLARE_BLOCKERS", combat: { attackers: ["sa"], blocks: [] }, battlefield: [...lands, { id: "sa", cardId: "serra_angel", controller: 0, tapped: true }] });
    expect(a.scorePriorityAction(v, m("sa"))).toBeGreaterThan(a.scorePriorityAction(v, pass));
    const main = mkView({ hand, battlefield: [...lands, { id: "sa", cardId: "serra_angel", controller: 0 }] });
    expect(a.scorePriorityAction(main, m("sa"))).toBe(-Infinity);
  });
  it("never on their healthy creature (double strike is a gift there)", () => {
    const v = mkView({ hand, battlefield: [...lands, { id: "ta", cardId: "serra_angel", controller: 1 }] });
    expect(a.scorePriorityAction(v, m("ta"))).toBeLessThan(a.scorePriorityAction(v, pass));
  });
});

describe("book of shame 169 (post-S71a, Glory Hound — a team grant with a pump is spent where it changes a combat)", () => {
  // "{B/G}{B/G}, Discard a card: Creatures you control get +1/+1 and gain menace until end of turn." No tap: the predictor priced it a
  // hair above passing everywhere, so it would have discarded the hand in a main phase. Menace before blocks; the pump after.
  const a = agent("aggro");
  const act = { type: "activateAbility" as const, objectId: "gh", abilityIndex: 0, targets: [] };
  const pass = { type: "pass" as const };
  const ours = (tapped: boolean): Obj[] => [{ id: "f1", cardId: "forest", controller: 0 }, { id: "f2", cardId: "swamp", controller: 0 }, { id: "gh", cardId: "glory_hound", controller: 0, tapped }, { id: "gb", cardId: "grizzly_bears", controller: 0, tapped }];
  const two: Obj[] = [{ id: "b1", cardId: "grizzly_bears", controller: 1 }, { id: "b2", cardId: "grizzly_bears", controller: 1 }];
  const hand = [{ objectId: "c1", cardId: "forest" }];
  it("in our first main phase: held (a card for nothing)", () => {
    expect(a.scorePriorityAction(mkView({ hand, battlefield: [...ours(false), ...two] }), act)).toBe(-Infinity);
  });
  it("two attackers into two untapped Bears: menace lets one through (3 more) — spent; into no blockers, the +1s alone (2) — held", () => {
    const into = mkView({ hand, step: "DECLARE_ATTACKERS", combat: { attackers: ["gh", "gb"], blocks: [] }, battlefield: [...ours(true), ...two] });
    expect(a.scorePriorityAction(into, act)).toBeGreaterThan(a.scorePriorityAction(into, pass));
    const open = mkView({ hand, step: "DECLARE_ATTACKERS", combat: { attackers: ["gh", "gb"], blocks: [] }, battlefield: ours(true) });
    expect(a.scorePriorityAction(open, act)).toBe(-Infinity);
  });
  it("after blocks: our 2/2 blocked by a 2/2 — the +1/+1 wins the fight — spent; unblocked and short of lethal — held", () => {
    const fight = mkView({ hand, step: "DECLARE_BLOCKERS", combat: { attackers: ["gh"], blocks: [{ blocker: "b1", attacker: "gh" }] }, battlefield: [...ours(true), ...two] });
    expect(a.scorePriorityAction(fight, act)).toBeGreaterThan(a.scorePriorityAction(fight, pass));
    const clear = mkView({ hand, step: "DECLARE_BLOCKERS", combat: { attackers: ["gh"], blocks: [] }, battlefield: [...ours(true), ...two] });
    expect(a.scorePriorityAction(clear, act)).toBe(-Infinity);
  });
  it("concern 45 — the grant in the attack plan: Hound and Bears into their Hill Giant and Bears attack (the pair at +1/+1 with menace), where the plan without it holds back; and the grant is then spent before blocks", async () => {
    const bf: Obj[] = [{ id: "f1", cardId: "forest", controller: 0 }, { id: "f2", cardId: "swamp", controller: 0 }, { id: "gh", cardId: "glory_hound", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 0 }, { id: "hg", cardId: "hill_giant", controller: 1 }, { id: "tb", cardId: "grizzly_bears", controller: 1 }];
    const req = { player: 0 as const, purpose: "declareAttacker" as const, actions: [{ type: "doneDeclaringAttackers" as const }, { type: "declareAttacker" as const, objectId: "gh" }, { type: "declareAttacker" as const, objectId: "gb" }] };
    const off = new HeuristicAgent(1, pool, { archetype: "aggro", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["teamgrant"] });
    expect((await off.attackChoice(mkView({ hand, step: "DECLARE_ATTACKERS", battlefield: bf }), req as never)).type).toBe("doneDeclaringAttackers");
    const on = agent("aggro");
    const staged: string[] = [];
    for (let i = 0; i < 3; i++) {
      const x = await on.attackChoice(mkView({ hand, step: "DECLARE_ATTACKERS", battlefield: bf, combat: { attackers: [...staged], blocks: [] } }), { ...req, actions: req.actions.filter((y) => y.type === "doneDeclaringAttackers" || !staged.includes(y.objectId)) } as never);
      if (x.type !== "declareAttacker") break;
      staged.push(x.objectId);
    }
    expect(staged.sort()).toEqual(["gb", "gh"]);
    const declared = mkView({ hand, step: "DECLARE_ATTACKERS", combat: { attackers: staged, blocks: [] }, battlefield: bf.map((o) => (staged.includes(o.id) ? { ...o, tapped: true } : o)) });
    expect(on.scorePriorityAction(declared, act)).toBeGreaterThan(on.scorePriorityAction(declared, pass));
  });
});

describe("S72 Part 3 (the mulligan read, moxkeep)", () => {
  it("a Mox or the Lotus is a source for the low bound: one land and a Mox keeps at seven and six; no land at all still goes back; the high bound is lands only", async () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["moxkeep"] });
    const req = { player: 0, purpose: "mulligan", actions: [{ type: "keepHand" }, { type: "mulligan" }] } as unknown as ActionRequest;
    const hand = (ids: string[], mulls = 0) => { const v = mkView({ hand: ids.map((cardId, i) => ({ objectId: `h${i}`, cardId })) }); (v as { mulliganCount: number }).mulliganCount = mulls; return v; };
    const spells = ["grizzly_bears", "grizzly_bears", "lightning_bolt", "lightning_bolt", "hill_giant"];
    expect(await a.chooseAction(hand(["mountain", "mox_ruby", ...spells]), req)).toEqual({ type: "keepHand" });
    expect(await old.chooseAction(hand(["mountain", "mox_ruby", ...spells]), req)).toEqual({ type: "mulligan" });
    expect(await a.chooseAction(hand(["mountain", "black_lotus", ...spells.slice(0, 4)], 1), req)).toEqual({ type: "keepHand" }); // six cards
    expect(await a.chooseAction(hand(["mox_ruby", "mox_emerald", ...spells]), req)).toEqual({ type: "mulligan" }); // no land
    expect(await a.chooseAction(hand(["mountain", "lightning_bolt", ...spells]), req)).toEqual({ type: "mulligan" }); // one land alone
    expect(await a.chooseAction(hand(["mountain", "mountain", "mountain", "mountain", "mountain", "mox_ruby", "lightning_bolt"]), req)).toEqual({ type: "keepHand" }); // five lands and a Mox: the high bound is lands
    expect(await a.chooseAction(hand(["mountain", "mountain", "mountain", "mountain", "mountain", "mountain", "mox_ruby"]), req)).toEqual({ type: "mulligan" });
  });
});

describe("book of shame 191 (fivesource — Chris's Corona finals, game two: Emerald Snakes kept a five with no land and never played a card)", () => {
  it("book of shame 191: a hand kept only for being five or fewer goes back when it holds no land and no Mox; the Lotus alone is not a lasting source; a land or a Mox keeps", async () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["fivesource"] });
    const req = { player: 0, purpose: "mulligan", actions: [{ type: "keepHand" }, { type: "mulligan" }] } as unknown as ActionRequest;
    const hand = (ids: string[], mulls: number) => { const v = mkView({ hand: ids.map((cardId, i) => ({ objectId: `h${i}`, cardId })) }); (v as { mulliganCount: number }).mulliganCount = mulls; return v; };
    const his = ["rage_cobra", "birds_of_paradise", "flametongue_kavu", "birds_of_paradise", "gaean_wurm", "reapers_forerunner", "artisan_of_kozilek"]; // the seven it kept as five
    expect(await a.chooseAction(hand(his, 2), req)).toEqual({ type: "mulligan" });
    expect(await old.chooseAction(hand(his, 2), req)).toEqual({ type: "keepHand" });
    expect(await a.chooseAction(hand(his, 3), req)).toEqual({ type: "mulligan" }); // and again at four
    expect(await a.chooseAction(hand(["black_lotus", ...his.slice(1)], 2), req)).toEqual({ type: "mulligan" }); // the Lotus is spent, not a source
    expect(await a.chooseAction(hand(["taiga", ...his.slice(1)], 2), req)).toEqual({ type: "keepHand" });
    expect(await a.chooseAction(hand(["mox_emerald", ...his.slice(1)], 2), req)).toEqual({ type: "keepHand" });
    expect(await a.chooseAction(hand(["mox_ruby", "mox_emerald", ...his.slice(2)], 0), req)).toEqual({ type: "mulligan" }); // seven and six are read as before
  });
});

describe("book of shame 193 (legendkeep — Chris's Hydro Rock run, round 14 game two: the Reeve list returned a second Hydroilaur each turn and kept the older one, so the fight had no source)", () => {
  it("book of shame 193: under the legend rule the copy that just entered is kept when its enter trigger has it fight; a legend without one keeps the first", () => {
    const a = agent("control"), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "control", []), off: ["legendkeep"] });
    const two = (cardId: string) => ({ v: mkView({ battlefield: [{ id: "o_old", cardId, controller: 0 as const }, { id: "o_new", cardId, controller: 0 as const }, { id: "o1", cardId: "pelakka_wurm", controller: 1 as const }] }), req: { purpose: "legendRule" as const, player: 0 as const, actions: [{ type: "keepLegend" as const, objectId: "o_old" }, { type: "keepLegend" as const, objectId: "o_new" }] } });
    const h = two("hydroilaur");
    expect(a.legendKeepChoice(h.v, h.req as never)).toEqual({ type: "keepLegend", objectId: "o_new" });
    expect(old.legendKeepChoice(h.v, h.req as never)).toEqual({ type: "keepLegend", objectId: "o_old" }); // the old pilot: the newcomer dies with its trigger pending
    const r = two("the_reeve");
    expect(a.legendKeepChoice(r.v, r.req as never)).toEqual({ type: "keepLegend", objectId: "o_old" }); // no enter trigger: as before
  });
});

describe("book of shame 192 (selftap — Chris's Hydro Rock run, round 8: the Reeve list tapped Nightbower for mana toward Nightbower's own ability, four turns running)", () => {
  it("book of shame 192: a hand-paid activation never taps the permanent whose own tap is part of the cost; with too few other sources the engine pays", () => {
    const a = agent("control"), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "control", []), off: ["selftap"] });
    const land = (id: string, cardId: string) => ({ id, cardId, controller: 0 as const });
    const board = (trops: number) => [land("sw", "swamp"), land("by", "bayou"), land("nb", "nightbower"), land("wg", "watery_grave"), ...Array.from({ length: trops }, (_, i) => land(`t${i}`, "tropical_island")), { id: "o1", cardId: "the_meathook_massacre", controller: 1 as const }];
    const act = { type: "activateAbility" as const, objectId: "nb", abilityIndex: 2, targets: [{ kind: "object" as const, id: "o1" }], x: 2 };
    const two = (id: string, x: string, y: string) => [{ type: "tapForMana" as const, objectId: id, color: x }, { type: "tapForMana" as const, objectId: id, color: y }];
    const request = (trops: number) => ({ purpose: "priority" as const, player: 0 as const, actions: [{ type: "pass" as const }, act, { type: "tapForMana" as const, objectId: "sw" }, ...two("by", "B", "G"), ...two("nb", "B", "G"), ...two("wg", "U", "B"), ...Array.from({ length: trops }, (_, i) => two(`t${i}`, "G", "U")).flat()] });
    const paid = (who: HeuristicAgent, trops: number) => {
      const v = mkView({ hand: [{ objectId: "h_c", cardId: "counterspell" }], battlefield: board(trops) });
      const first = who.reservePayment(v, request(trops) as never, act) as { objectId: string } | null;
      const rest = (who as unknown as { pendingPay: { taps: { id: string }[] } | null }).pendingPay?.taps.map((t) => t.id) ?? [];
      (who as unknown as { pendingPay: null }).pendingPay = null;
      return first ? [first.objectId, ...rest] : null;
    };
    const mine = paid(a, 3)!; // his turn 19: seven lands, {2}{B}{G} for the Massacre, {U}{U} held
    expect(mine).toHaveLength(4);
    expect(mine).not.toContain("nb");
    expect(paid(old, 3)).toContain("nb"); // the old pilot: Nightbower pays for Nightbower, and the activation is gone
    expect(paid(a, 2)).toBeNull(); // six lands: nothing keeps the counter, so the engine pays
  });
});

describe("book of shame 170 (post-S72 — Chris's Nothing Dear finals: Reaper's Forerunner flashed in with his Clio on the stack, so two tokens)", () => {
  it("a flash fighter waits for the creature spell it would kill to land; it answers anything else as before; under Clio's counters a deathtouch 1/1 has no power to fight with", () => {
    const fair = agent("midrange"), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["fightwait"] });
    const F = Array.from({ length: 3 }, (_, i) => ({ id: `l${i}`, cardId: "forest", controller: 0 as const })), hand = [{ objectId: "h_f", cardId: "reapers_forerunner" }];
    const castAt = (id: string) => ({ type: "castSpell" as const, objectId: id, targets: [] });
    const spell = (cardId: string) => [{ id: "s1", kind: "spell", cardId, controller: 1 as const, targets: [] }] as never;
    const theirs = (stack: never, extra: { id: string; cardId: string; controller: 0 | 1; counters?: Record<string, number> }[] = []) => mkView({ hand, battlefield: [...F, ...extra], activePlayer: 1, step: "MAIN1", stack });
    expect(fair.flashTimingGated(theirs(spell("clio_lady_of_the_depths")), castAt("h_f"))).toBe(true); // Clio on the stack: wait
    expect(old.flashTimingGated(theirs(spell("clio_lady_of_the_depths")), castAt("h_f"))).toBe(false); // the old rule: in response to anything
    expect(fair.flashTimingGated(theirs(spell("llanowar_elves")), castAt("h_f"))).toBe(false); // an Elf is not worth the snake: respond as before
    expect(fair.flashTimingGated(theirs(spell("lightning_bolt")), castAt("h_f"))).toBe(false); // not a creature spell
    expect(fair.flashTimingGated(theirs(spell("clio_lady_of_the_depths"), [{ id: "o0", cardId: "serra_angel", controller: 1 }]), castAt("h_f"))).toBe(false); // a Serra standing is the better fight now
    // Clio resolved, no counter yet: the fight is worth having; one counter on her: the snake has no power
    const clio = (n: number) => { const v = mkView({ hand, battlefield: [...F, { id: "o0", cardId: "clio_lady_of_the_depths", controller: 1 }], activePlayer: 1, step: "END" }); return { ...v, battlefield: v.battlefield.map((o) => (o.id === "o0" ? { ...o, counters: { depth: n } } : o)) } as GameView; };
    expect(fair.entersModesBonus(clio(0), castAt("h_f"))).toBeGreaterThan(fair.entersModesBonus(clio(1), castAt("h_f")));
    expect(fair.entersModesBonus(clio(1), castAt("h_f"))).toBe(old.entersModesBonus(mkView({ hand, battlefield: F, activePlayer: 1, step: "END" }), castAt("h_f"))); // as an empty board: the tokens
  });
});

describe("book of shame 174 (post-S72 — Nyxathid R-131 and the Banishing Cleric R-130 enter the pool)", () => {
  const S = Array.from({ length: 3 }, (_, i) => ({ id: `s${i}`, cardId: "swamp", controller: 0 as const }));
  const castNyx = { type: "castSpell" as const, objectId: "h_n", targets: [] };
  const pass = { type: "pass" as const };
  it("nyxsize: Nyxathid is priced at its size on arrival — into a seven-card hand it is a dead 0/0 and the cast loses to passing; into one card, a 6/6", () => {
    const a = agent("midrange"), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["nyxsize"] });
    const v = (n: number) => mkView({ hand: [{ objectId: "h_n", cardId: "nyxathid" }], battlefield: S, opponentHandCount: n });
    expect(a.scorePriorityAction(v(7), castNyx)).toBeLessThanOrEqual(a.scorePriorityAction(v(7), pass));
    expect(old.scorePriorityAction(v(7), castNyx)).toBeGreaterThan(old.scorePriorityAction(v(7), pass)); // the printed 7/7
    expect(a.scorePriorityAction(v(1), castNyx)).toBeGreaterThan(a.scorePriorityAction(v(1), pass));
    expect(a.scorePriorityAction(v(1), castNyx)).toBeGreaterThan(a.scorePriorityAction(v(5), castNyx));
  });
  it("book of shame 177 (S73a, the repairs to books 174 and 175): Dungrove Elder enters at its count of Forests — with three it is a 3/3 worth casting, not a 0/0 dead on arrival", () => {
    const F = Array.from({ length: 3 }, (_, i) => ({ id: `f${i}`, cardId: "forest", controller: 0 as const }));
    const v = mkView({ hand: [{ objectId: "h_e", cardId: "dungrove_elder" }], battlefield: F });
    const a = agent("midrange"), cast = { type: "castSpell" as const, objectId: "h_e", targets: [] };
    expect(a.scorePriorityAction(v, cast)).toBeGreaterThan(a.scorePriorityAction(v, pass));
    const noForest = mkView({ hand: [{ objectId: "h_e", cardId: "dungrove_elder" }], battlefield: S });
    expect(a.scorePriorityAction(v, cast)).toBeGreaterThan(a.scorePriorityAction(noForest, cast)); // with no Forest it is the 0/0
  });
  it("heldback: a Bolt at the Cleric holding our Serra Angel beats a Bolt at their Grizzly Bears — killing it hands the Angel back", () => {
    const a = agent("midrange"), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["heldback"] });
    const v = mkView({ hand: [{ objectId: "h_b", cardId: "lightning_bolt" }], battlefield: [{ id: "m0", cardId: "mountain", controller: 0 }, { id: "bc", cardId: "banishing_cleric", controller: 1 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }] });
    const held = { ...v, battlefield: v.battlefield.map((o) => (o.id === "bc" ? { ...o, holding: [{ cardId: "serra_angel", owner: 0 as const }] } : o)) } as GameView;
    const bolt = (id: string) => ({ type: "castSpell" as const, objectId: "h_b", targets: [{ kind: "object" as const, id }] });
    const gap = (x: HeuristicAgent) => x.scorePriorityAction(held, bolt("bc")) - x.scorePriorityAction(held, bolt("gb"));
    expect(gap(a)).toBeGreaterThan(1);
    expect(gap(a)).toBeGreaterThan(gap(old) + 1);
  });
});

describe("book of shame 175 (post-S72 — the Order Druid, R-132)", () => {
  const deck = [{ cardId: "forest", count: 20 }, { cardId: "order_druid", count: 4 }, { cardId: "pelakka_wurm", count: 2 }, { cardId: "llanowar_elves", count: 4 }];
  const druid = (off: string[] = []) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, decklist: deck, ...(off.length ? { off } : {}) });
  const bf: Obj[] = [{ id: "f0", cardId: "forest", controller: 0 }, { id: "f1", cardId: "forest", controller: 0 }, { id: "od", cardId: "order_druid", controller: 0 }];
  const act = { type: "activateAbility" as const, objectId: "od", abilityIndex: 0, targets: [] };
  const pass = { type: "pass" as const };
  it("orderfind: the search onto the battlefield takes the best body (Pelakka Wurm), not the cheap castable Elf", () => {
    const req = { player: 0, purpose: "searchLibrary", actions: [{ type: "searchPick", objectId: "l1" }, { type: "searchPick", objectId: "l2" }, { type: "declineSearch" }], revealed: [{ objectId: "l1", cardId: "llanowar_elves" }, { objectId: "l2", cardId: "pelakka_wurm" }], source: { cardId: "order_druid", effects: [{ type: "searchLibrary", predicate: "creatureCard", color: "G", to: "battlefield" }] } } as unknown as ActionRequest;
    expect(druid().searchChoice(mkView({ battlefield: bf }), req)).toEqual({ type: "searchPick", objectId: "l2" });
    expect(druid(["orderfind"]).searchChoice(mkView({ battlefield: bf }), req)).toEqual({ type: "searchPick", objectId: "l1" }); // the old castable-soon pick
  });
  it("fetchland (on trial): Rampaging Baloths over the Wurm while a land waits in hand; the Wurm with none, and by default", () => {
    const req = { player: 0, purpose: "searchLibrary", actions: [{ type: "searchPick", objectId: "l1" }, { type: "searchPick", objectId: "l2" }, { type: "declineSearch" }], revealed: [{ objectId: "l1", cardId: "rampaging_baloths" }, { objectId: "l2", cardId: "pelakka_wurm" }], source: { cardId: "order_druid", effects: [{ type: "searchLibrary", predicate: "creatureCard", color: "G", to: "battlefield" }] } } as unknown as ActionRequest;
    const trial = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, decklist: deck, trial: ["fetchland"] });
    const withLand = mkView({ battlefield: bf, hand: [{ objectId: "h_f", cardId: "forest" }] }), without = mkView({ battlefield: bf, hand: [{ objectId: "h_e", cardId: "llanowar_elves" }] });
    expect(trial.searchChoice(withLand, req)).toEqual({ type: "searchPick", objectId: "l1" });
    expect(trial.searchChoice(without, req)).toEqual({ type: "searchPick", objectId: "l2" });
    expect(druid().searchChoice(withLand, req)).toEqual({ type: "searchPick", objectId: "l2" });
  });
  it("orderfind: the remaining library is the decklist less what we see; the activation is priced at the Wurm it finds", () => {
    const a = druid();
    expect(a.remainingLibrary(mkView({ battlefield: bf }))!.filter((c) => c === "order_druid")).toHaveLength(3);
    const end = mkView({ battlefield: bf, activePlayer: 1, step: "END" });
    expect(a.scorePriorityAction(end, act)).toBeGreaterThan(a.scorePriorityAction(end, pass) + 2);
  });
  it("orderfind: it fetches at the opponent's end step or when the Druid is targeted — not idly in our own main phase", () => {
    const a = druid();
    expect(a.selfSacSearchGated(mkView({ battlefield: bf, step: "MAIN1" }), act)).toBe(true);
    expect(a.selfSacSearchGated(mkView({ battlefield: bf, activePlayer: 1, step: "END" }), act)).toBe(false);
    const aimed = { ...mkView({ battlefield: bf, activePlayer: 1, step: "MAIN1" }), stack: [{ id: "s1", kind: "spell", cardId: "lightning_bolt", controller: 1, targets: [{ kind: "object", id: "od" }] }] } as unknown as GameView;
    expect(a.selfSacSearchGated(aimed, act)).toBe(false);
    const swept = { ...mkView({ battlefield: bf, activePlayer: 1, step: "MAIN1" }), stack: [{ id: "s1", kind: "spell", cardId: "pyroclasm", controller: 1, targets: [] }] } as unknown as GameView;
    expect(a.selfSacSearchGated(swept, act)).toBe(false); // a sweeper on the stack: fetch in answer
    const drawn = { ...mkView({ battlefield: bf, activePlayer: 1, step: "MAIN1" }), stack: [{ id: "s1", kind: "spell", cardId: "divination", controller: 1, targets: [] }] } as unknown as GameView;
    expect(a.selfSacSearchGated(drawn, act)).toBe(true); // a draw spell is no threat: wait for the end step
    expect(druid(["orderfind"]).selfSacSearchGated(mkView({ battlefield: bf, step: "MAIN1" }), act)).toBe(false);
  });
  it("book of shame 211 (sacupkeep — Chris's OrderSnakes run): the Druid is cracked in our own upkeep, not held for their end step; our main phase stays shut", () => {
    const upkeep = mkView({ battlefield: bf, step: "UPKEEP" }), theirs = mkView({ battlefield: bf, step: "UPKEEP", activePlayer: 1 }), a = druid();
    expect(a.selfSacSearchGated(upkeep, act)).toBe(false);
    expect(a.scorePriorityAction(upkeep, act)).toBeGreaterThan(a.scorePriorityAction(upkeep, pass));
    expect(druid(["sacupkeep"]).selfSacSearchGated(upkeep, act)).toBe(true);
    expect(a.selfSacSearchGated(theirs, act)).toBe(true);
    expect(a.selfSacSearchGated(mkView({ battlefield: bf, step: "MAIN1" }), act)).toBe(true);
  });
  it("book of shame 177 (S73a): the gate is the creature search's alone — Evolving Wilds is cracked in our own main phase as before", () => {
    const wilds = mkView({ battlefield: [{ id: "ew", cardId: "evolving_wilds", controller: 0 }], step: "MAIN1" });
    expect(druid().selfSacSearchGated(wilds, { type: "activateAbility", objectId: "ew", abilityIndex: 0, targets: [] })).toBe(false);
  });
  it("book of shame 177 (S73a): a land search keeps its flat credit — Rampant Growth is priced the same with the book on or off", () => {
    const v = mkView({ hand: [{ objectId: "h_r", cardId: "rampant_growth" }], battlefield: bf, step: "MAIN1" });
    const cast = { type: "castSpell" as const, objectId: "h_r", targets: [] };
    expect(druid().scorePriorityAction(v, cast)).toBeCloseTo(druid(["orderfind"]).scorePriorityAction(v, cast), 6);
  });
});

describe("book of shame 176 (post-S72 — the Silt Spirit, R-133)", () => {
  const bf: Obj[] = [{ id: "ss", cardId: "silt_spirit", controller: 0 }, { id: "wa", cardId: "wall_of_air", controller: 0 }];
  const mill = (id: string, idx: number) => ({ type: "activateAbility" as const, objectId: id, abilityIndex: idx, targets: [{ kind: "player" as const, player: 1 as const }] });
  const pass = { type: "pass" as const };
  it("tapmill: a creature's {T} mill waits for the opponent's end step — not our main phase — unless it empties them or the creature is under fire", () => {
    const a = agent("control"), old = new HeuristicAgent(1, pool, { archetype: "control", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["tapmill"] });
    expect(a.tapMillTimingGated(mkView({ battlefield: bf, step: "MAIN1" }), mill("wa", 0))).toBe(true);
    expect(old.tapMillTimingGated(mkView({ battlefield: bf, step: "MAIN1" }), mill("wa", 0))).toBe(false);
    expect(a.tapMillTimingGated(mkView({ battlefield: bf, activePlayer: 1, step: "END" }), mill("wa", 0))).toBe(false);
    expect(a.tapMillTimingGated(mkView({ battlefield: bf, step: "MAIN1", librarySizes: [20, 5] }), mill("wa", 0))).toBe(false); // five toughness, five cards: now
    const aimed = { ...mkView({ battlefield: bf, activePlayer: 1, step: "MAIN1" }), stack: [{ id: "s1", kind: "spell", cardId: "lightning_bolt", controller: 1, targets: [{ kind: "object", id: "ss" }] }] } as unknown as GameView;
    expect(a.tapMillTimingGated(aimed, mill("ss", 1))).toBe(false);
  });
  it("tapmill: at their end step the mills beat passing, and the Wall of Air's five beats the Spirit's three (the predictor reads the toughness)", () => {
    const a = agent("control"), end = mkView({ battlefield: bf, activePlayer: 1, step: "END" });
    expect(a.scorePriorityAction(end, mill("wa", 0))).toBeGreaterThan(a.scorePriorityAction(end, pass));
    expect(a.scorePriorityAction(end, mill("wa", 0))).toBeGreaterThan(a.scorePriorityAction(end, mill("ss", 1)));
  });
});

/**
 * Books 178–182 (post-S73a — Chris's five High Ground legends: "When this creature enters or attacks, choose one —").
 * The pilot had no book for any of them: it read Hydroilaur's graveyard return as a bounce (the label holds "return"),
 * took Drakonyx's land every time, never took Whelkin's untap or Corontzasol's damage. Each pair of modes is now read
 * by its shape (`pairedModeChoice`). Studies: analysis/s73/legends.
 */
describe("books of shame 178–182 (post-S73a — the five High Ground legends' modes)", () => {
  const modesOf = (cardId: string) => { const ab = pool.get(cardId)!.abilities!.find((a) => a.kind === "triggered" && a.modes)!; return (ab as { modes: { label: string; effects: unknown[] }[] }).modes; };
  const req = (cardId: string, offered: number[] = [0, 1]) => ({ player: 0 as const, purpose: "chooseMode" as const, source: { cardId, effects: offered.flatMap((m) => modesOf(cardId)[m]!.effects) }, actions: offered.map((m) => ({ type: "chooseMode" as const, mode: m, label: modesOf(cardId)[m]!.label })) }) as never;
  const mode = (a: HeuristicAgent, v: GameView, cardId: string) => (a.modeChoice(v, req(cardId)) as { mode: number }).mode;
  const offAgent = (off: string) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: [off] });
  const yard = (v: GameView, cards: string[]): GameView => ({ ...v, graveyardObjects: [cards.map((c, i) => ({ objectId: `g${i}`, cardId: c })), []], graveyards: [cards, []] });

  it("book of shame 178 (yardmode, Hydroilaur): it fights a creature worth killing; with Time Walk in the graveyard it returns it — and aims the return at Time Walk", () => {
    const a = agent(), hy: Obj = { id: "hy", cardId: "hydroilaur", controller: 0 };
    const angel = mkView({ battlefield: [hy, { id: "sa", cardId: "serra_angel", controller: 1 }] });
    expect(mode(a, yard(angel, ["llanowar_elves"]), "hydroilaur")).toBe(0); // the fight: the label rule took the "return" here
    expect(mode(offAgent("yardmode"), yard(angel, ["llanowar_elves"]), "hydroilaur")).toBe(1); // the old pilot: a bounce that is not one
    expect(mode(a, yard(angel, ["llanowar_elves", "time_walk"]), "hydroilaur")).toBe(1); // the loop before the kill
    expect(mode(a, yard(mkView({ battlefield: [hy] }), ["llanowar_elves"]), "hydroilaur")).toBe(1); // nothing to fight
    const v = yard(angel, ["rampaging_baloths", "time_walk", "demonic_tutor"]);
    const pick = a.chooseAction(v, { player: 0, purpose: "chooseTarget", source: { cardId: "hydroilaur", effects: modesOf("hydroilaur")[1]!.effects }, actions: [0, 1, 2].map((i) => ({ type: "chooseTriggerTargets", targets: [{ kind: "object", id: `g${i}` }] })) } as never);
    return expect(pick).resolves.toEqual({ type: "chooseTriggerTargets", targets: [{ kind: "object", id: "g1" }] });
  });

  it("book of shame 179 (landmode, Drakonyx): the land, unless the attackers already declared are lethal a point larger — then the pump", () => {
    const a = agent(), dk: Obj = { id: "dk", cardId: "drakonyx", controller: 0 }, gb: Obj = { id: "gb", cardId: "grizzly_bears", controller: 0 };
    expect(mode(a, mkView({ battlefield: [dk] }), "drakonyx")).toBe(0); // entering: no attackers
    const swing = (life: number) => mkView({ battlefield: [dk, gb], life: [20, life], step: "DECLARE_ATTACKERS", combat: { attackers: ["dk", "gb"], blocks: [] } });
    expect(mode(a, swing(9), "drakonyx")).toBe(1); // five and two, each a point larger: nine
    expect(mode(a, swing(10), "drakonyx")).toBe(0);
    expect(mode(offAgent("landmode"), swing(9), "drakonyx")).toBe(0); // the old pilot: the land every time
  });

  it("book of shame 179 (landmode): a search for any land takes a Valakut while it holds fewer than two and the list feeds it, then a basic Mountain", () => {
    const a = agent(), search = (bf: Obj[], lib: string[]) => {
      const v = { ...mkView({ battlefield: [{ id: "dk", cardId: "drakonyx", controller: 0 }, ...bf] }), librarySizes: [lib.length, 20] } as GameView;
      const cardsHere = ["valakut_the_molten_pinnacle", "mountain", "taiga", "forest"];
      const r = { player: 0, purpose: "searchLibrary", source: { cardId: "drakonyx", effects: modesOf("drakonyx")[0]!.effects }, revealed: cardsHere.map((c, i) => ({ objectId: `l${i}`, cardId: c })), actions: [{ type: "declineSearch" }, ...cardsHere.map((_, i) => ({ type: "searchPick", objectId: `l${i}` }))] } as never;
      const ag = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, decklist: [{ cardId: "mountain", count: 6 }, { cardId: "valakut_the_molten_pinnacle", count: 4 }, { cardId: "taiga", count: 4 }, { cardId: "forest", count: 2 }, ...bf.map((o) => ({ cardId: o.cardId, count: 1 }))] } as never);
      void lib; void a;
      return (ag.searchChoice(v, r) as { objectId?: string }).objectId;
    };
    expect(search([], [])).toBe("l0"); // a Valakut first
    expect(search([{ id: "v1", cardId: "valakut_the_molten_pinnacle", controller: 0 }, { id: "v2", cardId: "valakut_the_molten_pinnacle", controller: 0 }], [])).toBe("l1"); // two held: a basic Mountain
  });

  it("book of shame 180 (untapmode, Whelkin): the tokens, unless two or more of our other creatures are tapped — then the untap; and a mill is not held for the end step when Whelkin can attack and untap it", () => {
    const a = agent(), wk: Obj = { id: "wk", cardId: "whelkin", controller: 0 };
    const walls = (tapped: boolean): Obj[] => [{ id: "ss", cardId: "silt_spirit", controller: 0, tapped }, { id: "wa", cardId: "wall_of_air", controller: 0, tapped }];
    expect(mode(a, mkView({ battlefield: [wk, ...walls(false)] }), "whelkin")).toBe(0);
    expect(mode(a, mkView({ battlefield: [wk, ...walls(true)] }), "whelkin")).toBe(1);
    expect(mode(offAgent("untapmode"), mkView({ battlefield: [wk, ...walls(true)] }), "whelkin")).toBe(0);
    const mill = (id: string, idx: number) => ({ type: "activateAbility" as const, objectId: id, abilityIndex: idx, targets: [{ kind: "player" as const, player: 1 as const }] });
    const main = mkView({ battlefield: [wk, ...walls(false)], step: "MAIN1" });
    expect(a.tapMillTimingGated(main, mill("wa", 0))).toBe(false); // mill now: Whelkin attacks, untaps, and the Wall mills again
    expect(a.tapMillTimingGated(main, mill("wk", 2))).toBe(true); // Whelkin itself keeps its attack (its granted mill sits after its two triggers)
    expect(offAgent("untapmode").tapMillTimingGated(main, mill("wa", 0))).toBe(true);
    expect(a.tapMillTimingGated(mkView({ battlefield: [{ ...wk, summoningSick: true }, ...walls(false)], step: "MAIN1" }), mill("wa", 0))).toBe(true); // it cannot attack yet
    expect(a.tapMillTimingGated(mkView({ battlefield: [wk, ...walls(false), { id: "bw", cardId: "rampaging_baloths", controller: 1 }], step: "MAIN1" }), mill("wa", 0))).toBe(true); // a 6/6 would eat it: no attack to count on
  });

  it("book of shame 183 (rebuy, Whelkin — Chris's Bant Silt run): the untap is bought only by tapped creatures with a tap ability worth using again; and a second Whelkin is cast as the untap once they have used it", () => {
    const a = agent(), wk: Obj = { id: "wk", cardId: "whelkin", controller: 0 };
    const mana = (tapped: boolean): Obj[] => [{ id: "bp", cardId: "birds_of_paradise", controller: 0, tapped }, { id: "le", cardId: "llanowar_elves", controller: 0, tapped }];
    const ss = (tapped: boolean): Obj => ({ id: "ss", cardId: "silt_spirit", controller: 0, tapped });
    // round four, game two, turn six: Manaba and Birds tapped for Whelkin, no Spirit of ours — the Snails
    expect(mode(a, mkView({ battlefield: [wk, ...mana(true)] }), "whelkin")).toBe(0);
    expect(mode(offAgent("rebuy"), mkView({ battlefield: [wk, ...mana(true)] }), "whelkin")).toBe(1); // book 180 as it was
    // beside the Spirit the same two have milled: the untap
    expect(mode(a, mkView({ battlefield: [wk, ss(false), ...mana(true)] }), "whelkin")).toBe(1);
    // the second copy: six untapped lands, Whelkin out, the team tapped from milling
    const lands: Obj[] = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, cardId: "tundra", controller: 0 }));
    const hand = [{ objectId: "h_w", cardId: "whelkin" }], cast = { type: "castSpell" as const, objectId: "h_w", targets: [] };
    const milled = mkView({ hand, battlefield: [...lands, wk, ss(true), ...mana(true)], step: "MAIN1" });
    expect(a.untapSpellInHand(milled)).toBe("h_w");
    expect(a.legendDuplicateGated(milled, cast)).toBe(false);
    expect(a.untapSpellBonus(milled, cast)).toBeGreaterThan(0);
    expect(offAgent("rebuy").legendDuplicateGated(milled, cast)).toBe(true);
    // before they have milled: the copy waits, and the mills are not held for the end step
    const fresh = mkView({ hand, battlefield: [...lands, { ...wk, summoningSick: true }, ss(false), ...mana(false)], step: "MAIN1" });
    expect(a.legendDuplicateGated(fresh, cast)).toBe(true);
    const mill = { type: "activateAbility" as const, objectId: "le", abilityIndex: 1, targets: [{ kind: "player" as const, player: 1 as const }] };
    expect(a.tapMillTimingGated(fresh, mill)).toBe(false);
    expect(offAgent("rebuy").tapMillTimingGated(fresh, mill)).toBe(true);
    // five lands: the copy cannot be paid for, so nothing changes
    expect(a.untapSpellInHand(mkView({ hand, battlefield: [...lands.slice(1), wk, ss(true), ...mana(true)], step: "MAIN1" }))).toBeNull();
    // no Whelkin of ours out: the first copy is an ordinary cast
    expect(a.untapSpellInHand(mkView({ hand, battlefield: [...lands, ss(true), ...mana(true)], step: "MAIN1" }))).toBeNull();
  });

  it("book of shame 184 (endtap — Chris: an end-step tap that spends no card and no permanent is rarely wrong): at the opponent's end step a {T}-and-mana ability of ours is not charged for its tap, and one that beats passing is sure; a mana ability is not", () => {
    const a = agent(), off = offAgent("endtap");
    const bf: Obj[] = [{ id: "ss", cardId: "silt_spirit", controller: 0 }, { id: "tw", cardId: "tidewall", controller: 0 }, { id: "bp", cardId: "birds_of_paradise", controller: 0 }, { id: "ga", cardId: "grizzly_bears", controller: 1 }];
    const end = mkView({ battlefield: bf, step: "END", activePlayer: 1, librarySizes: [40, 30] });
    const mill = (id: string, idx: number) => ({ type: "activateAbility" as const, objectId: id, abilityIndex: idx, targets: [{ kind: "player" as const, player: 1 as const }] });
    const pass = { type: "pass" as const };
    // the Tidewall's granted mill (index 1, after its printed trigger): two points and more clear of a pass; before the book, a fraction
    expect(a.scorePriorityAction(end, mill("tw", 1)) - a.scorePriorityAction(end, pass)).toBeGreaterThan(2);
    expect(off.scorePriorityAction(end, mill("tw", 1)) - off.scorePriorityAction(end, pass)).toBeLessThan(2);
    // the smallest mill too: the Birds' one card (index 5, after its five colours)
    expect(a.scorePriorityAction(end, mill("bp", 5)) - a.scorePriorityAction(end, pass)).toBeGreaterThan(2);
    // a mill at ourselves is still never the play
    expect(a.scorePriorityAction(end, { ...mill("tw", 1), targets: [{ kind: "player", player: 0 }] })).toBeLessThan(a.scorePriorityAction(end, pass));
    // not on our own turn, not a mana ability
    const own = mkView({ battlefield: bf, step: "MAIN1", activePlayer: 0, librarySizes: [40, 30] });
    expect(a.endStepTapBonus(own, mill("tw", 1), own, 0)).toBe(0);
    expect(a.endStepTapBonus(end, { type: "activateAbility", objectId: "bp", abilityIndex: 0 } as never, end, 0)).toBe(0);
  });

  it("book of shame 185 (burstcast — Chris's Mono-Black Midrange semifinal: six Manaba taps with nothing cast): a creature is tapped for mana only toward a cost the taps can pay in its colours, and in a colour that cost still needs", () => {
    const a = agent(), off = offAgent("burstcast");
    const lands: Obj[] = [{ id: "vi", cardId: "volcanic_island", controller: 0 }, { id: "tc", cardId: "tallyflame_court", controller: 0 }];
    const v = mkView({ battlefield: lands });
    // a Reaper's Forerunner, {1}{G}{G}, beside two blue-red lands: one tap cannot make the second green; two can — in green
    expect(a.tapBurstPays(v, "{1}{G}{G}", 1)).toBe(false);
    expect(a.tapBurstPays(v, "{1}{G}{G}", 2)).toBe(true);
    expect(a.tapBurstPays(v, "{1}{G}{G}", 1, undefined, "G")).toBe(true);
    expect(a.tapBurstPays(v, "{1}{G}{G}", 1, undefined, "B")).toBe(false);
    // the Court's own {2}{U}{R}, {T}: the Court pays none of it; a hybrid pip takes either half
    expect(a.tapBurstPays(v, "{2}{U}{R}", 2, "tc")).toBe(false);
    expect(a.tapBurstPays(v, "{2}{U}{R}", 3, "tc")).toBe(true);
    expect(a.tapBurstPays(v, "{B/G}{B/G}", 1, undefined, "B")).toBe(true);
    expect(a.tapBurstPays(v, "{B/G}{B/G}", 0, undefined, "B")).toBe(false);
    // the semifinal's end step: one Manaba, the Forerunner in hand — the old count read three mana and tapped; now refused
    const end = mkView({ hand: [{ objectId: "h_f", cardId: "reapers_forerunner" }], battlefield: [...lands, { id: "mb", cardId: "manaba", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }], step: "END", activePlayer: 1 });
    const tap = (color: string) => ({ type: "activateAbility" as const, objectId: "mb", abilityIndex: 0, targets: [], color }) as never;
    expect(a.manaBurst(end, tap("G"))?.enables).toBe(false);
    expect(off.manaBurst(end, tap("G"))?.enables).toBe(true);
  });

  it("book of shame 196 (xsink — Chris's Bant Flash Snakes run, rounds 6 and 8: Manaba tapped toward an Emerald Keeper and a Savage Twister, nothing cast): an {X}{X} cost takes two mana an X, and the X the taps reach is paid in its colours", () => {
    const a = agent(), off = offAgent("xsink");
    const tap = (color: string) => ({ type: "activateAbility" as const, objectId: "mb", abilityIndex: 0, targets: [], color }) as never;
    // round 6 game one, his turn 3: Bayou, Tropical Island, one Manaba, the Keeper in hand — three mana is X = 0 still
    const keeper = (snakes: Obj[]) => mkView({ hand: [{ objectId: "h_k", cardId: "the_emerald_keeper" }], battlefield: [{ id: "by", cardId: "bayou", controller: 0 }, { id: "ti", cardId: "tropical_island", controller: 0 }, { id: "mb", cardId: "manaba", controller: 0 }, ...snakes] });
    expect(a.manaBurst(keeper([]), tap("G"))?.enables).toBe(false);
    expect(off.manaBurst(keeper([]), tap("G"))?.enables).toBe(true); // the old count: one tap, one X
    // a second Snake: four mana, X = 1 in reach — the taps are taken
    expect(a.manaBurst(keeper([{ id: "cg", cardId: "clutch_guard", controller: 0 }]), tap("G"))?.enables).toBe(true);
    // round 8 game two, turn 5: Shevelport ({W} or {G}) and two Snakes, a Twister in hand, {X}{R}{G} — red must come from a tap
    const twister = mkView({ hand: [{ objectId: "h_t", cardId: "savage_twister" }], battlefield: [{ id: "sp", cardId: "shevelport", controller: 0 }, { id: "mb", cardId: "manaba", controller: 0 }, { id: "m2", cardId: "manaba", controller: 0 }, ...Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, cardId: "llanowar_elves", controller: 1 as const }))] });
    if (off.manaBurst(twister, tap("U"))?.enables) { // (the Twister at X = 1 is wanted on this board)
      expect(a.manaBurst(twister, tap("R"))?.enables).toBe(true);
      // the first tap went to blue (the generic); the last Snake must then make the red — white, as he saw, pays nothing
      const second = (): GameView => ({ ...twister, manaPool: { ...twister.manaPool, U: 1 }, battlefield: twister.battlefield.map((o) => (o.id === "m2" ? { ...o, tapped: true } : o)) });
      expect(a.manaBurst(second(), tap("R"))?.enables).toBe(true);
      expect(a.manaBurst(second(), tap("W"))?.enables).toBe(false);
      expect(off.manaBurst(second(), tap("W"))?.enables).toBe(true);
    } else throw new Error("the Twister board no longer wants the cast — rebuild the fixture");
    // the sanity run before the Nothing Sudden table: Clutch Guards on the battlefield, lands in hand, the opponent's end
    // step — the Guard's graveyard ability is not a sink while the Guard stands
    const guards = mkView({ hand: [{ objectId: "h_l", cardId: "bayou" }], battlefield: [{ id: "ta", cardId: "taiga", controller: 0 }, { id: "mb", cardId: "manaba", controller: 0 }, { id: "c1", cardId: "clutch_guard", controller: 0 }, { id: "c2", cardId: "clutch_guard", controller: 0 }, { id: "ms", cardId: "mystic_snake", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }], step: "END", activePlayer: 1 });
    expect(a.manaBurst(guards, tap("G"))?.enables).toBe(false);
    expect(off.manaBurst(guards, tap("G"))?.enables).toBe(true);
    // the Reeve, {1}{B}{B}{U}{G}, one black short of five lands: the one tap it needs is the black one
    const reeve = mkView({ hand: [{ objectId: "h_r", cardId: "the_reeve" }], battlefield: [{ id: "b1", cardId: "breeding_pool", controller: 0 }, { id: "b2", cardId: "breeding_pool", controller: 0 }, { id: "wr", cardId: "wrackroot", controller: 0 }, { id: "nb", cardId: "nightbower", controller: 0 }, { id: "ti", cardId: "tropical_island", controller: 0 }, { id: "mb", cardId: "manaba", controller: 0 }, { id: "m2", cardId: "manaba", controller: 0 }, { id: "m3", cardId: "manaba", controller: 0 }] });
    expect(a.fewestTaps(reeve, "{1}{B}{B}{U}{G}", 3)).toBe(1);
    expect(a.manaBurst(reeve, tap("B"))?.enables).toBe(true);
    expect(a.manaBurst(reeve, tap("G"))?.enables).toBe(false);
    expect(off.manaBurst(reeve, tap("G"))?.enables).toBe(true);
  });

  it("book of shame 198 (secondmain — Chris: 246 of the pilot's 250 own-turn casts were made before combat): with an attacker ready, a body that changes nothing about this combat waits for the second main phase, and the attack is read with it standing", () => {
    const a = agent(), off = offAgent("secondmain");
    const F: Obj[] = Array.from({ length: 4 }, (_, i) => ({ id: `f${i}`, cardId: "forest", controller: 0 as const }));
    const bears: Obj = { id: "gb", cardId: "grizzly_bears", controller: 0 };
    const cast = (id: string) => ({ type: "castSpell" as const, objectId: id, targets: [] }) as never;
    const v = (cardId: string, bf: Obj[], step = "MAIN1") => mkView({ hand: [{ objectId: "h", cardId }], battlefield: [...F, ...bf], step });
    expect(a.secondMainHeld(v("order_druid", [bears]), cast("h"))).toBe(true); // a {T} ability it cannot use yet
    expect(a.scorePriorityAction(v("order_druid", [bears]), cast("h"))).toBe(-Infinity);
    expect(off.scorePriorityAction(v("order_druid", [bears]), cast("h"))).toBeGreaterThan(-Infinity);
    expect(a.scorePriorityAction(v("order_druid", [bears], "MAIN2"), cast("h"))).toBeGreaterThan(a.scorePriorityAction(v("order_druid", [bears], "MAIN2"), { type: "pass" })); // and cast after combat
    expect(a.secondMainHeld(v("gaean_wurm", [bears]), cast("h"))).toBe(true); // a static that reads only itself
    expect(a.secondMainHeld(v("order_druid", []), cast("h"))).toBe(false); // no attacker: nothing to hide it from
    expect(a.secondMainHeld(v("order_druid", [{ ...bears, summoningSick: true }]), cast("h"))).toBe(false);
    expect(a.secondMainHeld(v("flametongue_kavu", [bears]), cast("h"))).toBe(false); // an enters trigger clears the way
    expect(a.secondMainHeld(v("blood_artist", [bears]), cast("h"))).toBe(false); // a trigger combat can set off
    expect(a.secondMainHeld(v("goblin_chieftain", [bears]), cast("h"))).toBe(false); // haste, and a static past itself
    expect(a.secondMainHeld(v("manaba", [bears]), cast("h"))).toBe(false); // an ability with no {T}: mana now
    expect(a.secondMainHeld(v("clutch_guard", [bears, { id: "mb", cardId: "manaba", controller: 0 }]), cast("h"))).toBe(false); // enters trigger — and a Snake beside the Manaba
    // the attack's board: the held Druid stands on it (sick), as far as the mana reaches
    const held = v("order_druid", [bears]);
    a.secondMainHeld(held, cast("h"));
    const read = a.withHeldBodies({ ...held, step: "DECLARE_ATTACKERS" });
    expect(read.battlefield.filter((o) => o.cardId === "order_druid").map((o) => [o.summoningSick, o.power])).toEqual([[true, 2]]);
    expect(a.withHeldBodies({ ...held, step: "DECLARE_ATTACKERS", battlefield: held.battlefield.map((o) => (o.cardId === "forest" ? { ...o, tapped: true } : o)) }).battlefield.some((o) => o.cardId === "order_druid")).toBe(false);
  });

  it("book of shame 199 (discardworth — concerns 107 and 110: the Reeve list threw away the Reeve 35 times, Seasoned Pyromancer discarded Char 64 times, 47 with a land in hand): a land the hand does not need, then a spare legend, then the card worth least in the matchup — never by cost alone", () => {
    const a = agent(), off = offAgent("discardworth");
    const hand = (cards: string[]) => cards.map((cardId, i) => ({ objectId: `h${i}`, cardId }));
    const lands = (n: number): Obj[] => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, cardId: "mountain", controller: 0 as const }));
    const pick = (who: HeuristicAgent, v: GameView) => { const c = v.hand.map((h) => ({ type: "discard", objectId: h.objectId })); const x = (who as unknown as { lowestValueCard(v: GameView, r: unknown, t: string): { objectId: string } }).lowestValueCard(v, { purpose: "discard", player: 0, actions: c }, "discard"); return v.hand.find((h) => h.objectId === x.objectId)!.cardId; };
    // the Pyromancer's discard, four Mountains out and Char (four mana) held: the land is not needed — it goes, not the Char
    const pyro = mkView({ hand: hand(["char", "lightning_bolt", "mountain"]), battlefield: lands(4) });
    expect(pick(a, pyro)).toBe("mountain");
    // three out, nothing held dearer than two: the same — where the old rule kept the land and threw the dearer spell
    const three = mkView({ hand: hand(["doom_blade", "lightning_bolt", "mountain"]), battlefield: lands(3) });
    expect(pick(a, three)).toBe("mountain");
    expect(pick(off, three)).toBe("doom_blade");
    // two lands out, one in hand, a four-drop held: the land is needed — the card worth least goes (the Bolt is tier 1, Char above it)
    const short = mkView({ hand: hand(["char", "lightning_bolt", "mountain"]), battlefield: lands(2) });
    expect(pick(a, short)).not.toBe("mountain");
    // two more lands held: one of the three goes whatever is in play
    expect(pick(a, mkView({ hand: hand(["char", "mountain", "mountain", "mountain"]), battlefield: lands(1) }))).toBe("mountain");
    // the Reeve's own list at cleanup: the legend is not the first card out for costing five — a second copy is
    const reeve = mkView({ hand: hand(["the_reeve", "grizzly_bears", "llanowar_elves"]), battlefield: lands(2) });
    expect(pick(off, reeve)).toBe("the_reeve");
    expect(pick(a, reeve)).not.toBe("the_reeve");
    expect(pick(a, mkView({ hand: hand(["the_reeve", "the_reeve", "llanowar_elves"]), battlefield: lands(2) }))).toBe("the_reeve");
    expect(pick(a, mkView({ hand: hand(["the_reeve", "llanowar_elves"]), battlefield: [...lands(2), { id: "rv", cardId: "the_reeve", controller: 0 }] }))).toBe("the_reeve");
    // the matchup speaks: a card the guide takes out against this opponent goes before a card the tiers rank below it
    const told = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), cardWorth: { the_reeve: 3, grizzly_bears: 2, llanowar_elves: 2.2, doom_blade: 1.4 } });
    expect(pick(told, mkView({ hand: hand(["grizzly_bears", "llanowar_elves", "doom_blade"]), battlefield: lands(2) }))).toBe("doom_blade");
  });

  it("book of shame 186 (fightaim — the Forerunner's fight at a Nighthawk, then Putrefy at the same Nighthawk): our own fight trigger on the stack answers its target", () => {
    const a = agent();
    const bf: Obj[] = [{ id: "rf", cardId: "reapers_forerunner", controller: 0 }, { id: "vn", cardId: "vampire_nighthawk", controller: 1 }, { id: "sa", cardId: "serra_angel", controller: 1 }];
    const stack = [{ id: "s1", kind: "trigger", cardId: "reapers_forerunner", controller: 0 as const, sourceId: "rf", targets: [{ kind: "object" as const, id: "vn" }] }];
    const hand = [{ objectId: "h_p", cardId: "putrefy" }];
    const at = (id: string) => ({ type: "castSpell" as const, objectId: "h_p", targets: [{ kind: "object" as const, id }] });
    const v = mkView({ hand, battlefield: bf, stack: stack as never, step: "END", activePlayer: 1 });
    expect(a.alreadyAnsweredGated(v, at("vn"))).toBe(true); // the deathtouch fight already kills it
    expect(a.alreadyAnsweredGated(v, at("sa"))).toBe(false); // another creature is fair game
    expect(offAgent("fightaim").alreadyAnsweredGated(v, at("vn"))).toBe(false);
    expect(a.alreadyAnsweredGated(mkView({ hand, battlefield: bf.slice(1), stack: stack as never, step: "END", activePlayer: 1 }), at("vn"))).toBe(false); // the fighter is gone: the fight does nothing
  });

  it("book of shame 187 (taptrick — a Rage Cobra blocked by a 2/2, a Manaba untapped beside it): after blocks, a tap whose life to the opponent puts the counter that changes who dies", () => {
    const a = agent();
    const fight = (blocker: string, extra: Obj[] = []) => mkView({ battlefield: [{ id: "rc", cardId: "rage_cobra", controller: 0, tapped: true }, { id: "mb", cardId: "manaba", controller: 0 }, { id: "bk", cardId: blocker, controller: 1 }, ...extra], step: "DECLARE_BLOCKERS", activePlayer: 0, combat: { attackers: ["rc"], blocks: [{ blocker: "bk", attacker: "rc" }] } });
    const tap = (color: string) => ({ type: "activateAbility" as const, objectId: "mb", abilityIndex: 0, targets: [], color }) as never;
    expect(a.counterTrickTarget(fight("grizzly_bears"), 1)).toBe("rc"); // 2/2 into 2/2: one counter and the Cobra lives
    expect(a.manaBurst(fight("grizzly_bears"), tap("G"))?.enables).toBe(true);
    expect(a.manaBurst(fight("grizzly_bears"), tap("B"))?.enables).toBe(false); // one colour's action, not five alike
    expect(offAgent("taptrick").manaBurst(fight("grizzly_bears"), tap("G"))?.enables).toBe(false);
    expect(a.counterTrickTarget(fight("wall_of_air"), 1)).toBeNull(); // a 1/5 wall: one counter changes nothing
    expect(a.counterTrickTarget(fight("grizzly_bears"), 0)).toBeNull();
    expect(a.counterTrickTarget(mkView({ battlefield: [{ id: "gb", cardId: "grizzly_bears", controller: 0, tapped: true }, { id: "mb", cardId: "manaba", controller: 0 }, { id: "bk", cardId: "grizzly_bears", controller: 1 }], step: "DECLARE_BLOCKERS", combat: { attackers: ["gb"], blocks: [{ blocker: "bk", attacker: "gb" }] } }), 1)).toBeNull(); // no Cobra: a life for nothing
  });

  it("book of shame 188 (deckclock — Jeskai Sweepers drew the last card of its library with the Tallyflame Court, the opponent at 4 life; the Bant Silt pilot died a turn before the opponent's empty draw): the last ten cards of our library are turns, and one swing from their decking the blocker is the play", () => {
    const a = agent(), off = offAgent("deckclock");
    const court = (lib: number, extra: Obj[] = [], life: [number, number] = [20, 20]) => mkView({ battlefield: [{ id: "tc", cardId: "tallyflame_court", controller: 0 }, ...extra], librarySizes: [lib, 30], life, step: "END", activePlayer: 1 });
    const draw = { type: "activateAbility" as const, objectId: "tc", abilityIndex: 2, targets: [] } as never;
    expect(a.ownDeckGated(court(30), draw)).toBe(false);
    expect(a.ownDeckGated(court(10), draw)).toBe(true); // it would leave nine
    expect(a.ownDeckGated(court(1), draw)).toBe(true);
    expect(off.ownDeckGated(court(1), draw)).toBe(false);
    expect(a.ownDeckGated(court(5, [{ id: "sa", cardId: "serra_angel", controller: 1 }, { id: "sb", cardId: "serra_angel", controller: 1 }], [8, 20]), draw)).toBe(false); // dying on the board: the card may be the answer
    expect(a.ownDeckGated(court(5), { type: "activateAbility", objectId: "tc", abilityIndex: 0, targets: [], color: "U" } as never)).toBe(false); // its mana is no draw
    const div = (lib: number) => mkView({ hand: [{ objectId: "dv", cardId: "divination" }], librarySizes: [lib, 30] });
    expect(a.ownDeckGated(div(11), { type: "castSpell", objectId: "dv", targets: [] } as never)).toBe(true);
    expect(a.ownDeckGated(div(12), { type: "castSpell", objectId: "dv", targets: [] } as never)).toBe(false);
    // their clock: a flying 4/4 at our four life; a Wall of Reverence in play (the predicted board) stops the swing
    const swing: Obj = { id: "sa", cardId: "serra_angel", controller: 1 }, cast = { type: "castSpell", objectId: "wr", targets: [] } as never;
    const before = (theirLib: number) => mkView({ hand: [{ objectId: "wr", cardId: "wall_of_reverence" }], battlefield: [swing], life: [4, 20], librarySizes: [30, theirLib] });
    const after = (theirLib: number) => mkView({ battlefield: [swing, { id: "wr", cardId: "wall_of_reverence", controller: 0 }], life: [4, 20], librarySizes: [30, theirLib] });
    expect(a.deckClockBonus(before(1), cast, after(1))).toBe(40);
    expect(a.deckClockBonus(before(2), cast, after(2))).toBe(40);
    expect(a.deckClockBonus(before(3), cast, after(3))).toBe(0); // three cards: not yet the clock
    expect(a.deckClockBonus(before(1), cast, before(1))).toBe(0); // a play that does not stop the swing
    expect(off.deckClockBonus(before(1), cast, after(1))).toBe(0);
    // not lethal on the board (four at six life): each point off the swing is still worth DECK_LIFE
    const six = (bf: Obj[]) => mkView({ hand: [{ objectId: "wr", cardId: "wall_of_reverence" }], battlefield: bf, life: [6, 20], librarySizes: [30, 1] });
    expect(a.deckClockBonus(six([swing]), cast, six([swing, { id: "wr", cardId: "wall_of_reverence", controller: 0 }]))).toBe(12);
    expect(a.deckClockBonus(six([swing]), cast, six([swing, { id: "gb", cardId: "grizzly_bears", controller: 0 }]))).toBe(0); // a ground blocker under a flyer
  });

  it("book of shame 189 (tapholds — with a Silt Spirit out the pilot's Traumatizer attacked on 17 turns of 20; Chris attacked with Whelkin alone): an attack pays for the tap mill it gives up, and a vigilant attacker pays nothing", async () => {
    const a = agent(), off = offAgent("tapholds");
    const board = (extra: Obj[] = []) => mkView({ battlefield: [{ id: "ss", cardId: "silt_spirit", controller: 0 }, { id: "tr", cardId: "traumatizer", controller: 0 }, { id: "wk", cardId: "whelkin", controller: 0 }, ...extra], librarySizes: [30, 30] });
    expect(a.tapMillOf(board(), "tr")).toBe(4); // its toughness, by the Spirit's grant
    expect(a.tapMillOf(mkView({ battlefield: [{ id: "tr", cardId: "traumatizer", controller: 0 }] }), "tr")).toBe(0);
    const v = board();
    const on = await a.scoreAttackSet(v, viewCreatures(v), 0, ["tr"]), was = await off.scoreAttackSet(v, viewCreatures(v), 0, ["tr"]);
    expect(was - on).toBeCloseTo(0.3 * 4 + 4 * (4 / 30) ** 2, 5); // the S29 curve for four cards of thirty
    expect(await a.scoreAttackSet(v, viewCreatures(v), 0, ["wk"])).toBe(await off.scoreAttackSet(v, viewCreatures(v), 0, ["wk"])); // vigilance: it attacks and still taps
  });

  it("book of shame 190 (ownturnbounce — Chris used Wrackroot 18 times of 21 in his own main phase, the pilot never): a land's bounce to the top of the library on our turn, at their best creature, when the mana left still pays for the hand", () => {
    const a = agent(), off = offAgent("ownturnbounce");
    const lands = (n: number): Obj[] => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, cardId: "tropical_island", controller: 0 as const }));
    const v = (n: number, hand: string[] = []) => mkView({ hand: hand.map((c, i) => ({ objectId: `h${i}`, cardId: c })), battlefield: [{ id: "wr", cardId: "wrackroot", controller: 0 }, ...lands(n), { id: "sa", cardId: "serra_angel", controller: 1 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }] });
    const at = (id: string) => ({ type: "activateAbility", objectId: "wr", abilityIndex: 2, targets: [{ kind: "object", id }] }) as never;
    expect(a.floodSinkGated(v(5), at("sa"))).toBe(false); // nothing in hand: the turn's spare mana
    expect(off.floodSinkGated(v(5), at("sa"))).toBe(true);
    expect(a.floodSinkGated(v(5), at("gb"))).toBe(true); // not their best creature
    expect(a.floodSinkGated(v(5, ["serra_angel"]), at("sa"))).toBe(true); // five lands beside it: the Angel in hand comes first
    expect(a.floodSinkGated(v(10, ["serra_angel"]), at("sa"))).toBe(false); // ten: both
    expect(a.floodSinkGated(v(5, ["tropical_island"]), at("sa"))).toBe(false); // a hand of lands holds nothing back
  });

  it("book of shame 181 (powermode, Corontzasol): the damage when it kills a creature worth a card, else the counters; never the damage with only our side to hit", () => {
    const a = agent(), co: Obj = { id: "co", cardId: "corontzasol", controller: 0 };
    expect(mode(a, mkView({ battlefield: [co, { id: "sa", cardId: "serra_angel", controller: 1 }] }), "corontzasol")).toBe(1);
    expect(mode(a, mkView({ battlefield: [co, { id: "bw", cardId: "rampaging_baloths", controller: 1 }] }), "corontzasol")).toBe(0); // a 6/6 survives five: grow
    expect(mode(a, mkView({ battlefield: [co] }), "corontzasol")).toBe(0); // its only target would be itself
    expect(mode(offAgent("powermode"), mkView({ battlefield: [co, { id: "sa", cardId: "serra_angel", controller: 1 }] }), "corontzasol")).toBe(0); // the old pilot: counters every time
  });

  it("book of shame 182 (sweepmode, Abyssalume): the -1/-1 into a board of small creatures; the bounce at one large one; and not the sweep when it kills more of ours", () => {
    const a = agent(), ab: Obj = { id: "ab", cardId: "abyssalume", controller: 0 };
    const elves = (controller: 0 | 1, n: number): Obj[] => Array.from({ length: n }, (_, i) => ({ id: `e${controller}${i}`, cardId: "llanowar_elves", controller }));
    expect(mode(a, mkView({ battlefield: [ab, ...elves(1, 3)] }), "abyssalume")).toBe(0);
    expect(mode(a, mkView({ battlefield: [ab, { id: "sa", cardId: "serra_angel", controller: 1 }] }), "abyssalume")).toBe(1);
    expect(mode(a, mkView({ battlefield: [ab, ...elves(0, 3), ...elves(1, 1), { id: "sa", cardId: "serra_angel", controller: 1 }] }), "abyssalume")).toBe(1);
  });
});

describe("book of shame 194 (attacktrigger — concerns 116 and 117: the Reeve list held Hydroilaur with Time Walk in its graveyard against 13 life; the S76 probe found 564 held turns in 2,489, each priced at zero or less)", () => {
  const lands = (n: number, tapped = false): Obj[] => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, cardId: "island", controller: 0 as const, tapped }));
  const walk = (v: GameView): GameView => ({ ...v, graveyardObjects: [[{ objectId: "g_tw", cardId: "time_walk" }], []], graveyards: [["time_walk"], []] });
  const score = (a: HeuristicAgent, v: GameView, ids: string[]) => a.scoreAttackSet(v, viewCreatures(v), 0, ids);
  const offAgent = (off: string, archetype: "aggro" | "midrange" | "control" = "midrange") => new HeuristicAgent(1, pool, { archetype, opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: [off] });

  it("book of shame 194: an attack whose trigger returns an extra-turn spell we can pay for is safe — no deterrence, no crack-back; without the mana it is a card", async () => {
    const a = agent("control"), off = offAgent("attacktrigger", "control");
    // concern 116's board: the loop in hand's reach, 13 life opposite, two untapped blockers
    const bf: Obj[] = [{ id: "hy", cardId: "hydroilaur", controller: 0 }, { id: "rv", cardId: "the_reeve", controller: 0 }, ...lands(4), { id: "b1", cardId: "rampaging_baloths", controller: 1 }, { id: "b2", cardId: "seedborn_muse", controller: 1 }];
    const v = walk(mkView({ battlefield: bf, life: [9, 13], step: "DECLARE_ATTACKERS" }));
    expect(await score(off, v, ["hy"])).toBeLessThanOrEqual(0);
    expect(await score(a, v, ["hy"])).toBeGreaterThan(0);
    const r = a.attackTriggerRead(v, viewCreatures(v), 0, ["hy"])!;
    expect(r.safe).toBe(true);
    const req = { player: 0, purpose: "declareAttacker", actions: [{ type: "declareAttacker", objectId: "hy" }, { type: "doneDeclaringAttackers" }] };
    expect((await off.attackChoice(v, req as never)).type).toBe("doneDeclaringAttackers");
    expect(await a.attackChoice(v, req as never)).toEqual({ type: "declareAttacker", objectId: "hy" });
    // every land tapped: the Walk comes back and cannot be cast this turn — a card, and the attack is not safe
    const dry = walk(mkView({ battlefield: bf.map((o) => (o.cardId === "island" ? { ...o, tapped: true } : o)), life: [9, 13], step: "DECLARE_ATTACKERS" }));
    expect(a.attackTriggerRead(dry, viewCreatures(dry), 0, ["hy"])!.safe).toBe(false);
    expect(await score(agent("control"), dry, ["hy"])).toBeLessThan(await score(a, v, ["hy"])); // a fresh agent: the simulation is memoised by turn
  });

  it("book of shame 194: the fight takes a creature before blocks and the attack is paid for it; no trigger, no reading", async () => {
    const a = agent(), off = offAgent("attacktrigger");
    const v = mkView({ battlefield: [{ id: "hy", cardId: "hydroilaur", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }], life: [6, 14], step: "DECLARE_ATTACKERS" });
    const bears = objectValue(pool, v.battlefield.find((o) => o.id === "gb")!);
    expect((await score(a, v, ["hy"])) - (await score(off, v, ["hy"]))).toBeCloseTo(bears + 2 * RETURN_SWING.midrange, 5); // the Bears die in the fight — and (book 209) do not swing back for two
    expect([...a.attackTriggerRead(v, viewCreatures(v), 0, ["hy"])!.dead]).toEqual(["gb"]);
    // a creature that is not attacking reads nothing; a creature with no trigger reads nothing
    expect(a.attackTriggerRead(v, viewCreatures(v), 0, [])).toBeNull();
    const plain = mkView({ battlefield: [{ id: "sa", cardId: "serra_angel", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 1 }] });
    expect(a.attackTriggerRead(plain, viewCreatures(plain), 0, ["sa"])).toBeNull();
    expect(await score(a, plain, ["sa"])).toBe(await score(off, plain, ["sa"]));
  });

  it("book of shame 194: the other four shapes — damage at what it kills, the pump when it is lethal, the sweep's dead on both sides, tokens at a flat rate", async () => {
    const a = agent();
    // 181: Corontzasol's five damage kills the Angel (4/4) before blocks; with nothing to kill it grows by its counters
    const cz = mkView({ battlefield: [{ id: "cz", cardId: "corontzasol", controller: 0 }, { id: "sa", cardId: "serra_angel", controller: 1 }] });
    expect([...a.attackTriggerRead(cz, viewCreatures(cz), 0, ["cz"])!.dead]).toEqual(["sa"]);
    const czAlone = mkView({ battlefield: [{ id: "cz", cardId: "corontzasol", controller: 0 }] });
    expect(a.attackTriggerRead(czAlone, viewCreatures(czAlone), 0, ["cz"])!.creatures.find((c) => c.id === "cz")!.power).toBe(7);
    // 179: Drakonyx and a Bears into 8 life — 5 + 2 + a point each is lethal: the team is a point larger with trample
    const dk = (life: number) => mkView({ battlefield: [{ id: "dk", cardId: "drakonyx", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 0 }], life: [20, life] });
    const lethal = a.attackTriggerRead(dk(9), viewCreatures(dk(9)), 0, ["dk", "gb"])!;
    expect(lethal.creatures.find((c) => c.id === "gb")!.power).toBe(3);
    expect(lethal.creatures.find((c) => c.id === "dk")!.keywords).toContain("trample");
    const land = a.attackTriggerRead(dk(20), viewCreatures(dk(20)), 0, ["dk", "gb"])!;
    expect(land.creatures.find((c) => c.id === "gb")!.power).toBe(2);
    expect(land.bonus).toBeGreaterThan(0);
    // 182: Abyssalume's -1/-1 kills three Elves opposite — they are gone before blocks
    const elves: Obj[] = [0, 1, 2].map((i) => ({ id: `e${i}`, cardId: "llanowar_elves", controller: 1 as const }));
    const ab = mkView({ battlefield: [{ id: "ab", cardId: "abyssalume", controller: 0 }, ...elves] });
    expect(a.attackTriggerRead(ab, viewCreatures(ab), 0, ["ab"])!.dead.size).toBe(3);
    // 180: Whelkin with nothing to untap makes its tokens
    const wk = mkView({ battlefield: [{ id: "wk", cardId: "whelkin", controller: 0 }] });
    const w = a.attackTriggerRead(wk, viewCreatures(wk), 0, ["wk"])!;
    expect(w.safe).toBe(false);
    expect(w.bonus).toBe(1);
  });
});

describe("book of shame 195 (heldanswer — concern 123: 169 of 599 Order Druids lived past an instant-speed answer the holder could pay for; it passed 638 times)", () => {
  const mk = (off: string[] = [], plan?: unknown) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "order_druid", count: 4 }, { cardId: "rampaging_baloths", count: 2 }, { cardId: "hydroilaur", count: 2 }], temperature: 0.35, off, ...(plan ? { opponentPlan: plan } : {}) } as never);
  const sick = (v: GameView, id: string): GameView => ({ ...v, battlefield: v.battlefield.map((o) => (o.id === id ? { ...o, summoningSick: true } : o)) });
  const swamps: Obj[] = [0, 1, 2].map((i) => ({ id: `s${i}`, cardId: i < 2 ? "swamp" : "forest", controller: 0 as const }));

  it("book of shame 195: one-for-one removal is not held from a creature that leaves by its own tap ability while it cannot yet tap; once it has untapped the hold stands", () => {
    const a = mk(), off = mk(["heldanswer"]);
    const base = mkView({ hand: [{ objectId: "h", cardId: "doom_blade" }], battlefield: [...swamps, { id: "od", cardId: "order_druid", controller: 1 }] });
    const cast = { type: "castSpell", objectId: "h", targets: [{ kind: "object", id: "od" }] } as never;
    const fresh = sick(base, "od");
    expect(a.windowClosing(fresh, fresh.battlefield.find((o) => o.id === "od"))).toBe(true);
    expect(off.removalHoldGated(fresh, cast)).toBe(true); // book 117 as it stood: a 2/2 is not worth the Blade
    expect(a.removalHoldGated(fresh, cast)).toBe(false);
    expect(a.scorePriorityAction(fresh, cast)).toBeGreaterThan(a.scorePriorityAction(fresh, { type: "passPriority" } as never));
    expect(a.removalHoldGated(base, cast)).toBe(true); // untapped and ready: the Blade would be answered by the search
    // a creature with no such ability is held for as before
    const bears = sick(mkView({ hand: [{ objectId: "h", cardId: "doom_blade" }], battlefield: [...swamps, { id: "gb", cardId: "grizzly_bears", controller: 1 }] }), "gb");
    expect(a.removalHoldGated(bears, { type: "castSpell", objectId: "h", targets: [{ kind: "object", id: "gb" }] } as never)).toBe(true);
  });

  it("book of shame 195: a flash fighter is cast in our own main phase at such a creature, and its trigger fights it", () => {
    const a = mk(), off = mk(["heldanswer"]);
    const v = sick(mkView({ hand: [{ objectId: "h", cardId: "reapers_forerunner" }], battlefield: [...swamps, { id: "od", cardId: "order_druid", controller: 1 }] }), "od");
    const cast = { type: "castSpell", objectId: "h", targets: [] } as never;
    expect(off.flashTimingGated(v, cast)).toBe(true); // book 115: never on our own turn
    expect(a.flashTimingGated(v, cast)).toBe(false);
    const after = { ...v, hand: [], battlefield: [...v.battlefield, { ...mkView({ battlefield: [{ id: "rf", cardId: "reapers_forerunner", controller: 0 }] }).battlefield[0]! }] } as GameView;
    const req = { player: 0, purpose: "chooseMode", source: { cardId: "reapers_forerunner", effects: [] }, actions: [0, 1, 2].map((m) => ({ type: "chooseMode", mode: m, label: pool.get("reapers_forerunner")!.abilities!.flatMap((x) => (x.kind === "triggered" ? x.modes ?? [] : []))[m]!.label })) };
    expect((a.modeChoice(after, req as never) as { mode: number }).mode).toBe(0); // the fight
  });

  it("book of shame 195: a creature the opponent's plan names is one too, when it holds a tap ability", () => {
    const plan = { key: "t", piece: "time_walk", setup: [{ card: "arcane_collector", bury: [] }], start: [], dig: [], fuel: [], answers: { counter: [], graveyardExile: false, discardBeforeTurn: 0 } };
    const v = sick(mkView({ battlefield: [{ id: "ac", cardId: "arcane_collector", controller: 1 }, { id: "hy", cardId: "hydroilaur", controller: 1 }] }), "ac");
    const ac = v.battlefield.find((o) => o.id === "ac"), hy = { ...v.battlefield.find((o) => o.id === "hy")!, summoningSick: true };
    expect(mk().windowClosing(v, ac)).toBe(false); // no plan names it
    expect(mk([], plan).windowClosing(v, ac)).toBe(true);
    expect(mk([], { ...plan, setup: [{ card: "hydroilaur", bury: [] }] }).windowClosing(v, hy)).toBe(false); // named, but no tap ability: no window
  });
  it("book of shame 200 (post-S77, Chris's Frontier Outpost — in 80 games the pilot cast 22 of 47 on the OPPONENT's Plains): an Aura that gives its host an ability is cast on our own land, returned onto our own, and is worth returning only with a Plains to hold it", async () => {
    const a = agent();
    const board = mkView({ battlefield: [{ id: "mp", cardId: "plains", controller: 0 }, { id: "mp2", cardId: "plains", controller: 0 }, { id: "op", cardId: "plains", controller: 1 }, { id: "ms", cardId: "swamp", controller: 0 }] });
    const cast = (id: string) => a.auraOnHost(board, "frontier_outpost", id);
    expect(cast("mp")).toBeGreaterThan(0);
    expect(cast("op")).toBeLessThan(0);
    const req = { player: 0 as const, purpose: "chooseAttachHost" as const, source: { cardId: "frontier_outpost", effects: [] }, actions: ["op", "mp"].map((objectId) => ({ type: "chooseAttachHost" as const, objectId })) };
    expect((a.attachHostChoice(board, req as never) as { objectId: string }).objectId).toBe("mp");
    expect(a.auraReturnWorth(board, "frontier_outpost")).toBeGreaterThan(0);
    expect(a.auraReturnWorth(mkView({ battlefield: [{ id: "ms", cardId: "swamp", controller: 0 }, { id: "gb", cardId: "grizzly_bears", controller: 0 }] }), "frontier_outpost")).toBeLessThan(0); // a creature is no host for it
  });
  it("book of shame 201 (post-S77, Frontier Outpost — the pilot could not read an ability an Aura gives its host: it fired the enchanted Plains blind in its own upkeep, 1,008 times in 120 games, a third of the counters at the opponent's creatures): the grant is read, the counter is never aimed at theirs, and the land's ability waits for mana that would idle", async () => {
    const a = agent();
    const bf: Obj[] = [{ id: "mp", cardId: "plains", controller: 0 }, { id: "mp2", cardId: "plains", controller: 0 }, { id: "fo", cardId: "frontier_outpost", controller: 0, attachedTo: "mp" }, { id: "mb", cardId: "grizzly_bears", controller: 0 }, { id: "ob", cardId: "grizzly_bears", controller: 1 }];
    const at = (step: string, activePlayer: 0 | 1, hand: { objectId: string; cardId: string }[] = []) => mkView({ step, activePlayer, hand, battlefield: bf });
    const idx = (pool.get("plains")!.abilities ?? []).length; // the granted ability follows the Plains' own
    const ab = viewAbilityAt(at("MAIN1", 0), pool, "mp", idx);
    expect(ab?.kind === "activated" && ab.modes?.length).toBe(2);
    expect(viewAbilityAt(at("MAIN1", 0), pool, "mp2", idx)).toBeUndefined(); // the other Plains has none
    const token = { type: "activateAbility" as const, objectId: "mp", abilityIndex: idx, targets: [], mode: 0 };
    const counter = (id: string) => ({ type: "activateAbility" as const, objectId: "mp", abilityIndex: idx, targets: [{ kind: "object" as const, id }], mode: 1 });
    expect(a.misaimPenalty(at("MAIN2", 0), counter("ob"))).toBeGreaterThan(0);
    expect(a.misaimPenalty(at("MAIN2", 0), counter("mb"))).toBe(0);
    for (const act of [token, counter("mb")]) {
      expect(a.idleSinkGated(at("UPKEEP", 0), act)).toBe(true); // not before the main phase
      expect(a.idleSinkGated(at("MAIN1", 0), act)).toBe(true);
      expect(a.idleSinkGated(at("MAIN2", 0), act)).toBe(false); // nothing in hand to cast: the mana would idle
      expect(a.idleSinkGated(at("MAIN2", 0, [{ objectId: "h1", cardId: "grizzly_bears" }]), act)).toBe(true); // a castable creature first
      expect(a.idleSinkGated(at("END", 1), act)).toBe(false); // their end step is always open
      expect(a.idleSinkGated(at("MAIN1", 1), act)).toBe(true);
    }
    expect(new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["landsink"] }).idleSinkGated(at("UPKEEP", 0), token)).toBe(false); // off: the gate does not read a land's ability
  });
  it("book of shame 202 (post-S77, Wash Out — pinned as built, from a probe of 110 casts: 257 of their permanents returned, one of ours, one cast at nothing): the colour named is the one whose return swings the board most our way — their tokens whole, their cards at half, ours against", async () => {
    const a = agent();
    const pick = (bf: Obj[]) => (a.chooseAction(mkView({ battlefield: bf }), { player: 0, purpose: "chooseColor", actions: (["W", "U", "B", "R", "G"] as const).map((color) => ({ type: "chooseColor" as const, color })) } as never) as Promise<{ color: string }>);
    // their two Bears over their one Raging Goblin
    expect((await pick([{ id: "o1", cardId: "grizzly_bears", controller: 1 }, { id: "o2", cardId: "grizzly_bears", controller: 1 }, { id: "o3", cardId: "raging_goblin", controller: 1 }])).color).toBe("G");
    // not the colour we share: our own Bears go back too
    expect((await pick([{ id: "o1", cardId: "grizzly_bears", controller: 1 }, { id: "m1", cardId: "grizzly_bears", controller: 0 }, { id: "m2", cardId: "grizzly_bears", controller: 0 }, { id: "o3", cardId: "wind_drake", controller: 1 }])).color).toBe("U");
    // three Soldier tokens are gone for good: white, over a Bears that would be recast
    expect((await pick([{ id: "t1", cardId: "soldier_1_1", controller: 1 }, { id: "t2", cardId: "soldier_1_1", controller: 1 }, { id: "t3", cardId: "soldier_1_1", controller: 1 }, { id: "o1", cardId: "grizzly_bears", controller: 1 }])).color).toBe("W");
    expect(bounceColorChoice(mkView({ battlefield: [{ id: "m1", cardId: "grizzly_bears", controller: 0 }] }), pool, DEFAULT_CONSTANTS, 0).swing).toBeLessThanOrEqual(0); // nothing of theirs: nothing to gain
  });
  it("book of shame 203 (spellchain — post-S77, Chris's Clique Caller in his UR Storm sixty: with it out the pilot cast one spell a turn in 119 of 140 turns, 52 of 170 spells on the opponent's turn): a cast is priced with what our payoffs make of it, and with a payoff that grows by the turn out the spells go together in our own main phase", async () => {
    const a = agent();
    const H = (...ids: string[]) => ids.map((cardId, i) => ({ objectId: `h${i}`, cardId }));
    const lands: Obj[] = [1, 2, 3].map((i) => ({ id: `i${i}`, cardId: "island", controller: 0 as const }));
    const cast = (objectId: string) => ({ type: "castSpell" as const, objectId, targets: [] });
    const faeries = (v: GameView) => v.battlefield.filter((o) => o.cardId === "faerie_1_1_u").length;
    // the price: the first Ponder with the Caller out makes one Faerie; with a charge counter already on it, two
    const out = mkView({ hand: H("ponder", "ponder"), battlefield: [...lands, { id: "cc", cardId: "clique_caller", controller: 0 }] });
    expect(faeries(predictAction(out, cast("h0"), pool, DEFAULT_CONSTANTS).view)).toBe(1);
    const charged: GameView = { ...out, battlefield: out.battlefield.map((o) => (o.id === "cc" ? { ...o, counters: { charge: 1 } } : o)) };
    expect(faeries(predictAction(charged, cast("h0"), pool, DEFAULT_CONSTANTS).view)).toBe(2);
    expect(faeries(predictAction(charged, cast("h0"), pool, { ...DEFAULT_CONSTANTS, off: ["spellchain"] }).view)).toBe(0);
    // Young Pyromancer's Elemental is priced the same way; it does not grow, so it holds nothing back
    const yp = mkView({ hand: H("ponder", "ponder"), battlefield: [...lands, { id: "yp", cardId: "young_pyromancer", controller: 0 }] });
    expect(predictAction(yp, cast("h0"), pool, DEFAULT_CONSTANTS).view.battlefield.filter((o) => o.cardId === "elemental_1_1_r").length).toBe(1);
    expect(a.scalingPayoffOut(yp)).toBe(false);
    expect(a.scalingPayoffOut(out)).toBe(true);
    // the timing: two Ponders and three Islands go now, in our main phase; not on their turn, not at their end step
    const at = (step: string, activePlayer: 0 | 1, hand: { objectId: string; cardId: string }[], bf: Obj[] = [...lands, { id: "cc", cardId: "clique_caller", controller: 0 }]) => mkView({ step, activePlayer, hand, battlefield: bf });
    expect(a.spellChainGated(at("MAIN1", 0, H("ponder", "ponder")), cast("h0"))).toBe(false);
    expect(a.spellChainGated(at("END", 1, H("brainstorm", "ponder")), cast("h0"))).toBe(true);
    expect(a.cantripTimingGated(at("MAIN1", 0, H("brainstorm", "ponder")), cast("h0"))).toBe(false); // the end-step habit stands aside
    expect(a.spellChainGated(at("UPKEEP", 0, H("brainstorm", "ponder")), cast("h0"))).toBe(true);
    expect(a.spellChainGated(at("MAIN2", 0, H("ponder")), cast("h0"))).toBe(false); // a lone spell in our main phase is cast
    // never held: a Bolt at their creature on their turn, anything at six life, and with no Caller there is no rule
    const bolt = { type: "castSpell" as const, objectId: "h0", targets: [{ kind: "object" as const, id: "ob" }] };
    expect(a.spellChainGated(at("MAIN1", 1, H("lightning_bolt", "ponder"), [...lands, { id: "cc", cardId: "clique_caller", controller: 0 }, { id: "ob", cardId: "grizzly_bears", controller: 1 }]), bolt)).toBe(false);
    expect(a.spellChainGated({ ...at("END", 1, H("brainstorm", "ponder")), life: [6, 20] }, cast("h0"))).toBe(false);
    expect(a.spellChainGated(at("END", 1, H("brainstorm", "ponder"), lands), cast("h0"))).toBe(false);
    expect(new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["spellchain"] }).spellChainGated(at("END", 1, H("brainstorm", "ponder")), cast("h0"))).toBe(false);
  });
  it("book of shame 204 (post-S77, Snap — pinned as built; a probe of 170 casts untapped 334 of our lands and none of theirs): the lands Snap untaps are our own tapped ones, and with only theirs tapped it stops", async () => {
    const a = agent();
    const bf: Obj[] = [{ id: "m1", cardId: "island", controller: 0, tapped: true }, { id: "o1", cardId: "forest", controller: 1, tapped: true }];
    const req = (ids: string[]) => ({ player: 0 as const, purpose: "chooseUntap" as const, actions: [...ids.map((objectId) => ({ type: "untapLand" as const, objectId })), { type: "declineOptional" as const }] });
    expect(await a.chooseAction(mkView({ battlefield: bf }), req(["o1", "m1"]) as never)).toEqual({ type: "untapLand", objectId: "m1" });
    expect((await a.chooseAction(mkView({ battlefield: bf }), req(["o1"]) as never)).type).toBe("declineOptional");
    // the price: the two Islands that paid for it stand up again in the predicted view
    const v = mkView({ hand: [{ objectId: "h0", cardId: "snap" }], battlefield: [{ id: "m1", cardId: "island", controller: 0, tapped: true }, { id: "m2", cardId: "island", controller: 0, tapped: true }, { id: "ob", cardId: "grizzly_bears", controller: 1 }] });
    const p = predictAction(v, { type: "castSpell", objectId: "h0", targets: [{ kind: "object", id: "ob" }] }, pool, DEFAULT_CONSTANTS);
    expect(p.view.battlefield.filter((o) => o.cardId === "island" && !o.tapped).length).toBe(2);
    expect(p.view.battlefield.some((o) => o.id === "ob")).toBe(false);
  });
  it("book of shame 205 (selfblink — post-S77, Cloudshift: 129 casts in a probe of Peasant's Skies, 110 in its own main phase on an empty stack, 49 at a Youthful Valkyrie): our own blink is cast to save a creature their spell is aimed at, or for an enters trigger worth a card on a creature that carries nothing — otherwise it stays in hand", async () => {
    const a = agent();
    const bf: Obj[] = [{ id: "p1", cardId: "plains", controller: 0 }, { id: "io", cardId: "inspiring_overseer", controller: 0 }, { id: "yv", cardId: "youthful_valkyrie", controller: 0 }, { id: "pe", cardId: "plumecreed_escort", controller: 0 }, { id: "km", cardId: "karmic_mentor", controller: 0 }];
    const hand = [{ objectId: "h0", cardId: "cloudshift" }];
    const at = (id: string) => ({ type: "castSpell" as const, objectId: "h0", targets: [{ kind: "object" as const, id }] });
    const mine = mkView({ hand, battlefield: bf });
    expect(a.selfBlinkGated(mine, at("io"))).toBe(false); // the Overseer draws again
    expect(a.selfBlinkGated(mine, at("yv"))).toBe(true); // no enters trigger
    expect(a.selfBlinkGated(mine, at("pe"))).toBe(true); // a trigger that only protects
    expect(a.selfBlinkGated(mine, at("km"))).toBe(true); // nothing in our graveyard for the Mentor to return
    expect(a.selfBlinkGated({ ...mine, graveyardObjects: [[{ objectId: "g1", cardId: "soul_warden" }], []] } as GameView, at("km"))).toBe(false);
    expect(a.selfBlinkGated(mkView({ hand, battlefield: bf, step: "END", activePlayer: 1 }), at("io"))).toBe(true); // not on their turn for nothing
    const carrying = mkView({ hand, battlefield: [...bf, { id: "sl", cardId: "spirit_link", controller: 0, attachedTo: "io" }] });
    expect(a.selfBlinkGated(carrying, at("io"))).toBe(true); // it would lose the Aura
    // the save: their Bolt at the Valkyrie
    const bolted = mkView({ hand, battlefield: bf, activePlayer: 1, stack: [{ id: "s1", kind: "spell", cardId: "lightning_bolt", controller: 1 }] });
    const aimed: GameView = { ...bolted, stack: bolted.stack.map((it) => ({ ...it, targets: [{ kind: "object" as const, id: "yv" }] })) } as GameView;
    expect(a.selfBlinkGated(aimed, at("yv"))).toBe(false);
    expect(a.selfBlinkGated(aimed, at("pe"))).toBe(true); // not the creature they aimed at
    expect(new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["selfblink"] }).selfBlinkGated(mine, at("yv"))).toBe(false);
  });
  it("book of shame 206 (sacmode — post-S77, Chris's Undead Gargantuan: the label rule took the Zombies 116 times of 116, 104 with a creature of theirs on the table): a sacrifice mode beside a token mode is chosen by what they would give up — their least creature — against the tokens' bodies", async () => {
    const a = agent();
    const req = { player: 0 as const, purpose: "chooseMode" as const, source: { cardId: "undead_gargantuan", effects: [] }, actions: [{ type: "chooseMode" as const, mode: 0, label: "Each opponent sacrifices a creature" }, { type: "chooseMode" as const, mode: 1, label: "Create two 2/2 black Zombie creature tokens" }] };
    const pick = (bf: Obj[]) => (a.modeChoice(mkView({ battlefield: bf }), req as never) as { mode: number }).mode;
    expect(pick([])).toBe(1); // nothing of theirs to give up
    expect(pick([{ id: "o1", cardId: "vampire_nighthawk", controller: 1 }])).toBe(0); // their one creature is the Nighthawk
    expect(pick([{ id: "o1", cardId: "vampire_nighthawk", controller: 1 }, { id: "o2", cardId: "grizzly_bears", controller: 1 }])).toBe(1); // they would give up the Bears
    expect(pick([{ id: "o1", cardId: "serra_angel", controller: 1 }, { id: "o2", cardId: "restoration_angel", controller: 1 }])).toBe(0); // their least is still an Angel
    expect(pick([{ id: "o1", cardId: "soldier_1_1", controller: 1 }, { id: "o2", cardId: "serra_angel", controller: 1 }])).toBe(1); // a token shields the Angel
    expect((new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["sacmode"] }).modeChoice(mkView({ battlefield: [{ id: "o1", cardId: "vampire_nighthawk", controller: 1 }] }), req as never) as { mode: number }).mode).toBe(1); // off: the label rule's tokens
  });
  it("book of shame 207 (liferecur — post-S77, Phyrexian Reclamation: 340 activations in 79 games, 131 in its own upkeep and 82 at six life or less — 36 wins of 120 where the Gravedigger won 60): life paid to return a card is paid from eight or more, with a short hand, at their end step or with the mana to cast what comes back", async () => {
    const a = agent();
    const lands: Obj[] = [1, 2, 3, 4].map((i) => ({ id: `s${i}`, cardId: "swamp", controller: 0 as const }));
    const bf: Obj[] = [...lands, { id: "pr", cardId: "phyrexian_reclamation", controller: 0 }];
    const act = { type: "activateAbility" as const, objectId: "pr", abilityIndex: 0, targets: [{ kind: "object" as const, id: "g1" }] };
    const at = (step: string, activePlayer: 0 | 1, over: Partial<GameView> = {}, board: Obj[] = bf): GameView => ({ ...mkView({ step, activePlayer, battlefield: board }), graveyardObjects: [[{ objectId: "g1", cardId: "grizzly_bears" }], []], ...over } as GameView);
    expect(a.lifeRecursionGated(at("UPKEEP", 0), act)).toBe(true); // not before the main phase
    expect(a.lifeRecursionGated(at("MAIN1", 0), act)).toBe(false); // four Swamps: two for the ability, two for the Bears
    expect(a.lifeRecursionGated(at("MAIN1", 0, {}, [...lands.slice(0, 3), bf[4]!]), act)).toBe(true); // three: the Bears could not be cast after it
    expect(a.lifeRecursionGated(at("END", 1, {}, [...lands.slice(0, 3), bf[4]!]), act)).toBe(false); // their end step is always open
    expect(a.lifeRecursionGated(at("MAIN1", 1), act)).toBe(true);
    expect(a.lifeRecursionGated(at("END", 1, { life: [9, 20] }), act)).toBe(true); // nine: paying leaves seven
    expect(a.lifeRecursionGated(at("END", 1, { life: [10, 20] }), act)).toBe(false);
    expect(a.lifeRecursionGated(at("END", 1, { hand: [1, 2, 3, 4, 5].map((i) => ({ objectId: `h${i}`, cardId: "swamp" })) }), act)).toBe(true); // a full hand wants nothing back
    expect(new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["liferecur"] }).lifeRecursionGated(at("UPKEEP", 0), act)).toBe(false);
  });
  it("book of shame 208 (chumpmodel — the first playtest package, seed 1583223998 turn 23): the attack search's defender blocks to live — the flier alone into one untapped Nighthawk is no win at 1 life, the flier and the ground creature together are", async () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["chumpmodel"] });
    const v = mkView({ step: "DECLARE_ATTACKERS", activePlayer: 0, life: [10, 1], battlefield: [{ id: "yv", cardId: "youthful_valkyrie", controller: 0 }, { id: "cw", cardId: "captain_of_the_watch", controller: 0 }, { id: "nh", cardId: "vampire_nighthawk", controller: 1 }] });
    for (const o of v.battlefield) if (o.id === "yv") { o.power = 3; o.toughness = 3; o.keywords = ["flying", "trample"]; }
    const score = (x: HeuristicAgent, set: string[]) => x.scoreAttackSet(v, viewCreatures(v), 0, set);
    expect(await score(a, ["yv"])).toBeLessThan(500); // the Nighthawk blocks it
    expect(await score(a, ["yv", "cw"])).toBeGreaterThan(500); // one of the two gets through: 3 against 1 life and 2 of lifelink
    expect(await score(old, ["yv"])).toBeGreaterThan(await score(old, ["yv", "cw"])); // off: the lone flier looked the better win
    // nobody left to block: the lone flier is the win it looks like
    const open = { ...v, battlefield: v.battlefield.map((o) => (o.id === "nh" ? { ...o, tapped: true } : o)) };
    expect(await agent().scoreAttackSet(open, viewCreatures(open), 0, ["yv"])).toBeGreaterThan(500); // a fresh agent: the simulation is memoised by turn
  });
  it("book of shame 209 (returnswing — the same package, seed 1217851555 turn 13): short of lethal, an attack pays for what it adds to their next swing — the one big blocker stays home before a 5/5 and two tokens", async () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["returnswing"] });
    const v = mkView({ step: "DECLARE_ATTACKERS", activePlayer: 0, life: [22, 11], battlefield: [{ id: "ts", cardId: "treetop_snarespinner", controller: 0 }, { id: "g1", cardId: "goblin_1_1", controller: 1, tapped: true }, { id: "g2", cardId: "goblin_1_1", controller: 1, tapped: true }, { id: "gd", cardId: "gallows_djinn", controller: 1, summoningSick: true }] });
    for (const o of v.battlefield) { if (o.id === "ts") { o.power = 3; o.toughness = 6; } }
    expect(a.crackbackDamage(v, [], null)).toBe(2); // home, it stops the Djinn
    expect(a.crackbackDamage(v, ["ts"], null)).toBe(7);
    const on = await a.scoreAttackSet(v, viewCreatures(v), 0, ["ts"]), off = await old.scoreAttackSet(v, viewCreatures(v), 0, ["ts"]);
    expect(off).toBeGreaterThan(0);
    expect(on).toBeLessThan(0);
    expect(off - on).toBeCloseTo(5 * RETURN_SWING.midrange, 5); // five more damage taken, by the point
    // under Seedborn Muse it stands again to block: nothing to pay
    const muse = { ...v, battlefield: [...v.battlefield, { ...v.battlefield[0]!, id: "sm", cardId: "seedborn_muse", power: 2, toughness: 4 }] };
    const fresh = (off: string[]) => new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off });
    expect(await fresh([]).scoreAttackSet(muse, viewCreatures(muse), 0, ["ts"])).toBeCloseTo(await fresh(["returnswing"]).scoreAttackSet(muse, viewCreatures(muse), 0, ["ts"]), 5);
  });
  it("book of shame 210 (pumpface — the basic-land cycle's red card, 18 kills missed in 800 games): an unblocked self-pumper takes the kill its open mana makes, spends mana no card in hand wants, and leaves mana one does want at the old score", () => {
    const a = agent(), old = new HeuristicAgent(1, pool, { ...difficultyProfile("master", "midrange", []), off: ["pumpface"] });
    const pump = { type: "activateAbility" as const, objectId: "wh", abilityIndex: 0, targets: [] };
    const v = (foe: number, hand: string[] = [], over: Parameters<typeof mkView>[0] = {}) => mkView({ step: "DECLARE_BLOCKERS", activePlayer: 0, life: [20, foe], hand: hand.map((cardId, i) => ({ objectId: `h${i}`, cardId })), combat: { attackers: ["wh"], blocks: [] }, battlefield: [...Array.from({ length: 3 }, (_, i) => ({ id: `l${i}`, cardId: "mountain", controller: 0 as const })), { id: "wh", cardId: "furnace_whelp", controller: 0 }, { id: "x", cardId: "wall_of_air", controller: 1 }], ...over });
    expect(a.selfPumpBonus(v(5), pump)).toBe(10); // two power and three Mountains: five
    expect(a.selfPumpBonus(v(5, ["char"]), pump)).toBe(10); // the kill outranks the card in hand
    expect(a.selfPumpBonus(v(6), pump)).toBe(0.6); // a point short: idle mana is still damage
    expect(a.selfPumpBonus(v(6, ["char"]), pump)).toBe(0); // three mana the Char wants
    expect(a.selfPumpBonus(v(6, ["shock"]), pump)).toBe(0.6); // one for the Shock, two for the Whelp
    expect(a.selfPumpBonus(v(2), pump)).toBe(0); // the attack is already the win
    expect(a.selfPumpBonus(v(5, [], { combat: { attackers: ["wh"], blocks: [{ blocker: "x", attacker: "wh" }] } }), pump)).toBe(0); // blocked: book 90's
    expect(old.selfPumpBonus(v(5), pump)).toBe(0);
  });
});

describe("book of shame 212 (S79 Part 2 — the open mana's holder; more in open-threat.test.ts)", () => {
  it("book of shame 212 (ambush — 6 flash plays in the 130 attacks the pilot had one for): Restoration Angel is flashed in to eat an attacking Bears; the old pilot waits for the end step", () => {
    const land = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, cardId: "plains", controller: 0 as const }));
    const v = mkView({ activePlayer: 1, step: "DECLARE_ATTACKERS", hand: [{ objectId: "ra", cardId: "restoration_angel" }], battlefield: [...land, { id: "gb", cardId: "grizzly_bears", controller: 1, tapped: true }], combat: { attackers: ["gb"], blocks: [] } });
    const cast = { type: "castSpell" as const, objectId: "ra", targets: [] }, a = agent(), old = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }], temperature: 0.35, off: ["ambush"] });
    expect(a.scorePriorityAction(v, cast)).toBeGreaterThan(a.scorePriorityAction(v, { type: "pass" }) + 1);
    expect(old.scorePriorityAction(v, cast)).toBe(-Infinity);
  });
});

describe("book of shame 213 (S79 Part 3 — our casts into open counter mana; more in open-threat.test.ts)", () => {
  it("book of shame 213 (openmana — 28% of the field's casts into counter mana were countered, the dearest castable in five of six): with both payable the Bears go before the Baloths into two open Islands, and the Baloths' mana is kept; the old pilot leads with the Baloths", () => {
    const land = Array.from({ length: 8 }, (_, i) => ({ id: `f${i}`, cardId: "forest", controller: 0 as const })), blue = [0, 1].map((i) => ({ id: `i${i}`, cardId: "island", controller: 1 as const }));
    const v = mkView({ step: "MAIN1", hand: [{ objectId: "gb", cardId: "grizzly_bears" }, { objectId: "rb", cardId: "rampaging_baloths" }], battlefield: [...land, ...blue], opponentHandCount: 6 });
    const acts = ["gb", "rb"].map((objectId) => ({ type: "castSpell" as const, objectId, targets: [] })), all = [...acts, { type: "pass" as const }];
    const mk = (off: string[]) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "island", count: 24 }, { cardId: "counterspell", count: 8 }], temperature: 0.12, ...(off.length ? { off } : {}) });
    const read = (a: HeuristicAgent) => { const s = a.openManaRead(v, all, all.map((x) => a.scorePriorityAction(v, x))).scores; return s.indexOf(Math.max(...s)); };
    expect(read(mk([]))).toBe(0); expect(read(mk(["openmana"]))).toBe(1);
  });
});

describe("books of shame 214 to 217 (post-S80 — Chris's one-colour five; analysis/s80/onecolour)", () => {
  const mk = (off: string[] = []) => new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 17 }, { cardId: "pelakka_wurm", count: 4 }], temperature: 0.35, ...(off.length ? { off } : {}) });
  const lands = (n: number, cardId: string) => Array.from({ length: n }, (_, i) => ({ id: `${cardId}${i}`, cardId, controller: 0 as const }));
  const beats = (a: HeuristicAgent, v: GameView, action: Action) => a.scorePriorityAction(v, action) > a.scorePriorityAction(v, { type: "pass" });
  it("book of shame 214 (tideburst — 41 of 43 Molten Tides cast into nothing): cast for the card it brings into reach, for an unblocked Primal's kill, and never for nothing", () => {
    const tide = { type: "castSpell" as const, objectId: "mt", targets: [] };
    const v = (n: number, other: string) => mkView({ step: "MAIN1", hand: [{ objectId: "mt", cardId: "molten_tide" }, { objectId: "x", cardId: other }], battlefield: lands(n, "mountain") });
    expect(beats(mk(), v(4, "siege_gang_commander"), tide)).toBe(true); // four Mountains make six: the Commander's five
    expect(mk().scorePriorityAction(v(3, "siege_gang_commander"), tide)).toBe(-Infinity); // three make four
    expect(mk().scorePriorityAction(v(5, "siege_gang_commander"), tide)).toBe(-Infinity); // the lands pay for it already
    expect(mk().scorePriorityAction({ ...v(4, "siege_gang_commander"), step: "UPKEEP" }, tide)).toBe(-Infinity);
    expect(mk(["tideburst"]).scorePriorityAction(v(3, "siege_gang_commander"), tide)).toBeGreaterThan(-Infinity); // the old pilot threw it away
    // the resolved Tide is counted: three untapped Mountains are six mana
    expect(mk().bonusUnits({ ...v(3, "shock"), tapManaBonuses: [{ player: 0, subtype: "Mountain", mana: "{R}" }] })).toEqual(["R", "R", "R"]);
    // an unblocked 5/5 Primal, the opponent at nine, four Mountains: three Mountains make six
    const kill = (life: number) => { const w = mkView({ step: "DECLARE_BLOCKERS", activePlayer: 0, life: [20, life], hand: [{ objectId: "mt", cardId: "molten_tide" }], battlefield: [...lands(4, "mountain"), { id: "pm", cardId: "primal_of_the_mountains", controller: 0, tapped: true }], combat: { attackers: ["pm"], blocks: [] } }); for (const o of w.battlefield) if (o.id === "pm") { o.power = 5; o.toughness = 5; } return w; };
    expect(beats(mk(), kill(11), tide)).toBe(true);
    expect(mk().scorePriorityAction(kill(12), tide)).toBe(-Infinity); // a point short
    expect(mk().scorePriorityAction(kill(9), tide)).toBe(-Infinity); // the four Mountains do it alone
  });
  it("book of shame 215 (landput — 89 of 103 uses of Gaea's Touch with no Forest in hand; cashed with Forests still to put): used for a land in hand and before the land drop, kept while lands are left for it", async () => {
    const use = { type: "activateAbility" as const, objectId: "gt", abilityIndex: 0, targets: [] }, cash = { ...use, abilityIndex: 1 };
    const v = (hand: string[], over: Parameters<typeof mkView>[0] = {}) => mkView({ step: "MAIN1", hand: hand.map((cardId, i) => ({ objectId: `h${i}`, cardId })), battlefield: [...lands(2, "forest"), { id: "gt", cardId: "gaeas_touch", controller: 0 }], ...over });
    expect(mk().landsToPut(v(["forest", "taiga", "grizzly_bears"]), "gt")).toEqual({ n: 1, ability: 0 }); // a Taiga is a Forest, not a basic
    expect(mk().scorePriorityAction(v(["taiga"]), use)).toBe(-Infinity);
    const req = (acts: Action[]): ActionRequest => ({ player: 0, purpose: "priority", actions: acts });
    const land = { type: "playLand" as const, objectId: "h0" };
    expect(await mk().chooseAction(v(["forest"]), req([{ type: "pass" }, land, use]))).toEqual(use);
    expect(await mk().chooseAction(v(["taiga"]), req([{ type: "pass" }, land, use]))).toEqual(land);
    // four Forests down, the Baloths two short: cashed for them with one Forest left, not with two
    const baloths = (n: number, used: boolean) => { const w = v([...Array(n).fill("forest"), "rampaging_baloths"], { battlefield: [...lands(4, "forest"), { id: "gt", cardId: "gaeas_touch", controller: 0 }] }); if (used) w.battlefield.find((o) => o.id === "gt")!.activatedOnce = [0]; return w; };
    expect(beats(mk(), baloths(1, true), cash)).toBe(true);
    expect(mk().scorePriorityAction(baloths(1, false), cash)).toBe(-Infinity); // the Forest first
    expect(mk().scorePriorityAction(baloths(2, true), cash)).toBe(-Infinity);
    expect(beats(mk(["landput"]), baloths(2, true), cash)).toBe(true);
  });
  it("book of shame 216 (declaredpump — Marshal of the Pure, +27 wins in 480 with it): the attack is weighed with each attacker's bonus for the others; only white creatures, only with a Marshal", async () => {
    const v = (marshal: boolean) => mkView({ step: "DECLARE_ATTACKERS", activePlayer: 0, life: [20, 12], battlefield: [...["a", "b", "c"].map((id) => ({ id, cardId: "savannah_lions", controller: 0 as const })), { id: "g", cardId: "grizzly_bears", controller: 0 }, ...(marshal ? [{ id: "m", cardId: "marshal_of_the_pure", controller: 0 as const, tapped: true }] : [])] });
    const read = (a: HeuristicAgent, w: GameView, ids: string[], event: "ATTACKS" | "BLOCKS" = "ATTACKS") => a.declarationPump(w, viewCreatures(w), ids, event).filter((c) => ids.includes(c.id)).map((c) => [c.power, c.toughness]);
    const base = read(mk(), v(false), ["a", "b", "c", "g"]);
    expect(read(mk(), v(true), ["a", "b", "c", "g"])).toEqual([...base.slice(0, 3).map(([p, t]) => [p! + 2, t]), base[3]]);
    expect(read(mk(), v(true), ["a", "b"], "BLOCKS")).toEqual(base.slice(0, 2).map(([p, t]) => [p, t! + 1]));
    expect(read(mk(["declaredpump"]), v(true), ["a", "b", "c", "g"])).toEqual(base);
    // three Lions into an empty board: 2 + 2 + 2 and two each — twelve, the win
    expect(await mk().scoreAttackSet(v(true), viewCreatures(v(true)), 0, ["a", "b", "c"])).toBeGreaterThan(500);
    expect(await mk().scoreAttackSet(v(false), viewCreatures(v(false)), 0, ["a", "b", "c"])).toBeLessThan(500);
  });
  it("book of shame 217 (bribery): the search is priced by the opponent's list, not our own", () => {
    const v = mkView({ step: "MAIN1", hand: [{ objectId: "br", cardId: "bribery" }], battlefield: lands(5, "island") }), cast = { type: "castSpell" as const, objectId: "br", targets: [{ kind: "player" as const, player: 1 }] };
    const none = new HeuristicAgent(1, pool, { archetype: "midrange", opponentDecklist: [{ cardId: "swamp", count: 40 }], temperature: 0.35 });
    expect(mk().scorePriorityAction(v, cast)).toBeGreaterThan(none.scorePriorityAction(v, cast) + 2);
  });
});
