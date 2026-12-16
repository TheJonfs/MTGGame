import { parseManaCost, manaValue, type CardDef } from "@shandalar/cards";
import { matchPlan, type ComboPlan } from "./plans.js";
import { PLANS } from "./plans.generated.js";
import type { GameView } from "@shandalar/engine";

/**
 * Evaluator v1 (S8 brief Part 1, ADR-049..051): one function over the
 * ADR-048 view + the AI profile. Scores are in "mana units" — one point is
 * roughly one mana of board value — so weights below read as exchange rates.
 * Deliberately shallow: M4a ships when it beats sane everywhere; M4b tunes.
 */

export type Archetype = "aggro" | "midrange" | "control";
/** S55 (ADR-161): what a LIST may declare — the three, or `combo`: a deck with a plan (plans.ts). A combo deck is
 * weighed as a midrange deck (the evaluator's exchange rates) and steered by its plan. */
export type DeckArchetype = Archetype | "combo";

export interface AiProfile {
  archetype: Archetype;
  /** ADR-051: the opponent's decklist is known (Shandalar-honest); hidden zones never. */
  opponentDecklist: { cardId: string; count: number }[];
  /** S55 (ADR-161): this deck's plan (the combo archetype pilots by it), and the opponent's (read like their list). */
  plan?: ComboPlan;
  opponentPlan?: ComboPlan;
  /** S55: this deck's own list, when the caller gave it — the plan's "by the deck's count" reads it. */
  decklist?: { cardId: string; count: number }[];
  /** ADR-050 softmax temperature; higher = noisier (weak opponents run hot). */
  temperature: number;
  /** S9 Part 3: hold counter/flash mana (journeyman+). Default true.
   * S11 (ADR-060.2): when true, holding is further conditioned on the
   * board-value delta — behind → develop, ahead/even → hold. */
  holdTricks?: boolean;
  /** S11 (ADR-060.3): evaluator constants. Default DEFAULT_CONSTANTS;
   * master carries the weight-search vector. */
  constants?: EvalConstants;
  /** Book 199 (S77): what each card of this seat's list is worth IN THIS MATCHUP, when the caller knows — its rating,
   * lowered where the list's sideboard guide or the shape rules would take it out against this opponent. Read by the
   * discard. Absent: the card's tier prior. */
  cardWorth?: Record<string, number>;
  /** S56: rules switched OFF for this seat, by name ("counter") — the old pilot beside the new one, paired by
   * seed, is how a rule is measured (open:rr --off, counter-probe --off). Never set in play. */
  off?: string[];
  /** S58 (ADR-167): rules ON TRIAL for this seat, by name — a candidate measured beside the pilot before it ships (open:rr --trial). Never set in play. */
  trial?: string[];
}

/** S11 (ADR-060.3): every evaluator constant the weight search may move,
 * gathered in one profile-carried object so two agents with different
 * vectors can share a game (module constants would cross-contaminate). */
export interface EvalConstants {
  weights: Record<Archetype, { ownLife: number; oppLife: number; material: number; hand: number }>;
  keywordBonus: Record<string, number>;
  /** ADR-060.1 deterrence: `weight` scales the best threatened trade; a
   * blocker that merely survives (walls) earns `wallFraction` of a kill. */
  deterrence: { weight: number; wallFraction: number };
  /** ADR-060.2 posture: hold tricks unless behind by more than this (mana units). */
  posture: { behindThreshold: number };
  /** Book 172: the profile's off-switches, carried to the predictor (view-sim) for the rules that live there. */
  off?: readonly string[];
}

export const DEFAULT_TEMPERATURE = 0.35;

/** S11 (ADR-060.3): the vector `pnpm weight-search` found — NOT wired (ADR-061 reverted master to DEFAULT_CONSTANTS); kept as the record of the search
 * (coordinate descent, 80/cell search seed 11000000, verified 300/cell on
 * held-out seed 21000000). Seven moves survived three sweeps: flying 0.7→0.98,
 * double strike 1.2→0.857, haste 0.3→0.42, menace 0.4→0.286, aggro hand
 * 0.25→0.179, midrange material 1.2→2.352 (the big one — searched master
 * trades material far harder with the midrange decks). Deterrence/posture
 * kept at the S11 hand-tuned values (the search did not move them).
 * Journeyman keeps DEFAULT_CONSTANTS.
 *
 * HONEST NUMBERS: held-out (300/cell) this vector is 53.10% vs journeyman;
 * temp-only master (DEFAULT_CONSTANTS) is 53.37% on the same seeds — the
 * search's incremental edge is ZERO (its +1.7 was seed overfit). Kept
 * because the brief ratifies the found vector as master's weights and it is
 * noise-equal; the +8% target needs search over something richer than these
 * constants (2-ply recommendation in the S11 handoff). */
export const MASTER_CONSTANTS: EvalConstants = {
  weights: {
    aggro: { ownLife: 0.1, oppLife: 0.35, material: 1.0, hand: 0.179 },
    midrange: { ownLife: 0.18, oppLife: 0.22, material: 2.352, hand: 0.4 },
    control: { ownLife: 0.25, oppLife: 0.12, material: 1.0, hand: 0.55 },
  },
  keywordBonus: {
    flying: 0.98, menace: 0.286, trample: 0.4, vigilance: 0.3, lifelink: 0.5,
    deathtouch: 0.6, "first strike": 0.5, "double strike": 0.857, haste: 0.42,
    reach: 0.2, hexproof: 0.4, shroud: 0.3, indestructible: 0.8,
  },
  deterrence: { weight: 0.5, wallFraction: 0.4 },
  posture: { behindThreshold: 4 },
};

/** S9 Part 3 (roadmap M4): named difficulty profiles on existing machinery —
 * these are the overworld's difficulty dials. Knobs documented in
 * packages/agents/README.md. */
export type Difficulty = "apprentice" | "journeyman" | "master";

export function difficultyProfile(
  difficulty: Difficulty,
  declared: DeckArchetype,
  opponentDecklist: { cardId: string; count: number }[],
  /** S55 (ADR-161): this seat's own decklist — a plan is matched to it (a deck piloted without it has no plan and
   * plays as before). The opponent's plan is matched from their list, which every caller already gives. */
  ownDecklist?: { cardId: string; count: number }[],
): AiProfile {
  const deckArchetype: Archetype = declared === "combo" ? "midrange" : declared;
  const plan = matchPlan(ownDecklist, PLANS, true), opponentPlan = matchPlan(opponentDecklist, PLANS);
  const base = baseProfile(difficulty, deckArchetype, opponentDecklist);
  return { ...base, ...(plan && difficulty !== "apprentice" ? { plan } : {}), ...(opponentPlan && difficulty !== "apprentice" ? { opponentPlan } : {}), ...(ownDecklist ? { decklist: ownDecklist } : {}) };
}
function baseProfile(difficulty: Difficulty, deckArchetype: Archetype, opponentDecklist: { cardId: string; count: number }[]): AiProfile {
  switch (difficulty) {
    case "apprentice":
      // Runs hot, plays every deck like an aggro deck, never holds mana.
      return { archetype: "aggro", opponentDecklist, temperature: 1.2, holdTricks: false };
    case "journeyman":
      return { archetype: deckArchetype, opponentDecklist, temperature: DEFAULT_TEMPERATURE, holdTricks: true };
    case "master":
      // Low-noise selection (S9: 0.12 beats 0.05 — near-determinism at the
      // top is exploitable). ADR-061: master uses DEFAULT_CONSTANTS — the
      // S11 searched vector's held-out edge was zero, and zero-delta
      // discipline admits no exception; MASTER_CONSTANTS stays exported as
      // the record of that search only.
      return { archetype: deckArchetype, opponentDecklist, temperature: 0.12, holdTricks: true };
  }
}

/** The hand-tuned defaults (S8/S9 lineage) — journeyman's vector. */
export const DEFAULT_CONSTANTS: EvalConstants = {
  /** Per-archetype exchange rates (mana units per unit of each term). */
  weights: {
    aggro: { ownLife: 0.1, oppLife: 0.35, material: 1.0, hand: 0.25 },
    midrange: { ownLife: 0.18, oppLife: 0.22, material: 1.2, hand: 0.4 },
    control: { ownLife: 0.25, oppLife: 0.12, material: 1.0, hand: 0.55 },
  },
  /** Keyword worth, in mana units (evergreen combat/value keywords only). */
  keywordBonus: {
    flying: 0.7, menace: 0.4, trample: 0.4, vigilance: 0.3, lifelink: 0.5,
    deathtouch: 0.6, "first strike": 0.5, "double strike": 1.2, haste: 0.3,
    reach: 0.2, hexproof: 0.4, shroud: 0.3, indestructible: 0.8,
  },
  // S11 measured (200/cell mirrors vs sane, seed 1): profit-based f at
  // weight 0.5 costs −0.8 aggregate vs deterrence-off (68.85→68.05), the
  // human-challenge trade ADR-060 authorizes; gross-value f cost −1.55 and
  // was rejected. wallFraction was insensitive (0.2/0.4/0.6 identical).
  deterrence: { weight: 0.5, wallFraction: 0.4 },
  // S11 measured (E-E 500/cell, seeds 1 & 7001, paired): threshold 4 gains
  // ~+1 on E seat1 (56.5→57.3) with seat0/aggregate flat; thresholds 1–3
  // and 6 were worse or noise. The brief's ~65 band was NOT reached — the
  // remaining E seat1 gap is not in holdTricks (honest plateau, see handoff).
  posture: { behindThreshold: 4 },
};

/** Board value of one battlefield object, from the view's live characteristics.
 * ADR-056: creatures carry their buffs (live stats), so auras and equipment
 * themselves are worth ~0 standing material — an unattached equipment keeps a
 * small salvage value (it can still be equipped later). Other non-creature
 * permanents (mana rocks, global enchantments) keep half-mana standing. */
export function objectValue(
  defs: Map<string, CardDef>,
  o: GameView["battlefield"][number],
  constants: EvalConstants = DEFAULT_CONSTANTS,
): number {
  const def = defs.get(o.cardId);
  const mv = def ? manaValue(parseManaCost(def.manaCost)) : 1;
  if (o.power === null || o.toughness === null) {
    if (def?.subtypes?.includes("Aura")) return 0.05;
    if (def?.subtypes?.includes("Equipment")) return o.attachedTo ? 0.05 : 0.3;
    return Math.max(0.5, mv * 0.5);
  }
  let v = Math.max(0.5, mv);
  // Live P/T above printed (anthems, equipment, counters) is real material.
  const def2 = def;
  const printed = (def2?.power ?? 0) + (def2?.toughness ?? 0);
  v += 0.4 * Math.max(0, o.power + o.toughness - printed);
  // Book 96 (Chris: Clio's depth counters locked the field's board, and nothing valued the lock): live P/T BELOW
  // printed is material lost at the same rate — a debuffed creature is worth less, and lifting the debuff is worth
  // what it gives back. (Damage is not here: the view's toughness is the characteristic, not toughness less damage.)
  v -= 0.4 * Math.max(0, printed - (o.power + o.toughness));
  for (const k of o.keywords) if (!(k === "deathtouch" && o.power <= 0)) v += constants.keywordBonus[k] ?? 0; // book 122: deathtouch without power is no keyword at all
  // A creature that can't do anything much (no power left, no keywords) is worth less — book 96: zero OR LESS.
  if (o.power <= 0) v *= 0.5;
  return Math.max(0.1, v);
}

/** ADR-060.1 deterrence: what one untapped blocker threatens against the
 * opponent's likely attackers — the PROFIT of its best trade (what the kill
 * is worth minus what the blocker gives back if it dies; deathtouch trades
 * with anything, so it profits by the gap it trades up). A creature too
 * valuable to trade deters ~nothing and stays free to attack. A
 * big-toughness wall that merely survives earns the wall fraction. One
 * creature holds back one attack, hence max, not sum. Returns 0 for
 * non-creatures or an empty enemy board. */
export function deterrence(
  defs: Map<string, CardDef>,
  blocker: GameView["battlefield"][number],
  oppCreatures: GameView["battlefield"][number][],
  constants: EvalConstants = DEFAULT_CONSTANTS,
  firstStrike = true,
): number {
  if (blocker.power === null || blocker.toughness === null) return 0;
  const first = (o: GameView["battlefield"][number]) => o.keywords.includes("first strike") || o.keywords.includes("double strike");
  const bv = objectValue(defs, blocker, constants);
  let best = 0;
  for (const a of oppCreatures) {
    if (a.power === null || a.toughness === null) continue;
    // (book 122: deathtouch needs damage dealt — a creature shrunk to no power trades with nothing)
    const kills = (blocker.keywords.includes("deathtouch") && blocker.power > 0) || blocker.power >= a.toughness;
    // Book 128: a first striker that kills is not struck back (CR 510.4) — a Collared Archer holds off an Elder whole.
    const dies = ((a.keywords.includes("deathtouch") && a.power > 0) || a.power >= blocker.toughness) && !(firstStrike && kills && first(blocker) && !first(a));
    const walls = blocker.toughness > a.power && !(a.keywords.includes("deathtouch") && a.power > 0);
    const v = kills
      ? Math.max(0, objectValue(defs, a, constants) - (dies ? bv : 0))
      : walls
        ? constants.deterrence.wallFraction * objectValue(defs, a, constants)
        : 0;
    if (v > best) best = v;
  }
  return constants.deterrence.weight * best;
}

/** S29's mill pricing (book 37), factored out in S31 so the attack planner and the ability predictor
 * price the Traumatizer's trigger with the same curve: mill is damage against the library — each card
 * worth more as the library shortens (the square of the fraction milled), emptying it a win the way
 * lethal damage is. `before` is the library size the mill hits. */
export function millValue(n: number, before: number): number {
  if (n <= 0) return 0;
  const b = Math.max(0, before);
  const lib = Math.max(0, b - n);
  const frac = Math.min(1, n / Math.max(1, b));
  return 0.3 * n + 4 * frac * frac + (lib === 0 && b > 0 ? 12 : 0);
}

/** S31 (R-094, the Traumatizer — ADR-107): how many cards a point of damage to a player by one of
 * `player`'s CREATURES mills, summed over `player`'s controller-wide mill observers (each Traumatizer
 * is "twice"; two stack additively). Read off the vocabulary — a DEALS_DAMAGE_TO_PLAYER trigger with
 * controller:"you" + type Creature and a mill of {ref: eventDamage, times} — so a future "creatures you
 * control" observer prices the same way. */
export function millPerDamage(view: GameView, defs: Map<string, CardDef>, player: number): number {
  let per = 0;
  for (const o of view.battlefield) {
    if (o.controller !== player) continue;
    for (const a of defs.get(o.cardId)?.abilities ?? []) {
      if (a.kind !== "triggered" || a.event !== "DEALS_DAMAGE_TO_PLAYER") continue;
      const c = a.condition ?? {};
      if (c.controller !== "you" || !(c.type ?? []).includes("Creature") || (c.source ?? "self") === "self") continue;
      for (const e of a.effects) {
        if (e.type !== "mill" || typeof e.count !== "object" || e.count.ref !== "eventDamage") continue;
        if (e.who !== "eventPlayer" && e.who !== "opponent") continue;
        per += e.count.times ?? 1;
      }
    }
  }
  return per;
}

/** S28's Unearth valuation, factored out in S31 (book 47/48): what a creature CARD is worth brought back
 * to the battlefield — its mana value, its size, an ETB. Used by the graveyard-search chooser (Buried
 * Alive), the reanimation target predictor (Zombify/Unearth), the trigger-target chooser and the cast
 * trigger's credit (the Artisan), so the Artisan outranks the Serra outranks the Aristocrat everywhere. */
export function reanimationWorth(d: CardDef | undefined): number {
  if (!d || !d.types.includes("Creature")) return 0;
  return Math.max(0.5, manaValue(parseManaCost(d.manaCost))) + 0.2 * ((d.power ?? 0) + (d.toughness ?? 0)) + (d.abilities?.some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD") ? 0.8 : 0);
}

/** A permanent's drain on a creature's death ("whenever a creature dies, target opponent loses N life"): N, else 0. */
const deathDrain = (d: CardDef | undefined): number =>
  (d?.abilities ?? []).reduce((n, a) => n + (a.kind === "triggered" && a.event === "DIES" && (a.condition as { source?: string } | undefined)?.source === "any"
    ? a.effects.reduce((m, e) => m + (e.type === "loseLife" && typeof e.amount === "number" ? e.amount : 0), 0) : 0), 0);

/** Post-S54 (book 99; Chris — the Usher mirror, found by the field): a LEGENDARY creature whose enter trigger returns
 * a creature card from a graveyard to the battlefield, and which drains on a creature's death, LOOPS with a second
 * copy of itself: the copy returns, the legend rule puts one of the two in the graveyard (it dies — the drain), and
 * the newcomer's trigger returns it again, until the opponent is dead. So a reanimation that brings `d` back is worth
 * the game when a second copy stands on our battlefield or lies in a graveyard its trigger reaches — as long as our
 * drain per death beats the opponent's (a loop that gains nothing never ends). Both copies are on the battlefield at
 * each death, so ours counts twice (measured: 4 life a pass with the Usher; 2 net against an opposing Usher).
 * `exceptId` is the candidate itself. */
export const LOOP_WORTH = 50;
/** S61 (book 124): a loop that gains us life and does not hurt them is worth a few passes, not the game. */
export const LOOP_GAIN_WORTH = 25;
type LifeEffect = { type: string; amount?: number | string; who?: string };
const lifeOf = (effects: readonly unknown[], type: "loseLife" | "gainLife") => (effects as LifeEffect[]).reduce((n, e) => n + (e.type === type && typeof e.amount === "number" ? e.amount : 0), 0);
/** S61 (book 124; the Hearth game that never ended — an Usher returning the Usher into three opposing Blood Artists,
 * a Soul Warden giving the difference back). What ONE PASS of a legend's loop does to each life total: a creature
 * dies (the legend rule) and a creature enters (the copy returned). Every permanent's "whenever a creature dies" and
 * "whenever another creature enters" is read — the life it takes from the other side and the life it gives its own —
 * on both sides; the legend itself counts twice on ours (both copies stand at each death). Null when `d` does not
 * loop or no second copy is in reach. `exceptId` is the candidate itself. */
export function legendLoopNet(view: GameView, defs: Map<string, CardDef>, d: CardDef | undefined, exceptId?: string): { us: number; them: number } | null {
  if (!d || !d.types.includes("Creature") || !d.supertypes?.includes("Legendary")) return null;
  const etb = (d.abilities ?? []).find((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && a.effects.some((e) => e.type === "returnFromGraveyard" && e.to === "battlefield" && e.target !== undefined));
  if (!etb || etb.kind !== "triggered" || deathDrain(d) <= 0) return null;
  const me = view.you, opp = (1 - me) as 0 | 1;
  const yards = etb.targets?.[0]?.who === "any" ? [me, opp] : [me];
  const second = view.battlefield.some((o) => o.controller === me && o.cardId === d.id && o.id !== exceptId)
    || yards.some((p) => view.graveyardObjects[p as 0 | 1].some((g) => g.cardId === d.id && g.objectId !== exceptId));
  if (!second) return null;
  const life: [number, number] = [0, 0]; // by player: the change a pass makes
  const read = (x: CardDef | undefined, controller: 0 | 1, times: number) => {
    for (const a of x?.abilities ?? []) {
      if (a.kind !== "triggered") continue;
      const c = a.condition as { source?: string; controller?: string } | undefined;
      // the legend is OUR creature: it dies on our side and its copy enters on our side
      const sees = c?.controller === undefined || c.controller === "any" || (c.controller === "you" ? controller === me : c.controller === "opponent" ? controller !== me : false);
      const dies = a.event === "DIES" && (c?.source === "any" || c?.source === "other") && sees;
      const enters = a.event === "ENTERS_BATTLEFIELD" && c?.source === "other" && sees;
      if (!dies && !enters) continue;
      life[controller] = life[controller]! + times * lifeOf(a.effects, "gainLife");
      life[1 - controller] = life[1 - controller]! - times * lifeOf(a.effects, "loseLife");
    }
  };
  read(d, me, 2); // both copies at each death; the copy's own enter trigger is the return, not a life change
  for (const o of view.battlefield) if (!(o.controller === me && o.cardId === d.id)) read(defs.get(o.cardId), o.controller, 1);
  return { us: life[me]!, them: life[opp]! };
}
/** Book 99 as it stood before S61 (the switch "loopnet" off): our drain a death against theirs, lifegain unread. */
export function legendLoopWorth99(view: GameView, defs: Map<string, CardDef>, d: CardDef | undefined, exceptId?: string): number {
  if (!legendLoopNet(view, defs, d, exceptId) || !d) return 0;
  const me = view.you, opp = (1 - me) as 0 | 1;
  const ours = 2 * deathDrain(d) + view.battlefield.reduce((n, o) => n + (o.controller === me && o.cardId !== d.id ? deathDrain(defs.get(o.cardId)) : 0), 0);
  const theirs = view.battlefield.reduce((n, o) => n + (o.controller === opp ? deathDrain(defs.get(o.cardId)) : 0), 0);
  return ours > theirs ? LOOP_WORTH : -LOOP_WORTH;
}
/** What a legend's loop is worth (book 99, re-read in S61 as book 124): the game when each pass takes life from them
 * and we outlast it; a few passes' worth when it only gains us more than it gains them (it never ends — the agent
 * stops it); a loss when it helps them more than us, or kills us first. */
export function legendLoopWorth(view: GameView, defs: Map<string, CardDef>, d: CardDef | undefined, exceptId?: string): number {
  const net = legendLoopNet(view, defs, d, exceptId);
  if (!net) return 0;
  const me = view.you, opp = (1 - me) as 0 | 1;
  if (net.them < 0) {
    if (net.us >= 0) return LOOP_WORTH;
    const theirPasses = Math.ceil(view.life[opp] / -net.them), ourPasses = Math.ceil(view.life[me] / -net.us);
    return theirPasses < ourPasses ? LOOP_WORTH : -LOOP_WORTH; // both bleed: they must die first
  }
  return net.us > net.them ? LOOP_GAIN_WORTH : -LOOP_WORTH;
}

export function evaluate(view: GameView, profile: AiProfile, defs: Map<string, CardDef>): number {
  const C = profile.constants ?? DEFAULT_CONSTANTS;
  const w = C.weights[profile.archetype];
  const me = view.you;
  const opp = me === 0 ? 1 : 0;

  // Terminal states dominate everything.
  if (view.life[opp] <= 0) return 1000;
  if (view.life[me] <= 0) return -1000;

  const mine = view.battlefield.filter((o) => o.controller === me);
  const theirs = view.battlefield.filter((o) => o.controller === opp);

  // (S9 Part 0.4: the S8 sweeper-risk dampener is removed — no measured
  // effect in any ladder table. A future risk model is a measured re-add.)
  let ownMaterial = 0;
  for (const o of mine) ownMaterial += objectValue(defs, o, C);
  let oppMaterial = 0;
  for (const o of theirs) oppMaterial += objectValue(defs, o, C);

  // ADR-060.1: untapped own creatures that threaten a profitable block are
  // worth keeping home. The attack sim debits the same term per attacker, so
  // "hold the deathtoucher" and "swing anyway" finally price differently.
  const oppCreatures = theirs.filter((o) => o.power !== null && !o.keywords.includes("defender")); // S30: a Wall threatens no attack
  let deter = 0;
  if (oppCreatures.length > 0) {
    for (const o of mine) if (!o.tapped) deter += deterrence(defs, o, oppCreatures, C, !profile.off?.includes("equiphost"));
  }

  // S31 (R-094, the Traumatizer): a controller-wide mill engine is worth the mill its side's
  // attackers threaten — per point of power on the board, at the per-card base rate — so the
  // Traumatizer is cast ahead of a second Crab when the board has attackers, and a counter is
  // spent to keep it. Symmetric: theirs debits the same.
  let engine = 0;
  for (const side of [me, opp] as const) {
    const per = millPerDamage(view, defs, side);
    if (per === 0) continue;
    let power = 0;
    for (const o of side === me ? mine : theirs) if (o.power !== null && !o.keywords.includes("defender")) power += o.power;
    engine += (side === me ? 1 : -1) * per * power * 0.3;
  }

  return (
    w.material * (ownMaterial - oppMaterial) +
    w.ownLife * view.life[me] +
    w.oppLife * (view.startingLife - view.life[opp]) +
    w.hand * (view.hand.length - view.opponentHandCount) +
    deter +
    engine
  );
}
