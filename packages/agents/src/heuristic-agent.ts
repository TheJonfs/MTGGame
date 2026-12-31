import { NullLog, SeededRng } from "@shandalar/core";
import { parseManaCost, manaValue, cardColors, type CardDef, type Effect, type ResolvedTarget } from "@shandalar/cards";
import type { Action, ActionRequest, Agent, GameView, PlayerId } from "@shandalar/engine";
import { preferSide, targetSide, classifyEffects, effectsForAction, ptSign } from "./effect-classification.js";
import { DEFAULT_CONSTANTS, deterrence, evaluate, legendLoopWorth, legendLoopWorth99, LOOP_GAIN_WORTH, LOOP_WORTH, millPerDamage, millValue, objectValue, reanimationWorth, type AiProfile, type EvalConstants } from "./evaluator.js";
import { predictAction, exchangeStaticsGain, setSimLibrary, setSimTheirLibrary, bounceColorChoice } from "./view-sim.js";
import { viewAbilityAt } from "./granted-view.js";
import { PlanPlay } from "./plan-play.js";
import { countersWhat, holdChance, isFast, isFlashBody, openThreat, type OpenThreat } from "./open-threat.js";
import { payableBy, reserveTaps, type ManaSource, type Tap } from "./reserve.js";
/** S56 (book 108): what a held counter is worth on OUR turn, as a multiple of the S9 hold bonus — a control deck's
 * plan is the counter (measured: the Locks +2 to +3 points and the Undertow +3 to +6 at 2–8, nothing for the Depths;
 * a midrange list holding four gains nothing at any multiple, so it keeps the old weight). */
/** S79 Part 2: the least an ambush must add to the block plan; what it must add when the body is a held counter (or would strand one); what the Forerunner's two tokens weigh beside its fight. */
/** S79 Part 3: the least chance of a counter worth reading; what a turn's delay costs a spell; the least step between two scores (the softmax). */
const OPEN_MANA = { least: 0.15, delay: 0.3, margin: 0.6 } as const;
/** S79 Part 4: how often a flash body that is held and pays is put in front of an attack it is good against. */
const FLASH_BLOCKS = 0.7;
const AMBUSH_FLOOR = 0.5, AMBUSH_OVER_COUNTER = 3, AMBUSH_TOKENS = 1.5;
const HOLD_ON_OUR_TURN = { control: 3, other: 1 } as const;
/** S58 (book 112): the life at which an aggro deck's burn goes at the face. */
const AGGRO_REACH = 12;
/** S68 (Part 3, book 145): the life the Witch keeps above the board's reach and the burn seen when it draws early. */
const WITCH_CUSHION = 6;
/** S58 (book 113): the life a deck keeps, paying life for cards, against a list with eight or more burn spells. */
const BURN_FLOOR = 10;
/** Book 114: a self-fight mode that costs the fighter is taken for a creature worth at least this (two tokens' worth and the body). */
const FIGHT_FLOOR = 2.5;
/** Book 121: a two-on-one block is taken when the exchange is worth at least this (a pair costs two blockers' other uses). */
const GANG_MARGIN = 0.5;
/** Book 116: the opposing power a spend of depth counters may give back. */
const CLIO_SLACK = 2;
/** Book 117: one-for-one removal waits for a creature worth this. */
const REMOVAL_FLOOR = 2;
import { simulateCombat, viewCreatures, type SimObject } from "./combat-sim.js";

/** Book 209: what a point of extra return damage costs an attack, by archetype (mutable for the measuring scripts only). */
export const RETURN_SWING: Record<"aggro" | "midrange" | "control", number> = { aggro: 0.3, midrange: 0.3, control: 0.3 };

/**
 * HeuristicAgent v1 (S8 brief Parts 1–2; ADR-049..051): evaluator-scored
 * action policy with simulated combat and softmax selection (ADR-050).
 *
 * - Priority actions are scored by predicting the resulting view (view-sim)
 *   and evaluating it; consequences a view copy can't express contribute
 *   score adjustments instead. Pass holds counterspell mana when the known
 *   opponent list still threatens (ADR-051).
 * - Attacks are chosen by greedy set construction, each candidate set played
 *   out against the opponent's greedy best-response blocks using the
 *   engine's real assignment/dealing functions on a throwaway state
 *   (combat-sim — the one seam where the agent runs engine code forward).
 * - Blocks use the same greedy per-creature construction, plus chump blocks
 *   only under lethal threat.
 * - Selection is softmax over scores at the profile's temperature on the
 *   agent PRNG (ADR-015): near-ties are coin flips, clear gaps near-certain.
 *
 * Known-dumb moves are pinned by the book-of-shame suite (score-ordering
 * assertions, noise-immune per ADR-050).
 */
export class HeuristicAgent implements Agent {
  private readonly rng: SeededRng;
  /** Attack-set sim memo (S9 Part 0.2): successive declareAttacker requests in
   * one combat re-derive the same greedy plan, re-simulating identical sets.
   * The board is stable during declarations (taps land at commit), so keying
   * by turn + set + life is sound; cleared each new turn. */
  private simMemo = new Map<string, number>();
  private simMemoTurn = -1;
  /** S22 (A10 word 4, the pin-17 family): picks already made in the CURRENT any-number cast loop.
   * Reset by any non-loop request (the SanePolicy per-instance-memory precedent). */
  private variablePicks = 0;

  constructor(
    seed: number,
    private readonly defs: Map<string, CardDef>,
    private readonly profile: AiProfile,
  ) {
    this.rng = new SeededRng(seed, new NullLog());
    this.plans = new PlanPlay({ profile, defs, def: (id) => this.def(id), mv: (id) => this.mv(id), offered: () => this.offered, actionEffects: (v, a) => this.actionEffects(v, a) });
  }

  /** S61 (book 124): the passes of a legend's loop this turn — an enter trigger of card X aimed at a copy of X in a graveyard. */
  private loopTurn = -1;
  private loopPasses = 0;
  /** How many passes a loop that only gains us life is run for (the engine draws a turn of a thousand resolutions that hurt nobody). */
  static readonly LOOP_GAIN_PASSES = 10;
  /** Book 124 (S61; the probe: of some 2,900 loops in 24,000 games all but a handful killed — and eight ran to the
   * engine's draw, each gaining us life a pass and costing them none). A legend's loop is priced by what a pass does to
   * BOTH life totals, lifegain read (evaluator.legendLoopWorth); and a loop that only gains is stopped after
   * LOOP_GAIN_PASSES — the return is aimed elsewhere, where there is an elsewhere. Off ("loopnet"): book 99's read. */
  loopWorth(view: GameView, d: CardDef | undefined, exceptId?: string): number {
    if (this.profile.off?.includes("loopnet")) return legendLoopWorth99(view, this.defs, d, exceptId);
    const w = legendLoopWorth(view, this.defs, d, exceptId);
    return w === LOOP_GAIN_WORTH && view.turn === this.loopTurn && this.loopPasses >= HeuristicAgent.LOOP_GAIN_PASSES ? -LOOP_WORTH : w;
  }
  async chooseAction(view: GameView, request: ActionRequest): Promise<Action> {
    const a = await this.decide(view, request);
    if (a.type === "chooseTriggerTargets" && request.source) {
      const t = a.targets[0], yard = t?.kind === "object" ? [...view.graveyardObjects[0], ...view.graveyardObjects[1]].find((g) => g.objectId === t.id) : undefined;
      if (yard && yard.cardId === request.source.cardId) { if (view.turn !== this.loopTurn) { this.loopTurn = view.turn; this.loopPasses = 0; } this.loopPasses += 1; }
    }
    return a;
  }
  private async decide(view: GameView, request: ActionRequest): Promise<Action> {
    if (request.purpose !== "chooseVariableTarget") this.variablePicks = 0; // the loop ended (or never started)
    switch (request.purpose) {
      case "mulligan":
        return this.mulliganChoice(view, request);
      case "bottomCards":
        return this.lowestValueCard(view, request, "bottomCard");
      case "chooseName":
        return this.nameChoice(view, request);
      case "chooseUntap": { // post-S77 (R-139, Snap): our own tapped land, or stop — never theirs
        const mine = request.actions.find((a) => a.type === "untapLand" && view.battlefield.some((b) => b.id === a.objectId && b.controller === view.you));
        return mine ?? request.actions.find((a) => a.type === "declineOptional") ?? request.actions[0]!;
      }
      case "putLand": // book 215 (R-144, Gaea's Touch): a land the turn's drop did not pay for
        return request.actions.find((a) => a.type === "putLand") ?? request.actions[0]!;
      case "chooseColor": { // post-S77 (R-137, Wash Out): the colour whose return swings the board most our way
        const { color } = bounceColorChoice(view, this.defs, this.C, view.you);
        return request.actions.find((a) => a.type === "chooseColor" && a.color === color) ?? request.actions[0]!;
      }
      case "discard":
        return this.lowestValueCard(view, request, "discard");
      case "priority":
        return this.priorityChoice(view, request);
      case "declareAttacker":
        return await this.attackChoice(view, request);
      case "declareBlocker":
        return this.blockChoice(view, request);
      case "chooseSacrifice":
        return this.sacrificeChoice(view, request);
      case "legendRule":
        return this.legendKeepChoice(view, request);
      case "chooseTarget":
        return this.targetChoice(view, request);
      case "optionalTrigger":
        // S40 (the Bailiff, book 57): a "may" whose harm points only at OUR side is declined — the self-bounce
        // of an ETB creature is a line the evaluator cannot price, so it is never taken.
        if (this.optionalHarmsOnlyUs(view, request.source)) return request.actions.find((a) => a.type === "declineOptional") ?? request.actions[0]!;
        if (request.source && this.paidDrawBlocksCast(view, request.source.cardId)) return request.actions.find((a) => a.type === "declineOptional") ?? request.actions[0]!;
        return request.actions.find((a) => a.type === "acceptOptional") ?? request.actions[0]!;
      case "searchLibrary":
        return this.searchChoice(view, request);
      case "chooseAttachHost": // post-S65 (R-114): an Aura entering without being cast
        return this.attachHostChoice(view, request);
      case "chooseMode":
        return this.modeChoice(view, request);
      case "discardCost":
        return this.lowestValueCard(view, request, "discard");
      case "putOnTop":
        // S28 (Brainstorm): put back the two lowest-valued cards — lands first once the mana is
        // comfortable (≥ 4 lands between play and hand). Not Legacy-grade Brainstorm; that's fine.
        return this.putOnTopChoice(view, request);
      case "entersChoice":
        return this.entersChoice(view, request);
      // S46 (Ponder): the top three by the hand's needs, and the shuffle only when all three are poor.
      case "orderTop":
        return this.orderTopChoice(view, request);
      case "mayShuffle":
        return this.mayShuffleChoice(view, request);
      // S22 (A10) — the new cost/fork/loop requests:
      case "chooseBounceCost":
        return this.bounceCostChoice(view, request);
      case "chooseTapCost":
        return this.tapCostChoice(view, request);
      case "chooseVariableTarget":
        return this.variableTargetChoice(view, request);
      case "unlessPay":
        return this.unlessPayChoice(view, request);
      default:
        return request.actions[0]!;
    }
  }

  /** Post-S71a (Correspondence; Chris: the study ran slowly): an exchange's casts are never weighed between two permanents
   * one player controls (it does nothing — R-126), nor in both orders (the exchange is symmetric, and so is sharing a
   * type) — the enumeration was every ordered pair of permanents sharing a type, lands included. Of the cross-side
   * pairs left, only the EXCHANGE_KEEP best by the exchange's own price (view-sim's: what we gain less what we give,
   * nothing for a borrowed one) go on to be scored in full. */
  private pruneExchanges(view: GameView, actions: Action[]): Action[] {
    const EXCHANGE_KEEP = 3;
    const priced = new Map<Action, { group: string; gain: number }>();
    const seen = new Set<string>();
    const out = actions.filter((a) => {
      if (a.type !== "castSpell" || !a.targets || a.targets.length < 2) return true;
      const d = this.def(view.hand.find((c) => c.objectId === a.objectId)?.cardId ?? "");
      const effects = d?.modes ? [] : d?.spellEffect ?? [];
      if (effects.length !== 1 || effects[0]!.type !== "exchangeControl") return true;
      const ex = effects[0]!;
      const ta = a.targets[ex.targets[0]], tb = a.targets[ex.targets[1]];
      if (ta?.kind !== "object" || tb?.kind !== "object") return true;
      const oa = view.battlefield.find((o) => o.id === ta.id), ob = view.battlefield.find((o) => o.id === tb.id);
      if (!oa || !ob) return true;
      if (oa.controller === ob.controller) return false;
      const group = `${a.objectId}|${a.x ?? ""}`, k = `${group}|${[ta.id, tb.id].sort().join("|")}`;
      if (seen.has(k)) return false;
      seen.add(k);
      const mine = oa.controller === view.you ? oa : ob, theirs = mine === oa ? ob : oa;
      // (book 172: the statics the swap moves are in the price here too — the prune kept three Nighthawks and cut Clio)
      priced.set(a, { group, gain: objectValue(this.defs, theirs, this.C) - (mine.controlUntilEndOfTurn ? 0 : objectValue(this.defs, mine, this.C)) + exchangeStaticsGain(view, oa.id, ob.id, this.defs, this.C) });
      return true;
    });
    if (priced.size === 0) return out;
    const keep = new Set<Action>();
    const groups = new Map<string, Action[]>();
    for (const [a, p] of priced) groups.set(p.group, [...(groups.get(p.group) ?? []), a]);
    for (const list of groups.values()) list.sort((x, y) => priced.get(y)!.gain - priced.get(x)!.gain).slice(0, EXCHANGE_KEEP).forEach((a) => keep.add(a));
    return out.filter((a) => !priced.has(a) || keep.has(a));
  }

  private def(cardId: string): CardDef | undefined {
    return this.defs.get(cardId);
  }

  private cMemo: EvalConstants | null = null;
  private get C(): EvalConstants {
    if (!this.profile.off?.length) return this.profile.constants ?? DEFAULT_CONSTANTS;
    return (this.cMemo ??= { ...(this.profile.constants ?? DEFAULT_CONSTANTS), off: this.profile.off }); // book 172: the predictor reads the offs
  }

  private mv(cardId: string): number {
    const d = this.def(cardId);
    return d ? manaValue(parseManaCost(d.manaCost)) : 0;
  }

  // ---------- Openers (the sane floor's rules — no evaluation needed here) ----------

  private mulliganChoice(view: GameView, request: ActionRequest): Action {
    const keep = request.actions.find((a) => a.type === "keepHand");
    const mull = request.actions.find((a) => a.type === "mulligan");
    if (!keep || !mull) return request.actions[0]!;
    const effective = 7 - view.mulliganCount;
    const lands = view.hand.filter((c) => this.def(c.cardId)?.types.includes("Land")).length;
    // S72 Part 3 (the mulligan read, `moxkeep`): a mana artifact (a Mox, the Lotus — a noncreature artifact that makes
    // mana) is a source for the low bound — one land and a Mox is two sources. Chris kept 37 such hands the rule sent
    // back, across 19 runs, and won 35 of those games. Off: "moxkeep". A land is still required; the high bound stays lands only.
    const arts = this.profile.off?.includes("moxkeep") ? 0 : view.hand.filter((c) => { const d = this.def(c.cardId); return !!d && d.types.includes("Artifact") && !d.types.includes("Creature") && (d.abilities ?? []).some((a) => a.kind === "activated" && a.effects.some((e) => e.type === "addMana")); }).length;
    const sources = lands + arts, enough = sources >= 2 && (lands >= 1 || arts === 0);
    // Book 191 (`fivesource`; Chris, post-S74 — his Corona finals: Emerald Snakes kept a five with no land and never
    // played a card): the hand the rule would keep because it is small still goes back when it holds no PERMANENT mana
    // source — a land, or a mana artifact that is not sacrificed for its mana (a Mox; not the Lotus). Off: "fivesource".
    const lasting = view.hand.filter((c) => { const d = this.def(c.cardId); return !!d && d.types.includes("Artifact") && !d.types.includes("Creature") && (d.abilities ?? []).some((a) => a.kind === "activated" && !a.cost?.sacrifice && a.effects.some((e) => e.type === "addMana")); }).length;
    const sourceless = !this.profile.off?.includes("fivesource") && lands + lasting === 0;
    const keepIt = effective <= 5 ? !sourceless : effective === 7 ? enough && lands <= 5 : enough;
    return keepIt ? keep : mull;
  }

  private putOnTopChoice(view: GameView, request: ActionRequest): Action {
    const me = view.you;
    const landsInPlay = view.battlefield.filter((o) => o.controller === me && this.def(o.cardId)?.types.includes("Land")).length;
    const landsInHand = view.hand.filter((c) => this.def(c.cardId)?.types.includes("Land")).length;
    if (landsInPlay + landsInHand >= 4) {
      const land = request.actions.find((a) => a.type === "putOnTop" && this.def(view.hand.find((c) => c.objectId === a.objectId)?.cardId ?? "")?.types.includes("Land"));
      if (land) return land;
    }
    return this.lowestValueCard(view, request, "putOnTop");
  }

  private lowestValueCard(view: GameView, request: ActionRequest, type: "bottomCard" | "discard" | "putOnTop"): Action {
    const cardOf = new Map(view.hand.map((c) => [c.objectId, c.cardId]));
    // S19 round 2: a caster-chooses discard (Duress) picks from the OPPONENT's revealed hand — card
    // identity comes from the request payload, and the ranking flips: take their BEST, not our worst.
    for (const r of request.revealed ?? []) if (!cardOf.has(r.objectId)) cardOf.set(r.objectId, r.cardId);
    const candidates = request.actions.filter((a) => a.type === type) as { type: string; objectId: string }[];
    if (candidates.length === 0) return request.actions[0]!;
    if (type === "discard" && candidates.some((c) => !view.hand.some((h) => h.objectId === c.objectId))) {
      const best = [...candidates].sort((a, b) => this.mv(cardOf.get(b.objectId) ?? "") - this.mv(cardOf.get(a.objectId) ?? "") || a.objectId.localeCompare(b.objectId));
      return best[0]! as Action;
    }
    if (type === "discard" && !this.profile.off?.includes("discardworth")) return this.discardChoice(view, candidates, cardOf) as Action;
    const lands = view.hand.filter((c) => this.def(c.cardId)?.types.includes("Land")).length;
    const ranked = [...candidates].sort((a, b) => {
      const ca = cardOf.get(a.objectId) ?? "";
      const cb = cardOf.get(b.objectId) ?? "";
      const landA = this.def(ca)?.types.includes("Land") ? 1 : 0;
      const landB = this.def(cb)?.types.includes("Land") ? 1 : 0;
      // Bottoming (sane's rule): ditch expensive spells first, keep lands —
      // unless we're flooding (5+ lands), then lands go first.
      // S50 (book 91, Seasoned Pyromancer): our OWN discard gives up a land first once the mana is comfortable —
      // five or more lands between the battlefield and the hand (Brainstorm's line, S28).
      const boardLands = view.battlefield.filter((o) => o.controller === view.you && this.def(o.cardId)?.types.includes("Land")).length;
      const landFirst = type === "discard" && (lands >= 4 || lands + boardLands >= 5) ? -1 : 1;
      if (landA !== landB) return (landA - landB) * landFirst;
      const mvDiff = this.mv(cb) - this.mv(ca);
      if (mvDiff !== 0) return mvDiff;
      return ca.localeCompare(cb);
    });
    return ranked[0]! as Action;
  }

  /** Book 199 (`discardworth` — concerns 107 and 110, the S76 counts: the Reeve list discarded the Reeve 35 times and
   * Control Magic 34; Seasoned Pyromancer discarded Char 64 times and removal 109 more, 47 times with a land in hand —
   * the rule threw away the highest mana value first): our own discard, in this order —
   *   1. a land the hand does not need: our lands in play are at or above the dearest card we hold, or two more lands
   *      stay in hand (or the mana is comfortable by book 91's count: five lands between hand and play);
   *   2. a further copy of a legend we already control or hold;
   *   3. the card worth least IN THIS MATCHUP — `profile.cardWorth` where the caller gave it (the rating, lowered where
   *      the list's guide or the shape rules take the card out against this opponent), else its tier prior. Never by
   *      cost alone: among equals a card we hold twice goes before one we hold once, then the one further from castable.
   * A land the hand does need is kept until only lands are left. Seasoned Pyromancer's discard, a discard cost and the
   * cleanup step all come here. Off: "discardworth" (the old order). Exposed for the book. */
  discardChoice(view: GameView, candidates: { type: string; objectId: string }[], cardOf: Map<string, string>): { type: string; objectId: string } {
    const idOf = (a: { objectId: string }) => cardOf.get(a.objectId) ?? "", defOf = (a: { objectId: string }) => this.def(idOf(a));
    const isLand = (a: { objectId: string }) => !!defOf(a)?.types.includes("Land");
    const handLands = view.hand.filter((c) => this.def(c.cardId)?.types.includes("Land")).length;
    const boardLands = view.battlefield.filter((o) => o.controller === view.you && this.def(o.cardId)?.types.includes("Land")).length;
    const dearest = Math.max(0, ...view.hand.filter((c) => !this.def(c.cardId)?.types.includes("Land")).map((c) => this.mv(c.cardId)));
    const copies = (cardId: string) => view.hand.filter((c) => c.cardId === cardId).length;
    const byName = (x: { objectId: string }, y: { objectId: string }) => idOf(x).localeCompare(idOf(y)) || x.objectId.localeCompare(y.objectId);
    const landCands = candidates.filter(isLand);
    if (landCands.length > 0 && (boardLands >= dearest || handLands >= 3 || handLands + boardLands >= 5)) {
      // the land least missed: one we hold another copy of, then a basic, then one that only makes mana
      const plain = (a: { objectId: string }) => ((defOf(a)?.abilities ?? []).every((ab) => ab.kind === "activated" && ab.effects.every((e) => e.type === "addMana")) ? 0 : 1);
      return [...landCands].sort((x, y) => copies(idOf(y)) - copies(idOf(x)) || plain(x) - plain(y) || byName(x, y))[0]!;
    }
    const spells = candidates.filter((a) => !isLand(a));
    if (spells.length === 0) return [...candidates].sort(byName)[0]!;
    const legendSpare = spells.filter((a) => { const d = defOf(a); return !!d && (d.supertypes ?? []).includes("Legendary") && (copies(d.id) >= 2 || view.battlefield.some((o) => o.controller === view.you && o.cardId === d.id)); });
    if (legendSpare.length > 0) return [...legendSpare].sort(byName)[0]!;
    const PRIOR: Record<string, number> = { "1": 1.0, "2": 1.5, "3": 2.0, R: 2.5 };
    const worth = (a: { objectId: string }) => { const d = defOf(a); return this.profile.cardWorth?.[idOf(a)] ?? (d ? PRIOR[String((d as { shopTier?: unknown }).shopTier)] ?? 2.5 : 0); };
    const far = (a: { objectId: string }) => Math.max(0, this.mv(idOf(a)) - boardLands - handLands); // turns from castable, at a land a turn
    return [...spells].sort((x, y) => worth(x) - worth(y) || copies(idOf(y)) - copies(idOf(x)) || far(y) - far(x) || byName(x, y))[0]!;
  }

  // ---------- Priority: score → softmax ----------

  /** S45 follow-up (Chris: the AI could not see summoning sickness): can OUR permanent act this turn — attack or pay a
   * {T} cost? Untapped and not summoning-sick (the view's flag is the engine's rule: entered this turn, no haste). Used
   * for our own attack and tap READINESS only — a sick creature still blocks, and the opponent's sick creatures still
   * threaten their next turn, so the blocker and threat readers keep "untapped". */
  private canActNow(o: GameView["battlefield"][number]): boolean {
    return !o.tapped && !o.summoningSick;
  }

  /** Exposed for the book-of-shame suite: the score one action would get. */
  scorePriorityAction(view: GameView, action: Action): number {
    setSimLibrary(this.remainingLibrary(view)); // book 175: what a search onto the battlefield can find
    setSimTheirLibrary(this.profile.off?.includes("bribery") || !this.profile.opponentDecklist.length ? null : this.profile.opponentDecklist.map((e) => e.cardId)); // book 217
    if (action.type === "pass") {
      return evaluate(view, this.profile, this.defs) + this.counterHoldBonus(view) + this.flashHoldBonus(view);
    }
    if (action.type === "tapForMana") return -Infinity; // never standalone
    // S13 (Chris's playtest: apprentice cast Blaze for X=0 on turn one): an
    // X-cost spell or ability at X=0 spends the card/mana for nothing in this
    // pool — never a play, at any temperature (softmax noise had been
    // coin-flipping a 0.25-point gap at apprentice's 1.2).
    // (Post-S69, book 151: not a noncreature permanent with an ability that does not read X — the Massacre at X=0 is
    // its drain engine, cast without the sweep.)
    if ((action as { x?: number }).x === 0 && this.hasXCost(view, action) && !this.xFreePermanent(view, action) && !this.xCeilingTarget(view, action)) return -Infinity;
    // S15 v1: a choice-bearing mana ability (Lotus) is never activated
    // proactively — the view-sim can't price floating mana, and popping the
    // Lotus for nothing is the classic blunder. (Lotus is prize-only; a human
    // holds it, the AI essentially never will.)
    // S26 (the Mirror's honesty — mirror-sim showed the reflection WEAKER with the Lotus than
    // without: a dead card in 41): a choice-bearing mana ability is a BURST like Dark Ritual —
    // popped only when its three mana of the chosen colour enable a cast this step that we
    // couldn't otherwise pay, and only in the colour that cast wants. Every other colour, and
    // every idle window, stays at -Infinity (the S15 blunder guard holds).
    if (this.landPutIdle(view, action)) return -Infinity; // book 215
    const burst = this.manaBurst(view, action);
    // S55 (book 103): a combo list's fuel answers to its plan first — a Ritual that would enable only a fair card stays in hand
    if (burst !== null && this.profile.plan && this.planGated(view, action)) return -Infinity;
    // (book 107: a burst that pays for a held setup and its start — only for a plan that carries the hold option)
    if (burst !== null && this.plans.fuelReleasesSetup(view, action)) return evaluate(view, this.profile, this.defs) + 0.6;
    if (burst !== null) return burst.enables ? evaluate(view, this.profile, this.defs) + 0.6 : -Infinity;
    if (action.type === "activateAbility" && action.color !== undefined) return -Infinity;
    // S17 (book of shame 13): cycling a spell is a cantrip of last resort — only when the card has
    // no legal use on this board (Airship Crash with nothing to crash); never while it could be cast.
    // S22: the Stoker's GRANTED cycling rides this unchanged (viewAbilityAt resolves it), and lands
    // join cardIsDead's vocabulary (flooded draws are fuel — the blessed wrinkle).
    // (Post-S70: typed cycling answers to its own gate too — book 53's rule stood below this line and was never reached.)
    if (this.isCycling(view, action)) return this.cardIsDead(view, action) || this.burstCyclesForLand(view, action) || this.typedCyclingWanted(view, action) ? evaluate(view, this.profile, this.defs) + 0.3 : -Infinity;
    // S22 (A10 word 2 — the Unwinder's activation-discipline pin, per the boss doc's sketch):
    // a bounce-cost activation only with a land in hand to replay, or with lands beyond next
    // turn's planned cast; never one that drops development below the curve.
    if (this.bounceCostBlocked(view, action)) return -Infinity;
    // S25 (the Mox court's floors — the pin-17 family): self-charging activation costs stop at
    // the cliff. The Witch never reads fortunes at life ≤ 2; the Tyrant never pulls a lethal
    // recoil (the Djinn's sibling); the Cleric never walks the library below her floor (DECKED).
    if (this.costFloorBlocked(view, action)) return -Infinity;
    // S22 playtest r3 (Chris's seed-42 run — the misplay cluster: Swords at its own creature,
    // Boomerang at its own Island, Mind Rot at its own head, Rancor on Chris's creature):
    // spending a card on provably nothing is never a play, at any temperature (the X=0 family).
    if (this.discardWasteGated(view, action)) return -Infinity; // Duress/Mind Rot into an empty hand
    // book 123: a spell whose targets are picked AFTER the cast (any number — the Purge) is priced as the cast it will be:
    // the picks the request loop would make, and the life they cost; with nothing worth picking it is not cast
    const later = this.laterPicks(view, action);
    if (later) return later.picks.length === 0 ? -Infinity : this.scorePriorityAction({ ...view, life: view.life.map((x, i) => (i === view.you ? x - later.life : x)) as [number, number] }, { ...action, targets: later.picks } as Action);
    if (this.emptyTargetsWasteGated(view, action)) return -Infinity; // post-S43: an "up to" spell cast at nothing (Graceful Restoration's second mode)
    if (this.pumpWasteGated(view, action)) return -Infinity; // Giant Growth outside combat, empty stack
    if (this.fleetingWasteGated(view, action)) return -Infinity; // S23: the Thundersnake outside its window
    if (this.threatenGated(view, action)) return -Infinity; // S26: Lumen's steal only where the swing cashes
    if (this.tapperGated(view, action)) return -Infinity; // S26 r3: hold the tapper for the opponent's turn
    if (this.legendDuplicateGated(view, action)) return -Infinity; // S27 r2: never cast a second copy of a legend we control
    if (this.secondMainHeld(view, action)) return -Infinity; // book 198: a body that changes nothing about this combat waits for it
    if (this.cantripTimingGated(view, action)) return -Infinity; // S28: Brainstorm at the opponent's end step or in response
    if (this.ownerBlinkTimingGated(view, action)) return -Infinity; // book 167: Discontinuous Flash — a cantrip unless the moment is now
    if (this.selfBlinkGated(view, action)) return -Infinity; // book 205: Cloudshift — the save, or an enters trigger again; never for nothing
    if (this.flashAuraHeld(view, action)) return -Infinity; // book 168: the flash keyword Aura waits for blocks
    if (this.upkeepInstantGated(view, action)) return -Infinity; // concern 44: an instant in our upkeep or draw step waits for the main phase
    if (this.entersModesHeld(view, action)) return -Infinity; // book 114: the graveyard answer on a body waits for the graveyard
    if (this.flashTimingGated(view, action)) return -Infinity; // S32: the Escort at the opponent's end step, in response, or when the mana is idle
    if (this.selfCounterGated(view, action)) return -Infinity; // post-S43: Mystic Snake with only our own spell to hit
    if (this.spellPayoffHoldGated(view, action)) return -Infinity; // S45: hold the cheap spell for the Guttersnipe / Pyromancer in hand
    if (this.spellChainGated(view, action)) return -Infinity; // book 203: with a payoff that grows by the turn out, the spells go together, in our own main phase
    if (this.faceBurnHoldGated(view, action)) return -Infinity; // post-S49 (book 88): removal is not thrown at a healthy face
    if (this.alreadyAnsweredGated(view, action)) return -Infinity; // book 173: nothing aimed at what our own stack already takes
    if (this.burnKillsGated(view, action)) return -Infinity; // S68 (Part 2): a burn spell at a creature only when it kills
    if (this.burnHoldGated(view, action)) return -Infinity; // book 160: no burn spell at a 1/1 with nothing left to give
    if (this.sweepWaitGated(view, action)) return -Infinity; // S69 (book 147): a sweeper waits for a board worth it
    if (this.payoffCostGated(view, action)) return -Infinity; // S69 (book 148): no kill that their death payoff makes our last
    if (this.counterWarGated(view, action)) return -Infinity; // post-S52 (book 94): one counter answers one spell
    if (this.attackAuraOnNonAttackerGated(view, action)) return -Infinity; // S62 (book 127): Rancor is not for a Wall
    if (this.entersHarmGated(view, action)) return -Infinity; // S50 (book 89): the Kavu is not cast into a board where its four can only hit us
    if (this.selfPumpGated(view, action)) return -Infinity; // S50 (book 90): the Whelp's pump is combat damage or a won fight, never idle
    if (this.teamPumpGated(view, action)) return -Infinity; // S64 (book 131): the Marshal's team pump only after blocks or in answer
    if (this.teamGrantGated(view, action)) return -Infinity; // book 169: Glory Hound — menace before blocks, the pump after
    if (this.secondAnswerGated(view, action)) return -Infinity; // S65 (book 133): no second answer at a creature our own already kills
    if (this.pingTimingGated(view, action)) return -Infinity; // S65 (book 135): a tap-and-discard pinger waits for the main phase; face only at their end step
    if (this.stunTimingGated(view, action)) return -Infinity; // post-S65 (book 138): the Shackle stuns an attacker before attacks, or a blocker before ours
    if (this.graveyardTokensGated(view, action)) return -Infinity; // S50 (book 91): the Pyromancer's second life spends only idle mana
    if (this.idleSinkGated(view, action)) return -Infinity; // post-S43: the Cleric / Faerie Formation spend only mana that would idle
    if (this.lifeRecursionGated(view, action)) return -Infinity; // book 207: Phyrexian Reclamation — life is not mana
    if (this.glaciersDropGated(view, action)) return -Infinity; // S36 (book 52): the Glaciers as the land drop only for a reason; otherwise the real land
    if (this.glaciersActivationGated(view, action)) return -Infinity; // S36 (book 52): fetch at their end step, or on our turn for a colour we lack
    if (this.libraryDrawGated(view, action)) return -Infinity; // S36: the Library draws at the opponent's end step only
    if (this.ownDeckGated(view, action)) return -Infinity; // S74 (book 188): the last ten cards of our library are turns, not cards
    if (this.collectorGated(view, action)) return -Infinity; // S36: the Collector at the opponent's end step (every turn at one card in hand)
    if (this.plainscyclingGated(view, action)) return -Infinity; // S36 (book 53): the Angel cycles for a reanimator in hand or a short land count
    if (this.edictWasteGated(view, action)) return -Infinity; // S32: never an Edict into no creatures, a token shield, or our own face
    if (this.altarGated(view, action)) return -Infinity; // S29: the Altar feeds a creature for lethal mill, or one already dying
    if (this.buriedGated(view, action)) return -Infinity; // S30: Buried Alive only with a reanimator in hand
    if (this.planGated(view, action)) return -Infinity; // S55 (books 100–103): the combo plan's discipline
    if (this.graveyardHateGated(view, action)) return -Infinity; // S55 (book 105): graveyard exile is held for the moment it answers
    if (this.hallowGated(view, action)) return -Infinity; // S66 (book 140): a hallowing (R-115) answers a return, or is spent at their end step
    if (this.skeletonGated(view, action)) return -Infinity; // S30: the Skeleton returns with mana to spare, or as a blocker when behind
    if (this.yardReturnPending(view, action)) return -Infinity; // book 98: its return is already on the stack
    if (this.lifeForCardsGated(view, action)) return -Infinity; // S27 r2: the Witch's discipline
    if (this.lockHoldGated(view, action)) return -Infinity; // on trial: a steal Aura kept for the opponent's lock creature
    if (this.removalHoldGated(view, action)) return -Infinity; // book 117: one-for-one removal waits for a creature worth it
    if (this.accumulatorSpendGated(view, action)) return -Infinity; // S26: Clio holds the tax while the board threatens
    if (this.floodSinkGated(view, action)) return -Infinity; // S40 (books 58–63): the flood's repeatable sinks — timing, targets, spare lands
    if (this.landUntapGated(view, action)) return -Infinity; // post-S70 (book 156): a land is untapped when it pays now
    if (this.selfSacSearchGated(view, action)) return -Infinity; // book 175: the Order Druid fetches at their end step, or in answer
    if (this.tapMillTimingGated(view, action)) return -Infinity; // book 176: a creature's {T} mill at their end step, in answer, or for the last cards
    // The misaim rule: a FINITE cliff (not -Infinity) so book-of-shame orderings among
    // bad aims survive — at any softmax temperature exp(-MISAIM/t) is 0, so a misaimed
    // variant is never picked while any legitimate action (pass included) exists.
    const misaim = this.misaimPenalty(view, action);
    const pred = predictAction(view, action, this.defs, this.C);
    if (pred.unchanged) {
      // Post-S52 (book 93; Chris: a Bonesplitter passed back and forth to use up the mana — again): an EQUIP the
      // predictor calls unchanged (the same host, or a move that puts nothing to work — book 86) is refused outright.
      // The friction below is only a lower SCORE: under the softmax an action a quarter-point under passing is still
      // picked about one window in ten, and an idle turn offers many windows — 58 of 154 moves in a 200-game probe
      // were between two ready creatures.
      if (action.type === "activateAbility") { const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex); if (ab && ab.kind === "activated" && ab.equip) return -Infinity; }
      // Friction: an action that visibly does nothing scores strictly below
      // passing (kills same-host re-equip churn and no-benefit activations).
      return evaluate(view, this.profile, this.defs) - 0.25 - misaim;
    }
    if (this.misfireGated(view, action, pred.view)) return -Infinity; // post-S65 (book 137): a spell that leaves its target of theirs alive and no worse is not cast
    const hosted = this.equipOnHost(view, action, pred.view);
    return evaluate(pred.view, this.profile, this.defs) + pred.adjustment - (hosted ? 0.25 : 0) - misaim + this.wheelSpendBonus(view, action) + this.harvestSwingBonus(view, action) + this.lifegainPayoffBonus(view, action) + this.hallowAnswerBonus(view, action) + this.ambushTaken(view, action) + this.entersKillBonus(view, action) + this.entersModesBonus(view, action) + this.lockStealBonus(view, action) + this.planBonus(view, action) + this.againstPlanBonus(view, action) + this.loopCastBonus(view, action) + this.untapSpellBonus(view, action) + this.holdKeptBonus(view, action) + this.landHitBonus(view, action) + this.endStepTapBonus(view, action, pred.view, pred.adjustment) + this.deckClockBonus(view, action, pred.view) + this.selfPumpBonus(view, action);
  }

  /** S46 (Vitalist — the brief's "a term, not a rule"): while we control a LIFE_GAINED payoff (the shape: a trigger on
   * our life gain), a play that gains life is worth more — the gain becomes counters. A spell/ability's own gainLife
   * (0.4 per life), a creature with lifelink or its own gainLife trigger (0.6). Exposed for the book.
   * Book 136 (post-S65, Chris's Naya quarterfinal: his Helix's six life became six counters on their Karmic Mentor): the
   * payoff is read by WHOSE gain it watches — ours only when its `condition.controller` is "you" (Rage Cobra on our side
   * watches the opponent's gain and paid our own Lumen); and the mirror: while the OPPONENT controls one that watches
   * its opponent's gain (their Cobra), the same plays cost what they would have paid. Sacred Helix's gain is the mana
   * spent (the printed cost with the announced X, as the predictor reads it). Off: "cobrafeed". */
  lifegainPayoffBonus(view: GameView, action: Action): number {
    if (action.type !== "castSpell" && action.type !== "activateAbility") return 0;
    const old = !!this.profile.off?.includes("cobrafeed");
    const watches = (o: { controller: number; cardId: string }, gainer: "controller" | "opponent") => (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "LIFE_GAINED" && (old || (a.condition?.controller ?? "you") === (gainer === "controller" ? "you" : "opponent")));
    const ours = view.battlefield.some((o) => o.controller === view.you && watches(o, "controller"));
    const theirs = !old && view.battlefield.some((o) => o.controller !== view.you && watches(o, "opponent"));
    const sign = ours && !theirs ? 1 : theirs && !ours ? -1 : 0;
    if (sign === 0) return 0;
    const effects = this.actionEffects(view, action) ?? [];
    let spent = 0;
    if (action.type === "castSpell" && !old) { const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? ""); if (d) spent = manaValue(parseManaCost(d.manaCost)) + (action.x ?? 0) * (d.manaCost.match(/\{X\}/g)?.length ?? 0); }
    const amount = (e: { amount?: unknown }) => (typeof e.amount === "number" ? e.amount : (e.amount as { ref?: string } | undefined)?.ref === "manaSpent" ? spent : 0);
    let bonus = effects.reduce((n, e) => n + (e.type === "gainLife" && e.who === "you" ? 0.4 * amount(e) : 0), 0);
    if (action.type === "castSpell") {
      const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
      if (d?.types.includes("Creature") && ((d.keywords ?? []).includes("lifelink") || (d.abilities ?? []).some((a) => a.kind === "triggered" && a.effects.some((e) => e.type === "gainLife" && e.who === "you")))) bonus += 0.6;
    }
    return sign * bonus;
  }

  /** Book 198 (`secondmain` — Chris, after the Bant Flash Snakes run: "the default most players learn is to do it after
   * combat so that the opponent makes choices in ignorance of what you have in hand"; the pilot made 246 of 250 own-turn
   * casts in its first main phase, 60 of 63 on turns it attacked, some forty of them bodies that changed nothing about
   * the attack): in our first main phase, on an empty stack, with a creature of ours ready to attack, a creature card
   * that cannot change this combat is not cast yet — the same cast is offered again in the second main phase, and the
   * opponent blocks without having seen it or the mana it took. A creature CAN change this combat, and is cast first,
   * when it has haste; an enters trigger; a trigger on anything that happens in combat or as we play on (only upkeep,
   * end-step, draw and its OWN blocking or damage are inert — it is summoning sick); a static ability that
   * reaches past itself; an activated ability it can use at once (no {T} in the cost); or a subtype a permanent of
   * ours taps for mana (a Snake beside the Manaba). Nor is it held when its cost needs a creature's mana. The attack is then read with the held bodies standing (see
   * `withHeldBodies`), so holding them does not make it timid. Off: "secondmain". Exposed for the book. */
  secondMainHeld(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("secondmain")) return false;
    if (view.activePlayer !== view.you || view.step !== "MAIN1" || view.stack.length !== 0) return false;
    const card = view.hand.find((c) => c.objectId === action.objectId), d = card ? this.def(card.cardId) : undefined;
    if (!card || !d || !d.types.includes("Creature") || d.modes || (d.targets?.length ?? 0) > 0) return false;
    const me = view.you;
    const attacker = view.battlefield.some((o) => o.controller === me && this.canActNow(o) && !o.cantAttack && (o.power ?? 0) > 0 && !o.keywords.includes("defender"));
    if (!attacker) return false;
    const kw = (d.keywords ?? []).map((k) => String(k).toLowerCase());
    if (kw.includes("haste") || kw.includes("flash")) return false; // (a flash creature's timing is its own rule's)
    const INERT = new Set(["UPKEEP", "END_STEP", "DRAW"]), OWN = new Set(["BLOCKS", "DEALS_COMBAT_DAMAGE_TO_PLAYER", "DEALS_DAMAGE_TO_PLAYER"]);
    // what it costs must come from mana that is not itself a creature (a Snake tapped for it, an Elf, is an attacker spent)
    // (and never with mana floating: that mana is this step's or nobody's)
    if (Object.values(view.manaPool).some((x) => x > 0) || this.manaSources(view).filter((m) => !m.creature).length < manaValue(parseManaCost(d.manaCost))) return false;
    for (const ab of d.abilities ?? []) {
      if (ab.kind === "triggered" && !INERT.has(String(ab.event)) && !(OWN.has(String(ab.event)) && (ab.condition as { source?: string } | undefined)?.source === "self")) return false;
      if (ab.kind === "static" && !ab.effects.every((e) => (e as { scope?: string }).scope === "self" && !((e as { type: string; keyword?: string }).type === "grantKeyword" && (e as { keyword?: string }).keyword === "haste"))) return false;
      if (ab.kind === "activated" && (ab as { zone?: string }).zone !== "graveyard" && (ab as { zone?: string }).zone !== "hand" && !ab.cost.tap) return false;
    }
    // a subtype one of our permanents taps for mana: the body is mana the moment it lands
    const tapKinds = view.battlefield.filter((o) => o.controller === me).flatMap((o) => (this.def(o.cardId)?.abilities ?? []).flatMap((ab) => (ab.kind === "activated" && ab.cost.tapCreature ? [/^creature\.subtype:(.+)$/.exec(ab.cost.tapCreature.predicate)?.[1] ?? "*"] : [])));
    if (tapKinds.some((k) => k === "*" || (d.subtypes ?? []).includes(k))) return false;
    if (this.heldBodies.turn !== view.turn) this.heldBodies = { turn: view.turn, cards: new Map() };
    this.heldBodies.cards.set(card.objectId, card.cardId);
    return true;
  }
  private heldBodies: { turn: number; cards: Map<string, string> } = { turn: -1, cards: new Map() };
  /** Book 198: the board the attack is read on — the creatures held for the second main phase stand on it (summoning
   * sick: they do not attack, they block next turn), dearest first, as far as our untapped mana reaches. */
  withHeldBodies(view: GameView): GameView {
    if (this.heldBodies.turn !== view.turn || this.heldBodies.cards.size === 0 || this.profile.off?.includes("secondmain")) return view;
    let mana = this.manaSources(view).filter((m) => !m.creature).length;
    const held = view.hand.filter((c) => this.heldBodies.cards.has(c.objectId)).map((c) => ({ c, d: this.def(c.cardId)! })).sort((x, y) => manaValue(parseManaCost(y.d.manaCost)) - manaValue(parseManaCost(x.d.manaCost)));
    const extra: GameView["battlefield"] = [];
    for (const { c, d } of held) {
      const mv = manaValue(parseManaCost(d.manaCost));
      if (mv > mana) continue;
      mana -= mv;
      extra.push({ id: `held:${c.objectId}`, cardId: c.cardId, controller: view.you, tapped: false, damage: 0, attachedTo: null, power: d.power ?? 0, toughness: d.toughness ?? 0, keywords: [...(d.keywords ?? [])] as string[], summoningSick: true } as GameView["battlefield"][number]);
    }
    return extra.length ? { ...view, battlefield: [...view.battlefield, ...extra] } : view;
  }

  /** S45 (the Dragon Mage — the planner's restated line: SPEND BEFORE THE WHEEL): in our first main phase, with a
   * creature of ours ready to attack whose combat-damage trigger discards our whole hand, an instant or sorcery in hand
   * is worth nothing held — the wheel discards what it does not refill in kind — so casting it is credited the card it
   * would otherwise lose. Keyed on the SHAPE (a DEALS_COMBAT_DAMAGE_TO_PLAYER trigger with `discard count: "all"` that
   * reaches us). Approximation: the view carries no summoning sickness, so a wheel cast this turn counts as ready. */
  wheelSpendBonus(view: GameView, action: Action): number {
    if (action.type !== "castSpell" || view.activePlayer !== view.you || view.step !== "MAIN1") return 0;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !(d.types.includes("Instant") || d.types.includes("Sorcery"))) return 0;
    const wheels = (cd: CardDef | undefined) => !!cd && (cd.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "DEALS_COMBAT_DAMAGE_TO_PLAYER" && a.effects.some((e) => e.type === "discard" && e.count === "all" && (e.who === "eachPlayer" || e.who === "you")));
    const ready = view.battlefield.some((o) => o.controller === view.you && this.canActNow(o) && !o.cantAttack && o.power !== null && wheels(this.def(o.cardId))); // S45: a sick wheel does not swing this turn
    return ready ? 1.0 : 0;
  }

  /** S22 playtest r3: the effects an action's targets receive — mode-aware for A6 modal casts,
   * virtual-list-aware for activations (granted abilities resolve through viewAbilityAt). */
  private actionEffects(view: GameView, action: Action): Effect[] | null {
    if (action.type === "castSpell") {
      const card = view.hand.find((c) => c.objectId === action.objectId);
      const d = card ? this.def(card.cardId) : undefined;
      if (!d) return null;
      if (d.modes && action.mode !== undefined) return d.modes[action.mode]?.effects ?? [];
      return effectsForAction(d, action);
    }
    if (action.type === "activateAbility") {
      const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
      // Book 135 (S65, Chris: Arc Mage split its damage between itself and him): a MODAL activation's effects are its chosen
      // mode's — they were read as the ability's own (empty), so the misaim rule never saw the point aimed at our own creature.
      if (ab && ab.kind === "activated" && ab.modes && action.mode !== undefined && !this.profile.off?.includes("pingtiming")) return ab.modes[action.mode]?.effects ?? [];
      if (ab && ab.kind === "activated" && ab.effects.length > 0) return ab.effects;
      const o = view.battlefield.find((b) => b.id === action.objectId);
      const d = o ? this.def(o.cardId) : undefined;
      return d ? effectsForAction(d, action) : null; // equip: the equipment's statics
    }
    return null;
  }

  /** S22 playtest r3 — the misaim rule (rule 8 hardened from preference to cliff): harmful
   * effects never point at our own side, helpful effects never at the opponent's. Exposed for
   * the book of shame. Known simplification (R-080): forbids the exotic saves too (Boomerang
   * rescuing our own creature from removal, self-target Aether Mutation) — lines this
   * evaluator could not price anyway. */
  misaimPenalty(view: GameView, action: Action): number {
    const MISAIM = 100; // mana units — a cliff softmax cannot climb at any temperature
    const targets = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    if (targets.length === 0) return 0;
    const effects = this.actionEffects(view, action);
    if (!effects) return 0;
    // Book 125 (S62 — Sign in Blood: "target player draws two cards and loses 2 life" read as HARMFUL for its life loss,
    // so the pilot aimed it at the opponent: mono-black was sixteen points better with Phyrexian Ragers in its place).
    // A spell that makes its target DRAW and lose life is cards bought with life: ours to take while the life keeps us
    // at four or more (the pay floor), and aimed at an opponent only when the life it takes is the last of theirs.
    const drawN = effects.reduce((n, e) => n + (e.type === "draw" && e.who === "target" && typeof e.count === "number" ? e.count : 0), 0);
    const lifeN = effects.reduce((n, e) => n + (e.type === "loseLife" && e.who === "target" && typeof e.amount === "number" ? e.amount : 0), 0);
    if (drawN > 0 && lifeN > 0 && !this.profile.off?.includes("drawforlife")) {
      const t = targets.find((x) => x.kind === "player");
      if (!t || t.kind !== "player") return 0;
      if (t.player === view.you) return view.life[view.you] - lifeN >= 4 ? 0 : MISAIM;
      return (view.life[t.player] ?? 99) <= lifeN ? 0 : MISAIM;
    }
    // Book 137 (post-S65, Foxglove Dose): harm under a power condition (R-112) is not harm by its word — the pump on
    // our own small attacker is the card's trick, the kill on their big one its removal; the predictor reads the
    // condition after the pump and book 137's gate refuses the cast that only pumps theirs. The aim is theirs to judge.
    // ON TRIAL only ("conditionaim"): measured paired in the Rabble's Char slot (160 a pairing), the trick it opens cost
    // the Dose about two points in both formats — the pump spent on a goblin is the kill not kept for their big one, and
    // the pilot has no term for that trade. Without it the word "destroy" keeps the Dose off our own creatures.
    if (effects.some((e) => e.if?.powerAtLeast !== undefined) && this.profile.trial?.includes("conditionaim")) return 0;
    // Book 163 (post-S70, Chris's greatest-power draw): a target only READ — its power and toughness feed our own life loss
    // and draw, and no effect acts on it — is no aim at either side. (A draw is "helpful" by its word for the draw auras.)
    if (action.type === "castSpell" && !this.profile.off?.includes("readtarget")) {
      const d = this.def(view.hand.find((h) => h.objectId === action.objectId)?.cardId ?? "");
      const touches = effects.some((e) => (e as { target?: number }).target !== undefined || (e as { targetSpec?: number }).targetSpec !== undefined || (e as { targets?: number[] }).targets !== undefined || ["target", "controllerOfTarget"].includes((e as { who?: string }).who ?? "") || (e as { to?: string }).to === "controllerOfTarget");
      if (d && !(d.subtypes ?? []).includes("Aura") && !touches) return 0;
    }
    if (this.plans.ownYardAnswer(view, action)) return 0; // S79: a Crypt on our own yard, in answer ("ownyard")
    const cls = classifyEffects(effects);
    if (cls === "neutral") return 0;
    const me = view.you;
    for (const t of targets) {
      const side = targetSide(view, t);
      if (side === null) continue;
      if (cls === "harmful" && side === me) return MISAIM;
      if (cls === "helpful" && side !== me) return MISAIM;
    }
    return 0;
  }

  /** S22 playtest r3 (Chris: Duress at an empty hand, Mind Rot at a hand of nothing): a spell
   * whose only effects are discards aimed at players with no cards changes nothing — gated
   * like X=0. Exposed for the book of shame. */
  discardWasteGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const effects = this.actionEffects(view, action);
    if (!effects || effects.length === 0 || !effects.every((e) => e.type === "discard")) return false;
    const me = view.you;
    const targets = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    const affected = effects.flatMap((e) =>
      e.who === "you" ? [me]
      : e.who === "opponent" ? [1 - me]
      : e.who === "eachPlayer" ? [me, 1 - me]
      : targets.flatMap((t) => (t.kind === "player" ? [t.player] : [])),
    );
    if (affected.length === 0) return false;
    return affected.every((p) => (p === me ? view.hand.length : view.opponentHandCount) === 0);
  }

  /** S22 playtest r3 (Chris: Giant Growth cast after combat "to maximize mana usage"): a spell
   * whose only effects are until-end-of-turn buffs is a combat trick — with no combat live and
   * no opponent spell on the stack it evaporates at cleanup for nothing. Exposed for the book
   * of shame. */
  pumpWasteGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    // S32: a PERMANENT whose ETB is an until-end-of-turn grant (the Escort's hexproof) is a body, not a
    // trick — the gate reads instants and sorceries only.
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const cd = card ? this.def(card.cardId) : undefined;
    if (cd && !cd.types.includes("Instant") && !cd.types.includes("Sorcery")) return false;
    const effects = this.actionEffects(view, action);
    if (!effects || effects.length === 0) return false;
    const allEotBuffs = effects.every(
      (e) =>
        (e.type === "modifyPT" && e.duration === "UNTIL_END_OF_TURN" && ptSign(e.power) + ptSign(e.toughness) > 0) ||
        (e.type === "grantKeyword" && e.duration === "UNTIL_END_OF_TURN"),
    );
    if (!allEotBuffs) return false;
    // Deploy playtest r9 (Chris: Giant Growth at declare attackers, or at random moments): the trick's window is
    // AFTER blocks are declared — the DECLARE_BLOCKERS priority round or the damage steps (the blocks are final,
    // the trap springs) — on either player's turn; earlier in combat it only tells the opponent what to block.
    // An opponent spell on the stack keeps the save window. Book 22 (amended), book 55.
    const combatLive = view.combat.attackers.length > 0;
    const blocksFinal = combatLive && (view.step === "DECLARE_BLOCKERS" || view.step === "FIRST_STRIKE_DAMAGE" || view.step === "COMBAT_DAMAGE");
    const oppOnStack = view.stack.some((s) => s.controller !== view.you);
    return !blocksFinal && !oppOnStack;
  }

  /** Deploy playtest r9 (Chris: the Crab cast AFTER the land drop, the landfall mill missed): when a castable
   * candidate is a permanent with a landfall trigger, the land drop waits for it — the land is withheld from
   * this decision (it returns the moment the permanent is cast or stops being castable). Null when the rule
   * does not apply. Exposed for the book (56). */
  landfallFirstCandidates(view: GameView, candidates: Action[]): Action[] | null {
    if (!candidates.some((a) => a.type === "playLand")) return null;
    const landfallInHand = candidates.some((a) => {
      if (a.type !== "castSpell") return false;
      const card = view.hand.find((c) => c.objectId === a.objectId);
      const d = card ? this.def(card.cardId) : undefined;
      if (!d || d.types.includes("Instant") || d.types.includes("Sorcery")) return false;
      return (d.abilities ?? []).some((ab) => ab.kind === "triggered" && ab.event === "LAND_ENTERS_UNDER_YOUR_CONTROL");
    });
    if (!landfallInHand) return null;
    const rest = candidates.filter((a) => a.type !== "playLand" && !(a.type === "activateAbility" && this.landsToPut(view, a.objectId)?.ability === a.abilityIndex)); // book 215: nor a land put from hand
    return rest.length > 0 ? rest : null;
  }

  /** Post-S48 (book 87; Chris: a creature cast before the Soul Warden, the life missed): a permanent in hand that
   * WATCHES creatures enter (the shape: a trigger on ENTERS_BATTLEFIELD whose source is another permanent and whose
   * type is Creature, ours or anyone's) is cast before the other creatures it would watch — when the mana covers
   * both this turn (colour-blind: untapped lands against the two mana values). Then the other creature casts leave
   * the pool; the watcher and everything else stay. The landfall-first rule's shape (book 56), one step along. */
  watcherFirstCandidates(view: GameView, candidates: Action[]): Action[] | null {
    const cardOf = (a: Action) => (a.type === "castSpell" ? view.hand.find((c) => c.objectId === a.objectId) : undefined);
    const watches = (d: CardDef | undefined) => !!d && !d.types.includes("Instant") && !d.types.includes("Sorcery") && (d.abilities ?? []).some((ab) => {
      if (ab.kind !== "triggered" || ab.event !== "ENTERS_BATTLEFIELD") return false;
      const c = ab.condition as { source?: string; controller?: string; type?: string[] } | undefined;
      return c?.source === "other" && (c.controller === "any" || c.controller === "you" || c.controller === undefined) && (!c.type || c.type.includes("Creature"));
    });
    const watchers = candidates.filter((a) => watches(this.def(cardOf(a)?.cardId ?? "")));
    if (!watchers.length) return null;
    const lands = view.battlefield.filter((o) => o.controller === view.you && !o.tapped && this.def(o.cardId)?.types.includes("Land")).length;
    const cheapest = Math.min(...watchers.map((a) => this.mv(cardOf(a)!.cardId)));
    const watcherIds = new Set(watchers.map((a) => (a as { objectId: string }).objectId));
    const rest = candidates.filter((a) => {
      const card = cardOf(a);
      if (!card || watcherIds.has(card.objectId)) return true;
      const d = this.def(card.cardId);
      if (!d?.types.includes("Creature")) return true;
      return this.mv(card.cardId) + cheapest > lands; // not both this turn: the other creature stays a candidate
    });
    return rest.length < candidates.length ? rest : null;
  }

  /** S17: is this action a mana burst (a spell whose only effect is addMana, or a sacrifice-cost
   * mana ability)? If so, does the burst enable a cast from hand this step that we couldn't pay now?
   * Mana model: untapped lands + untapped rested creature producers + the floating pool vs. nonland
   * cards' mana values (colour-blind — v1). Returns null for non-burst actions. */
  private sinkMemo = new WeakMap<GameView, boolean>();
  private sinkCost = new WeakMap<GameView, { cost: string; except?: string }>(); // book 185: the ability the sink found, for the tap's colour
  private burstAsking = 0;
  manaBurst(view: GameView, action: Action): { enables: boolean } | null {
    const me = view.you;
    let produced = 0;
    let spendsCard: string | null = null;
    let burstColor: string | null = null;
    let burstColors: string[] | null = null;
    let fixedColors: string[] = []; // post-S43: a Ritual's BBB — the enabled card's OTHER pips come from the lands
    let ownCost = 0;
    let tapBurst: { ready: GameView["battlefield"]; gives: number } | null = null;
    if (action.type === "castSpell") {
      const card = view.hand.find((c) => c.objectId === action.objectId);
      const d = card ? this.def(card.cardId) : undefined;
      if (!d || !d.spellEffect || d.spellEffect.length === 0 || !d.spellEffect.every((e) => this.burstEffect(e))) return null;
      for (const e of d.spellEffect) if (e.type === "tapManaBonus") for (let i = this.bonusTaps(view, e.subtype, d.manaCost); i > 0; i--) { produced += (e.mana.match(/\{/g) ?? []).length; fixedColors.push(...(e.mana.match(/[WUBRG]/g) ?? [])); } // book 214
      for (const e of d.spellEffect) if (e.type === "addMana" && e.mana) for (let i = this.burstTimes(view, e); i > 0; i--) { produced += (e.mana.match(/\{/g) ?? []).length; fixedColors.push(...(e.mana.match(/[WUBRG]/g) ?? [])); }
      ownCost = Math.max(1, manaValue(parseManaCost(d.manaCost)));
      produced -= ownCost; // net of its own cost
      spendsCard = card!.objectId;
    } else if (action.type === "activateAbility") {
      const o = view.battlefield.find((b) => b.id === action.objectId);
      const d = o ? this.def(o.cardId) : undefined;
      const ab = d?.abilities?.[action.abilityIndex];
      // Post-S59 (the Manaba): a mana ability paid by TAPPING a creature of a kind is a burst too — and a repeatable
      // one: what it can make this step is one a creature of that kind still untapped, so a card two mana away is
      // enabled by the first tap when a second snake stands ready. Its colour is chosen tap by tap, so no colour test.
      const tapKind = ab && ab.kind === "activated" && ab.cost.tapCreature && !ab.cost.sacrifice && ab.effects.some((e) => e.type === "addMana") ? ab.cost.tapCreature : null;
      if (!ab || ab.kind !== "activated" || !(ab.cost.sacrifice || tapKind) || !ab.effects.some((e) => e.type === "addMana") || (!tapKind && !ab.effects.every((e) => e.type === "addMana"))) return null;
      for (const e of ab.effects) if (e.type === "addMana" && e.mana) produced += (e.mana.match(/\{/g) ?? []).length;
      // S26: the Lotus — N of one chosen colour; the enabling card must WANT that colour (or none).
      for (const e of ab.effects) if (e.type === "addMana" && e.choice) { produced += e.choice.count; burstColor = action.color ?? null; }
      if (tapKind) {
        const sub = /^creature\.subtype:(.+)$/.exec(tapKind.predicate)?.[1];
        const ready = view.battlefield.filter((b) => b.controller === me && !b.tapped && b.power !== null && (!sub || (this.def(b.cardId)?.subtypes ?? []).includes(sub))).length;
        produced = Math.floor(ready / tapKind.count);
        tapBurst = { ready: view.battlefield.filter((b) => b.controller === me && !b.tapped && b.power !== null && (!sub || (this.def(b.cardId)?.subtypes ?? []).includes(sub))), gives: ab.effects.reduce((n, e) => n + (e.type === "gainLife" && e.who === "opponent" && typeof e.amount === "number" ? e.amount : 0), 0) };
      }
      // S28 (ADR-098, Orcish Lumberjack): a COMBINATION burst — its multiset must cover the enabled
      // card's pips in those colours; and the LAST Forest is never fed to it while a green card waits
      // in hand with no other green source (the Forest is worth more standing).
      if (action.colors) {
        burstColors = [...action.colors];
        if (ab.cost.sacrifice?.predicate === "land.subtype:Forest") {
          const forests = view.battlefield.filter((b) => b.controller === me && (this.def(b.cardId)?.subtypes ?? []).includes("Forest"));
          const otherGreen = view.battlefield.some((b) => b.controller === me && !(this.def(b.cardId)?.subtypes ?? []).includes("Forest") && (this.def(b.cardId)?.abilities ?? []).some((a) => a.kind === "activated" && a.effects.some((e) => e.type === "addMana" && e.mana?.includes("G"))));
          const greenInHand = view.hand.some((c) => (this.def(c.cardId)?.manaCost ?? "").includes("G"));
          if (forests.length === 1 && greenInHand && !otherGreen) return { enables: false };
        }
      }
    } else return null;
    // Book 119 (the Manaba's first measure: three taps a game and two of them wasted — tapped toward a flash creature
    // the pilot then would not cast on its own turn, or toward an X spell; each a life to the opponent and a blocker
    // turned sideways). A tap-a-creature burst is held to three tests the Lotus's is not:
    //  · THE PAYOFF: at the opponent's end step, on an empty stack, a tap whose rider gives the opponent life is taken
    //    for its own sake while we control a permanent that pays on their gaining it (the Rage Cobra's shape) — the
    //    creatures untap in a moment, the mana is nothing, the trigger is the point.
    //  · THE CARD: it enables only a card we would in fact cast now (our own scorer is asked), never an X spell.
    //  · THE BLOCKERS: on our own turn the tapped creatures do not block on theirs — the taps are refused when the
    //    attack they would let through takes us to five life or less.
    if (tapBurst) {
      const theirEnd = view.activePlayer !== me && view.step === "END" && view.stack.length === 0;
      const payoff = tapBurst.gives > 0 && view.battlefield.some((o) => o.controller === me && (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "LIFE_GAINED" && a.condition?.controller === "opponent"));
      if (theirEnd && payoff && !this.profile.off?.includes("tapburst")) { const col = (action as { color?: string }).color; return { enables: col === undefined || col === "G" }; } // one colour's action, not five alike
      // Book 187 (`taptrick` — Chris's Mono-Black Midrange run: a Rage Cobra blocked by a 2/2, a Manaba untapped beside
      // it, and the trade taken): the same pair in COMBAT — once blocks are declared, on an empty stack, the taps we
      // have ready put counters enough on a creature of ours in a one-on-one fight to change who dies.
      if (tapBurst.gives > 0 && this.counterTrickTarget(view, tapBurst.ready.length * tapBurst.gives) !== null) { const col = (action as { color?: string }).color; return { enables: col === undefined || col === "G" }; }
    }
    const pool = Object.values(view.manaPool).reduce((a, b) => a + b, 0);
    const producers = view.battlefield.filter((o) => {
      if (o.controller !== me || !this.canActNow(o)) return false; // S45: a sick mana creature is no mana this turn
      const d = this.def(o.cardId);
      if (!d) return false;
      const isLand = d.types.includes("Land");
      const hasMana = (d.abilities ?? []).some((a) => a.kind === "activated" && a.cost.tap && !a.cost.sacrifice && a.effects.every((e) => e.type === "addMana" && !e.choice));
      return hasMana && (isLand || true);
    }).length;
    const available = pool + producers + this.bonusUnits(view).length; // book 214: under a Tide a Mountain is two
    // Book 214: after blocks, a Tide is also for the self-pump of an unblocked attacker (the Primal) when it makes the kill
    if (action.type === "castSpell" && (this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "")?.spellEffect ?? []).some((e) => e.type === "tapManaBonus") && this.pumpKill(view, available + produced) && !this.pumpKill(view, available)) return { enables: true };
    // Post-S43 (Chris: "a Dark Ritual and then nothing" — 68 of 82 Rituals wasted in a probe, 50 of them in the
    // AI's own upkeep or draw step): the burst's mana empties at the step's end, so the card it enables must be
    // castable in THIS step — a sorcery-speed card only in our main phase on an empty stack.
    const sorceryWindow = view.activePlayer === me && (view.step === "MAIN1" || view.step === "MAIN2") && view.stack.length === 0;
    const tapRules = !!tapBurst && !this.profile.off?.includes("tapburst");
    const colourRules = tapRules && !this.profile.off?.includes("burstcast"); // book 185
    let found = false;
    // Book 120 (Chris: "I have noticed the AI occasionally crack a Black Lotus and then not use the mana"): the card a
    // burst enables must be one the pilot would in fact cast — asked of its own scorer — for the Lotus and the
    // Prospector as for a Ritual (the question was only ever put for a burst that is itself a spell).
    const asked = action.type === "castSpell" || tapRules || !this.profile.off?.includes("lotuscheck");
    /** The creatures `need` taps would turn sideways (the least valuable first, as the cost is paid) — would the
     * opponent's attack then take us to five or less? Our own turn only: at theirs the creatures untap first. */
    const exposes = (need: number): boolean => {
      if (!tapBurst || view.activePlayer !== me) return false;
      const left = [...tapBurst.ready].sort((x, y) => this.boardValue(view, x.id) - this.boardValue(view, y.id)).slice(need);
      const blockers = view.battlefield.filter((o) => o.controller === me && !o.tapped && o.power !== null && !tapBurst!.ready.some((r) => r.id === o.id)).length + left.length;
      const theirs = view.battlefield.filter((o) => o.controller !== me && o.power !== null && (o.power ?? 0) > 0 && !o.keywords.includes("defender")).map((o) => o.power ?? 0).sort((x, y) => y - x);
      const through = theirs.slice(0, Math.max(0, theirs.length - blockers)).reduce((n, x) => n + x, 0);
      return through > 0 && view.life[me] - through <= 5;
    };
    // Book 120 (Chris: "being able to use several snakes to pump up an X spell feels like an obvious route"): a
    // repeatable tap burst also pays into an X SPELL — when the spell at the X the taps reach scores above the same
    // spell at the X the lands reach, and above passing — and into an ACTIVATED ABILITY of a permanent of ours that
    // the lands alone cannot pay (a Snarespinner's counter, the Sower's Sphinx), when our scorer would take it.
    if (tapRules && !this.profile.off?.includes("tapsink")) {
      // (one answer a decision: every Snake's five colours ask the same question of the same board)
      let sink = this.sinkMemo.get(view);
      if (sink === undefined && this.burstAsking > 0) sink = false; // (inside another burst's question: not asked again)
      else if (sink === undefined) {
        this.burstAsking += 1;
        try { sink = ((): boolean => {
      const pass = this.scorePriorityAction(view, { type: "pass" });
      for (const c of view.hand) {
        const d = this.def(c.cardId);
        if (!d || !/\{X\}/.test(d.manaCost) || d.modes) continue;
        if (!sorceryWindow && !d.types.includes("Instant")) continue;
        // Book 196 (`xsink` — Chris's Bant Flash Snakes run, rounds 6 and 8: six Manaba taps toward an Emerald Keeper or a
        // Savage Twister, nothing cast, each a life to him): an {X}{X} cost takes two mana for each X — the Keeper one tap
        // away was never in reach — and the X the taps reach must be payable IN ITS COLOURS with those taps (blue and
        // white were tapped toward {R}{G}). The cost found is kept so that each tap's colour is asked of it too.
        const xsink = !this.profile.off?.includes("xsink"), per = xsink ? Math.max(1, (d.manaCost.match(/\{X\}/g) ?? []).length) : 1;
        const base = manaValue(parseManaCost(d.manaCost)), x0 = Math.floor((available - base) / per);
        const costAt = (x: number) => `${d.manaCost.replace(/\{X\}/g, "")}{${x * per}}`;
        // the targets the engine offers for this card now (an X spell castable at X = 0 is offered with every target); untargeted: none needed
        const offered = (this.offered ?? []).filter((x): x is Extract<Action, { type: "castSpell" }> => x.type === "castSpell" && x.objectId === c.objectId);
        const targetSets = d.targets?.length ? [...new Map(offered.map((x) => [JSON.stringify(x.targets), x.targets])).values()] : [[]];
        if (targetSets.length === 0) continue;
        const at = (x: number) => (x < 0 ? -Infinity : Math.max(...targetSets.map((t) => this.scorePriorityAction(view, { type: "castSpell", objectId: c.objectId, targets: t, x }))));
        const now = at(x0);
        for (let k = 1; k <= produced; k++) {
          const x = xsink ? Math.floor((available + k - base) / per) : x0 + k;
          if (x < 1 || x <= x0 || exposes(k)) continue;
          if (xsink && colourRules && !this.tapBurstPays(view, costAt(x), k)) continue;
          const sc = at(x);
          if (sc > Math.max(now, pass) + 0.25) { if (xsink && colourRules) this.sinkCost.set(view, { cost: costAt(x) }); return true; }
        }
      }
      for (const o of view.battlefield) {
        if (o.controller !== me) continue;
        (this.def(o.cardId)?.abilities ?? []).forEach((ab, abilityIndex) => {
          if (found || ab.kind !== "activated" || !ab.cost.mana || ab.effects.some((e) => e.type === "addMana") || ab.cost.tapCreature || ab.cost.sacrifice || (ab.cost.tap && (o.tapped || !this.canActNow(o)))) return;
          // Book 196: an ability that works from another zone (Clutch Guard's, from the graveyard) is not one a permanent
          // on the battlefield can take — four Snakes were tapped toward it at an end step, a life each, nothing bought
          if (!this.profile.off?.includes("xsink") && (ab as { zone?: string }).zone !== undefined && (ab as { zone?: string }).zone !== "battlefield") return;
          if ((ab.timing === "sorcery" || ab.equip) && !sorceryWindow) return;
          const cost = manaValue(parseManaCost(ab.cost.mana));
          const except = ab.cost.tap ? o.id : undefined;
          if (colourRules) { if (this.tapBurstPays(view, ab.cost.mana, 0, except) || !this.tapBurstPays(view, ab.cost.mana, produced, except) || exposes(Math.max(1, cost - available))) return; } // book 185: in its colours
          else if (!(cost > available && cost <= available + produced) || exposes(cost - available)) return;
          const spec = (ab.targets ?? [])[0] as { predicate?: string } | undefined;
          if ((ab.targets ?? []).length > 1) return;
          const pick = spec ? view.battlefield.filter((b) => b.power !== null && (spec.predicate === "creatureYouControl" ? b.controller === me : spec.predicate === "creatureYouDontControl" ? b.controller !== me : spec.predicate === "creature")).map((b) => [{ kind: "object" as const, id: b.id }]) : [[]];
          for (const targets of pick) if (this.scorePriorityAction(view, { type: "activateAbility", objectId: o.id, abilityIndex, targets }) > pass + 0.25) { found = true; this.sinkCost.set(view, { cost: ab.cost.mana, ...(except ? { except } : {}) }); return; }
        });
        if (found) return true;
      }
          return false;
        })(); } finally { this.burstAsking -= 1; }
        this.sinkMemo.set(view, sink);
      }
      if (sink) { const sc = colourRules ? this.sinkCost.get(view) : undefined, col = (action as { color?: string }).color; return { enables: !sc || !col || this.tapBurstPays(view, sc.cost, produced - 1, sc.except, col) }; }
    }
    // Book 157 (the Mountain ritual): a spell burst also pays into an X spell already castable — a Blaze is never "out
    // of reach" at its mana value, so the test above could not see it — when the spell at the X the burst reaches
    // scores above the same spell at the X the lands reach, and above passing.
    if (spendsCard && sorceryWindow && produced > 0 && this.burstAsking === 0 && !this.profile.off?.includes("burstx")) {
      this.burstAsking += 1;
      try {
        const pass = this.scorePriorityAction(view, { type: "pass" });
        for (const c of view.hand) {
          const d = this.def(c.cardId);
          if (c.objectId === spendsCard || !d || !/\{X\}/.test(d.manaCost) || d.modes) continue;
          const offered = (this.offered ?? []).filter((x): x is Extract<Action, { type: "castSpell" }> => x.type === "castSpell" && x.objectId === c.objectId);
          const targetSets = d.targets?.length ? [...new Map(offered.map((x) => [JSON.stringify(x.targets), x.targets])).values()] : [[]];
          if (targetSets.length === 0 || (fixedColors.length > 0 && !this.burstPayable(view, spendsCard, fixedColors, d.manaCost))) continue;
          const at = (x: number) => (x < 0 ? -Infinity : Math.max(...targetSets.map((t) => this.scorePriorityAction(view, { type: "castSpell", objectId: c.objectId, targets: t, x }))));
          const x0 = available - manaValue(parseManaCost(d.manaCost));
          if (x0 + produced >= 1 && at(x0 + produced) > Math.max(at(x0), pass) + 0.25) return { enables: true };
        }
      } finally { this.burstAsking -= 1; }
    }
    const enables = view.hand.some((c) => {
      if (c.objectId === spendsCard) return false;
      const d = this.def(c.cardId);
      if (!d || d.types.includes("Land")) return false;
      const mv = manaValue(parseManaCost(d.manaCost));
      if (colourRules && !/\{X\}/.test(d.manaCost)) { const col = (action as { color?: string }).color; if (this.tapBurstPays(view, d.manaCost, 0) || !this.tapBurstPays(view, d.manaCost, produced) || (col !== undefined && !this.tapBurstPays(view, d.manaCost, (this.profile.off?.includes("xsink") ? produced : this.fewestTaps(view, d.manaCost, produced)) - 1, undefined, col))) return false; }
      else if (!(mv > available && mv <= available + produced)) return false;
      if (!sorceryWindow && !d.types.includes("Instant") && !(d.keywords ?? []).includes("flash")) return false;
      if (this.targetsAbsent(view, d)) return false; // a Terror with nothing to kill enables nothing
      // An untargeted, unmoded, X-less card is its own cast action — ask our own scorer whether we would cast
      // it at all (Buried Alive without a reanimator, a second copy of a legend: the gates say no).
      // (never asked of a card that is itself a burst — a Ritual enabling a Ritual would ask the first again — nor
      // from inside another burst's question: one level of asking)
      const itselfBurst = !!d.spellEffect?.length && d.spellEffect.every((e) => this.burstEffect(e));
      if (!d.targets?.length && !d.modes && !/\{X\}/.test(d.manaCost) && asked && !itselfBurst && this.burstAsking === 0) {
        this.burstAsking += 1;
        try {
          const sc = this.scorePriorityAction(view, { type: "castSpell", objectId: c.objectId, targets: [] });
          if (sc === -Infinity) return false;
          // Book 185 (`burstcast`): a creature tapped for mana is tapped for a card we WOULD cast — one that beats passing
          if (colourRules && sc <= this.scorePriorityAction(view, { type: "pass" })) return false;
        } finally { this.burstAsking -= 1; }
      }
      // Book 172 (`burstaim` — the RUW Spells sim: 9 of 22 Highland Rituals cast into nothing, the mana "enabling" a Char
      // the face-burn hold then kept, or a Helix whose white the Ritual's red could not pay): a single-target card is put
      // to our own scorer too, at each target the view offers it, and enables the burst only when one of them beats
      // passing — the question book 120 asked of the untargeted, asked of every card a burst is cast for.
      const spec0 = (d.targets ?? [])[0] as { predicate: string; count?: number } | undefined;
      if (spec0 && d.targets!.length === 1 && (spec0.count ?? 1) === 1 && !d.modes && !/\{X\}/.test(d.manaCost) && asked && !itselfBurst && this.burstAsking === 0 && !this.profile.off?.includes("burstaim")) {
        const players = spec0.predicate === "anyTarget" || spec0.predicate === "player" ? [0, 1] : spec0.predicate === "opponentPlayer" ? [1 - me] : [];
        const sets: ResolvedTarget[][] = [...view.battlefield.filter((o) => spec0.predicate !== "player" && spec0.predicate !== "opponentPlayer" && this.targetAccepts(view, spec0, o)).map((o) => [{ kind: "object" as const, id: o.id }]), ...players.map((p) => [{ kind: "player" as const, player: p as PlayerId }])];
        this.burstAsking += 1;
        try {
          const pass = this.scorePriorityAction(view, { type: "pass" });
          if (!sets.some((t) => this.scorePriorityAction(view, { type: "castSpell", objectId: c.objectId, targets: t }) > pass)) return false;
        } finally { this.burstAsking -= 1; }
      }
      // an X spell is the sink's business above (a tap burst), and for any other burst it is enabled only at an X of
      // one or more that the scorer would take (book 120: a Lotus cracked "for" a Savage Twister it then did not cast)
      if (/\{X\}/.test(d.manaCost) && (tapRules || (asked && action.type !== "castSpell"))) {
        if (tapRules) return false;
        // (a targeted X spell — a Blaze — has no action to put to the scorer here: as it was)
        const x = available + produced - mv;
        if (!d.targets?.length && !d.modes && this.burstAsking === 0) {
          this.burstAsking += 1;
          try { if (x < 1 || this.scorePriorityAction(view, { type: "castSpell", objectId: c.objectId, targets: [], x }) <= this.scorePriorityAction(view, { type: "pass" })) return false; } finally { this.burstAsking -= 1; }
        }
      }
      if (tapRules && exposes(Math.max(1, mv - available))) return false;
      if (fixedColors.length > 0 && !this.burstPayable(view, spendsCard!, fixedColors, d.manaCost)) return false;
      // S26: a coloured burst must match a pip of the card it enables (a Lotus popped for red
      // enables nothing blue); colourless costs take any colour.
      if (burstColor) {
        const pips = d.manaCost.replace(/[^WUBRG]/g, "");
        if (pips.length > 0 && !pips.includes(burstColor)) return false;
      }
      if (burstColors) {
        // The multiset must supply every pip of ITS colours that the card asks for (RG for {R}{G};
        // a green card wants at least one G in the mix); other colours come from the lands.
        const pips = d.manaCost.replace(/[^WUBRG]/g, "").split("");
        for (const c of new Set(burstColors)) {
          const need = pips.filter((p) => p === c).length;
          const have = burstColors.filter((p) => p === c).length;
          if (need > 0 && have < Math.min(need, burstColors.length)) return false;
        }
        const wanted = pips.filter((p) => burstColors.includes(p));
        if (pips.length > 0 && wanted.length === 0 && pips.some((p) => ["R", "G"].includes(p) === false) && pips.every((p) => !burstColors.includes(p))) return false;
      }
      return true;
    });
    return { enables };
  }

  /** Post-S43 (Chris: Graceful Restoration cast "with nothing happening" — its second mode, "up to two",
   * cast with zero targets into a graveyard with no creatures: 27 of 124 casts in a probe). A spell whose
   * every effect acts on its targets, cast with none chosen, does provably nothing — the X=0 family. */
  private emptyTargetsWasteGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || (action.targets?.length ?? 0) > 0) return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d) return false;
    const specs = d.modes && action.mode !== undefined ? d.modes[action.mode]?.targets ?? [] : d.targets ?? [];
    if (specs.length === 0) return false; // untargeted: its effects need no targets
    const effects = d.modes && action.mode !== undefined ? d.modes[action.mode]?.effects ?? [] : d.spellEffect ?? [];
    return effects.length > 0 && effects.every((e) => "target" in e || "targetSpec" in e);
  }

  /** Book 214 (`tideburst` — post-S80, Chris's Molten Tide; the probe: 41 of 43 cast into nothing): "until end of turn,
   * whenever you tap a Mountain for mana, add {R}" is a mana burst like a Ritual — cast only for a card, an X or a kill it
   * brings into reach. What it makes is one for each untapped Mountain left once it is paid for (`bonusTaps`); once it
   * has resolved, every count of our open mana reads the extra (`bonusUnits`). Off: "tideburst". */
  private burstEffect(e: Effect): boolean {
    return e.type === "addMana" || (e.type === "tapManaBonus" && !this.profile.off?.includes("tideburst"));
  }
  private readyWith(view: GameView, subtype: string): GameView["battlefield"] {
    return view.battlefield.filter((o) => { const d = o.controller === view.you && this.canActNow(o) ? this.def(o.cardId) : undefined; return !!d && (d.subtypes ?? []).includes(subtype) && (d.abilities ?? []).some((a) => a.kind === "activated" && a.cost.tap && !a.cost.sacrifice && a.effects.every((e) => e.type === "addMana" && !e.choice)); });
  }
  private bonusTaps(view: GameView, subtype: string, ownCost: string): number {
    const ready = this.readyWith(view, subtype), pips = ownCost.match(/[WUBRG]/g) ?? [];
    const elsewhere = pips.every((p) => (view.manaPool as Record<string, number>)[p]! > 0) || this.manaSources(view).some((s) => !ready.some((o) => o.id === s.id) && pips.every((p) => s.colors.includes(p)));
    return Math.max(0, ready.length - (elsewhere ? 0 : 1));
  }
  /** The additional mana our untapped lands would make this turn under a resolved Tide, a colour each. Exposed. */
  bonusUnits(view: GameView): string[] {
    return (view.tapManaBonuses ?? []).filter((b) => b.player === view.you).flatMap((b) => this.readyWith(view, b.subtype).flatMap(() => b.mana.match(/[WUBRGC]/g) ?? []));
  }
  /** Would `mana` spent on the self-pump of an unblocked attacker of ours be lethal now (blocks declared, stack empty)? */
  private pumpKill(view: GameView, mana: number): boolean {
    if (view.activePlayer !== view.you || view.step !== "DECLARE_BLOCKERS" || view.stack.length > 0) return false;
    const free = view.battlefield.filter((o) => o.controller === view.you && view.combat.attackers.includes(o.id) && !view.combat.blocks.some((b) => b.attacker === o.id));
    const hits = (o: { keywords: string[] }) => (o.keywords.includes("double strike") ? 2 : 1), through = free.reduce((n, o) => n + (o.power ?? 0) * hits(o), 0);
    for (const o of free) for (let i = 0; ; i++) {
      const ab = viewAbilityAt(view, this.defs, o.id, i); if (!ab) break;
      if (ab.kind !== "activated" || !ab.cost.mana || ab.cost.tap || ab.cost.sacrifice || ab.equip || ab.modes || !ab.effects.length || !ab.effects.every((e) => e.type === "modifyPT" && e.scope === "self" && typeof e.power === "number" && e.power > 0)) continue;
      const each = ab.effects.reduce((n, e) => n + (e.type === "modifyPT" && typeof e.power === "number" ? e.power : 0), 0);
      if (through + Math.floor(mana / Math.max(1, manaValue(parseManaCost(ab.cost.mana)))) * each * hits(o) >= view.life[1 - view.you]!) return true;
    }
    return false;
  }
  /** Book 215 (`landput` — post-S80, Gaea's Touch; the probe: 89 of 103 uses with no Forest in hand, and sacrificed with
   * Forests still to put): the ability that puts a land from hand is used only for a land in hand, and before the
   * turn's land drop, which another land can take; and its permanent is not cashed for mana while this turn's use is
   * still to come, or while two or more such lands are left for later turns. Off: "landput". Exposed. */
  landsToPut(view: GameView, objectId: string): { n: number; ability: number } | null {
    const abs = this.def(view.battlefield.find((o) => o.id === objectId)?.cardId ?? "")?.abilities ?? [];
    const ability = abs.findIndex((a) => a.kind === "activated" && a.effects.some((e) => e.type === "putLandFromHand"));
    const e = ability < 0 ? undefined : (abs[ability] as { effects: Effect[] }).effects.find((x) => x.type === "putLandFromHand");
    if (!e || e.type !== "putLandFromHand") return null;
    return { ability, n: view.hand.filter((c) => { const d = this.def(c.cardId); return !!d && d.types.includes("Land") && (!e.basic || !!d.supertypes?.includes("Basic")) && (!e.subtype || !!d.subtypes?.includes(e.subtype)); }).length };
  }
  private landPutIdle(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("landput")) return false;
    const put = this.landsToPut(view, action.objectId);
    if (!put) return false;
    if (action.abilityIndex === put.ability) return put.n === 0;
    const used = view.battlefield.find((o) => o.id === action.objectId)?.activatedOnce?.includes(put.ability);
    return put.n >= 2 || (put.n === 1 && !used && view.activePlayer === view.you && view.step === "MAIN1");
  }

  /** Post-S70 (R-122): how many times a spell's `addMana` repeats on this board — a count of our permanents. */
  private burstTimes(view: GameView, e: Extract<Effect, { type: "addMana" }>): number {
    if (e.times?.ref !== "count") return 1;
    const { subtype, cardType } = e.times.predicate;
    return view.battlefield.filter((o) => {
      const d = o.controller === view.you ? this.def(o.cardId) : undefined;
      return !!d && (!subtype || (d.subtypes ?? []).includes(subtype)) && (!cardType || d.types.includes(cardType));
    }).length;
  }

  /** Post-S43: can the Ritual be cast AND the card it enables be paid after it resolves — by colour? The
   * Ritual's own pips and the card's pips its mana does not make are matched to our untapped producers
   * (each by the colours it taps for) and the floating pool; the generic parts take whatever is left. */
  /** Book 185 (`burstcast` — Chris's Mono-Black Midrange run, the semifinal: six Manaba taps with nothing cast, each a
   * life to him — the mana "enabled" a Reaper's Forerunner whose second green nothing could make, and a Court's
   * {2}{U}{R} draw with the lands already spent; the burst's count of mana was colour-blind): can `costText` be paid, in
   * its colours, by the mana in our pool, our untapped mana permanents (each once, in a colour it makes; `exceptId` is
   * a permanent the cost itself taps), `fixed` (one mana of that colour) and `wild` further mana of any colour (the
   * taps)? A hybrid pip takes either half. A tap is then ENABLING when the cost cannot be paid without the taps, can with
   * them, and can with this tap in the colour it names (the pilot had tapped for black toward a blue-red cost, and
   * stopped a tap short when the colour-blind count read the card as already in reach). Off: "burstcast". Exposed. */
  /** Book 196: the fewest taps (of `most`) that pay `costText` — a tap's colour is asked against THAT many, not against
   * every Snake standing: the Reeve one black short was tapped for green, and the black tap that had to follow was
   * then refused for the blockers it took (life 8), the green spent for nothing. */
  fewestTaps(view: GameView, costText: string, most: number): number {
    for (let k = 1; k < most; k++) if (this.tapBurstPays(view, costText, k)) return k;
    return most;
  }
  tapBurstPays(view: GameView, costText: string, wild: number, exceptId?: string, fixed?: string): boolean {
    const me = view.you, sources: string[][] = [];
    for (const [c, n] of Object.entries(view.manaPool)) for (let i = 0; i < n; i++) sources.push([c]);
    for (const o of view.battlefield) {
      if (o.controller !== me || o.id === exceptId || !this.canActNow(o)) continue;
      const cols = new Set<string>();
      for (const ab of this.def(o.cardId)?.abilities ?? []) {
        if (!(ab.kind === "activated" && ab.cost.tap && !ab.cost.sacrifice && !ab.cost.mana && ab.effects.length > 0 && ab.effects.every((e) => e.type === "addMana" && !e.choice))) continue;
        for (const e of ab.effects) if (e.type === "addMana") for (const c of (e.mana ?? "").match(/[WUBRGC]/g) ?? []) cols.add(c);
      }
      if (cols.size > 0) sources.push([...cols]);
    }
    if (fixed) sources.push([fixed]); // this tap, in the colour the action names
    for (let i = 0; i < wild; i++) sources.push(["W", "U", "B", "R", "G"]);
    const symbols = costText.match(/\{[^}]+\}/g) ?? [];
    const need = symbols.map((x) => x.slice(1, -1)).filter((x) => /^[WUBRG](\/[WUBRG])?$/.test(x)).map((x) => x.split("/"));
    const generic = symbols.map((x) => x.slice(1, -1)).filter((x) => /^\d+$/.test(x)).reduce((n, x) => n + Number(x), 0);
    const used = new Array(sources.length).fill(false);
    const match = (k: number): boolean => {
      if (k === need.length) return true;
      for (let i = 0; i < sources.length; i++) {
        if (used[i] || !need[k]!.some((c) => sources[i]!.includes(c))) continue;
        used[i] = true;
        if (match(k + 1)) return true;
        used[i] = false;
      }
      return false;
    };
    return match(0) && used.filter((u) => !u).length >= generic;
  }

  /** Book 187 (`taptrick`): after blocks, on an empty stack — the creature of ours in a one-on-one combat that `n`
   * +1/+1 counters or fewer would save (it dies now and would not; no deathtouch across) or make a killer (it does not
   * kill now and would), while we control a permanent that puts counters on a creature when an opponent gains life.
   * The one most worth it; null when there is none. Off: "taptrick". Exposed. */
  counterTrickTarget(view: GameView, n: number): string | null {
    if (this.profile.off?.includes("taptrick") || n <= 0 || view.step !== "DECLARE_BLOCKERS" || view.stack.length !== 0) return null;
    const me = view.you;
    const pays = view.battlefield.some((o) => o.controller === me && (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "LIFE_GAINED" && a.condition?.controller === "opponent" && a.effects.some((e) => e.type === "addCounters" && e.kind === "+1/+1" && e.target !== undefined)));
    if (!pays) return null;
    const by = (id: string) => view.battlefield.find((o) => o.id === id);
    let best: string | null = null, bestV = 0;
    for (const b of view.combat.blocks) {
      const x = by(b.attacker), y = by(b.blocker);
      if (!x || !y || view.combat.blocks.filter((z) => z.attacker === b.attacker).length !== 1 || view.combat.blocks.filter((z) => z.blocker === b.blocker).length !== 1) continue;
      const [mine, theirs] = x.controller === me ? [x, y] : [y, x];
      if (mine.controller !== me || theirs.controller === me || mine.power === null || mine.toughness === null || theirs.power === null || theirs.toughness === null) continue;
      const touch = theirs.keywords.includes("deathtouch") && theirs.power > 0;
      const dies = (k: number) => touch || theirs.power! >= mine.toughness! + k - mine.damage;
      const kills = (k: number) => (mine.keywords.includes("deathtouch") && mine.power! + k > 0) || mine.power! + k >= theirs.toughness! - theirs.damage;
      for (let k = 1; k <= n; k++) {
        const gain = (dies(0) && !dies(k) ? this.boardValue(view, mine.id) : 0) + (!kills(0) && kills(k) ? this.boardValue(view, theirs.id) : 0);
        if (gain > bestV) { bestV = gain; best = mine.id; }
        if (gain > 0) break;
      }
    }
    return best;
  }

  private burstPayable(view: GameView, ritualId: string, burst: string[], costText: string): boolean {
    const me = view.you;
    const sources: string[][] = [];
    for (const [c, n] of Object.entries(view.manaPool)) for (let i = 0; i < n; i++) sources.push([c]);
    for (const o of view.battlefield) {
      if (o.controller !== me || !this.canActNow(o)) continue; // S45: a sick mana creature pays nothing
      // S55: every mana ability of the permanent — a dual land has one per colour, and only its first was read (a
      // Badlands made no red, so a Ritual never "enabled" the Usher)
      const cols = new Set<string>();
      for (const ab of this.def(o.cardId)?.abilities ?? []) {
        if (!(ab.kind === "activated" && ab.cost.tap && !ab.cost.sacrifice && !ab.cost.mana && ab.effects.length > 0 && ab.effects.every((e) => e.type === "addMana" && !e.choice))) continue;
        for (const e of ab.effects) if (e.type === "addMana") for (const c of (e.mana ?? "").match(/[WUBRGC]/g) ?? []) cols.add(c);
      }
      if (cols.size > 0) sources.push([...cols]);
    }
    for (const c of this.bonusUnits(view)) sources.push([c]); // book 214
    const ritualCost = parseManaCost(this.def(view.hand.find((c) => c.objectId === ritualId)?.cardId ?? "")?.manaCost ?? "");
    const cardCost = parseManaCost(costText);
    const pipsOf = (text: string) => text.match(/\{([WUBRG])\}/g)?.map((x) => x[1]!) ?? [];
    const ritualPips = pipsOf(this.def(view.hand.find((c) => c.objectId === ritualId)?.cardId ?? "")?.manaCost ?? "");
    const left = [...burst];
    const cardPips = pipsOf(costText).filter((p) => { const i = left.indexOf(p); if (i === -1) return true; left.splice(i, 1); return false; });
    const need = [...ritualPips, ...cardPips];
    const used = new Array(sources.length).fill(false);
    const match = (k: number): boolean => {
      if (k === need.length) return true;
      for (let i = 0; i < sources.length; i++) {
        if (used[i] || !sources[i]!.includes(need[k]!)) continue;
        used[i] = true;
        if (match(k + 1)) return true;
        used[i] = false;
      }
      return false;
    };
    if (!match(0)) return false;
    const spare = used.filter((u) => !u).length + left.length;
    return spare >= ritualCost.generic + cardCost.generic;
  }

  /** S46 (Ponder — the brief's Part 3): what the next draw wants. Short of mana (fewer than three lands in play, or no
   * land in hand and fewer than five in play) → a land; otherwise the best spell castable soon (mana value ≤ lands + 1,
   * the dearest first). A card is POOR when it is a land we do not need or a spell two beyond our mana. Exposed. */
  ponderWants(view: GameView): { land: boolean; lands: number } {
    const me = view.you;
    const lands = view.battlefield.filter((o) => o.controller === me && this.def(o.cardId)?.types.includes("Land")).length;
    const landInHand = view.hand.some((c) => this.def(c.cardId)?.types.includes("Land"));
    return { land: lands < 3 || (!landInHand && lands < 5), lands };
  }
  ponderPoor(view: GameView, cardId: string): boolean {
    const d = this.def(cardId);
    const w = this.ponderWants(view);
    if (!d) return true;
    if (d.types.includes("Land")) return !w.land;
    return this.mv(cardId) > w.lands + 2;
  }
  orderTopChoice(view: GameView, request: ActionRequest): Action {
    const picks = request.actions.filter((a): a is Extract<Action, { type: "putOnTop" }> => a.type === "putOnTop");
    if (picks.length === 0) return request.actions[0]!;
    const cardOf = new Map((request.revealed ?? []).map((r) => [r.objectId, r.cardId]));
    const w = this.ponderWants(view);
    const score = (a: (typeof picks)[number]): number => {
      const id = cardOf.get(a.objectId) ?? "";
      const d = this.def(id);
      if (!d) return -10;
      if (d.types.includes("Land")) return w.land ? 10 : -5;
      const mv = this.mv(id);
      return mv <= w.lands + 1 ? 5 + mv : 1 - (mv - w.lands);
    };
    return [...picks].sort((x, y) => score(y) - score(x) || (cardOf.get(x.objectId) ?? "").localeCompare(cardOf.get(y.objectId) ?? ""))[0]!;
  }
  mayShuffleChoice(view: GameView, request: ActionRequest): Action {
    const seen = (request.revealed ?? []).map((r) => r.cardId);
    const allPoor = seen.length > 0 && seen.every((id) => this.ponderPoor(view, id));
    return request.actions.find((a) => a.type === (allPoor ? "acceptOptional" : "declineOptional")) ?? request.actions[0]!;
  }

  /** S17: a hand-zone self-discard ability (cycling). S22: resolved through the virtual list so the
   * Stoker's granted cycling is recognized too (pin 13 rides unchanged). */
  isCycling(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    if (!view.hand.some((c) => c.objectId === action.objectId)) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    // S55: cycling REPLACES the card (a draw, or its search) — Faerie Macabre's discard is an answer, not a cantrip
    return !!ab && ab.kind === "activated" && ab.zone === "hand" && ab.cost.discardSelf === true && ab.effects.some((e) => e.type === "draw" || e.type === "searchLibrary");
  }

  /** Book 53's gate, for a typed-cycling card that is not a burst spell (those have book 158). */
  private typedCyclingWanted(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("typedcycle")) return false;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (d?.spellEffect?.length && d.spellEffect.every((e) => e.type === "addMana")) return false;
    return !!ab && ab.kind === "activated" && ab.effects.some((e) => e.type === "searchLibrary") && !this.plainscyclingGated(view, action);
  }

  /** Book 158 (the Mountain ritual's Mountaincycling): an untargeted burst spell is never "dead", so its land cycling
   * has its own test: no land in hand and fewer than six in play. At the opponent's end step, when the mana is spare;
   * on our own turn before the land drop only while under four lands. */
  private burstCyclesForLand(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("burstcycle")) return false;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!d?.spellEffect?.length || !d.spellEffect.every((e) => e.type === "addMana")) return false;
    if (!ab || ab.kind !== "activated" || !ab.effects.some((e) => e.type === "searchLibrary")) return false;
    if (view.hand.some((c) => this.def(c.cardId)?.types.includes("Land"))) return false;
    const lands = view.battlefield.filter((o) => o.controller === view.you && this.def(o.cardId)?.types.includes("Land")).length;
    if (lands >= 6) return false;
    if (view.activePlayer !== view.you) return view.step === "END" && view.stack.length === 0;
    return view.step === "MAIN1" && view.stack.length === 0 && lands < 4;
  }

  /** S22 (A10 word 2): the Unwinder-discipline gate — true blocks the activation. */
  private bounceCostBlocked(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.returnToHand) return false;
    const me = view.you;
    const landsInPlay = view.battlefield.filter((o) => o.controller === me && (this.def(o.cardId)?.types ?? []).includes("Land")).length;
    const landInHand = view.hand.some((c) => this.def(c.cardId)?.types.includes("Land"));
    const maxNeed = Math.max(0, ...view.hand.filter((c) => !this.def(c.cardId)?.types.includes("Land")).map((c) => this.mv(c.cardId)));
    // Allowed with a land to replay, or when even after the bounce we can still pay next turn's plan.
    return !(landInHand || landsInPlay - 1 >= maxNeed);
  }

  /** S25 (the court's pins, pin-17 family): floors on self-charging activation costs.
   * Life cost: blocked at life ≤ 2 (the Witch's floor — at 3 the knife still has a handle).
   * Recoil (damage to:"you" in the effects): blocked when it meets-or-beats current life
   * (the Tyrant — the Gallows Djinn's never-lethal sibling).
   * Exile-top cost: blocked when it would leave the library under 3 (the Cleric's DECKED
   * walk; the floor is a first guess for guardian-sim to argue). */
  private costFloorBlocked(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated") return false;
    const me = view.you;
    if (ab.cost.life && view.life[me] - ab.cost.life <= 0) return true;
    if (ab.cost.life && view.life[me] <= 2) return true;
    if (ab.cost.exileTop && view.librarySizes[me] - ab.cost.exileTop < 3) return true;
    let recoil = 0;
    for (const e of ab.effects) if (e.type === "damage" && e.to === "you" && typeof e.amount === "number") recoil += e.amount;
    if (recoil > 0 && recoil >= view.life[me]) return true;
    return false;
  }

  /** S17: a spell in hand with no legal target on this board (so cycling it loses nothing).
   * S22: a LAND is dead to hand when we are flooded (≥6 in play with another land in hand) —
   * the Stoker's grant turns flooded draws into fuel. */
  cardIsDead(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d) return true;
    if (d.types.includes("Land")) {
      const inPlay = view.battlefield.filter((o) => o.controller === view.you && (this.def(o.cardId)?.types ?? []).includes("Land")).length;
      const spareLands = view.hand.filter((c) => this.def(c.cardId)?.types.includes("Land")).length;
      return inPlay >= 6 && spareLands >= 2;
    }
    return this.targetsAbsent(view, d);
  }

  /** S17 (cycling's dead-card test), shared post-S43 with the mana burst: a spell whose target specs
   * cannot all be met on this board. Approximate — graveyard and unknown predicates count as met. */
  private targetsAbsent(view: GameView, d: CardDef): boolean {
    const specs = d.targets ?? [];
    if (specs.length === 0) return false; // untargeted spells always have a use
    return !specs.every((spec) => view.battlefield.some((o) => this.targetAccepts(view, spec as never, o)));
  }
  /** Approximate legality from the view: a battlefield object the spec's base/anyOf predicates could accept. */
  private targetAccepts(view: GameView, spec: { predicate: string; anyOf?: { predicate: string; withKeyword?: string }[]; withKeyword?: string }, o: GameView["battlefield"][number]): boolean {
    const accepts = (spec: { predicate: string; anyOf?: { predicate: string; withKeyword?: string }[]; withKeyword?: string }, o: GameView["battlefield"][number]): boolean => {
      if (spec.anyOf) return spec.anyOf.some((alt) => accepts(alt, o));
      const dd = this.def(o.cardId);
      if (!dd) return false;
      const kw = spec.withKeyword ? o.keywords.includes(spec.withKeyword) : true;
      switch (spec.predicate) {
        case "artifact": return dd.types.includes("Artifact");
        case "enchantment": return dd.types.includes("Enchantment");
        case "creature": case "nonblackCreature": case "nonartifactNonblackCreature": case "anyTarget": return o.power !== null && kw;
        case "creatureYouControl": return o.power !== null && o.controller === view.you && kw;
        case "creatureYouDontControl": return o.power !== null && o.controller !== view.you && kw;
        case "permanent": case "nonlandPermanent": return kw;
        case "nonlandPermanentYouDontControl": return !dd.types.includes("Land") && o.controller !== view.you && kw;
        default: return true;
      }
    };
    return accepts(spec, o);
  }

  /** S17 (A6): modal choice v1 — Aether Channeler's shape. Prefer bouncing an opposing nonland
   * permanent worth ≥ 2.5 (their best), else draw, else the token; other modal cards fall back to
   * the first offered mode. Exposed for the book of shame. */
  modeChoice(view: GameView, request: ActionRequest): Action {
    const modes = request.actions.filter((a) => a.type === "chooseMode") as Extract<Action, { type: "chooseMode" }>[];
    if (modes.length <= 1) return modes[0] ?? request.actions[0]!;
    const legend = this.pairedModeChoice(view, request, modes);
    if (legend) return legend;
    const me = view.you;
    // Book 206 (`sacmode` — post-S77, Chris's Undead Gargantuan: "each opponent sacrifices a creature" beside "create two
    // Zombies"; the label rule took the tokens 116 times of 116, 104 of them with a creature of theirs on the table). Read
    // by the modes' effects: the sacrifice takes THEIR choice — their least creature — so it is worth that creature and
    // the half-point of tempo the predictor gives an edict; the tokens are worth their bodies. The larger is chosen; with
    // no creature of theirs, the tokens.
    if (!this.profile.off?.includes("sacmode")) {
      const ab = (this.def(request.source?.cardId ?? "")?.abilities ?? []).find((x) => x.kind === "triggered" && (x.modes?.length ?? 0) === modes.length);
      const fx = (m: (typeof modes)[number]) => (ab && ab.kind === "triggered" ? (ab.modes?.[m.mode]?.effects ?? []) : []);
      const sac = modes.find((m) => fx(m).length > 0 && fx(m).every((e) => e.type === "sacrifice" && "who" in e && e.who === "opponent" && e.predicate === "creature"));
      const tok = modes.find((m) => fx(m).length > 0 && fx(m).every((e) => e.type === "createToken" && e.who === "you"));
      if (sac && tok) {
        const theirs = view.battlefield.filter((o) => o.controller !== me && o.power !== null).map((o) => objectValue(this.defs, o, this.C)).sort((x, y) => x - y);
        if (theirs.length === 0) return tok;
        // (a token's body at its size — a 2/2 is a Bear's two — not at the evaluator's standing discount for tokens)
        const bodies = fx(tok).reduce((n, e) => { if (e.type !== "createToken") return n; const td = this.def(e.tokenId); return n + (typeof e.count === "number" ? e.count : 1) * (((td?.power ?? 1) + (td?.toughness ?? 1)) / 2); }, 0);
        return theirs[0]! + 0.5 > bodies ? sac : tok;
      }
    }
    const labelOf = (m: (typeof modes)[number]) => m.label.toLowerCase();
    const bounce = modes.find((m) => labelOf(m).includes("return"));
    const draw = modes.find((m) => labelOf(m).includes("draw"));
    const token = modes.find((m) => labelOf(m).includes("token"));
    const theirBest = Math.max(0, ...view.battlefield.filter((o) => o.controller !== me && !(this.def(o.cardId)?.types.includes("Land") ?? false)).map((o) => objectValue(this.defs, o, this.C)));
    if (bounce && theirBest >= 2.5) return bounce;
    // S45 (Dread Presence — the draw was taken 95 of 95): a DAMAGE mode beside a draw is chosen by the board — a
    // creature it kills, a lethal point, or our own life low (the draw costs life; the burn mode heals); else the
    // draw while the hand is short, the face once it is full. Keyed on the labels' shape, not the card.
    const damage = modes.find((m) => labelOf(m).includes("damage"));
    if (damage && draw) {
      const n = Number(/(\d+) damage/.exec(labelOf(damage))?.[1] ?? 2);
      const killable = view.battlefield.some((o) => o.controller !== me && o.toughness !== null && o.toughness - o.damage <= n && objectValue(this.defs, o, this.C) >= 1);
      const lethal = view.life[(1 - me) as 0 | 1] <= n;
      if (killable || lethal || view.life[me] <= 5) return damage;
      return view.hand.length <= 3 ? draw : damage;
    }
    // Book 114 (Reaper's Forerunner): a FIGHT mode, a graveyard EXILE mode, a token mode — see entersModes.
    const fight = modes.find((m) => labelOf(m).includes("fights")), yard = modes.find((m) => labelOf(m).includes("exile") && labelOf(m).includes("graveyard"));
    if (fight || yard) {
      const r = this.entersModesRead(view, request.source?.cardId);
      // one order for a mode and for a pair of them ("choose two" in the card's matrix): the graveyard when it is
      // worth taking, then a fight worth having, then the tokens; a fight not worth having is the last resort
      // S79 Part 2: in an ambush the body blocks — the fight (which spends it) only when it is worth more than the block and the tokens
      const src = !this.profile.off?.includes("ambush") && view.activePlayer !== me && view.step === "DECLARE_ATTACKERS" && view.combat.attackers.length > 0 && view.combat.blocks.length === 0 ? view.battlefield.find((o) => o.controller === me && o.cardId === request.source?.cardId && o.summoningSick !== false && !o.tapped) : undefined;
      if (src && r.fight > 0 && r.yard === 0) {
        const block = this.blockPlanWorth(view, view.combat.attackers) - this.blockPlanWorth({ ...view, battlefield: view.battlefield.filter((o) => o.id !== src.id) }, view.combat.attackers);
        if (block + AMBUSH_TOKENS > r.fight - objectValue(this.defs, src, this.C)) r.fight = 0;
      }
      const worth = (m: (typeof modes)[number]) => { const l = labelOf(m); return (l.includes("graveyard") && r.yard > 0 ? 100 : 0) + (l.includes("fights") ? (r.fight > 0 ? 50 : -1) : 0) + (l.includes("token") ? 10 : 0); };
      return [...modes].sort((x, y) => worth(y) - worth(x) || x.mode - y.mode)[0]!;
    }
    if (draw) return draw;
    return token ?? modes[0]!;
  }

  /**
   * Books 178–182 (post-S73a, Chris's five High Ground legends — "When this creature enters or attacks, choose one —"):
   * a modal trigger read by the SHAPE of its two modes, not by its card or the words of its label (the label rule read
   * Hydroilaur's "Return target card from your graveyard" as a bounce). Null when the pair is none of these.
   *  178 `yardmode`  — a self-fight beside a return from our graveyard to hand: the return when an extra-turn spell
   *       lies there (each attack buys the next turn); else the fight when it is worth having (book 114's read); else
   *       the return.
   *  179 `landmode`  — a land onto the battlefield beside a team pump until end of turn: the pump when the attackers
   *       already declared, each a point larger, are lethal; else the land.
   *  180 `untapmode` — tokens beside "untap each creature you control": the untap when two or more of our other
   *       creatures are tapped (they have milled, made mana or attacked, and will do it or block again); else the tokens.
   *       Book 183 (Chris's Bant Silt run, 23 choices read): the tapped creatures counted are those holding a {T}-only
   *       ability that is not mana — the Spirit's mill — so mana creatures and attackers alone never buy the untap.
   *  181 `powermode` — counters on itself beside damage equal to its power to a creature: the damage when it kills an
   *       opposing creature worth a card; else the counters. Never the damage with only our own side to aim at.
   *  182 `sweepmode` — a mass -N/-N that spares the source beside a bounce: the sweep when what dies across the table,
   *       less what dies on our side, is worth a card and more than the best thing the bounce would lift; else the bounce
   *       when the opponent has a nonland permanent; else the sweep if it costs us nothing.
   * Exposed for the books.
   */
  pairedModeChoice(view: GameView, request: ActionRequest, modes: Extract<Action, { type: "chooseMode" }>[]): Action | null {
    const d = request.source ? this.def(request.source.cardId) : undefined, off = this.profile.off ?? [];
    const ab = (d?.abilities ?? []).find((a) => a.kind === "triggered" && (a.modes ?? []).length > 0);
    if (!d || !ab || ab.kind !== "triggered") return null;
    const fx = (m: (typeof modes)[number]) => ab.modes?.[m.mode]?.effects ?? [];
    const withFx = (test: (e: Effect) => boolean) => modes.find((m) => fx(m).some(test));
    const me = view.you, opp = (1 - me) as 0 | 1;
    const src = view.battlefield.find((o) => o.controller === me && o.cardId === d.id);
    const val = (o: GameView["battlefield"][number]) => objectValue(this.defs, o, this.C);
    const isLand = (o: GameView["battlefield"][number]) => this.def(o.cardId)?.types.includes("Land") ?? false;

    const yard = withFx((e) => e.type === "returnFromGraveyard" && e.to === "hand" && e.target !== undefined), fight = withFx((e) => e.type === "fight" && !!e.self);
    if (yard && fight && !off.includes("yardmode")) {
      const extra = view.graveyardObjects[me].some((g) => (this.def(g.cardId)?.spellEffect ?? []).some((e) => e.type === "extraTurn"));
      if (extra) return yard;
      return this.entersModesRead(view, d.id).fight > 0 ? fight : yard;
    }
    const land = withFx((e) => e.type === "searchLibrary" && e.to === "battlefield" && (e.predicate === "landCard" || e.predicate === "basicLand"));
    const pump = withFx((e) => e.type === "modifyPT" && e.scope === "creaturesYouControl" && e.duration === "UNTIL_END_OF_TURN" && typeof e.power === "number" && e.power > 0);
    if (land && pump && !off.includes("landmode")) {
      const mine = view.combat.attackers.map((id) => view.battlefield.find((o) => o.id === id)).filter((o): o is NonNullable<typeof o> => !!o && o.controller === me);
      const each = fx(pump).reduce((n, e) => n + (e.type === "modifyPT" && typeof e.power === "number" ? e.power : 0), 0);
      const swing = mine.reduce((n, o) => n + Math.max(0, o.power ?? 0) + each, 0);
      return mine.length > 0 && swing >= view.life[opp] ? pump : land;
    }
    const tokens = withFx((e) => e.type === "createToken"), untap = withFx((e) => e.type === "untapTarget" && e.scope === "creaturesYouControl");
    if (tokens && untap && !off.includes("untapmode")) {
      // Book 183: only a tapped creature with a tap ability worth using again counts (a mill; not mana, not an attacker)
      const tapped = off.includes("rebuy") ? view.battlefield.filter((o) => o.controller === me && o.power !== null && o.tapped && o.id !== src?.id).length : this.tapRebuys(view, src?.id, true);
      return tapped >= 2 ? untap : tokens;
    }
    const counters = withFx((e) => e.type === "addCounters" && e.scope === "self"), dmg = withFx((e) => e.type === "damage" && typeof e.amount === "object" && (e.amount as { ref?: string }).ref === "sourcePower" && e.target !== undefined);
    if (counters && dmg && !off.includes("powermode")) {
      const p = Math.max(0, src?.power ?? d.power ?? 0);
      const kill = Math.max(0, ...view.battlefield.filter((o) => o.controller === opp && o.toughness !== null && !o.keywords.includes("indestructible") && o.toughness - o.damage <= p).map(val));
      return kill >= 1 ? dmg : counters;
    }
    const sweep = withFx((e) => e.type === "modifyPT" && e.scope === "allCreatures" && typeof e.toughness === "number" && e.toughness < 0), bounce = withFx((e) => e.type === "bounce" && e.target !== undefined);
    if (sweep && bounce && !off.includes("sweepmode")) {
      const n = -fx(sweep).reduce((m, e) => m + (e.type === "modifyPT" && typeof e.toughness === "number" ? e.toughness : 0), 0);
      const dies = (o: GameView["battlefield"][number]) => o.toughness !== null && o.id !== src?.id && o.toughness - o.damage <= n;
      const net = view.battlefield.reduce((s, o) => s + (dies(o) ? (o.controller === opp ? val(o) : -val(o)) : 0), 0);
      const lift = Math.max(0, ...view.battlefield.filter((o) => o.controller === opp && !isLand(o)).map((o) => val(o) * ((o as { token?: boolean }).token ? 1 : 0.6)));
      if (net >= 1 && net >= lift) return sweep;
      if (lift > 0) return bounce;
      return net >= 0 ? sweep : bounce;
    }
    return null;
  }

  /** Book 114 (Reaper's Forerunner): a creature whose ENTERS trigger is modal with a self-fight mode and/or a
   * graveyard-exile mode. What each is worth on this board: `yard` — the plan module's read (an opposing stack item
   * aimed at their graveyard, or their plan's piece lying in it); `fight` — the best opposing creature the fight
   * kills (deathtouch kills anything; else our power against its toughness), counted only when it beats the other
   * mode's two tokens: worth FIGHT_FLOOR when our creature dies in the fight, anything at all when it survives.
   * Keyed on the trigger's shape, not the card. */
  private entersModesRead(view: GameView, cardId: string | undefined): { yard: number; fight: number; modal: boolean; two: boolean } {
    const d = cardId ? this.def(cardId) : undefined;
    const ab = (d?.abilities ?? []).find((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && a.condition?.source === "self" && (a.modes ?? []).length > 0);
    const modes = ab && ab.kind === "triggered" ? ab.modes ?? [] : [];
    const hasYard = modes.some((m) => m.effects.some((e) => e.type === "exileGraveyard")), hasFight = modes.some((m) => m.effects.some((e) => e.type === "fight" && e.self));
    if (!d || (!hasYard && !hasFight)) return { yard: 0, fight: 0, modal: false, two: false };
    const yard = hasYard ? this.plans.yardExileWorth(view) : 0;
    let fight = 0;
    if (hasFight) {
      const pow = this.profile.off?.includes("fightwait") ? d.power ?? 0 : this.enteringPower(view, d), tough = d.toughness ?? 0, touch = (d.keywords ?? []).includes("deathtouch");
      for (const o of view.battlefield) {
        if (o.controller === view.you || o.power === null || o.toughness === null) continue;
        if (!(touch ? pow > 0 : pow >= o.toughness - o.damage) || o.keywords.includes("indestructible")) continue;
        const weDie = o.power >= tough || (o.power > 0 && o.keywords.includes("deathtouch"));
        const v = objectValue(this.defs, o, this.C);
        if (this.windowClosing(view, o)) fight = Math.max(fight, v, FIGHT_FLOOR); // book 195: a trade for it is the answer in time
        else if (v >= (weDie ? FIGHT_FLOOR : 0.5)) fight = Math.max(fight, v);
      }
    }
    return { yard, fight, modal: true, two: modes.every((m) => m.label.includes("; ")) };
  }
  /** Book 170: the power a creature of ours would have on entering — its printed power and every static P/T change on
   * the battlefield that would cover it (Clio's −1/−0 a depth counter; an anthem). A deathtouch fighter at zero power
   * kills nothing (book 122). */
  private enteringPower(view: GameView, d: CardDef): number {
    let p = d.power ?? 0;
    for (const o of view.battlefield) for (const a of this.def(o.cardId)?.abilities ?? []) {
      if (a.kind !== "static") continue;
      for (const e of a.effects) {
        if (e.type !== "modifyPT") continue;
        const sc = (e as { scope?: string }).scope, kw = (e as { withKeyword?: string }).withKeyword;
        if (!(sc === "allCreatures" || (sc === "creaturesYouDontControl" && o.controller !== view.you) || (sc === "creaturesYouControl" && o.controller === view.you))) continue;
        if (kw && !(d.keywords ?? []).includes(kw as never)) continue;
        const r = e.power as unknown as { ref?: string; kind?: string; times?: number } | number | undefined;
        p += typeof r === "number" ? r : r && r.ref === "countersOnSelf" ? (o.counters?.[r.kind!] ?? 0) * (r.times ?? 1) : 0;
      }
    }
    return p;
  }
  /**
   * Book 170 (post-S72, Chris's Nothing Dear finals: Emerald Snakes flashed Reaper's Forerunner in with his Clio on the
   * stack — the fight had no target, so two tokens, and Clio shrank them): a flash creature whose enters trigger can
   * fight is not cast in response to an opponent's CREATURE spell the fight would kill once it lands, worth the snake
   * (FIGHT_FLOOR) and more than the best fight on the board now. Wait for it to resolve; the window is any later
   * priority (their end step, or in response to its own end-step trigger before a depth counter lands). Off: "fightwait".
   * Exposed.
   */
  fightWaitGated(view: GameView, cardId: string): boolean {
    if (this.profile.off?.includes("fightwait")) return false;
    const d = this.def(cardId);
    const ab = (d?.abilities ?? []).find((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && a.condition?.source === "self" && (a.modes ?? []).some((m) => m.effects.some((e) => e.type === "fight" && e.self)));
    if (!d || !ab) return false;
    const pow = this.enteringPower(view, d), touch = (d.keywords ?? []).includes("deathtouch");
    const read = this.entersModesRead(view, cardId), now = read.fight;
    if (read.yard > 0) return false; // book 114: a graveyard worth exiling is taken now
    return view.stack.some((it) => {
      if (it.controller === view.you || it.kind !== "spell") return false;
      const c = this.def(it.cardId);
      if (!c || !c.types.includes("Creature") || c.power === undefined || c.toughness === undefined) return false;
      if ((c.keywords ?? []).includes("indestructible") || (c.keywords ?? []).includes("hexproof") || (c.keywords ?? []).includes("shroud")) return false;
      if (!(touch ? pow > 0 : pow >= (c.toughness ?? 0))) return false;
      const v = objectValue(this.defs, { id: it.id, cardId: it.cardId, controller: it.controller, tapped: false, damage: 0, attachedTo: null, power: c.power ?? 0, toughness: c.toughness ?? 0, keywords: [...(c.keywords ?? [])] } as never, this.C);
      return v >= FIGHT_FLOOR && v > now;
    });
  }
  /** On trial ("locksteal" — Chris's theft idea against Reaper Clio; a probe had the pilot's Protocols on Walls and
   * Birds, and Clio taken in half the games she appeared): a creature whose static shrinks every creature its
   * controller does not control (Clio's shape: modifyPT on creaturesYouDontControl by its own counters) is worth more
   * STOLEN than its body — our creatures get their power back and theirs lose as much. The swing: the points of
   * power now in the lock, on every creature either side (hers excepted), at the P/T rate; and one more a creature
   * for the counter she adds next turn. Credited to a steal Aura's cast at her (a conditional steal only where its
   * condition holds). */
  lockStealBonus(view: GameView, action: Action): number {
    if (action.type !== "castSpell" || !this.profile.trial?.includes("locksteal")) return 0;
    const me = view.you;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    if (!d || !(d.subtypes ?? []).includes("Aura")) return 0;
    const statics = (d.abilities ?? []).filter((a) => a.kind === "static");
    const steal = statics.find((a) => a.effects.some((e) => e.type === "gainControl" && (e as { scope?: string }).scope === "attached"));
    if (!steal || steal.kind !== "static") return 0;
    const t = (action.targets ?? [])[0];
    const host = t && t.kind === "object" ? view.battlefield.find((o) => o.id === t.id) : undefined;
    if (!host || host.controller === me || host.power === null) return 0;
    const shrink = statics.flatMap((a) => a.effects).reduce((n, e) => n + (e.type === "modifyPT" && (e as { scope?: string }).scope === "attached" && typeof e.power === "number" ? e.power : 0), 0);
    if (steal.condition?.atMost !== undefined && host.power + shrink > steal.condition.atMost) return 0;
    let perCreature = 0, grows = 0;
    for (const a of this.def(host.cardId)?.abilities ?? []) {
      if (a.kind !== "static") continue;
      for (const e of a.effects) {
        if (e.type !== "modifyPT" || (e as { scope?: string }).scope !== "creaturesYouDontControl") continue;
        const r = e.power as unknown as { ref?: string; kind?: string; times?: number } | number;
        const amt = typeof r === "number" ? r : r && r.ref === "countersOnSelf" ? (host.counters?.[r.kind!] ?? 0) * (r.times ?? 1) : 0;
        if (amt < 0) perCreature += -amt;
        if (typeof r !== "number" && r?.ref === "countersOnSelf" && (r.times ?? 1) < 0) grows += -(r.times ?? 1);
      }
    }
    if (perCreature === 0 && grows === 0) return 0;
    const covered = view.battlefield.filter((o) => o.power !== null && o.id !== host.id).length;
    return 0.4 * (perCreature + grows) * Math.max(1, covered) + 1.5; // (+1.5: the lock itself changes sides, whatever stands today)
  }

  /** On trial ("lockhold"): against a list that plays three or more copies of a lock creature (lockStealBonus's
   * shape), a steal Aura is kept for her — not cast at a creature worth less than three while none of hers is ours;
   * and while one of hers stands across the table, cast at nothing else. */
  lockHoldGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || !this.profile.trial?.includes("lockhold")) return false;
    const me = view.you;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    if (!d || !(d.subtypes ?? []).includes("Aura") || !(d.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "gainControl" && (e as { scope?: string }).scope === "attached"))) return false;
    const isLock = (cd: CardDef | undefined) => !!cd && (cd.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "modifyPT" && (e as { scope?: string }).scope === "creaturesYouDontControl"));
    if (this.lockCopiesMemo === null) this.lockCopiesMemo = this.profile.opponentDecklist.reduce((n, e) => n + (isLock(this.def(e.cardId)) ? e.count : 0), 0);
    if (this.lockCopiesMemo < 3) return false;
    const t = (action.targets ?? [])[0];
    const host = t && t.kind === "object" ? view.battlefield.find((o) => o.id === t.id) : undefined;
    if (!host || host.controller === me) return false;
    if (isLock(this.def(host.cardId))) return false;
    if (view.battlefield.some((o) => o.controller !== me && isLock(this.def(o.cardId)))) return true; // she is there: her, or nothing
    if (view.battlefield.some((o) => o.controller === me && isLock(this.def(o.cardId)))) return false; // one is ours already
    return objectValue(this.defs, host, this.C) < 3;
  }
  private lockCopiesMemo: number | null = null;

  /** Book 114: the cast of such a creature is worth what its trigger will do — the predictor does not resolve an
   * enters trigger. The graveyard's worth in full (it answers a plan); half the fight's kill (as book 89); the two
   * tokens otherwise. Exposed. */
  entersModesBonus(view: GameView, action: Action): number {
    if (action.type !== "castSpell") return 0;
    const r = this.entersModesRead(view, view.hand.find((c) => c.objectId === action.objectId)?.cardId);
    if (!r.modal) return 0;
    const parts = [r.yard, 0.5 * r.fight, 1].sort((x, y) => y - x);
    return r.two ? parts[0]! + parts[1]! : parts[0]!;
  }
  /** Book 114: against a list whose plan a graveyard exile answers, such a creature is HELD until the exile has
   * something to take (as Faerie Macabre, book 105) — the snake is the answer, not a body. `off: ["yardhold"]`. Exposed. */
  entersModesHeld(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("yardhold")) return false;
    const op = this.profile.opponentPlan;
    if (!op || !op.answers.graveyardExile || op.for === "opponents") return false; // S76 (ADR-209): against a fair deck the snake is a body too
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    const hasYard = (d?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && (a.modes ?? []).some((m) => m.effects.some((e) => e.type === "exileGraveyard")));
    return hasYard && this.plans.yardExileWorth(view) === 0;
  }

  /** S15 Part 3.1 — ranked tutor policy v1 (exposed for the book of shame).
   * Growth (basics only): the basic of a colour we need most — coloured
   * symbols in hand minus lands of that colour on our battlefield.
   * Tutor (any card): if the hand is land-light (<2), a needed basic; else
   * the best castable-soon nonland (mv ≤ lands+1), highest mv first — the
   * discard/bottom ranking inverted; never a land while holding ≥3 lands. */
  /** Book 175 (R-132): the card ids our library still holds — the decklist less the cards we can see (hand, the
   * permanents we own, our graveyard). Null without a decklist. Exposed for the book. */
  remainingLibrary(view: GameView): string[] | null {
    const deck = this.profile.decklist;
    if (!deck) return null;
    const left = new Map(deck.map((e) => [e.cardId, e.count]));
    const seen = [...view.hand.map((c) => c.cardId), ...view.battlefield.filter((o) => (o.owner ?? o.controller) === view.you && !o.token && !o.id.startsWith("pred_")).map((o) => o.cardId), ...view.graveyardObjects[view.you].map((g) => g.cardId)];
    for (const c of seen) if (left.has(c)) left.set(c, left.get(c)! - 1);
    return [...left].flatMap(([c, n]) => Array.from({ length: Math.max(0, n) }, () => c));
  }

  /** Book 175 (R-132, the Order Druid): an ability that SACRIFICES its source to search onto the battlefield is an instant-
   * speed tutor — spent in our own upkeep (book 211) or at the opponent's end step (the mana is spare; the find is ready on our turn), or at once when the
   * source is about to be lost (an opposing spell or ability on the stack targets it, or it is in a blocked or blocking
   * combat it does not survive — read as: it is in combat at all, damage step not yet dealt). Off: "orderfind". */
  selfSacSearchGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("orderfind")) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || ab.cost.sacrifice?.predicate !== "self" || !ab.effects.some((e) => e.type === "searchLibrary" && e.to === "battlefield" && e.predicate === "creatureCard")) return false; // S73a: a creature search only — the gate held Evolving Wilds to their end step too (the Levy, the Undertow)
    if (this.sourceThreatened(view, action.objectId)) return false;
    const inCombat = view.combat.attackers.includes(action.objectId) || view.combat.blocks.some((b) => b.blocker === action.objectId || b.attacker === action.objectId);
    if (inCombat && (view.step === "DECLARE_BLOCKERS")) return false;
    // Book 211 (how Chris plays his Order Druids; +5.1 ± 0.9 in matches over eight lists): cracked in our own upkeep, the first
    // chance it has — it was cracked in 39% of the games it was cast in, 67% now. Off: "sacupkeep".
    if (!this.profile.off?.includes("sacupkeep") && view.activePlayer === view.you && view.step === "UPKEEP" && view.stack.length === 0) return false;
    return !(view.activePlayer !== view.you && view.step === "END" && view.stack.length === 0);
  }

  /** Book 175: an opposing spell or ability on the stack that kills, burns, exiles, bounces or edicts — aimed at this
   * permanent or not (a sweeper, a ping at a creature, an edict). The answer window for an ability the source may not
   * survive to use. A −X/−X `modifyPT` counts; a pump does not. */
  sourceThreatened(view: GameView, objectId: string): boolean {
    const KILLS = new Set(["destroy", "destroyAll", "damage", "damageAll", "exile", "bounce", "sacrifice", "modifyPT"]);
    return view.stack.some((it) => {
      if (it.controller === view.you) return false;
      if ((it.targets ?? []).some((t) => t.kind === "object" && t.id === objectId)) return true;
      const d = this.def(it.cardId); if (!d) return false;
      const effs = it.kind === "spell" ? (d.spellEffect ?? []) : (d.abilities ?? []).flatMap((a) => (a.kind === "activated" || a.kind === "triggered" ? a.effects : []));
      return effs.some((e) => KILLS.has(e.type) && !(e.type === "modifyPT" && typeof (e as { toughness?: unknown }).toughness === "number" && ((e as { toughness: number }).toughness >= 0)));
    });
  }

  /** Book 180 (Whelkin): in our first main phase we control an untapped creature, free to attack, whose attack trigger can
   * untap each creature we control, and nothing across the table would kill it in a block — so a tap ability used now by
   * ANOTHER creature is used again after the attack. Off: "untapmode". Exposed. */
  untapSwingReady(view: GameView, tapperId: string): boolean {
    if (this.profile.off?.includes("untapmode") || view.activePlayer !== view.you || view.step !== "MAIN1" || view.stack.length !== 0) return false;
    const opp = (1 - view.you) as 0 | 1;
    return view.battlefield.some((o) => {
      if (o.controller !== view.you || o.id === tapperId || o.tapped || o.summoningSick || o.cantAttack || o.power === null || o.toughness === null) return false;
      const d = this.def(o.cardId);
      if (!(d?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ATTACKS" && (a.modes ?? []).some((m) => m.effects.some((e) => e.type === "untapTarget" && e.scope === "creaturesYouControl")))) return false;
      const left = o.toughness - o.damage;
      return !view.battlefield.some((b) => b.controller === opp && !b.tapped && !b.cantBlock && b.power !== null && (b.power >= left || (b.power > 0 && b.keywords.includes("deathtouch"))));
    });
  }

  /** Book 183: does this creature of ours hold a {T}-only activated ability that is not a mana ability (printed or
   * granted — the Silt Spirit's mill)? */
  private holdsRebuy(view: GameView, objectId: string): boolean {
    for (let i = 0; i < 16; i++) {
      const ab = viewAbilityAt(view, this.defs, objectId, i);
      if (!ab) return false;
      if (ab.kind === "activated" && ab.cost.tap && !ab.cost.mana && !ab.cost.sacrifice && ab.effects.length > 0 && !ab.effects.some((e) => e.type === "addMana")) return true;
    }
    return false;
  }
  /** Book 183: our creatures other than `exceptId`, tapped (or untapped), that hold such an ability. Exposed. */
  tapRebuys(view: GameView, exceptId: string | undefined, tapped: boolean): number {
    return view.battlefield.filter((o) => o.controller === view.you && o.power !== null && o.tapped === tapped && o.id !== exceptId && this.holdsRebuy(view, o.id)).length;
  }
  /** Book 183 (Chris's Bant Silt run, round four game two: everything tapped for the mill, the second Whelkin cast, one
   * kept, each creature untapped and tapped again — the last eleven cards): the card in our hand that is a second copy
   * of a legend we control whose ENTER trigger can untap each creature we control, and that our untapped lands and
   * artifacts could pay for (a count against its mana value; colours unread) — a six-mana "untap everything". Our main
   * phase, an empty stack. Off: "rebuy". Exposed. */
  untapSpellInHand(view: GameView): string | null {
    if (this.profile.off?.includes("rebuy") || this.profile.off?.includes("untapmode") || view.activePlayer !== view.you || (view.step !== "MAIN1" && view.step !== "MAIN2") || view.stack.length !== 0) return null;
    const sources = view.battlefield.filter((o) => o.controller === view.you && !o.tapped && o.power === null && (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "activated" && a.effects.some((e) => e.type === "addMana"))).length;
    for (const c of view.hand) {
      const d = this.def(c.cardId);
      if (!d || !(d.supertypes ?? []).includes("Legendary") || !view.battlefield.some((o) => o.controller === view.you && o.cardId === d.id)) continue;
      if (!(d.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && (a.modes ?? []).some((m) => m.effects.some((e) => e.type === "untapTarget" && e.scope === "creaturesYouControl")))) continue;
      if (sources >= manaValue(parseManaCost(d.manaCost))) return c.objectId;
    }
    return null;
  }

  /** Book 183: that cast, once two or more creatures are tapped for it, is worth their abilities over again — three
   * quarters of a card each (an interim weight; the prediction sees only a second body the legend rule removes). */
  untapSpellBonus(view: GameView, action: Action): number {
    if (action.type !== "castSpell" || this.untapSpellInHand(view) !== action.objectId) return 0;
    const n = this.tapRebuys(view, undefined, true);
    return n >= 2 ? 0.75 * n : 0;
  }

  /** Book 184 (`endtap` — Chris, reading the pilot's Bant Silt losses: 47 of 225 free end-step mills left unused, Wrackroot
   * used 7 times in 44 games): at the opponent's end step, an ability of a permanent we control whose cost is only {T}
   * and mana spends nothing — what it taps untaps in our untap step, before it could block or pay again. The scorer
   * charged the tap as lost defence, so a mill read a tenth of a point over a pass and the softmax passed one window in
   * five. Here the charge is given back (the position read with our permanents untapped, for the action and for the
   * pass alike), and an activation that then reads better than passing is taken as sure (two points: no softmax climbs
   * it). Not a mana ability (mana empties with the step), not a cost that discards, sacrifices, returns or exiles.
   * Off: "endtap". Exposed. */
  endStepTapBonus(view: GameView, action: Action, predView: GameView, adjustment: number): number {
    if (action.type !== "activateAbility" || this.profile.off?.includes("endtap") || view.activePlayer === view.you || view.step !== "END") return 0;
    const src = view.battlefield.find((o) => o.id === action.objectId);
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!src || src.controller !== view.you || !ab || ab.kind !== "activated" || ab.effects.some((e) => e.type === "addMana")) return 0;
    if (Object.keys(ab.cost).some((k) => k !== "tap" && k !== "mana" && (ab.cost as Record<string, unknown>)[k] !== undefined)) return 0;
    const untap = (v: GameView): GameView => ({ ...v, battlefield: v.battlefield.map((o) => (o.controller === view.you && o.tapped ? { ...o, tapped: false } : o)) });
    const ev = (v: GameView) => evaluate(v, this.profile, this.defs);
    const refund = (ev(untap(predView)) - ev(predView)) - (ev(untap(view)) - ev(view));
    const gain = ev(untap(predView)) + adjustment - ev(untap(view));
    return Math.max(0, refund) + (gain > 0 ? 2 : 0);
  }

  /** Book 189 (concern 94; the probe — with a Silt Spirit out the pilot attacked on 26% of its turns, the Traumatizer
   * on 17 of the 20 it could, and on 38% of those turns in the games it lost against 17% in the games it won; Chris on
   * 12% of his, with Whelkin alone, which has vigilance): the cards a creature's {T}-only mill takes (book 176's shape:
   * no mana, no sacrifice; its own ability or a granted one), 0 when it has none. Exposed. */
  tapMillOf(view: GameView, objectId: string): number {
    const src = view.battlefield.find((o) => o.id === objectId);
    if (!src || src.power === null) return 0;
    let best = 0;
    for (let i = 0; i < 24; i++) {
      const ab = viewAbilityAt(view, this.defs, objectId, i);
      if (!ab) break;
      if (ab.kind !== "activated" || !ab.cost.tap || ab.cost.mana || ab.cost.sacrifice) continue;
      const n = ab.effects.reduce((m, e) => m + (e.type === "mill" ? (typeof e.count === "number" ? e.count : (e.count as { ref?: string }).ref === "sourceToughness" ? Math.max(0, src.toughness ?? 0) : 0) : 0), 0);
      if (n > best) best = n;
    }
    return best;
  }

  /** Book 176 (R-133, the Silt Spirit): a creature's {T}-only mill (no mana in the cost) at a player is spent at the
   * opponent's end step — the creature untaps in our untap step, so it costs no block and no attack — or at once when the
   * creature may not live to use it (an opposing threat on the stack), or when the mill empties the target's library.
   * Off: "tapmill". */
  tapMillTimingGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("tapmill")) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.tap || ab.cost.mana || ab.cost.sacrifice || !ab.effects.some((e) => e.type === "mill")) return false;
    const src = view.battlefield.find((o) => o.id === action.objectId);
    if (!src || src.power === null) return false; // a land's or an artifact's tap: the S40/S70 rules
    if (view.activePlayer !== view.you && view.step === "END" && view.stack.length === 0) return false;
    if (this.untapSwingReady(view, action.objectId)) return false; // book 180: mill now, attack, untap, mill again
    if (this.untapSpellInHand(view)) return false; // book 183: mill now, cast the second copy, untap, mill again
    if (this.sourceThreatened(view, action.objectId)) return false;
    const t = ((action as { targets?: ResolvedTarget[] }).targets ?? [])[0];
    const who = t?.kind === "player" ? t.player : 1 - view.you;
    const n = ab.effects.reduce((m, e) => m + (e.type === "mill" ? (typeof e.count === "number" ? e.count : (e.count as { ref?: string }).ref === "sourceToughness" ? Math.max(0, src.toughness ?? 0) : 0) : 0), 0);
    if (who !== view.you && n >= (view.librarySizes[who as 0 | 1] ?? 99)) return false; // it empties them: now
    return true;
  }

  searchChoice(view: GameView, request: ActionRequest): Action {
    const picks = request.actions.filter((a): a is Extract<Action, { type: "searchPick" }> => a.type === "searchPick");
    const decline = request.actions.find((a) => a.type === "declineSearch") ?? request.actions[0]!;
    if (picks.length === 0) return decline;
    const cardOf = new Map((request.revealed ?? []).map((r) => [r.objectId, r.cardId]));
    // Book 175 (R-132): a creature search onto the battlefield takes the best body — what it costs to cast is beside the
    // point (the reanimator's worth: mana value, size, an enter trigger); the legend we already control is never taken.
    if (!this.profile.off?.includes("orderfind") && (request.source?.effects ?? []).some((e) => e.type === "searchLibrary" && e.to === "battlefield" && e.predicate === "creatureCard")) {
      const legendHeld = (c: string) => (this.def(c)?.supertypes ?? []).includes("Legendary") && view.battlefield.some((o) => o.controller === view.you && o.cardId === c);
      const ok = picks.filter((a) => !legendHeld(cardOf.get(a.objectId) ?? ""));
      // On trial ("fetchland" — S78, Chris's Order Druid): a body that makes a creature token when a land enters is worth
      // that token too while a land waits in hand (the forced-fetch study: Baloths over the Wurm with a land, not without).
      const land = !!this.profile.trial?.includes("fetchland") && view.hand.some((c) => this.def(c.cardId)?.types.includes("Land"));
      const landfall = (c: string) => (land ? (this.def(c)?.abilities ?? []) : []).reduce((n, ab) => n + (ab.kind === "triggered" && ab.event === "LAND_ENTERS_UNDER_YOUR_CONTROL" ? ab.effects.reduce((m, e) => m + (e.type === "createToken" ? this.def(e.tokenId)?.power ?? 0 : 0), 0) : 0), 0);
      const w = (a: (typeof picks)[number]) => { const c = cardOf.get(a.objectId) ?? ""; return reanimationWorth(this.def(c)) + landfall(c); };
      if (ok.length) return [...ok].sort((a, b) => w(b) - w(a) || (cardOf.get(a.objectId) ?? "").localeCompare(cardOf.get(b.objectId) ?? ""))[0]!;
    }
    // Book 179 (Drakonyx; Earthrise reads it too): a search for ANY land onto the battlefield, in a list with an ENGINE
    // land — one that triggers when a land of a subtype enters (Valakut and its Mountains): the engine land while we
    // control fewer than two and the list can feed it (five of the subtype between the battlefield and the library);
    // then a land of that subtype, a basic first. Off: "landmode".
    if (!this.profile.off?.includes("landmode") && (request.source?.effects ?? []).some((e) => e.type === "searchLibrary" && e.to === "battlefield" && e.predicate === "landCard")) {
      const feeds = (c: string): string | undefined => { for (const a of this.def(c)?.abilities ?? []) if (a.kind === "triggered" && a.event === "LAND_ENTERS_UNDER_YOUR_CONTROL") { const s = (a.condition as { subtype?: string[] } | undefined)?.subtype?.[0]; if (s) return s; } return undefined; };
      const mineLands = view.battlefield.filter((o) => o.controller === view.you && this.def(o.cardId)?.types.includes("Land"));
      const sub = picks.map((a) => feeds(cardOf.get(a.objectId) ?? "")).find(Boolean) ?? mineLands.map((o) => feeds(o.cardId)).find(Boolean);
      if (sub) {
        const has = (c: string) => (this.def(c)?.subtypes ?? []).includes(sub);
        const engines = mineLands.filter((o) => feeds(o.cardId) === sub).length;
        const lib = this.remainingLibrary(view); // unknown list: a land of the subtype on offer is taken as enough
        const fed = lib ? mineLands.filter((o) => has(o.cardId)).length + lib.filter(has).length : picks.some((x) => has(cardOf.get(x.objectId) ?? "")) ? 5 : 0;
        const engine = picks.find((a) => feeds(cardOf.get(a.objectId) ?? "") === sub);
        if (engine && engines < 2 && fed >= 5) return engine;
        if (engines > 0) {
          const typed = picks.filter((a) => has(cardOf.get(a.objectId) ?? ""));
          const basic = typed.find((a) => (this.def(cardOf.get(a.objectId) ?? "")?.supertypes ?? []).includes("Basic"));
          if (basic ?? typed[0]) return (basic ?? typed[0])!;
        }
      }
    }
    const me = view.you;
    const myLands = view.battlefield.filter((o) => o.controller === me && this.def(o.cardId)?.types.includes("Land"));
    const handLands = view.hand.filter((c) => this.def(c.cardId)?.types.includes("Land")).length;
    // Colour need: symbols in hand costs minus lands producing that colour.
    const need: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    for (const c of view.hand) {
      const cost = this.def(c.cardId)?.manaCost ?? "";
      for (const col of Object.keys(need)) need[col]! += (cost.match(new RegExp(`\\{${col}\\}`, "g")) ?? []).length;
    }
    for (const l of myLands) {
      const prod = this.def(l.cardId)?.abilities?.flatMap((a) => ("effects" in a ? a.effects : []))?.find((e) => e.type === "addMana");
      const m = prod && prod.type === "addMana" ? prod.mana ?? "" : "";
      for (const col of Object.keys(need)) if (m.includes(`{${col}}`)) need[col]! -= 1;
    }
    const basicColor = (cardId: string): string | null => {
      const d = this.def(cardId);
      if (!d?.types.includes("Land")) return null;
      const m = d.abilities?.flatMap((a) => ("effects" in a ? a.effects : [])).find((e) => e.type === "addMana");
      const s = m && m.type === "addMana" ? m.mana ?? "" : "";
      return (["W", "U", "B", "R", "G"].find((c) => s.includes(`{${c}}`)) as string | undefined) ?? null;
    };
    const lands = picks.filter((a) => this.def(cardOf.get(a.objectId) ?? "")?.types.includes("Land"));
    const nonlands = picks.filter((a) => !lands.includes(a));
    // S31 (book 47 — Buried Alive under the Artisan): a search that puts its find in the GRAVEYARD is
    // stocking a reanimator — take the best body to bring back (the Zombify/Unearth valuation: mana
    // value, size, an ETB), never the Tutor's castable-soon pick. The Artisan before the Serra before
    // the Gravedigger; S30's cast counts had the chooser burying Gravediggers.
    const toGraveyard = (request.source?.effects ?? []).some((e) => e.type === "searchLibrary" && e.to === "graveyard");
    // S55 (books 100–101): a combo list's searches are the plan's — the setup buries the piece (three Ushers), the
    // tutor fetches the missing half
    const planPick = this.plans.planSearchPick(view, request, picks, cardOf, toGraveyard);
    if (planPick) return planPick;
    if (toGraveyard && nonlands.length > 0) {
      // book 99: the loop's second copy goes to the graveyard when the first is in hand or on our battlefield
      const holds = (cardId: string) => view.hand.some((c) => c.cardId === cardId) || view.battlefield.some((o) => o.controller === view.you && o.cardId === cardId);
      const worth = (cardId: string): number => reanimationWorth(this.def(cardId)) + (holds(cardId) && this.loopWorth({ ...view, graveyardObjects: view.graveyardObjects.map((g, p) => (p === view.you ? [...g, { objectId: "pred_buried", cardId }] : g)) as GameView["graveyardObjects"] }, this.def(cardId), view.hand.some((c) => c.cardId === cardId) ? undefined : "pred_buried") > 0 ? LOOP_WORTH : 0);
      return [...nonlands].sort((a, b) => worth(cardOf.get(b.objectId) ?? "") - worth(cardOf.get(a.objectId) ?? "") || (cardOf.get(a.objectId) ?? "").localeCompare(cardOf.get(b.objectId) ?? ""))[0]!;
    }
    // S30 (Wood Elves — Pell, Quill): a land is scored by the BEST need over every colour it produces,
    // so a Breeding Pool covers the blue pip a Forest cannot; a dual wins ties (book 44).
    const landColors = (cardId: string): string[] => {
      const d = this.def(cardId);
      if (!d?.types.includes("Land")) return [];
      const out = new Set<string>();
      for (const a of d.abilities ?? []) for (const e of ("effects" in a ? a.effects : [])) if (e.type === "addMana" && e.mana) for (const c of ["W", "U", "B", "R", "G"]) if (e.mana.includes(`{${c}}`)) out.add(c);
      return [...out];
    };
    const landScore = (cardId: string): number => { const cs = landColors(cardId); return cs.length === 0 ? -99 : Math.max(...cs.map((c) => need[c] ?? 0)) + 0.1 * (cs.length - 1); };
    void basicColor;
    const bestLand = [...lands].sort((a, b) => landScore(cardOf.get(b.objectId) ?? "") - landScore(cardOf.get(a.objectId) ?? ""))[0];
    if (nonlands.length === 0) return bestLand ?? decline;
    if (handLands < 2 && bestLand) return bestLand;
    const castableSoon = (a: Extract<Action, { type: "searchPick" }>) => this.mv(cardOf.get(a.objectId) ?? "") <= myLands.length + 1;
    const ranked = [...nonlands].sort((a, b) => {
      const ca = castableSoon(a) ? 1 : 0, cb = castableSoon(b) ? 1 : 0;
      if (ca !== cb) return cb - ca;
      const d = this.mv(cardOf.get(b.objectId) ?? "") - this.mv(cardOf.get(a.objectId) ?? "");
      if (d !== 0) return d;
      return (cardOf.get(a.objectId) ?? "").localeCompare(cardOf.get(b.objectId) ?? "");
    });
    return ranked[0]!;
  }

  private hasXCost(view: GameView, action: Action): boolean {
    if (action.type === "castSpell") {
      const card = view.hand.find((c) => c.objectId === action.objectId);
      const d = card ? this.def(card.cardId) : undefined;
      return !!d && d.manaCost.includes("X");
    }
    if (action.type === "activateAbility") {
      const o = view.battlefield.find((b) => b.id === action.objectId);
      const ab = o ? this.def(o.cardId)?.abilities?.[action.abilityIndex] : undefined;
      return !!ab && ab.kind === "activated" && typeof ab.cost.mana === "string" && ab.cost.mana.includes("X");
    }
    return false;
  }

  private priorityChoice(view: GameView, request: ActionRequest): Action {
    // S56 (book 108): a payment begun by hand is finished before anything else is weighed — the next tap, then the cast
    if (this.pendingPay) {
      const { taps, then } = this.pendingPay, next = taps.shift();
      const found = next ? this.tapAction(request, next) : request.actions.find((a) => JSON.stringify(a) === then);
      if (!next || !found) this.pendingPay = null;
      if (found) return found;
    }
    const candidates = this.pruneExchanges(view, request.actions.filter((a) => a.type !== "tapForMana" && a.type !== "untapForMana" && !this.landPutIdle(view, a))); // book 215; S25 r3: takebacks are human conveniences
    if (candidates.length === 1) return candidates[0]!;
    // S35 Part 3 (Chris: Oriel skipped her first land twice; measured 24.7% of apprentice first main phases
    // passed over an available land when pass was the only alternative — the softmax at 1.2 over a small
    // gap): a land drop with NO competing play is never passed over, at any profile (book 51).
    const landsOnly = this.landOnlyCandidates(candidates);
    if (landsOnly) {
      if (landsOnly.length === 1) return landsOnly[0]!;
      return landsOnly[this.softmaxPick(landsOnly.map((a) => this.scorePriorityAction(view, a)))]!; // which land — a real choice; passing is not
    }
    // r9: a landfall permanent in hand is cast before the land drop (book 56).
    const first = this.landfallFirstCandidates(view, candidates) ?? candidates;
    if (!this.profile.off?.includes("landput")) { const put = first.find((a) => a.type === "activateAbility" && this.landsToPut(view, a.objectId)?.ability === a.abilityIndex); if (put) return put; } // book 215: before the land drop
    const pool = this.watcherFirstCandidates(view, first) ?? first; // post-S48 (book 87)
    this.offered = candidates; // S55: the plan reads what the engine actually offers (colours and timing included)
    const scores = pool.map((a) => this.scorePriorityAction(view, a));
    this.offered = null;
    this.orderHold = null;
    const lead = this.openManaRead(view, pool, scores); // book 213: the casts read against their open counter mana
    const pick = pool[this.softmaxPick(lead.scores)]!;
    if (lead.orderHold && pick === lead.lead) this.orderHold = lead.orderHold; // the lesser goes first and is paid so that the better can follow
    const reserve = this.reservePayment(view, request, pick);
    if (reserve) return reserve;
    // S27 r2: the Witch's per-turn budget — count each life-for-cards activation taken.
    if (pick.type === "activateAbility") {
      const ab = viewAbilityAt(view, this.defs, pick.objectId, pick.abilityIndex);
      if (ab && ab.kind === "activated" && ab.cost.life && ab.effects.some((e) => e.type === "draw")) {
        if (this.lifeDrawsThisTurn.turn !== view.turn) this.lifeDrawsThisTurn = { turn: view.turn, n: 0 };
        this.lifeDrawsThisTurn.n += 1;
      }
    }
    return pick;
  }

  /** Book 193 (`legendkeep` — Chris's Hydro Rock run, round 14 game two: the Reeve list returned his second Hydroilaur
   * beside the first five turns running, kept the OLDER copy, and the newcomer's fight had no source — 701.14b, R-106 —
   * so his Pelakka Wurm never died and the list took turn after turn without winning): when the legend's enter trigger
   * has the source itself fight, the copy that just entered is the one kept; its trigger is the reason it was returned.
   * Anything else keeps the first, as before. Exposed for the book. */
  legendKeepChoice(view: GameView, request: ActionRequest): Action {
    const keeps = request.actions.filter((a): a is Extract<Action, { type: "keepLegend" }> => a.type === "keepLegend");
    if (keeps.length < 2 || this.profile.off?.includes("legendkeep")) return request.actions[0]!;
    const d = this.def(view.battlefield.find((o) => o.id === keeps[0]!.objectId)?.cardId ?? "");
    const selfFight = (d?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && [...a.effects, ...(a.modes ?? []).flatMap((m) => m.effects)].some((e) => e.type === "fight" && (e as { self?: boolean }).self === true));
    return selfFight ? keeps[keeps.length - 1]! : request.actions[0]!;
  }

  /**
   * Book 213 (S79 Part 3, `openmana`; order and the wait on Chris's word, −0.85 ± 0.70 for the five counter lists they face; concern 139 — of the field's casts into open counter mana 28% were countered, and in 62% of
   * those another line kept the card): our own main phase, an empty stack, a chance p that the better spell is
   * countered. What each line is worth against casting the better spell now, its gain over passing vB, a lesser vL:
   *   order  both can be paid for: the lesser first, when it would draw the counter too — pL × (vB − vL);
   *   bait   (on trial, "openmana:bait": worth nothing measured) only one can: the same, less a turn's delay of the difference — (0.75 pL − 0.3)(vB − vL): their second
   *          counter is a quarter as likely, and a delayed spell loses three tenths. Not when we are losing the race;
   *   wait   nothing lesser: pass, when they are likely to tap low before our next turn (their own spells at their
   *          mana) and the delay costs less than the counter. Never for an aggressive list (concern 109: walking in is
   *          its gamble), never in a losing race.
   * Rewrites scores only; every gate and every other play stands. Exposed for the tests.
   */
  openManaRead(view: GameView, pool: readonly Action[], scores: readonly number[]): { scores: number[]; lead: Action | null; orderHold: string | null } {
    const none = { scores: [...scores], lead: null, orderHold: null };
    if (this.profile.off?.includes("openmana") || this.profile.holdTricks === false || this.profile.plan || view.activePlayer !== view.you || view.stack.length > 0 || (view.step !== "MAIN1" && view.step !== "MAIN2")) return none;
    const passAt = pool.findIndex((a) => a.type === "pass"); if (passAt < 0) return none;
    const threat = this.openThreat(view); if (!threat.items.some((x) => x.kind === "counter")) return none;
    const runs = (r: "order" | "bait" | "wait") => (r === "bait" ? !!this.profile.trial?.includes("openmana:bait") : !this.profile.off?.includes(`openmana:${r}`)); // bait stays on trial (Chris, 2026-12-29)
    const base = scores[passAt]!;
    // each spell once, at its best variant (targets, X)
    const best = new Map<string, { i: number; d: CardDef; v: number; p: number }>();
    pool.forEach((a, i) => {
      if (a.type !== "castSpell" || !Number.isFinite(scores[i]!)) return;
      const d = this.def(view.hand.find((c) => c.objectId === a.objectId)?.cardId ?? ""); if (!d) return;
      const v = scores[i]! - base, had = best.get(a.objectId);
      if (v > 0 && (!had || v > had.v)) best.set(a.objectId, { i, d, v, p: threat.counter(d) });
    });
    const spells = [...best.values()].sort((x, y) => y.v - x.v), B = spells[0];
    if (!B || B.p < OPEN_MANA.least) return none;
    const out = [...scores], racing = this.losingRace(view, view.you), sources = this.manaSources(view), pool0 = Object.values(view.manaPool).every((n) => n === 0);
    const setBelow = (cap: number) => pool.forEach((a, i) => { if (a.type === "castSpell" && a.objectId === (pool[B.i] as { objectId: string }).objectId && Number.isFinite(out[i]!)) out[i] = Math.min(out[i]!, cap); });
    let win: { gain: number; L: (typeof spells)[number]; both: boolean } | null = null;
    for (const L of spells.slice(1)) {
      if (L.p < B.p / 2 || L.d.id === B.d.id) continue; // a spell they would let by, or cannot counter, draws nothing
      const both = pool0 && !!reserveTaps(sources, L.d.manaCost, (pool[L.i] as { x?: number }).x ?? 0, B.d.manaCost);
      if (both ? !runs("order") : !runs("bait") || racing) continue;
      const gain = (both ? L.p : 0.75 * L.p - OPEN_MANA.delay) * (B.v - L.v);
      if (gain > 0 && (!win || gain > win.gain)) win = { gain, L, both };
    }
    if (win) { setBelow(scores[win.L.i]! - Math.max(win.gain, OPEN_MANA.margin)); return { scores: out, lead: pool[win.L.i]!, orderHold: win.both ? B.d.manaCost : null }; }
    if (spells.length === 1 && runs("wait") && !racing && this.profile.archetype !== "aggro") {
      const low = this.tapsLowChance(view, threat), now = 1 - B.p, later = (1 - OPEN_MANA.delay) * (1 - B.p * (1 - low));
      if (later > now) { setBelow(base - Math.max((later - now) * B.v, OPEN_MANA.margin)); return { scores: out, lead: pool[passAt]!, orderHold: null }; }
    }
    return none;
  }
  private orderHold: string | null = null;
  /** The chance they spend their next turn's mana below their cheapest counter: a spell of their list, cast at sorcery
   * speed, that their lands pay for and that leaves less than the counter costs — held, and drawn into by one card. */
  private tapsLowChance(view: GameView, threat: OpenThreat): number {
    const opp = (1 - view.you) as 0 | 1, lands = view.battlefield.filter((o) => o.controller === opp && this.def(o.cardId)?.types.includes("Land")).length;
    const cheapest = Math.min(...threat.items.filter((x) => x.kind === "counter").map((x) => this.mv(x.cardId)));
    if (!threat.known || !Number.isFinite(cheapest)) return 0;
    const seen = [...view.graveyards[opp], ...view.battlefield.filter((o) => (o.owner ?? o.controller) === opp && !o.token).map((o) => o.cardId)];
    let copies = 0;
    for (const e of this.profile.opponentDecklist) {
      const d = this.def(e.cardId); if (!d || d.types.includes("Land") || isFast(d)) continue;
      const mv = this.mv(e.cardId); if (mv <= lands + 1 && lands + 1 - mv < cheapest) copies += Math.max(0, e.count - seen.filter((id) => id === e.cardId).length);
    }
    return holdChance(copies, view.opponentHandCount + 1, threat.unseen);
  }

  private pendingPay: { taps: Tap[]; then: string } | null = null;
  private tapAction(request: ActionRequest, t: Tap): Action | undefined {
    const offers = request.actions.filter((a) => a.type === "tapForMana" && a.objectId === t.id) as { type: "tapForMana"; objectId: string; color?: string }[];
    return (offers.find((a) => a.color === t.color) ?? (offers.length === 1 && offers[0]!.color === undefined ? offers[0] : undefined)) as Action | undefined;
  }
  /** Our untapped mana producers, each with the colours it can make (one mana a source; a sick creature makes none). */
  manaSources(view: GameView): ManaSource[] {
    const out: ManaSource[] = [];
    for (const o of view.battlefield) {
      if (o.controller !== view.you || o.tapped) continue;
      const d = this.def(o.cardId); if (!d) continue;
      const creature = d.types.includes("Creature");
      if (creature && !this.canActNow(o)) continue;
      const colors = new Set<string>();
      for (const ab of d.abilities ?? []) {
        if (!(ab.kind === "activated" && ab.cost.tap && !ab.cost.sacrifice && !ab.cost.mana && ab.effects.length > 0 && ab.effects.every((e) => e.type === "addMana" && !e.choice))) continue;
        for (const e of ab.effects) if (e.type === "addMana") { const made = (e.mana ?? "").match(/[WUBRGC]/g) ?? []; if (made.length === 1) colors.add(made[0]!); }
      }
      if (colors.size > 0) out.push({ id: o.id, colors: [...colors], creature });
    }
    return out;
  }
  /** S79 Part 1: what the opponent's open mana can do before our next untap — priced once a view (open-threat.ts). */
  private threatMemo: { view: GameView; threat: OpenThreat } | null = null;
  openThreat(view: GameView): OpenThreat {
    if (this.threatMemo?.view !== view) this.threatMemo = { view, threat: openThreat(view, this.defs, this.profile.opponentDecklist) };
    return this.threatMemo.threat;
  }
  /** S56 (book 108, the counter rule): the counterspell this hand would hold — the cheapest, not the card being cast. */
  private heldCounter(view: GameView, notId?: string): string | null {
    const held = view.hand.filter((c) => c.objectId !== notId && this.def(c.cardId)?.spellEffect?.some((e) => e.type === "counter")).map((c) => this.def(c.cardId)!.manaCost).sort((a, b) => manaValue(parseManaCost(a)) - manaValue(parseManaCost(b)) || a.localeCompare(b));
    return held[0] ?? null;
  }
  /** Book 172 (`burstpay` — the RUW Spells sim: a Highland Ritual paid with Sacred Foundry left one white source under
   * a Sacred Helix that needed two, and the Ritual's four red went unspent): a mana-burst SPELL is paid like a cast with
   * a counter held (book 108) — the held cost is the coloured pips the burst does not make, of the dearest card in hand
   * that has any (the card the burst is cast for). Null for anything else, or when every card's colours are the burst's. */
  burstHold(view: GameView, pick: Action): string | null {
    if (pick.type !== "castSpell" || this.profile.off?.includes("burstpay")) return null;
    const d = this.def(view.hand.find((c) => c.objectId === pick.objectId)?.cardId ?? "");
    if (!d?.spellEffect?.length || !d.spellEffect.every((e) => this.burstEffect(e))) return null;
    const made = new Set(d.spellEffect.flatMap((e) => ((e as { mana?: string }).mana ?? "").match(/[WUBRGC]/g) ?? []));
    let best: { mv: number; pips: string[] } | null = null;
    for (const c of view.hand) {
      const cd = this.def(c.cardId);
      if (c.objectId === pick.objectId || !cd || cd.types.includes("Land")) continue;
      const pips = (cd.manaCost.match(/\{[WUBRG]\}/g) ?? []).filter((p) => !made.has(p[1]!));
      const mv = manaValue(parseManaCost(cd.manaCost));
      if (pips.length && (!best || mv > best.mv)) best = { mv, pips };
    }
    return best ? best.pips.join("") : null;
  }
  /** Book 175 (the Druid probe: Wurmspeaker cast 60 Druids and fetched with 9 — the rest died to sweepers and the Kavu with
   * every Forest tapped): while we control a READY self-sacrificing search (untapped, not summoning-sick), a cast is paid so
   * that its activation cost stays open, whenever some payment allows it — the answer to removal in response is the fetch. */
  sacSearchHold(view: GameView, pick: Action): string | null {
    if (this.profile.off?.includes("orderfind")) return null;
    for (const o of view.battlefield) {
      if (o.controller !== view.you || o.tapped || o.summoningSick || (pick.type === "activateAbility" && pick.objectId === o.id)) continue;
      for (const a of this.def(o.cardId)?.abilities ?? []) {
        if (a.kind === "activated" && a.cost.sacrifice?.predicate === "self" && a.cost.mana && a.effects.some((e) => e.type === "searchLibrary" && e.to === "battlefield")) return a.cost.mana;
      }
    }
    return null;
  }
  /** S56 (book 108): the mana cost the chosen action pays — a spell's (with X) or an activated ability's. */
  private actionManaCost(view: GameView, action: Action): { cost: string; x: number } | null {
    const x = (action as { x?: number }).x ?? 0;
    if (action.type === "castSpell") { const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? ""); return d && !d.types.includes("Land") ? { cost: d.manaCost, x } : null; }
    if (action.type === "activateAbility") { const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex); return ab && ab.kind === "activated" && ab.cost.mana ? { cost: ab.cost.mana, x } : null; }
    return null;
  }
  /** S56 (book 108; the probe: half the pilot's lost counters were lost to COLOUR — the engine's payment tapped the
   * Islands for a Vindicate and left two Swamps under an Absorb): with a counterspell held, the chosen cast is paid by
   * hand — the lands the counter does not need — whenever some payment leaves the counter castable. Returns the first
   * tap (the rest and the cast follow at the next requests), or null to let the engine pay. Exposed for the book. */
  reservePayment(view: GameView, request: ActionRequest, pick: Action): Action | null {
    const paying = this.actionManaCost(view, pick);
    if (!paying || Object.values(view.manaPool).some((n) => n > 0)) return null;
    const counter = this.profile.holdTricks === false || this.profile.off?.includes("counter") ? null : this.heldCounter(view, pick.type === "castSpell" ? pick.objectId : undefined);
    const hold = counter ?? this.orderHold ?? this.burstHold(view, pick) ?? this.sacSearchHold(view, pick);
    if (!hold) return null;
    // Book 192 (`selftap` — Chris's Hydro Rock run, round 8: the Reeve list tapped Nightbower for {B} toward Nightbower's
    // own {X}{B}{G},{T} with a Counterspell held, four turns running, and the mana emptied unspent): a permanent whose
    // ability taps it as part of the cost is not one of the sources that pay that ability.
    const picked = pick.type === "activateAbility" ? viewAbilityAt(view, this.defs, pick.objectId, pick.abilityIndex) : undefined;
    const own = pick.type === "activateAbility" && !this.profile.off?.includes("selftap") && picked?.kind === "activated" && picked.cost.tap ? pick.objectId : null;
    const taps = reserveTaps(this.manaSources(view).filter((s) => s.id !== own), paying.cost, paying.x, hold);
    if (!taps || taps.length === 0) return null;
    const first = this.tapAction(request, taps[0]!);
    if (!first) return null;
    this.pendingPay = { taps: taps.slice(1), then: JSON.stringify(pick) };
    return first;
  }

  /** ADR-060.2 posture switch (exposed for tests): hold tricks only when not
   * behind on board value — behind, holding mana is a luxury; develop instead. */
  holdActive(view: GameView): boolean {
    if (this.profile.holdTricks === false) return false;
    const me = view.you;
    let delta = 0;
    for (const o of view.battlefield) {
      const v = objectValue(this.defs, o, this.C);
      delta += o.controller === me ? v : -v;
    }
    return delta >= -this.C.posture.behindThreshold;
  }

  /** ADR-051 / S9 Part 2a: passing with counter mana up is worth something
   * in proportion to what the opponent could actually cast soon — threats in
   * the known list with mv 3..(their lands + 1), counted by copies — rather
   * than a flat "the list has something big" bonus. */
  private counterHoldBonus(view: GameView): number {
    if (!this.holdActive(view)) return 0;
    const counterCard = view.hand.find((c) =>
      this.def(c.cardId)?.spellEffect?.some((e) => e.type === "counter"),
    );
    if (!counterCard) return 0;
    const cost = this.mv(counterCard.cardId);
    const me = view.you;
    const untappedLands = view.battlefield.filter(
      (o) => o.controller === me && !o.tapped && this.def(o.cardId)?.types.includes("Land"),
    ).length;
    if (untappedLands < cost) return 0;
    const oppLands = view.battlefield.filter(
      (o) => o.controller !== me && this.def(o.cardId)?.types.includes("Land"),
    ).length;
    const oppMana = oppLands + 1; // next turn's land drop
    let threatCopies = 0;
    for (const { cardId, count } of this.profile.opponentDecklist) {
      const mv = this.mv(cardId);
      if (mv >= 3 && mv <= oppMana && !this.def(cardId)?.types.includes("Land")) threatCopies += count;
    }
    if (threatCopies === 0) return 0;
    const K = this.profile.off?.includes("counter") || view.activePlayer !== me ? 1 : this.profile.archetype === "control" ? HOLD_ON_OUR_TURN.control : HOLD_ON_OUR_TURN.other;
    return K * Math.min(0.9, 0.3 + 0.06 * threatCopies);
  }
  /** S56 (book 108): the hold is kept by any play that leaves the counter payable — a land drop, a Mox, a spell paid
   * from the lands the counter does not need. Before this only PASSING kept it, so a cheap play beside a held counter
   * read as giving the counter up. Exposed for the book. */
  holdKeptBonus(view: GameView, action: Action): number {
    if (this.profile.off?.includes("counter") || view.activePlayer !== view.you || view.stack.length > 0) return 0;
    const bonus = this.counterHoldBonus(view);
    if (bonus === 0) return 0;
    const paying = this.actionManaCost(view, action);
    if (!paying) return action.type === "playLand" || action.type === "castSpell" ? bonus : 0;
    const hold = this.heldCounter(view, action.type === "castSpell" ? action.objectId : undefined);
    return hold && reserveTaps(this.manaSources(view), paying.cost, paying.x, hold) ? bonus : 0;
  }

  /** S9 Part 2b: an affordable flash creature is better cast at instant
   * speed (ambush blocks, Snake-as-counterspell) than on our own main phase
   * — a small pass bonus during our turn only, so it still comes down when
   * the board needs it and never delays on the opponent's turn. */
  private flashHoldBonus(view: GameView): number {
    if (!this.holdActive(view)) return 0;
    if (view.activePlayer !== view.you) return 0;
    const me = view.you;
    const untappedLands = view.battlefield.filter(
      (o) => o.controller === me && !o.tapped && this.def(o.cardId)?.types.includes("Land"),
    ).length;
    const holdable = view.hand.some((c) => {
      const d = this.def(c.cardId);
      return d?.keywords?.includes("flash") && this.mv(c.cardId) <= untappedLands;
    });
    return holdable ? 0.35 : 0;
  }

  /** S35: when every candidate is a land drop or a pass, the pass is never taken — the land drops (one or a
   * choice of which) are the only candidates. Null when any other play competes. Exposed for the book. */
  landOnlyCandidates(candidates: Action[]): Action[] | null {
    const lands = candidates.filter((a) => a.type === "playLand");
    if (lands.length === 0) return null;
    return candidates.every((a) => a.type === "playLand" || a.type === "pass") ? lands : null;
  }

  private softmaxPick(scores: number[]): number {
    const t = Math.max(0.05, this.profile.temperature);
    const max = Math.max(...scores.filter((s) => Number.isFinite(s)));
    const weights = scores.map((s) => (Number.isFinite(s) ? Math.exp((s - max) / t) : 0));
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = (this.rng.int(1_000_000, "pick") / 1_000_000) * total;
    for (let i = 0; i < weights.length; i++) {
      roll -= weights[i]!;
      if (roll <= 0) return i;
    }
    return weights.length - 1;
  }

  // ---------- Combat: simulated attacks, greedy blocks ----------

  /** Exposed for the book-of-shame suite (16). */
  async attackChoice(view: GameView, request: ActionRequest): Promise<Action> {
    view = this.withHeldBodies(view); // book 198
    const done = request.actions.find((a) => a.type === "doneDeclaringAttackers");
    // S23 (the Gallows Djinn's pin — the pin-17 family): never declare an attacker whose own
    // attack tax is lethal to us (the Djinn at life 1 kills its keeper before damage is dealt).
    const offered = (request.actions.filter((a) => a.type === "declareAttacker") as { type: string; objectId: string }[]).filter(
      (a) => this.selfTax(view, a.objectId, "ATTACKS") < view.life[view.you],
    );
    if (offered.length === 0) return done ?? request.actions[0]!;

    const staged = new Set(view.combat.attackers);
    const creatures = this.attackSimCreatures(view);
    const me = view.you as PlayerId;

    let bestSet = [...staged];
    let bestScore = await this.scoreAttackSet(view, creatures, me, bestSet);
    let improved = true;
    while (improved) {
      improved = false;
      for (const cand of offered) {
        if (bestSet.includes(cand.objectId)) continue;
        const trial = [...bestSet, cand.objectId];
        const s = await this.scoreAttackSet(view, creatures, me, trial);
        if (s > bestScore + 0.01) {
          bestScore = s;
          bestSet = trial;
          improved = true;
        }
      }
    }
    // S18 director round (Chris's Nighthawk game, book of shame 16): greedy ADDITION from the empty set
    // never finds the swarm — each lone X/1 into one untapped 1/1 blocker is a bad trade, so nothing is
    // ever added, though three of them together push two through. Second search: start from EVERYTHING
    // offered and greedily REMOVE; keep whichever search scores higher (alpha-strike sizing, ADR-062's
    // "surgical" item done the cheap way — still one sim per candidate set).
    let allSet = [...new Set([...staged, ...offered.map((a) => a.objectId)])];
    let allScore = await this.scoreAttackSet(view, creatures, me, allSet);
    improved = true;
    while (improved && allSet.length > staged.size) {
      improved = false;
      for (const id of allSet) {
        if (staged.has(id)) continue;
        const trial = allSet.filter((x) => x !== id);
        const s = await this.scoreAttackSet(view, creatures, me, trial);
        if (s > allScore + 0.01) {
          allScore = s;
          allSet = trial;
          improved = true;
          break; // re-scan from the new set
        }
      }
    }
    if (allScore > bestScore + 0.01) {
      bestScore = allScore;
      bestSet = allSet;
    }
    const next = offered.find((a) => bestSet.includes(a.objectId) && !staged.has(a.objectId));
    // concern 45: the set we stop at relies on Glory Hound's grant — the gate spends it before blocks this turn
    if (!next && bestSet.length > 0 && this.grantReliance.get(`${[...bestSet].sort().join(",")}|${view.life[0]},${view.life[1]}`)) this.teamGrantTurn = view.turn;
    return (next as Action | undefined) ?? done ?? request.actions[0]!;
  }

  /** Exposed for the book-of-shame suite: score of one candidate attack set. */
  /** Post-S71a (concern 45): the attack sets whose best reading counts on our team grant (memo key → true), and the turn
   * whose declared attack relies on it. */
  private grantReliance = new Map<string, boolean>();
  private teamGrantTurn = -1;
  private relianceTurn = -1;
  /** Concern 45: a team grant (book 169's shape) we can pay now — mana in our untapped lands and pool, a card for a discard. */
  private teamGrantReady(view: GameView): { dp: number; dt: number; keyword: string } | null {
    const me = view.you;
    const lands = view.battlefield.filter((o) => o.controller === me && !o.tapped && this.def(o.cardId)?.types.includes("Land")).length + Object.values(view.manaPool ?? {}).reduce((n, v) => n + (v ?? 0), 0);
    for (const o of view.battlefield) {
      if (o.controller !== me) continue;
      for (const ab of this.def(o.cardId)?.abilities ?? []) {
        if (ab.kind !== "activated" || ab.modes || ab.equip || ab.cost.sacrifice || ab.cost.tap) continue;
        const g = ab.effects.find((e) => e.type === "grantKeyword" && e.scope === "creaturesYouControl" && e.duration === "UNTIL_END_OF_TURN");
        const p = ab.effects.find((e) => e.type === "modifyPT" && e.scope === "creaturesYouControl" && e.duration === "UNTIL_END_OF_TURN");
        if (!g || !p || g.type !== "grantKeyword" || p.type !== "modifyPT" || typeof p.power !== "number" || typeof p.toughness !== "number") continue;
        if (manaValue(parseManaCost(ab.cost.mana ?? "")) > lands) continue;
        if (ab.cost.discard && view.hand.length < ab.cost.discard) continue;
        return { dp: p.power, dt: p.toughness, keyword: g.keyword };
      }
    }
    return null;
  }

  /**
   * Book 194 (`off: ["attacktrigger"]` — concerns 116, 117; the S76 probe: across 3,400 saved games the five legends were
   * held back on 564 of 2,489 turns they could attack, every one priced at zero or less, 53 of Hydroilaur's with Time
   * Walk in the graveyard): the attack simulator read keywords and never the attacker's own "whenever this attacks,
   * choose one" trigger. The trigger is now resolved in the simulation before blocks, by the mode books 178–182 would
   * pick on this board:
   *  - the fight (178): the best creature it kills leaves before blocks, its damage stays on our attacker (which dies of
   *    it when it must); the return instead when an extra-turn spell lies in our graveyard and we can pay for it after the
   *    attack — the attack is then SAFE (we untap before they swing: no deterrence paid, no crack-back read); else a card.
   *  - the pump (179) when it makes the declared attack lethal — the team a point larger with the keyword; else a land.
   *  - the untap (180) when two tap abilities are bought again — every attacker stands to block: SAFE; else the tokens.
   *  - the damage (181) at the best creature it kills, which leaves before blocks; else the counters, on the attacker.
   *  - the sweep (182) — every other creature smaller, the dead removed on both sides; or the bounce, its target gone.
   * A creature the trigger kills is scored as any combat death is; a card, a land, a token and a bounce at flat rates.
   * Keyed on the trigger's shape (the same shapes `pairedModeChoice` reads), never the card. Exposed for the book.
   */
  attackTriggerRead(view: GameView, creatures: SimObject[], me: PlayerId, attackers: string[]): { creatures: SimObject[]; dead: Set<string>; lifted: Set<string>; bonus: number; safe: boolean } | null {
    const opp = (1 - me) as PlayerId;
    let cs = creatures, bonus = 0, safe = false, any = false;
    const dead = new Set<string>(), lifted = new Set<string>();
    const bf = (id: string) => view.battlefield.find((b) => b.id === id);
    const val = (id: string) => { const o = bf(id); return o ? objectValue(this.defs, o, this.C) : 1; };
    const ownLoss = { aggro: 0.6, midrange: 0.85, control: 1.0 }[this.profile.archetype];
    const CARD = 1.0, LAND = 0.6, TOKEN = 0.5, REBUY = 0.75, EXTRA_TURN = 2.0;
    const standing = () => cs.filter((c) => !dead.has(c.id) && !lifted.has(c.id));
    for (const id of attackers) {
      const o = bf(id), d = o ? this.def(o.cardId) : undefined;
      const ab = (d?.abilities ?? []).find((a) => a.kind === "triggered" && a.event === "ATTACKS" && a.condition?.source === "self" && (a.modes ?? []).length > 0);
      if (!o || !d || !ab || ab.kind !== "triggered" || o.controller !== me || dead.has(id)) continue;
      const modes = ab.modes ?? [];
      const has = (test: (e: Effect) => boolean) => modes.find((m) => m.effects.some(test));
      const self = cs.find((c) => c.id === id);
      if (!self) continue;
      const theirs = () => standing().filter((c) => c.controller === opp);
      const sturdy = (c: SimObject) => c.keywords.includes("indestructible");

      const yard = has((e) => e.type === "returnFromGraveyard" && e.to === "hand" && e.target !== undefined), fight = has((e) => e.type === "fight" && !!e.self);
      if (yard && fight) {
        any = true;
        const extra = view.graveyardObjects[me].map((g) => this.def(g.cardId)).find((g) => (g?.spellEffect ?? []).some((e) => e.type === "extraTurn"));
        if (extra) {
          // after the attack: our untapped mana, less nothing (attackers make none of it unless they are lands that walk)
          const mana = view.battlefield.filter((b) => b.controller === me && !b.tapped && !attackers.includes(b.id) && (this.def(b.cardId)?.types.includes("Land") || (this.def(b.cardId)?.abilities ?? []).some((a) => a.kind === "activated" && a.effects.some((e) => e.type === "addMana")))).length + Object.values(view.manaPool ?? {}).reduce((n, v) => n + (v ?? 0), 0);
          if (mana >= manaValue(parseManaCost(extra.manaCost ?? ""))) { safe = true; bonus += EXTRA_TURN; } else bonus += CARD;
          continue;
        }
        const touch = self.keywords.includes("deathtouch") && self.power > 0;
        const kills = theirs().filter((c) => !sturdy(c) && (touch || self.power >= c.toughness - c.damage));
        const selfDies = (c: SimObject) => !sturdy(self) && c.power > 0 && (c.keywords.includes("deathtouch") || c.power >= self.toughness - self.damage);
        const net = (c: SimObject) => val(c.id) - (selfDies(c) ? ownLoss * val(id) : 0);
        const best = [...kills].sort((a, b) => net(b) - net(a) || a.id.localeCompare(b.id))[0];
        if (best && this.entersModesRead(view, d.id).fight > 0 && net(best) > 0) {
          dead.add(best.id);
          if (selfDies(best)) dead.add(id);
          else cs = cs.map((c) => (c.id === id ? { ...c, damage: c.damage + Math.max(0, best.power) } : c));
        } else if (view.graveyards[me].length > 0) bonus += CARD;
        continue;
      }
      const land = has((e) => e.type === "searchLibrary" && e.to === "battlefield" && (e.predicate === "landCard" || e.predicate === "basicLand"));
      const pump = has((e) => e.type === "modifyPT" && e.scope === "creaturesYouControl" && e.duration === "UNTIL_END_OF_TURN" && typeof e.power === "number" && e.power > 0);
      if (land && pump) {
        any = true;
        const each = pump.effects.reduce((n, e) => n + (e.type === "modifyPT" && typeof e.power === "number" ? e.power : 0), 0);
        const kws = pump.effects.flatMap((e) => (e.type === "grantKeyword" && e.scope === "creaturesYouControl" ? [e.keyword as string] : []));
        const swing = attackers.reduce((n, a) => n + Math.max(0, cs.find((c) => c.id === a)?.power ?? 0) + each, 0);
        if (swing >= view.life[opp]) cs = cs.map((c) => (c.controller === me ? { ...c, power: c.power + each, keywords: [...new Set([...c.keywords, ...kws])] } : c));
        else if ((view.librarySizes[me] ?? 0) > 0) bonus += LAND;
        continue;
      }
      const tokens = has((e) => e.type === "createToken"), untap = has((e) => e.type === "untapTarget" && e.scope === "creaturesYouControl");
      if (tokens && untap) {
        any = true;
        const rebuys = this.tapRebuys(view, id, true);
        if (rebuys >= 2) { safe = true; bonus += REBUY * rebuys; }
        else bonus += TOKEN * tokens.effects.reduce((n, e) => n + (e.type === "createToken" && typeof e.count === "number" ? e.count : 0), 0);
        continue;
      }
      const counters = has((e) => e.type === "addCounters" && e.scope === "self"), dmg = has((e) => e.type === "damage" && typeof e.amount === "object" && (e.amount as { ref?: string }).ref === "sourcePower" && e.target !== undefined);
      if (counters && dmg) {
        any = true;
        const kill = theirs().filter((c) => !sturdy(c) && c.toughness - c.damage <= Math.max(0, self.power) && val(c.id) >= 1).sort((a, b) => val(b.id) - val(a.id) || a.id.localeCompare(b.id))[0];
        if (kill) dead.add(kill.id);
        else {
          const n = counters.effects.reduce((m, e) => m + (e.type === "addCounters" && typeof e.count === "number" ? e.count : 0), 0);
          cs = cs.map((c) => (c.id === id ? { ...c, power: c.power + n, toughness: c.toughness + n } : c));
          bonus += TOKEN * n;
        }
        continue;
      }
      const sweep = has((e) => e.type === "modifyPT" && e.scope === "allCreatures" && typeof e.toughness === "number" && e.toughness < 0), bounce = has((e) => e.type === "bounce" && e.target !== undefined);
      if (sweep && bounce) {
        any = true;
        const n = -sweep.effects.reduce((m, e) => m + (e.type === "modifyPT" && typeof e.toughness === "number" ? e.toughness : 0), 0);
        const dn = -sweep.effects.reduce((m, e) => m + (e.type === "modifyPT" && typeof e.power === "number" ? e.power : 0), 0);
        const dies = (c: SimObject) => c.id !== id && c.toughness - c.damage <= n;
        const net = standing().reduce((t, c) => t + (dies(c) ? (c.controller === opp ? val(c.id) : -val(c.id)) : 0), 0);
        const liftable = view.battlefield.filter((b) => b.controller === opp && !(this.def(b.cardId)?.types.includes("Land") ?? false) && !dead.has(b.id) && !lifted.has(b.id)).map((b) => ({ b, w: val(b.id) * ((b as { token?: boolean }).token ? 1 : 0.6) })).sort((x, y) => y.w - x.w || x.b.id.localeCompare(y.b.id))[0];
        const doSweep = () => { for (const c of standing()) if (dies(c)) dead.add(c.id); cs = cs.map((c) => (c.id === id ? c : { ...c, power: c.power - dn, toughness: c.toughness - n })); };
        if (net >= 1 && net >= (liftable?.w ?? 0)) doSweep();
        else if (liftable && liftable.w > 0) { if ((liftable.b as { token?: boolean }).token) dead.add(liftable.b.id); else { lifted.add(liftable.b.id); bonus += liftable.w; } }
        else if (net >= 0) doSweep();
        continue;
      }
    }
    if (!any) return null;
    return { creatures: standing(), dead, lifted, bonus, safe };
  }

  async scoreAttackSet(
    view: GameView,
    creatures: SimObject[],
    me: PlayerId,
    attackers: string[],
  ): Promise<number> {
    if (this.relianceTurn !== view.turn) { this.grantReliance.clear(); this.relianceTurn = view.turn; }
    const foe = attackers.length > 0 && me === view.you ? this.flashBlocker(view) : null;
    if (foe) {
      const bare = await this.scoreAttackSetSeen(view, creatures, me, attackers, ""), met = await this.scoreAttackSetSeen(foe.view, [...creatures, foe.body], me, attackers, `|${foe.body.id}`);
      return bare + foe.chance * Math.min(0, met - bare); // a blocker they may hold never makes an attack better
    }
    return this.scoreAttackSetSeen(view, creatures, me, attackers, "");
  }
  /** S79 Part 4 (`openattack`; concern 139 — 482 attacks into open flash mana in the probe's games, priced as if it were
   * not there): the body their untapped mana can put in front of us — a flash creature of their list, or a token an
   * ability on their table makes — the one that costs an attack most at a glance (its power, deathtouch, its size), and
   * the chance we meet it: held, and used. A removal spell is not priced: it is there whether we attack or not. Exposed. */
  flashBlocker(view: GameView): { body: SimObject; chance: number; view: GameView } | null {
    if (this.flashMemo?.view !== view) this.flashMemo = { view, foe: this.readFlashBlocker(view) };
    return this.flashMemo.foe;
  }
  private flashMemo: { view: GameView; foe: { body: SimObject; chance: number; view: GameView } | null } | null = null;
  private readFlashBlocker(view: GameView): { body: SimObject; chance: number; view: GameView } | null {
    if (!this.profile.trial?.includes("openattack") || this.profile.holdTricks === false) return null;
    if (view.combat.blocks.length > 0) return null;
    const t = this.openThreat(view), opp = (1 - view.you) as PlayerId;
    const bodies = t.items.flatMap((x) => {
      const tok = x.kind === "ability" && x.objectId ? (this.def(x.cardId)?.abilities?.[x.abilityIndex!] as { effects?: Effect[] } | undefined)?.effects?.find((e) => e.type === "createToken") as { tokenId?: string } | undefined : undefined;
      const d = x.kind === "flash" ? this.def(x.cardId) : tok?.tokenId ? this.defs.get(tok.tokenId) : undefined;
      if (!d || !d.types.includes("Creature")) return [];
      const power = d.power ?? 0, toughness = d.toughness ?? 0, keywords = [...(d.keywords ?? [])] as string[];
      return [{ cardId: d.id, chance: x.chance, menace: (keywords.includes("deathtouch") && power > 0 ? 6 : power) + toughness / 2, body: { id: `foe_${d.id}`, controller: opp, power, toughness, keywords, tapped: false, damage: 0 } as SimObject }];
    });
    if (bodies.length === 0) return null;
    const best = bodies.sort((a, b) => b.chance * b.menace - a.chance * a.menace || a.body.id.localeCompare(b.body.id))[0]!;
    if (best.chance * FLASH_BLOCKS < 0.1) return null;
    // the block search and its prices look a blocker up on the board: it stands there in this reading (a blocker only — it adds nothing to their swing back)
    const { id, controller, power, toughness, keywords } = best.body;
    const met: GameView = { ...view, battlefield: [...view.battlefield, { id, cardId: best.cardId, controller, tapped: false, damage: 0, attachedTo: null, power, toughness, keywords, cantAttack: true }] };
    return { body: best.body, chance: best.chance * FLASH_BLOCKS, view: met };
  }
  private async scoreAttackSetSeen(view: GameView, creatures: SimObject[], me: PlayerId, attackers: string[], seen: string): Promise<number> {
    const plain = await this.scoreAttackSetCore(view, creatures, me, attackers, seen);
    // concern 45 (book 169): with Glory Hound's grant affordable, the set is read again as it would stand with the team at
    // +1/+1 and menace — less a card (the discard) — and the better reading kept; the reliance is remembered for the gate.
    const grant = attackers.length > 0 && !this.profile.off?.includes("teamgrant") ? this.teamGrantReady(view) : null;
    if (!grant) return plain;
    const boosted = creatures.map((c) => (c.controller === me ? { ...c, power: c.power + grant.dp, toughness: c.toughness + grant.dt, keywords: c.keywords.includes(grant.keyword) ? c.keywords : [...c.keywords, grant.keyword] } : c));
    const withGrant = (await this.scoreAttackSetCore(view, boosted, me, attackers, `|grant${seen}`)) - 1.5;
    const key = `${[...attackers].sort().join(",")}|${view.life[0]},${view.life[1]}`;
    if (!seen) this.grantReliance.set(key, withGrant > plain);
    return Math.max(plain, withGrant);
  }

  private async scoreAttackSetCore(
    view: GameView,
    creatures: SimObject[],
    me: PlayerId,
    attackers: string[],
    tag: string,
  ): Promise<number> {
    if (attackers.length === 0) return 0;
    if (this.simMemoTurn !== view.turn) {
      this.simMemo.clear();
      this.simMemoTurn = view.turn;
    }
    const memoKey = `${[...attackers].sort().join(",")}|${view.life[0]},${view.life[1]}${tag}`;
    const hit = this.simMemo.get(memoKey);
    if (hit !== undefined) return hit;
    const opp = (me === 0 ? 1 : 0) as PlayerId;
    // S68 (Part 1): the defender's ATTACKS triggers hit each attacker as it is declared; one they kill deals nothing
    // Book 194: our attackers' own attack triggers resolve first — what they kill or lift is gone before blocks
    const trig = this.profile.off?.includes("attacktrigger") ? null : this.attackTriggerRead(view, creatures, me, attackers);
    const atk = this.charged(view, trig?.creatures ?? creatures, attackers, "ATTACKS"), live = attackers.filter((id) => !atk.dead.has(id) && !trig?.dead.has(id));
    // Book 208 (`off: ["chumpmodel"]` — the first playtest package, seed 1583223998 turn 23): the defender blocks to live, as
    // we do (book 11). The model never chumped, so a lone flier into one untapped Nighthawk at 1 life was priced as the win
    // — and the attack with both, which was one, a shade lower.
    const blocks = this.greedyBlocks(view, atk.creatures, live, opp, /*lethalChumps*/ !this.profile.off?.includes("chumpmodel"));
    const blk = this.charged(view, atk.creatures, blocks.map((b) => b.blocker), "BLOCKS");
    const outcome = await simulateCombat(blk.creatures, me, live, blocks, [view.life[0], view.life[1]]);
    for (const id of [...atk.dead, ...blk.dead, ...(trig?.dead ?? [])]) outcome.dead.add(id);
    // S45 (the Tidewall): an attack its block trigger meets costs us the card it hands back.
    const handedBack = blocks.reduce((n, b) => n + this.blockReturnValue(view, b.blocker), 0);
    const valueOf = (id: string) => {
      const o = view.battlefield.find((b) => b.id === id);
      return o ? objectValue(this.defs, o, this.C) : 1;
    };
    // Exchange rates: aggro creatures exist to die profitably, and face
    // damage compounds (it never heals back in this pool); both are priced
    // per archetype, with damage worth half again more once the opponent is
    // within burn/alpha range.
    const ownLossWeight = { aggro: 0.6, midrange: 0.85, control: 1.0 }[this.profile.archetype];
    let dmgWeight = { aggro: 0.9, midrange: 0.55, control: 0.4 }[this.profile.archetype];
    // S12 (Chris): race mode at 8 life OR half the starting life, whichever
    // comes first — identical to the old fixed 10 at 20-life games, and no
    // longer all-in from turn one when world life starts at 10.
    if (view.life[opp] <= Math.max(8, view.startingLife / 2)) dmgWeight *= 1.5;
    let score = trig?.bonus ?? 0;
    for (const id of outcome.dead) {
      const c = creatures.find((s) => s.id === id);
      if (!c) continue;
      score += c.controller === me ? -ownLossWeight * valueOf(id) - this.deathCharge(view, me) * this.C.weights[this.profile.archetype].ownLife : valueOf(id);
    }
    score += outcome.playerDamage[opp] * dmgWeight;
    // S31 (R-094, the Traumatizer — ADR-107): every point of combat damage our creatures deal the
    // opponent also mills under our controller-wide mill observers — priced on the S29 curve against
    // their library (book 45); an attack that EMPTIES it is the win next draw.
    const per = millPerDamage(view, this.defs, me);
    if (per > 0 && outcome.playerDamage[opp] > 0) {
      const n = per * outcome.playerDamage[opp];
      const lib = view.librarySizes[opp] ?? 0;
      score += millValue(n, lib) + (lib > 0 && n >= lib ? 200 : 0);
    }
    // S31 (R-094 word 1, Artisan of Kozilek — book 46): an attacker whose attack trigger makes the
    // defender sacrifice is worth what their cheapest permanents cost them, plus a tempo half-point
    // each — the annihilator swings every turn it is safe to.
    for (const id of attackers) score += this.edictGainOnAttack(view, id, opp);
    // Post-S70 (book 155, `off: ["attackmill"]` — Chris's Notion Flayer): a mill on the attack is paid blocked or not.
    if (!this.profile.off?.includes("attackmill")) for (const id of attackers) score += this.millOnAttack(view, id);
    // S9 Part 1.1: our lifelink attackers' gains show up as negative own
    // damage in the sim — credit them. (Opponent lifelink blockers already
    // debit through negative playerDamage[opp].)
    score += Math.max(0, -outcome.playerDamage[me]) * 0.2;
    // ADR-060.1: attacking abandons defense — each non-vigilance attacker
    // pays the deterrence it was providing (evaluate credits the same term
    // to untapped holders; that asymmetry prices the Rats over-attack).
    // Post-S43 (Chris, book 69): a creature under a public "can't attack" (Pacifism) threatens no counter-swing — it
    // deters nothing and adds no race risk.
    const oppCreatures = view.battlefield.filter((o) => o.controller !== me && o.power !== null && !o.cantAttack);
    // S27 r2 (Chris: the Manafleur never swung its 7/7 into a board of 2/2s): deterrence is only worth
    // what the counter-swing could take — scale the deduction by the race risk (the opponent's
    // untapped power against our life above a margin). At 35 life facing six power the 7/7 attacks;
    // at 6 life it holds. Vigilance still pays nothing. Exposed through the book (29).
    const untappedOpp = oppCreatures.filter((o) => !o.tapped && !o.keywords.includes("defender")); // S30: a Wall is no race
    const oppPower = untappedOpp.reduce((n, o) => n + (o.power ?? 0), 0);
    const maxOppPower = untappedOpp.reduce((m, o) => Math.max(m, o.power ?? 0), 0);
    const oppDeathtouch = untappedOpp.some((o) => (o.power ?? 0) > 0 && (o.keywords.includes("deathtouch") || this.destroysWhatItDamages(o.id, view))); // book 95; book 122: only one that deals damage
    const raceRisk = Math.min(1, oppPower / Math.max(1, view.life[me] - 5));
    // S45 (Seedborn Muse): under an untap-in-their-untap-step static every attacker stands again to block — the
    // counter-swing costs nothing, as vigilance.
    const untapsForTheirTurn = view.battlefield.some((b) => b.controller === me && (this.def(b.cardId)?.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "untapDuringOthersUntap")));
    for (const id of attackers) {
      const o = view.battlefield.find((b) => b.id === id);
      if (!o || o.keywords.includes("vigilance") || untapsForTheirTurn || trig?.safe) continue; // book 194: an extra turn, or the team untapped
      // Only a SAFE attacker (no single block can kill it) trades its deterrence for race risk; a
      // fragile trader (the deathtouch 1/1 of book-of-shame's deterrence pin) keeps the full deduction.
      const safe = (o.toughness ?? 0) > maxOppPower && !oppDeathtouch;
      score -= deterrence(this.defs, o, oppCreatures, this.C, !this.profile.off?.includes("equiphost")) * (safe ? raceRisk : 1);
      // S74 (book 189, `off: ["tapholds"]` — concern 94): an attacker that taps gives up its {T} mill at their end step
      // (book 176) — the attack pays what that mill is worth on the S29 curve.
      if (!this.profile.off?.includes("tapholds")) score -= millValue(this.tapMillOf(view, id), view.librarySizes[opp] ?? 0);
    }
    // S23 (the Gallows Djinn): each attacker's own attack tax is priced at the archetype's
    // own-life rate — the 5/5's swing is honest, not free.
    for (const id of attackers) score -= this.selfTax(view, id, "ATTACKS") * this.C.weights[this.profile.archetype].ownLife;
    score -= handedBack;
    // Post-S71a (R-128, the recoil): our recoilers' damage comes back to us after the combat — an opponent the combat kills
    // has lost before the triggers resolve (CR 704.3, 603.3), so only an attack that does not win pays it; a recoil that
    // kills us is a loss. Their recoiling blockers pay theirs.
    const sel = (side: PlayerId) => creatures.filter((c) => c.controller === side).map((c) => c.id);
    // An each-player recoiler's damage reaches both players at once: both at 0 is a draw (CR 104.4a, 704.3).
    const myLoss = sel(me).reduce((n, id) => n + this.recoilOf(view, id, outcome), 0) + sel(opp).reduce((n, id) => n + this.recoilMirror(view, id, outcome), 0);
    const oppLoss = sel(opp).reduce((n, id) => n + this.recoilOf(view, id, outcome), 0) + sel(me).reduce((n, id) => n + this.recoilMirror(view, id, outcome), 0);
    const oppLeft = view.life[opp] - outcome.playerDamage[opp], myLeft = view.life[me] - outcome.playerDamage[me];
    if (oppLeft > 0 && (oppLoss > 0 || myLoss > 0)) {
      const oppDies = oppLoss >= oppLeft, iDie = myLoss >= myLeft;
      if (oppDies && !iDie) score += 1000;
      else if (iDie && !oppDies) score -= 1000;
      else if (iDie && oppDies) score -= 200;
      else score += oppLoss * dmgWeight - myLoss * this.C.weights[this.profile.archetype].ownLife;
    }
    if (view.life[opp] - outcome.playerDamage[opp] <= 0) score += 1000;
    // Book 139 (post-S65, Chris's Open run with the Snake Keeper list: the Mardu pilot at 12 sent its only creature, a
    // Nighthawk, into his 13/13 Cobra; the Writ's at 7 its only 1/1 into exactly seven power): an attack that does
    // not win, after which the opponent's swing back through what we keep home is lethal — where staying home was not
    // — is all but refused. Deterrence (ADR-060.1) prices blocking value; it cannot see the last chump. Off: "crackback".
    else if (!trig?.safe) {
      const after = trig?.lifted.size ? { ...outcome, dead: new Set([...outcome.dead, ...trig.lifted]) } : outcome;
      if (!this.profile.off?.includes("crackback") && this.crackbackLethal(view, attackers, after) && !this.crackbackLethal(view, [], null)) score -= 500;
      // Book 209 (`off: ["returnswing"]` — the same package, seed 1217851555 turns 13 and 15): short of lethal, what their next
      // swing gains by our attack is paid for by the point. Deterrence prices a trade our blocker threatens; it said nothing of
      // five more damage taken for three dealt.
      else if (!this.profile.off?.includes("returnswing")) score -= Math.max(0, this.crackbackDamage(view, attackers, after) - this.crackbackDamage(view, [], null)) * RETURN_SWING[this.profile.archetype];
    }
    this.simMemo.set(memoKey, score);
    return score;
  }

  /** Book 139: after this attack (its simulated `outcome`, or none), is the opponent's next swing lethal through the
   * blockers we would have? Their creatures all untap for it (a stunned tapped one does not); ours that block are those
   * that did not attack (or have vigilance, or stand again under our Seedborn) and survived. Each of their attackers,
   * biggest first, is met by our smallest blocker that can block it (flying needs flying or reach; menace two); a
   * trampler pushes its excess. Their tricks, burn and hasty creatures are not counted — the floor of the swing.
   * Exposed for the book. */
  crackbackLethal(view: GameView, attackers: string[], outcome: { dead: Set<string>; playerDamage: [number, number] } | null): boolean {
    const life = view.life[view.you] - (outcome ? outcome.playerDamage[view.you] : 0);
    return life <= 0 || this.crackbackDamage(view, attackers, outcome) >= life;
  }
  /** Book 139's swing, as the damage it puts through (book 188 reads the number). */
  crackbackDamage(view: GameView, attackers: string[], outcome: { dead: Set<string>; playerDamage: [number, number] } | null): number {
    const me = view.you, dead = outcome?.dead ?? new Set<string>();
    const kw = (o: { keywords?: string[] }) => o.keywords ?? [];
    const seedborn = view.battlefield.some((b) => b.controller === me && (this.def(b.cardId)?.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "untapDuringOthersUntap")));
    const swing = view.battlefield
      .filter((o) => o.controller !== me && o.power !== null && o.power > 0 && !o.cantAttack && !kw(o).includes("defender") && !dead.has(o.id) && !(o.tapped && (o.counters?.["stun"] ?? 0) > 0))
      // S68 (Part 1): their attacker our ATTACKS triggers kill as it is declared is no part of the swing
      .filter((o) => (o.toughness ?? 0) - o.damage > this.declarationCharge(view, o.id, "ATTACKS"))
      .sort((a, b) => (b.power ?? 0) - (a.power ?? 0));
    const blockers = view.battlefield
      .filter((o) => o.controller === me && o.power !== null && !o.cantBlock && !dead.has(o.id) && (attackers.includes(o.id) ? kw(o).includes("vigilance") || seedborn : !o.tapped || seedborn))
      .sort((a, b) => (a.toughness ?? 0) - (b.toughness ?? 0));
    let total = 0;
    for (const a of swing) {
      const can = (b: (typeof blockers)[number]) => !kw(a).includes("flying") || kw(b).includes("flying") || kw(b).includes("reach");
      const need = kw(a).includes("menace") ? 2 : 1;
      const picks = blockers.filter(can).slice(0, need);
      if (picks.length < need) { total += a.power ?? 0; continue; }
      for (const p of picks) blockers.splice(blockers.indexOf(p), 1);
      if (kw(a).includes("trample")) total += Math.max(0, (a.power ?? 0) - picks.reduce((n, p) => n + Math.max(0, (p.toughness ?? 0)), 0));
    }
    return total;
  }

  /** Exposed for the book-of-shame suite: gain of one block, in mana units. */
  blockGain(view: GameView, blocker: SimObject, attacker: SimObject): number {
    const valueOf = (id: string) => {
      const o = view.battlefield.find((b) => b.id === id);
      return o ? objectValue(this.defs, o, this.C) : 1;
    };
    const aFirst = attacker.keywords.includes("first strike") || attacker.keywords.includes("double strike");
    const bFirst = blocker.keywords.includes("first strike") || blocker.keywords.includes("double strike");
    // Book 122 (Chris: under Clio's counters his deathtouch blockers had no power, and the AI's pumped Kavu still would
    // not attack into them): deathtouch is about damage DEALT (CR 702.2b) — a creature with no power deals none, and
    // kills nothing. Here, in the pair block, in the fight's price and in the evaluator's deterrence alike.
    const aDeathtouch = attacker.keywords.includes("deathtouch") && attacker.power > 0;
    const bDeathtouch = blocker.keywords.includes("deathtouch") && blocker.power > 0;
    let kills = blocker.power >= attacker.toughness - attacker.damage || bDeathtouch;
    let dies = attacker.power >= blocker.toughness || aDeathtouch;
    if (aFirst && !bFirst && dies) kills = false; // struck down before dealing
    if (bFirst && !aFirst && kills) dies = false;
    const trampleThrough = attacker.keywords.includes("trample")
      ? Math.max(0, attacker.power - blocker.toughness)
      : 0;
    const prevented = attacker.power - trampleThrough;
    const w = this.profile.archetype === "control" ? 0.3 : 0.2;
    // S9 Part 1.1: blocking a lifelinker also denies its controller the
    // lifegain — prevented damage counts again at the lifegain rate.
    const lifelinkDenied = attacker.keywords.includes("lifelink") ? prevented * 0.25 : 0;
    // S23 (the Gallows Djinn): blocking's own tax is part of the exchange.
    // Post-S71a (R-128): a recoiling blocker's damage to the attacker comes back to its controller (none if struck down first).
    // Post-S71a (R-128, Daunting Terror): a recoiling blocker takes the attacker's damage and sends it back — to its controller,
    // and with `each` to the attacking player too (none if the blocker strikes the attacker down first; lifelink nets its own).
    const rs = this.recoilShape(blocker.id, view), blockerDies = attacker.power >= blocker.toughness || aDeathtouch;
    const struckFirst = bFirst && !aFirst && (blocker.power >= attacker.toughness - attacker.damage || bDeathtouch);
    const taken = !rs || struckFirst ? 0 : Math.max(0, attacker.power);
    const recoil = blocker.keywords.includes("lifelink") && !blockerDies ? 0 : taken;
    const mirror = rs?.each ? taken : 0;
    // Post-S71a (concern 37): the ATTACKER a recoiler — what our blocker deals it comes back, to its controller and, with
    // "each player", to us (none if it strikes our blocker down first)
    const ra = this.recoilShape(attacker.id, view);
    const back = !ra || (aFirst && !bFirst && blockerDies) ? 0 : Math.max(0, blocker.power);
    const backToUs = ra?.each ? back : 0; // its lifelink pays its controller, not us
    const backToThem = attacker.keywords.includes("lifelink") ? 0 : back;
    if (backToThem > 0 && backToThem >= view.life[attacker.controller] && backToUs < view.life[blocker.controller]) return 1000; // our block makes it kill them
    if (backToUs > 0 && backToUs >= view.life[blocker.controller]) return -1000; // our block makes it kill us
    if (mirror > 0 && mirror >= view.life[attacker.controller] && recoil < view.life[blocker.controller]) return 1000; // the block that kills them
    if (recoil > 0 && recoil >= view.life[blocker.controller]) return -1000; // the block that kills its own controller
    // the attacking player's share is priced as the damage the block prevents is (w): a symmetric exchange is near neutral
    const blockTax = (this.selfTax(view, blocker.id, "BLOCKS") + recoil + backToUs) * this.C.weights[this.profile.archetype].ownLife - (mirror + backToThem) * (this.profile.archetype === "control" ? 0.3 : 0.2);
    // S40 (Voracious Cobra): a creature that destroys what it deals combat damage to trades like deathtouch.
    if (attacker.power > 0 && this.destroysWhatItDamages(attacker.id, view) && !(bFirst && !aFirst && kills)) dies = true;
    if (blocker.power > 0 && this.destroysWhatItDamages(blocker.id, view) && !(aFirst && !bFirst && dies)) kills = true;
    // S40 (Meliyan, book 63): under a death-burn observer of ours, a blocker that dies is a burn spell for its
    // power — counters-bearing bodies block more freely.
    const deathBurn = dies ? this.deathBurnObservers(view, blocker.id) * blocker.power * 0.35 : 0;
    // S45 (the Tidewall): a block that hands back a spell is worth that card — the 0/4 wall blocks whenever it is safe.
    const trigger = dies ? 0 : this.blockReturnValue(view, blocker.id);
    // S69 (Part 2, book 146, `off: ["blockloss"]` — the racing probe: the pilot's extra blocks won 3.6% of their
    // playouts to Chris's 32.1% for holding back): a block that spends the blocker is refused while the race does not
    // ask for it — not losing the race (the clock), and the attacker no dearer than the blocker. The life such a block
    // saves is life we can afford; the body is the race. Chump and even blocks stand when the clock says we are dying.
    // (Not a body with no power left — book 97's locked tokens cost nothing to throw in — nor a death that pays, book 63.)
    const gain = (kills ? valueOf(attacker.id) : 0) - (dies ? valueOf(blocker.id) : 0) + prevented * w + lifelinkDenied - blockTax + deathBurn + trigger;
    // (a refused block scores no better than −1 — never above a block it would have been worse than)
    if (dies && blocker.power > 0 && deathBurn <= 0 && this.profile.trial?.includes("blockloss") && !this.losingRace(view, blocker.controller) && !(kills && valueOf(attacker.id) > valueOf(blocker.id) + 0.25)) return Math.min(gain, -1);
    return gain;
  }

  /** S45 (the Tidewall): what a blocker's "whenever this blocks, return target instant or sorcery card from your
   * graveyard to your hand" is worth now — the dearest spell in its controller's yard (mana value, a counter +0.5),
   * scaled as a card; 0 when the yard holds none or the blocker has no such trigger. Keyed on the SHAPE. */
  blockReturnValue(view: GameView, blockerId: string): number {
    const o = view.battlefield.find((b) => b.id === blockerId);
    const d = o ? this.def(o.cardId) : undefined;
    if (!o || !d) return 0;
    const returns = (d.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "BLOCKS" && a.effects.some((e) => e.type === "returnFromGraveyard" && e.to === "hand"));
    if (!returns) return 0;
    const spells = view.graveyardObjects[o.controller as 0 | 1].map((g) => this.def(g.cardId)).filter((x): x is CardDef => !!x && (x.types.includes("Instant") || x.types.includes("Sorcery")));
    if (spells.length === 0) return 0;
    return 1 + 0.3 * Math.max(...spells.map((x) => manaValue(parseManaCost(x.manaCost)) + (x.spellEffect?.some((e) => e.type === "counter") ? 0.5 : 0)));
  }

  /** Gain of double-blocking a menace attacker: kills if combined power is
   * lethal; the attacker's damage fells blockers lethal-in-order (worst case
   * for us: it takes the cheaper toughness first, maximizing kills). */
  private pairBlockGain(view: GameView, b1: SimObject, b2: SimObject, attacker: SimObject): number {
    const valueOf = (id: string) => {
      const o = view.battlefield.find((x) => x.id === id);
      return o ? objectValue(this.defs, o, this.C) : 1;
    };
    const aDeathtouch = attacker.keywords.includes("deathtouch") && attacker.power > 0;
    const kills = b1.power + b2.power >= attacker.toughness - attacker.damage || (b1.power > 0 && b1.keywords.includes("deathtouch")) || (b2.power > 0 && b2.keywords.includes("deathtouch"));
    let remaining = attacker.power;
    let deadValue = 0;
    for (const b of [b1, b2].sort((x, y) => x.toughness - y.toughness)) {
      if (aDeathtouch ? remaining >= 1 : remaining >= b.toughness) {
        deadValue += valueOf(b.id);
        remaining -= aDeathtouch ? 1 : b.toughness;
      }
    }
    const prevented = attacker.keywords.includes("trample")
      ? Math.min(attacker.power, b1.toughness + b2.toughness)
      : attacker.power;
    const w = this.profile.archetype === "control" ? 0.3 : 0.2;
    const lifelinkDenied = attacker.keywords.includes("lifelink") ? prevented * 0.25 : 0;
    // Post-S71a (concern 37): a recoiling attacker (the Terror has menace — its blocks are pairs) sends back what our pair deals it
    const ra = this.recoilShape(attacker.id, view);
    const back = ra ? Math.max(0, b1.power) + Math.max(0, b2.power) : 0;
    const backToUs = ra?.each ? back : 0, backToThem = attacker.keywords.includes("lifelink") ? 0 : back;
    if (backToThem > 0 && backToThem >= view.life[attacker.controller] && backToUs < view.life[b1.controller]) return 1000;
    if (backToUs > 0 && backToUs >= view.life[b1.controller]) return -1000;
    return (kills ? valueOf(attacker.id) : 0) - deadValue + prevented * w + lifelinkDenied - backToUs * this.C.weights[this.profile.archetype].ownLife + backToThem * w;
  }

  private greedyBlocks(
    view: GameView,
    creatures: SimObject[],
    attackers: string[],
    blockingPlayer: PlayerId,
    lethalChumps: boolean,
  ): { blocker: string; attacker: string }[] {
    const available = creatures.filter(
      (c) =>
        c.controller === blockingPlayer &&
        !c.tapped &&
        !c.cantBlock && // post-S43 (Chris): a Pacified creature is no wall — the Lions need not fear it
        !attackers.includes(c.id) &&
        // S23 (the Gallows Djinn's pin): never block with a creature whose own block tax is
        // lethal to its controller — the wall that kills you is no wall.
        this.selfTax(view, c.id, "BLOCKS") < view.life[blockingPlayer],
    );
    const attackerObjs = attackers
      .map((id) => creatures.find((c) => c.id === id))
      .filter((c): c is SimObject => !!c);
    // S68 (Part 1): each blocker is weighed as it will stand once the battlefield's BLOCKS triggers hit it
    if (!this.profile.off?.includes("triggercharge")) {
      const ch = this.charged(view, available, available.map((c) => c.id), "BLOCKS", /*pump*/ false).creatures;
      available.splice(0, available.length, ...ch);
    }
    const blocks: { blocker: string; attacker: string }[] = [];
    const blocked = new Set<string>();

    const canBlock = (b: SimObject, a: SimObject) =>
      !(a.keywords.includes("flying") && !b.keywords.includes("flying") && !b.keywords.includes("reach"));

    for (const b of available) {
      let best: { attacker: string; gain: number } | null = null;
      for (const a of attackerObjs) {
        if (blocked.has(a.id)) continue;
        if (a.keywords.includes("menace")) continue; // pairs handled below (S9 Part 1.2)
        if (!canBlock(b, a)) continue;
        const gain = this.blockGain(view, b, a);
        if (best === null || gain > best.gain) best = { attacker: a.id, gain };
      }
      if (best && best.gain > 0) {
        blocks.push({ blocker: b.id, attacker: best.attacker });
        blocked.add(best.attacker);
      }
    }

    // S9 Part 1.2: menace pair-planning — commit two blockers to a menace
    // attacker when the pair exchange evaluates positive. Used by own blocks
    // AND by the opponent model inside the attack sim, so menace attacks are
    // no longer priced against a blocker model that can never answer them.
    const free = () => available.filter((c) => !blocks.some((x) => x.blocker === c.id));
    for (const a of attackerObjs) {
      if (blocked.has(a.id) || !a.keywords.includes("menace")) continue;
      const candidates = free().filter((b) => canBlock(b, a));
      let best: { pair: [SimObject, SimObject]; gain: number } | null = null;
      for (let i = 0; i < candidates.length; i++) {
        for (let j = i + 1; j < candidates.length; j++) {
          const gain = this.pairBlockGain(view, candidates[i]!, candidates[j]!, a);
          if (best === null || gain > best.gain) best = { pair: [candidates[i]!, candidates[j]!], gain };
        }
      }
      if (best && best.gain > 0) {
        blocks.push({ blocker: best.pair[0].id, attacker: a.id });
        blocks.push({ blocker: best.pair[1].id, attacker: a.id });
        blocked.add(a.id);
      }
    }

    // Book 121 (Chris: the AI "turns down the opportunity to trade two 1/1 tokens for a 2/2 with abilities" — it had
    // no two-on-one block at all outside menace: each attacker was offered ONE blocker, and a lone 1/1 into a 2/2 is a
    // loss): an attacker no single blocker would take is offered a PAIR, priced as the menace pair is — it dies when
    // their power together is lethal, and takes with it what its own power can kill, the smaller first. Taken when
    // the exchange is worth GANG_MARGIN or more; the dearest attacker first. Not against first strike (the pair's
    // damage is not all dealt). Used by our blocks and by the attack sim's model of theirs. `off: ["gangblock"]`.
    if (!this.profile.off?.includes("gangblock")) {
      const worth = (a: SimObject) => { const o = view.battlefield.find((x) => x.id === a.id); return o ? objectValue(this.defs, o, this.C) : 1; };
      for (const a of [...attackerObjs].sort((x, y) => worth(y) - worth(x))) {
        if (blocked.has(a.id) || a.keywords.includes("menace") || a.keywords.includes("first strike") || a.keywords.includes("double strike")) continue;
        const candidates = free().filter((b) => canBlock(b, a) && b.power > 0);
        let best: { pair: [SimObject, SimObject]; gain: number } | null = null;
        for (let i = 0; i < candidates.length; i++) for (let j = i + 1; j < candidates.length; j++) {
          const gain = this.pairBlockGain(view, candidates[i]!, candidates[j]!, a);
          if (best === null || gain > best.gain) best = { pair: [candidates[i]!, candidates[j]!], gain };
        }
        if (best && best.gain >= GANG_MARGIN) { blocks.push({ blocker: best.pair[0].id, attacker: a.id }, { blocker: best.pair[1].id, attacker: a.id }); blocked.add(a.id); }
      }
    }

    if (lethalChumps) {
      // S16 (Chris's playtest, book of shame 11): at 5 life facing 3/3, 3/3, 1/1 the
      // value pass gave the only blocker to the 1/1 (a clean kill) and the old
      // lethal pass found no FREE blocker left — dead on board. Survival first:
      // when the planned blocks still let lethal through, re-plan from scratch —
      // biggest unblocked attackers get blockers until the damage through drops
      // below life (trample leaks power − toughness), THEN spend what is left
      // on value. If nothing can save us, the chumps stand anyway.
      const life = view.life[blockingPlayer];
      const toughnessOn = (a: SimObject) => blocks.filter((x) => x.attacker === a.id).reduce((n, x) => n + (creatures.find((c) => c.id === x.blocker)?.toughness ?? 0), 0);
      const damageThrough = () =>
        attackerObjs.reduce((n, a) => n + (blocked.has(a.id) ? (a.keywords.includes("trample") ? Math.max(0, a.power - toughnessOn(a)) : 0) : a.power), 0);
      if (damageThrough() >= life) {
        blocks.length = 0;
        blocked.clear();
        const pool = [...available];
        const take = (b: SimObject) => pool.splice(pool.indexOf(b), 1);
        for (const a of [...attackerObjs].sort((x, y) => y.power - x.power)) {
          if (damageThrough() < life) break;
          const cands = pool.filter((b) => canBlock(b, a));
          if (a.keywords.includes("menace")) {
            if (cands.length < 2) continue;
            const [b1, b2] = [...cands].sort((x, y) => this.blockGain(view, y, a) - this.blockGain(view, x, a));
            blocks.push({ blocker: b1!.id, attacker: a.id }, { blocker: b2!.id, attacker: a.id });
            blocked.add(a.id);
            take(b1!);
            take(b2!);
            continue;
          }
          if (cands.length === 0) continue;
          // Among the blockers that can take this attacker, the best exchange (kill/survive beats chump; cheapest chump otherwise).
          const b = [...cands].sort((x, y) => this.blockGain(view, y, a) - this.blockGain(view, x, a) || objectValue(this.defs, view.battlefield.find((o) => o.id === x.id)!, this.C) - objectValue(this.defs, view.battlefield.find((o) => o.id === y.id)!, this.C))[0]!;
          blocks.push({ blocker: b.id, attacker: a.id });
          blocked.add(a.id);
          take(b);
        }
        // Spare blockers: value blocks on what is still unblocked.
        for (const b of [...pool]) {
          let best: { attacker: string; gain: number } | null = null;
          for (const a of attackerObjs) {
            if (blocked.has(a.id) || a.keywords.includes("menace") || !canBlock(b, a)) continue;
            const gain = this.blockGain(view, b, a);
            if (best === null || gain > best.gain) best = { attacker: a.id, gain };
          }
          if (best && best.gain > 0) {
            blocks.push({ blocker: b.id, attacker: best.attacker });
            blocked.add(best.attacker);
            take(b);
          }
        }
      }
    }
    return blocks;
  }

  /** Test seam (book of shame): the block plan for the given attackers, as the blocker sees it. */
  planBlocks(view: GameView, attackers: string[]): { blocker: string; attacker: string }[] {
    return this.greedyBlocks(view, viewCreatures(view), attackers, view.you as PlayerId, true);
  }

  private blockChoice(view: GameView, request: ActionRequest): Action {
    const done = request.actions.find((a) => a.type === "doneDeclaringBlockers");
    const offered = request.actions.filter((a) => a.type === "declareBlocker") as Extract<
      Action,
      { type: "declareBlocker" }
    >[];
    if (!done) return offered.length > 0 ? this.rngPick(offered) : request.actions[0]!; // forced menace pair
    const creatures = viewCreatures(view);
    const plan = this.greedyBlocks(view, creatures, view.combat.attackers, view.you as PlayerId, true);
    const stagedBlockers = new Set(view.combat.blocks.map((b) => b.blocker));
    const next = offered.find((a) =>
      plan.some((p) => p.blocker === a.blocker && p.attacker === a.attacker && !stagedBlockers.has(p.blocker)),
    );
    return next ?? done;
  }

  // ---------- Choices ----------

  /** Sacrifice the cheapest thing — where "cheap" is board value PLUS what the body is worth beyond its
   * stats (S18 director round, book of shame 15 — the Nighthawk AI fed a Blood Artist to the Aristocrat
   * over a Typhoid Rats): an observed-DIES engine (Blood Artist) is worth keeping; a body that would
   * RECEIVE the effect (the Aristocrat's Vampire counters) is worth keeping; a body whose own death pays
   * us back (Aven Fisher's draw) is cheap to sacrifice. Request.source carries the paying ability. */
  /** A9 (S20): the shock pay-2 heuristic — pay when the untapped land could matter THIS turn and life
   * is above the floor; book of shame 17: never pay at life ≤ 2 (the engine only asks at life ≥ 2, so
   * paying there is paying to 0). Floor baseline 4 per the dual doc. */
  entersChoice(view: GameView, request: ActionRequest): Action {
    const decline = request.actions.find((a) => a.type === "declineOptional") ?? request.actions[0]!;
    const accept = request.actions.find((a) => a.type === "acceptOptional");
    if (!accept) return decline;
    const PAY_FLOOR = 4;
    if (view.life[view.you] <= PAY_FLOOR) return decline;
    // Could the extra untapped source matter this turn? Rough: some nonland in hand costs exactly one
    // more than the producers already untapped (the new land closes the gap), and it is our main phase.
    const untapped = view.battlefield.filter((o) => o.controller === view.you && !o.tapped && this.def(o.cardId)?.types.includes("Land")).length;
    const enables = view.hand.some((c) => {
      const d = this.def(c.cardId);
      if (!d || d.types.includes("Land")) return false;
      const mv = this.mv(c.cardId);
      return mv > untapped && mv <= untapped + 1;
    });
    const ourMain = view.activePlayer === view.you && (view.step === "MAIN1" || view.step === "MAIN2");
    return enables && ourMain ? accept : decline;
  }

  /** S22 (A10 word 2): pay the bounce cost with a SPENT land — a tapped one first (its mana is
   * already used this turn), ties by cardId for determinism. */
  private bounceCostChoice(view: GameView, request: ActionRequest): Action {
    const candidates = request.actions.filter((a) => a.type === "returnToHand") as { type: "returnToHand"; objectId: string }[];
    if (candidates.length === 0) return request.actions[0]!;
    const ranked = [...candidates].sort((a, b) => {
      const oa = view.battlefield.find((o) => o.id === a.objectId);
      const ob = view.battlefield.find((o) => o.id === b.objectId);
      const ta = oa?.tapped ? 0 : 1;
      const tb = ob?.tapped ? 0 : 1;
      if (ta !== tb) return ta - tb; // tapped first
      return (oa?.cardId ?? "").localeCompare(ob?.cardId ?? "");
    });
    return ranked[0]!;
  }

  /** S22 (A10 word 6): pay the tap cost with the least valuable untapped creature (Glare's fuel
   * preference — the boss doc wants vigilant attackers eventually; board value is the v1 proxy). */
  private tapCostChoice(view: GameView, request: ActionRequest): Action {
    const candidates = request.actions.filter((a) => a.type === "tapCreature") as { type: "tapCreature"; objectId: string }[];
    if (candidates.length === 0) return request.actions[0]!;
    const ranked = [...candidates].sort((a, b) => this.boardValue(view, a.objectId) - this.boardValue(view, b.objectId));
    return ranked[0]!;
  }

  /** S22 (A10 word 4) — Purge discipline, the pin-17 family: take opponent creatures best-first,
   * never our own, and never a pick whose cumulative life cost drops us below the floor (4 — the
   * shock-clause floor; book of shame 17's "never pay at ≤ 2" is strictly inside it). */
  /** Book 123 (post-S60 — Chris's Mardu list: four Phyrexian Purges, and in 5,490 simulated games the pilot cast none).
   * The cast of an any-number spell carries no targets — they are asked for after it — and the post-S43 rule against a
   * targeted spell cast at nothing read every such cast as waste. The picks the loop below would make, in its order
   * and by its floors, and the life they cost; null for any other action. Off: "laterpicks" (the cast is never made). */
  laterPicks(view: GameView, action: Action): { picks: { kind: "object"; id: string }[]; life: number } | null {
    if (action.type !== "castSpell" || (action.targets?.length ?? 0) > 0) return null;
    const card = view.hand.find((c) => c.objectId === action.objectId), d = card ? this.def(card.cardId) : undefined;
    if (!d || d.modes || !d.targets?.length || !d.targets.every((t) => t.count === "any")) return null;
    if (this.profile.off?.includes("laterpicks")) return null;
    const PAY_FLOOR = 4, lifePer = d.additionalCost?.perTarget ? (d.additionalCost.life ?? 0) : 0;
    const ranked = view.battlefield.filter((o) => o.controller !== view.you && !!this.def(o.cardId)?.types.includes("Creature")).map((o) => ({ id: o.id, v: this.boardValue(view, o.id) })).sort((x, y) => y.v - x.v);
    const picks: { kind: "object"; id: string }[] = [];
    for (const o of ranked) {
      if (lifePer > 0 && (view.life[view.you] - lifePer * (picks.length + 1) < PAY_FLOOR || o.v < lifePer / 2)) break;
      picks.push({ kind: "object", id: o.id });
    }
    return { picks, life: lifePer * picks.length };
  }

  private variableTargetChoice(view: GameView, request: ActionRequest): Action {
    const done = request.actions.find((a) => a.type === "doneChoosingTargets") ?? request.actions[0]!;
    const picks = request.actions.filter((a) => a.type === "chooseVariableTarget") as Extract<Action, { type: "chooseVariableTarget" }>[];
    const PAY_FLOOR = 4;
    const srcDef = request.source ? this.def(request.source.cardId) : undefined;
    const lifePer = srcDef?.additionalCost?.perTarget ? (srcDef.additionalCost.life ?? 0) : 0;
    const projected = view.life[view.you] - lifePer * (this.variablePicks + 1);
    if (lifePer > 0 && projected < PAY_FLOOR) return done;
    const enemies = picks
      .map((a) => ({ a, o: a.target.kind === "object" ? view.battlefield.find((b) => a.target.kind === "object" && b.id === a.target.id) : undefined }))
      .filter((x) => x.o && x.o.controller !== view.you)
      .sort((x, y) => this.boardValue(view, y.o!.id) - this.boardValue(view, x.o!.id));
    const best = enemies[0];
    // A pick must be WORTH its life: board value at least half the life paid (v1; the S22b lord-sim measures).
    if (!best || (lifePer > 0 && this.boardValue(view, best.o!.id) < lifePer / 2)) return done;
    this.variablePicks += 1;
    return best.a;
  }

  /** S22 (A10 word 7) — the Stoker's fork from the paying side: pay the toll while healthy (denying
   * the draw), stop paying near the floor (the same floor family as the shock clause). */
  private unlessPayChoice(view: GameView, request: ActionRequest): Action {
    const accept = request.actions.find((a) => a.type === "acceptOptional");
    const decline = request.actions.find((a) => a.type === "declineOptional") ?? request.actions[0]!;
    if (!accept) return decline;
    const PAY_FLOOR = 4;
    const cost = 2; // v1: the only customer's cost; generalize when a second punisher arrives
    return view.life[view.you] - cost >= PAY_FLOOR ? accept : decline;
  }

  /** S26 r3 (Chris: the AI fired Scepter of Dominance the moment it untapped — the tapper discipline):
   * a {T}-cost ability whose whole payload is tapTarget is a DEFENSIVE tool first. On the opponent's
   * turn it may fire only before attackers are declared (their upkeep, draw, first main, beginning of
   * combat — tapping a declared attacker removes nothing from combat). On our own turn it may fire
   * only in MAIN1 or the beginning of combat AND only when we have an untapped creature to swing
   * with (a blocker tapped down cashes as an attack); otherwise hold it. Exposed for the book. */
  tapperGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !(ab.cost.tap || ab.cost.tapCreature)) return false;
    if (ab.effects.length === 0 || !ab.effects.every((e) => e.type === "tapTarget")) return false;
    const me = view.you;
    // Deploy playtest r1 (Chris: the Scepter pointed at lands): the tapper wants a CREATURE — with
    // no untapped enemy creature on the board there is nothing worth the mana; hold (book 33).
    if (!view.battlefield.some((o) => o.controller !== me && !o.tapped && o.power !== null)) return true;
    if (view.activePlayer !== me) return !["UPKEEP", "DRAW", "MAIN1", "COMBAT_BEGIN"].includes(view.step);
    // S27 r2 (Chris: Glare of Subdual tapped its own board down instead of attacking for lethal): a
    // tap-a-creature COST spends an attacker — on our own turn the Glare never fires.
    if (ab.cost.tapCreature) return true;
    if (!(view.step === "MAIN1" || view.step === "COMBAT_BEGIN")) return true;
    const swing = view.battlefield.some((o) => o.controller === me && this.canActNow(o) && !o.cantAttack && o.power !== null && o.id !== action.objectId); // S45: a creature cast this turn is no swing
    return !swing;
  }

  /** S30 (Part 3, Buried Alive — Corvane): a spell that searches creatures INTO the graveyard is a
   * reanimator's set-up — it fires only while the hand holds a card that returns a creature from the
   * graveyard to the battlefield (Zombify, Unearth, the Usher's ETB); the yard is no place to keep
   * angels otherwise. Exposed for the book (42). */
  buriedGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !(d.spellEffect ?? []).some((e) => e.type === "searchLibrary" && e.to === "graveyard")) return false;
    // S55 (book 100): a combo list's setup is cast when its start is in hand, on the battlefield, or within reach
    if (this.profile.plan?.setup.some((x) => x.card === d.id)) return this.plans.setupGated(view); // book 100; book 107 (held against a list that would use it)
    const reanimates = (x: CardDef | undefined): boolean =>
      !!x && ([...(x.spellEffect ?? []), ...(x.abilities ?? []).flatMap((a) => ("effects" in a ? a.effects : []))] as Effect[]).some((e) => e.type === "returnFromGraveyard" && e.to === "battlefield" && e.scope !== "self");
    // S46 (Entomb, the brief's "or on the board"): a reanimator of ours on the battlefield counts (the Reeve's activation).
    if (view.battlefield.some((o) => o.controller === view.you && reanimates(this.def(o.cardId)))) return false;
    return !view.hand.some((c) => c.objectId !== action.objectId && reanimates(this.def(c.cardId)));
  }

  // ---------- S55 (ADR-161): the combo archetype — the rules live in plan-play.ts; these are the agent's doors to them ----------

  /** The actions on offer at the priority decision being scored (null outside one: the book's direct calls). */
  private offered: Action[] | null = null;
  private readonly plans: PlanPlay;
  planFacts(view: GameView) { return this.plans.planFacts(view); }
  planStartReachable(view: GameView): boolean { return this.plans.planStartReachable(view); }
  setupHeld(view: GameView): boolean { return this.plans.setupHeld(view); }
  planWants(view: GameView) { return this.plans.planWants(view); }
  planGated(view: GameView, action: Action): boolean { return this.plans.planGated(view, action); }
  planBonus(view: GameView, action: Action): number { return this.plans.planBonus(view, action); }
  graveyardHateGated(view: GameView, action: Action): boolean { return this.plans.graveyardHateGated(view, action); }
  againstPlanBonus(view: GameView, action: Action): number { return this.plans.againstPlanBonus(view, action); }

  /** Post-S54 (book 98; Chris — a Reassembling Skeleton activated three times in one upkeep): a graveyard card's
   * ability that moves the card itself (its own return) resolves ONCE — the card is still in the graveyard while the
   * first activation waits on the stack, so the ability is offered again, and every further activation pays its cost
   * and finds nothing. Refused while one of ours from the same card is on the stack. (An ability that exiles its card
   * as a COST — Mother Bear — is never offered twice; one that leaves its card where it is may be repeated.) */
  yardReturnPending(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    if (!view.graveyardObjects[view.you].some((c) => c.objectId === action.objectId)) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.effects.some((e) => e.type === "returnFromGraveyard" && e.scope === "self")) return false;
    return view.stack.some((s) => s.kind === "ability" && s.controller === view.you && s.sourceId === action.objectId);
  }

  /** S30 (Part 3, Reassembling Skeleton): the graveyard return is a MANA question — on our own turn it
   * waits while a spell in hand could use the mana (the body is worth less than the play it would
   * cost), unless we are behind on creatures and need the blocker; on the opponent's turn it is a fine
   * end-of-turn buy. Exposed for the book (43). */
  skeletonGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const me = view.you;
    const gy = view.graveyardObjects[me].find((c) => c.objectId === action.objectId);
    if (!gy) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || ab.zone !== "graveyard" || !ab.effects.some((e) => e.type === "returnFromGraveyard" && e.scope === "self" && e.to === "battlefield")) return false;
    if (view.activePlayer !== me) return false;
    const mine = view.battlefield.filter((o) => o.controller === me && o.power !== null).length;
    const theirs = view.battlefield.filter((o) => o.controller !== me && o.power !== null && !o.keywords.includes("defender")).length;
    if (mine < theirs) return false; // behind: the blocker comes back
    const available = view.battlefield.filter((o) => o.controller === me && this.canActNow(o) && (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "activated" && a.cost.tap && a.effects.every((e) => e.type === "addMana" && !e.choice))).length + Object.values(view.manaPool).reduce((a, b) => a + b, 0);
    const abilityCost = ab.cost.mana ? manaValue(parseManaCost(ab.cost.mana)) : 0;
    const wantsMana = view.hand.some((c) => { const d = this.def(c.cardId); if (!d || d.types.includes("Land")) return false; const mv = manaValue(parseManaCost(d.manaCost)); return mv <= available && mv > available - abilityCost; });
    return wantsMana;
  }

  /** S29 (Part 4, the Altar of Dementia): a sacrifice-outlet ability whose payload reads the sacrificed
   * creature's power fires only (a) for LETHAL mill — our strongest creature's power reaches the
   * opponent's library — or (b) to cash a creature that is about to die anyway: blocked or blocking
   * into lethal damage in the current combat, or targeted by an opposing spell on the stack; and
   * never our last untapped blocker while behind on board. Exposed for the book (37). */
  altarGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.sacrifice || ab.cost.sacrifice.predicate === "self") return false;
    if (!JSON.stringify(ab.effects).includes('"sacrificedPower"')) return false;
    if (!ab.effects.some((e) => e.type === "mill")) return false; // S40: the Reaper's harvest reads the same ref — its own gate (floodSinkGated)
    const me = view.you, opp = (1 - me) as 0 | 1;
    const mine = view.battlefield.filter((o) => o.controller === me && o.power !== null);
    if (mine.length === 0) return true;
    const best = Math.max(...mine.map((o) => o.power ?? 0));
    if (best >= (view.librarySizes[opp] ?? 99) && best > 0) return false; // lethal by library
    // Post-S43 (Chris: a creature about to die to removal was never cashed): a DOOMED creature is fed whatever the
    // board — the chooser takes the doomed one first, so the "last blocker" it would have been is already lost.
    return !mine.some((o) => this.creatureIsDoomed(view, o.id));
  }
  /** A creature of ours that is about to die: in combat against lethal power, or the target of an
   * opposing harmful spell on the stack. */
  private creatureIsDoomed(view: GameView, id: string): boolean {
    const o = view.battlefield.find((b) => b.id === id);
    if (!o || o.toughness === null) return false;
    const powerOf = (x: string) => view.battlefield.find((b) => b.id === x)?.power ?? 0;
    const combat = view.combat;
    if (combat) {
      const asAttacker = combat.attackers.includes(id) ? combat.blocks.filter((b) => b.attacker === id).reduce((n, b) => n + powerOf(b.blocker), 0) : 0;
      const asBlocker = combat.blocks.filter((b) => b.blocker === id).reduce((n, b) => n + powerOf(b.attacker), 0);
      if (Math.max(asAttacker, asBlocker) + o.damage >= o.toughness) return true;
    }
    return view.stack.some((it) => {
      if (it.controller === view.you) return false;
      if ((((it as { targets?: { kind: string; id?: string }[] }).targets) ?? []).some((t) => t.kind === "object" && t.id === id)) return true;
      // Post-S43: a SWEEPER on the stack dooms it too — damage to all creatures reaching its toughness, or destroy-all.
      const effects = this.def(it.cardId)?.spellEffect ?? [];
      return effects.some((e) => {
        const eff = e as { type: string; scope?: string; amount?: number | "ownPower"; powerAtLeast?: number };
        if (eff.scope !== "allCreatures") return false;
        if (eff.type === "destroyAll") return !o.keywords.includes("indestructible") && (eff.powerAtLeast === undefined || (o.power ?? 0) >= eff.powerAtLeast); // R-109
        if (eff.type === "damageAll" && eff.amount === "ownPower") return (o.power ?? 0) > 0 && ((o.power ?? 0) + o.damage >= (o.toughness ?? 99) || o.keywords.includes("deathtouch")); // S62 (R-108)
        if (eff.type === "damageAll") return ((eff.amount as number | undefined) ?? 0) + o.damage >= (o.toughness ?? 99);
        return false;
      });
    });
  }

  /** S28 (ADR-098, Brainstorm): an INSTANT whose whole payload is draw / put-back changes no board —
   * it is cast at the opponent's end step (the hand is then known for our turn) or in response to a
   * spell on the stack; never main-phase on our own turn, never in their combat. Exposed for the book. */
  cantripTimingGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    if (this.scalingPayoffOut(view)) return false; // book 203: the chain's timing is `spellChainGated`'s
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !d.types.includes("Instant") || !d.spellEffect || d.spellEffect.length === 0) return false;
    if (!d.spellEffect.every((e) => e.type === "draw" || e.type === "putOnTop")) return false;
    // S34 (the second S28 erratum; S33 Part 4 measured 56–92% of own-turn Brainstorms cast over the caster's
    // OWN spell): "in response" means an OPPONENT's item on the stack — our own Crab on the stack is not a window.
    if (view.stack.some((it) => it.controller !== view.you)) return false;
    // S32: the engine's step is "END" (S28 wrote "END_STEP" here, so Brainstorm's end-step window
    // never opened live — only the in-response path did; caught by the Escort's pin).
    return !(view.activePlayer !== view.you && view.step === "END");
  }

  /**
   * Book 167 (post-S71a, R-129 — Chris's Discontinuous Flash: "exile target permanent, then return it to the battlefield
   * under its owner's control. Draw a card."): an INSTANT whose payload is an owner-blink (and a draw) is cast now only when
   * its target makes the moment — a spell of theirs aimed at one of ours (the save), their attacker in combat before
   * damage, their token (gone for good), a permanent of ours they control (it comes home), or an enters trigger of ours
   * re-bought in our main phase. Otherwise it is a cantrip: the opponent's end step — and not even then while it is held
   * as protection (book 130's terms: their list holds four or more one-for-one answers and we control a creature worth
   * more than a card). Which target is best is the predictor's (`ownerBlinkValue`). Off: "flashblink". Exposed.
   */
  ownerBlinkTimingGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("flashblink")) return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !d.types.includes("Instant") || !(d.spellEffect ?? []).some((e) => e.type === "exileThenReturn" && e.under === "owner")) return false;
    if (!(d.spellEffect ?? []).every((e) => (e.type === "exileThenReturn" && e.under === "owner") || e.type === "draw")) return false;
    const me = view.you, t = action.targets[0];
    const o = t?.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    if (!o) return false;
    const owner = o.owner ?? o.controller;
    if (o.controller === me && view.stack.some((it) => it.controller !== me && (it.targets ?? []).some((x) => x.kind === "object" && x.id === o.id))) return false; // the save
    if (o.controller !== me && view.combat.attackers.includes(o.id) && (view.step === "DECLARE_ATTACKERS" || view.step === "DECLARE_BLOCKERS")) return false; // out of combat
    if (o.controller !== me && o.token) return false; // their token, gone
    if (owner === me && o.controller !== me && !o.controlUntilEndOfTurn) return false; // ours comes home
    const etb = (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD");
    if (o.controller === me && owner === me && etb && view.activePlayer === me && (view.step === "MAIN1" || view.step === "MAIN2") && view.stack.length === 0) return false; // the enters trigger again
    // the cantrip: the opponent's end step (or in answer to their item), unless held as protection
    const window = (view.activePlayer !== me && view.step === "END") || view.stack.some((it) => it.controller !== me);
    if (!window) return true;
    const own = 2.5; // a card's worth: hold for a creature worth more
    return this.oppAnswers() >= 4 && view.battlefield.some((b) => b.controller === me && b.power !== null && objectValue(this.defs, b, this.C) > own);
  }

  /**
   * Book 205 (`selfblink` — post-S77, Cloudshift: in a probe of Peasant's Skies the pilot cast 129, 110 of them in its own
   * main phase on an empty stack, 49 at a Youthful Valkyrie — no enters trigger, and its counters lost). An INSTANT whose
   * whole effect exiles a creature we control and returns it under our control is cast at two moments: the SAVE — the
   * creature is the target of an opponent's spell or ability on the stack — and the ENTERS TRIGGER AGAIN — the creature
   * has one worth a card (it draws, makes, returns, hurts: not one that only protects), it is our main phase on an empty stack, and the blink costs it nothing it carries (no +1/+1 counter, no Aura
   * or Equipment of ours). Otherwise it stays in hand. Off: "selfblink". Exposed.
   */
  selfBlinkGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("selfblink")) return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !d.types.includes("Instant") || !d.spellEffect || d.spellEffect.length === 0 || !d.spellEffect.every((e) => e.type === "exileThenReturn" && e.under !== "owner")) return false;
    const me = view.you, t = action.targets[0];
    const o = t?.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    if (!o || o.controller !== me) return true;
    if (view.stack.some((it) => it.controller !== me && (it.targets ?? []).some((x) => x.kind === "object" && x.id === o.id))) return false; // the save
    // an enters trigger worth a card: it draws, gains, makes, finds, returns (with something to return), or hurts them —
    // not one that only protects or blinks another (Plumecreed Escort's hexproof, the Angel's blink: 50 of the first rule's 114 casts)
    const WORTH = new Set(["draw", "gainLife", "createToken", "searchLibrary", "returnFromGraveyard", "damage", "destroy", "exile", "discard", "loseLife", "bounce", "mill", "addCounters"]);
    const etb = (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && (a.condition?.self === true || a.condition?.source === "self")
      && a.effects.some((e) => WORTH.has(e.type))
      && (!(a.targets ?? []).some((x) => x.zone === "graveyard") || view.graveyardObjects[me].length > 0));
    const carries = ((o as { counters?: Record<string, number> }).counters?.["+1/+1"] ?? 0) > 0 || view.battlefield.some((b) => b.attachedTo === o.id && b.controller === me);
    return !(etb && !carries && view.activePlayer === me && (view.step === "MAIN1" || view.step === "MAIN2") && view.stack.length === 0);
  }

  /**
   * Book 168 (post-S71a, Chris's double-strike Aura study): a FLASH Aura that grants a keyword to its host (`mixedAuraValue`
   * prices it) is a combat trick first. On our creature it is cast when blocks are final with the host in combat (the fight
   * it changes), or at a time no combat is coming for it — our second main phase, or the opponent's end step; it is held
   * before blocks on our turn while the host can still attack (cast then, it only tells them what to block), and on their
   * turn until they declare blocks (a blocker) or their end step. On their creature (the debuff's removal on an X/1) it is
   * not held. Off: "flashaura". Exposed.
   */
  flashAuraHeld(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("flashaura")) return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !(d.subtypes ?? []).includes("Aura") || !(d.keywords ?? []).includes("flash")) return false;
    if (!(d.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "grantKeyword" && e.scope === "attached"))) return false;
    const t = action.targets[0];
    const h = t?.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    if (!h || h.controller !== view.you) return false;
    const me = view.you, ourTurn = view.activePlayer === me;
    // the study's first runs: a second copy cast in response to the first, at the same host — the same Aura twice does nothing
    if (view.stack.some((it) => it.controller === me && it.cardId === card!.cardId && (it.targets ?? []).some((x) => x.kind === "object" && x.id === h.id))) return true;
    const inCombat = view.combat.attackers.includes(h.id) || view.combat.blocks.some((b) => b.blocker === h.id);
    if (view.step === "DECLARE_BLOCKERS" && inCombat) return false;
    if (ourTurn) {
      if (view.step === "MAIN2" || view.step === "END") return false;
      const canAttack = !h.tapped && !h.summoningSick && !h.cantAttack;
      const beforeCombat = view.step === "UPKEEP" || view.step === "DRAW" || view.step === "MAIN1" || view.step === "BEGIN_COMBAT" || view.step === "DECLARE_ATTACKERS";
      return beforeCombat ? canAttack || view.combat.attackers.length > 0 : true;
    }
    return view.step !== "END";
  }

  /**
   * Concern 44 (post-S71a — the AI cast Command of the Depths in its own upkeep and draw step about half the time): an
   * INSTANT cast on our own turn before the first main phase, with nothing on the stack, waits for the main phase — the
   * draw is seen and the land is played first, and nothing it could do there is lost by waiting (no combat yet, no spell
   * of theirs to answer). Off: "upkeepinstant". Exposed.
   */
  upkeepInstantGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("upkeepinstant")) return false;
    if (view.activePlayer !== view.you || (view.step !== "UPKEEP" && view.step !== "DRAW") || view.stack.length > 0) return false;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    return !!d && d.types.includes("Instant");
  }

  // ---------- S36 (ADR-121): the four cards' policies ----------

  /** The land drop in hand of a card whose ability returns itself at cleanup (the Glaciers). */
  private isGlaciers(cardId: string): boolean {
    return (this.def(cardId)?.abilities ?? []).some((a) => a.kind === "activated" && a.effects.some((e) => e.type === "returnSelfAtCleanup"));
  }
  /** Book 52: the Glaciers is played as the land drop only (a) as the only land in hand, (b) with a landfall
   * permanent on our board, or (c) when lands in play already meet the hand's top mana value (the drop is spare).
   * Otherwise the real land is played (the Glaciers' drop is gated); and when a reason holds, the other lands
   * yield to it. Exposed for the book. */
  glaciersDropGated(view: GameView, action: Action): boolean {
    if (action.type !== "playLand") return false;
    const me = view.you;
    const hand = view.hand.filter((c) => this.def(c.cardId)?.types.includes("Land"));
    const glaciers = hand.filter((c) => this.isGlaciers(c.cardId));
    if (glaciers.length === 0) return false;
    const thisCard = view.hand.find((c) => c.objectId === action.objectId);
    const thisIsGlaciers = !!thisCard && this.isGlaciers(thisCard.cardId);
    const otherLands = hand.length - glaciers.length;
    if (otherLands === 0) return false; // the only land: play it
    const landfall = view.battlefield.some((o) => o.controller === me && (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "LAND_ENTERS_UNDER_YOUR_CONTROL"));
    const landsInPlay = view.battlefield.filter((o) => o.controller === me && (this.def(o.cardId)?.types ?? []).includes("Land")).length;
    const topMv = Math.max(0, ...view.hand.filter((c) => !this.def(c.cardId)?.types.includes("Land")).map((c) => this.mv(c.cardId)));
    const reason = landfall || landsInPlay >= topMv;
    return reason ? !thisIsGlaciers : thisIsGlaciers;
  }
  /** Book 52: the Glaciers' fetch at the opponent's end step whenever it is untapped with the mana spare, or on
   * our own turn when the hand needs a colour our lands do not make. Exposed for the book. */
  glaciersActivationGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const o = view.battlefield.find((b) => b.id === action.objectId);
    if (!o || !this.isGlaciers(o.cardId)) return false;
    if (view.activePlayer !== view.you) return view.step !== "END";
    return !this.colourLacking(view);
  }
  /** A colour the hand's costs want that no land or mana rock we control produces. */
  private colourLacking(view: GameView): boolean {
    const me = view.you;
    const produced = new Set<string>();
    for (const o of view.battlefield) {
      if (o.controller !== me) continue;
      for (const a of this.def(o.cardId)?.abilities ?? []) if (a.kind === "activated") for (const e of a.effects) if (e.type === "addMana" && "mana" in e && typeof e.mana === "string") for (const c of e.mana.match(/[WUBRG]/g) ?? []) produced.add(c);
    }
    for (const c of view.hand) for (const sym of (this.def(c.cardId)?.manaCost ?? "").match(/[WUBRG]/g) ?? []) if (!produced.has(sym)) return true;
    return false;
  }
  /** The Library's draw only at the opponent's end step (the hand is at seven by construction). */
  libraryDrawGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.activateOnlyIf) return false;
    return !(view.activePlayer !== view.you && view.step === "END");
  }
  /** S74 (book 188, `off: ["deckclock"]` — concern 96 and Jeskai Sweepers, which decked itself in 13–23% of its games:
   * six decked games read, the Tallyflame Court drawing 3 to 21 extra cards in each and the last card of the library
   * at the opponent's end step, the opponent at 4 and 5 life under a Hearthspire). A player loses at the draw step
   * their library cannot serve (CR 104.3c, 704.5b), so a card left in ours is a turn. OUR clock: a draw nothing forces
   * — an ability whose effects are our draws (the Court, the Library), a spell that only draws (Divination) — is
   * refused when it would leave the library under DECK_FLOOR cards, unless we are losing the race on the board (then
   * the card may be the answer and the turns are not ours anyway). Exposed. */
  static readonly DECK_FLOOR = 10;
  ownDeckGated(view: GameView, action: Action): boolean {
    if ((action.type !== "activateAbility" && action.type !== "castSpell") || this.profile.off?.includes("deckclock")) return false;
    type Fx = readonly { type: string; count?: unknown; who?: string }[];
    let effects: Fx | undefined;
    if (action.type === "activateAbility") {
      const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
      if (!ab || ab.kind !== "activated" || this.isCycling(view, action)) return false;
      effects = ab.effects as unknown as Fx;
    } else effects = this.def(view.hand.find((h) => h.objectId === action.objectId)?.cardId ?? "")?.spellEffect as unknown as Fx | undefined;
    if (!effects || effects.length === 0 || !effects.every((e) => e.type === "draw" && (e.who ?? "you") === "you")) return false;
    const n = effects.reduce((a, e) => a + (typeof e.count === "number" ? e.count : 1), 0);
    // (tried and dropped: under twice the floor, no draw that leaves our library shorter than theirs — 4 decked
    // losses to 3 in 33 recorded games, but it shuts the Witch and every draw engine at equal libraries of twenty)
    if ((view.librarySizes[view.you] ?? 99) - n >= HeuristicAgent.DECK_FLOOR) return false;
    return !this.losingRace(view, view.you);
  }
  /** Book 188, THEIR clock (pilot game 1 of the Bant Silt read: the opponent at one card, our mana spent on a second
   * Whelkin for two ground Snails where a Wall of Reverence blocked the second flying Valkyrie; dead that turn, a turn
   * short of their empty draw). When the opponent's library is two cards or fewer they lose within two of their own
   * turns, and all we need is to be alive: a main-phase play after which their swing back is no longer lethal (book
   * 139's floor of the swing, read on the predicted board) where passing leaves it lethal is worth the game; short of
   * that, each point the play takes off the swing is worth DECK_LIFE (in that game the floor was five at six life, and
   * a flashed Angel made it six — at the clock, life is the only material). One swing is read; at two cards the
   * second is not. Exposed. */
  static readonly DECK_LIFE = 3;
  deckClockBonus(view: GameView, action: Action, predView: GameView): number {
    if ((action.type !== "castSpell" && action.type !== "activateAbility") || this.profile.off?.includes("deckclock")) return 0;
    const me = view.you, opp = (1 - me) as 0 | 1, lib = view.librarySizes[opp] ?? 99;
    if (lib > 2 || view.activePlayer !== me || (view.step !== "MAIN1" && view.step !== "MAIN2") || view.stack.length > 0) return 0;
    const now = this.crackbackDamage(view, [], null), then = this.crackbackDamage(predView, [], null) + Math.max(0, view.life[me] - predView.life[me]);
    if (now >= view.life[me] && then < view.life[me]) return 40;
    return now >= view.life[me] ? 0 : HeuristicAgent.DECK_LIFE * (now - then);
  }
  /** The Collector at the opponent's end step with the mana spare; at one card in hand, every turn (its own too). */
  collectorGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.effects.some((e) => e.type === "revealRandomIfNamed")) return false;
    if (view.hand.length === 0) return true;
    if (view.hand.length === 1) return false;
    return !(view.activePlayer !== view.you && view.step === "END");
  }
  /** Book 53: plainscycling when the hand holds a reanimator, or lands in play + hand < 5 by turn three; a dead
   * card cycles by the S17 rule regardless. Exposed for the book. */
  plainscyclingGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || !this.isCycling(view, action)) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.effects.some((e) => e.type === "searchLibrary")) return false;
    if (this.cardIsDead(view, action)) return false;
    const me = view.you;
    // S37: the reanimator must be able to RETURN the cycled card — a target ceiling (Unearth ≤ 3) below the
    // Angel's own mana value does not count (Zombify, any, does).
    const own = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    const ownMv = own ? manaValue(parseManaCost(own.manaCost)) : 0;
    const reanimator = view.hand.some((c) => {
      const d = this.def(c.cardId);
      if (!d) return false;
      return (d.spellEffect ?? []).some((e) => {
        if (e.type !== "returnFromGraveyard" || e.to !== "battlefield") return false;
        const ceiling = typeof e.target === "number" ? d.targets?.[e.target]?.manaValueAtMost : undefined;
        return ceiling === undefined || ceiling >= ownMv;
      });
    });
    const lands = view.battlefield.filter((o) => o.controller === me && (this.def(o.cardId)?.types ?? []).includes("Land")).length + view.hand.filter((c) => this.def(c.cardId)?.types.includes("Land")).length;
    return !(reanimator || (view.turn <= 3 && lands < 5));
  }
  /** The Collector's name: the most-duplicated card in hand (ties to the first). Exposed for the book. */
  nameChoice(view: GameView, request: ActionRequest): Action {
    const counts = new Map<string, number>();
    for (const c of view.hand) counts.set(c.cardId, (counts.get(c.cardId) ?? 0) + 1);
    let best: Action | null = null, bestN = -1;
    for (const a of request.actions) {
      if (a.type !== "nameCard") continue;
      const n = counts.get(a.cardId) ?? 0;
      if (n > bestN) { best = a; bestN = n; }
    }
    return best ?? request.actions[0]!;
  }

  /** S32 (ADR-109, Plumecreed Escort — book 49): a FLASH creature is an instant, not a creature spell:
   * cast at the opponent's end step by default, in response to anything on the stack (the save rides
   * the view-sim credit), and on our own turn only when nothing else in hand could use the mana now.
   * Never on the opponent's turn outside the end step with an empty stack. Exposed for the book. */
  flashTimingGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !d.types.includes("Creature") || !(d.keywords ?? []).includes("flash")) return false;
    if (this.fightWaitGated(view, card!.cardId)) return true; // book 170: the creature spell it would fight lands first
    // book 195: a fight that answers a creature whose window is closing is cast at any time the stack is empty
    if (view.stack.length === 0 && (d.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && (a.modes ?? []).some((m) => m.effects.some((e) => e.type === "fight" && e.self))) && view.battlefield.some((o) => this.windowClosing(view, o) && !o.keywords.includes("indestructible") && ((d.keywords ?? []).includes("deathtouch") ? (d.power ?? 0) > 0 : (d.power ?? 0) >= (o.toughness ?? 0) - o.damage))) return false;
    if (view.stack.some((it) => it.controller !== view.you)) return this.protectionHeld(view, card!.cardId) && !view.battlefield.some((o) => o.controller === view.you && o.power !== null && this.creatureIsDoomed(view, o.id)); // in response to THEIRS: fine (S34, as the cantrip gate); book 130: a held protector answers only a threat to one of ours
    if (this.entersModesRead(view, card!.cardId).yard > 0) return false; // book 114: their graveyard is worth exiling now
    if (this.ambushTaken(view, action) > 0) return false; // S79 Part 2: a blocker in their combat
    if (view.activePlayer !== view.you) return view.step !== "END" || this.protectionHeld(view, card!.cardId);
    // Book 115 (Chris's Countersnake games: 18 of his 26 Forerunners and every Angel at the opponent's end step or in
    // response): a flash creature is not cast on our own turn at all — idle mana or not. `off: ["flashend"]` is the
    // old rule (on our turn when nothing else in hand could use the mana).
    if (!this.profile.off?.includes("flashend")) return true;
    const me = view.you;
    const untapped = view.battlefield.filter((o) => o.controller === me && !o.tapped && this.def(o.cardId)?.types.includes("Land")).length;
    return view.hand.some((c) => c.objectId !== action.objectId && !this.def(c.cardId)?.types.includes("Land") && !this.def(c.cardId)?.manaCost.includes("X") && this.mv(c.cardId) <= untapped);
  }

  /**
   * Book 133 (S65, Chris's Esper games: two Doom Blades at one Dawnwing Marshal in an upkeep, two Shocks at one Overseer,
   * a Bolt in response to our own Swords): a harmful targeted spell or ability is not aimed at an opponent's creature that
   * one of OUR pending stack items already kills — a destroy or exile at it, or damage that reaches its toughness. The
   * second answer is held (it is there if the first is countered). Off: "oneanswer". Exposed.
   */
  secondAnswerGated(view: GameView, action: Action): boolean {
    if ((action.type !== "castSpell" && action.type !== "activateAbility") || this.profile.off?.includes("oneanswer")) return false;
    const objs = ((action as { targets?: ResolvedTarget[] }).targets ?? []).filter((t) => t.kind === "object");
    if (objs.length === 0) return false;
    const eff = this.actionEffects(view, action); if (!eff || classifyEffects(eff) !== "harmful") return false;
    const ours = view.stack.filter((it) => it.controller === view.you);
    if (ours.length === 0) return false;
    return objs.every((t) => {
      const o = view.battlefield.find((b) => b.id === (t as { id: string }).id);
      if (!o || o.controller === view.you || o.toughness === null) return false;
      let dmg = 0;
      for (const it of ours) {
        if (!(((it as { targets?: ResolvedTarget[] }).targets ?? []).some((x) => x.kind === "object" && x.id === o.id))) continue;
        const d = this.def(it.cardId); const fx = (it.kind === "spell" ? d?.spellEffect : undefined) ?? [];
        if (fx.some((e) => e.type === "destroy" || e.type === "exile")) return true;
        dmg += fx.reduce((n, e) => n + (e.type === "damage" && typeof e.amount === "number" ? e.amount : 0), 0);
      }
      return dmg > 0 && dmg + o.damage >= o.toughness;
    });
  }
  /**
   * Book 135 (S65, Chris's draft games: Arc Mage used in its controller's upkeep and draw step): an activated ability that
   * taps its creature and discards a card to deal damage waits for our main phase (the draw seen, the discard chosen) or the
   * opponent's turn; aimed only at players, it waits for the opponent's end step (the creature untaps for our turn). Off:
   * "pingtiming". Exposed.
   */
  pingTimingGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("pingtiming")) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.tap || !ab.cost.discard) return false;
    const fx = this.actionEffects(view, action) ?? [];
    if (!fx.some((e) => e.type === "damage")) return false;
    const ours = view.activePlayer === view.you;
    if (ours && (view.step === "UPKEEP" || view.step === "DRAW")) return true;
    const ts = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    const faceOnly = ts.length > 0 && ts.every((t) => t.kind === "player");
    return faceOnly && !(!ours && view.step === "END") && view.stack.length === 0;
  }

  /**
   * Book 130 (S64 Part 1, from Chris's UW Skies run: he held Plumecreed Escort 23 times, mostly on the opponent's turn,
   * to protect his best creature): a flash creature whose entering PROTECTS one of ours — hexproof granted, or a blink —
   * is held as protection rather than cast at the opponent's end step, while (1) we control a creature worth more than
   * the flash creature's own body and (2) the opponent's list holds four or more one-for-one answers to a creature
   * (removal spells and enters-kill creatures). Held, it answers only an opponent's stack item that dooms one of ours.
   * Book 115's end-step rule stands for every other flash creature. Off: "flashguard". Exposed.
   */
  protectionHeld(view: GameView, cardId: string): boolean {
    if (this.profile.off?.includes("flashguard")) return false;
    const d = this.def(cardId);
    const protects = (d?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && (a.targets ?? []).some((t) => t.predicate === "creatureYouControl") && a.effects.some((e) => (e.type === "grantKeyword" && (e.keyword === "hexproof" || e.keyword === "shroud" || e.keyword === "indestructible")) || e.type === "exileThenReturn"));
    if (!d || !protects || this.oppAnswers() < 4) return false;
    const own = objectValue(this.defs, { id: "self", cardId, controller: view.you, tapped: false, damage: 0, attachedTo: null, power: d.power ?? 0, toughness: d.toughness ?? 0, keywords: [...(d.keywords ?? [])] } as never, this.C);
    return view.battlefield.some((o) => o.controller === view.you && o.power !== null && objectValue(this.defs, o, this.C) > own);
  }
  /** Book 130: the opponent's list's one-for-one answers to a creature — targeted destroy, exile or damage at a creature
   * (instants, sorceries, Auras that pacify) and creatures that kill on entering. */
  private oppAnswersMemo: number | null = null;
  private oppAnswers(): number {
    if (this.oppAnswersMemo !== null) return this.oppAnswersMemo;
    const kills = (targets: { predicate: string }[] | undefined, effects: { type: string; target?: number }[]) => (targets ?? []).some((t) => /creature|anyTarget/i.test(t.predicate)) && effects.some((e) => (e.type === "destroy" || e.type === "exile" || e.type === "damage") && e.target !== undefined);
    return (this.oppAnswersMemo = this.profile.opponentDecklist.reduce((n, e) => {
      const c = this.def(e.cardId); if (!c) return n;
      const ans = this.oneForOne(c) || ((c.types.includes("Instant") || c.types.includes("Sorcery")) && (kills(c.targets as never, (c.spellEffect ?? []) as never) || (c.modes ?? []).some((m) => kills(m.targets as never, m.effects as never)))) || (c.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && kills(a.targets as never, a.effects as never));
      return n + (ans ? e.count : 0);
    }, 0));
  }
  /**
   * Book 131 (S64 Part 1, from Chris's runs: he passed on Dawnwing Marshal's pump 51 times where the pilot used it): a
   * TEAM pump (an activated ability whose effects are until-end-of-turn +N/+N to the creatures we control) is spent only
   * to win a combat — after blocks, with an attack live — or in answer to an opponent's stack item; otherwise it is
   * mana thrown away at cleanup. The one-creature tricks are book 22's and book 90's. Off: "pumpwin". Exposed.
   */
  teamPumpGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("pumpwin")) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || ab.equip || ab.modes || ab.effects.length === 0) return false;
    if (!ab.effects.every((e) => e.type === "modifyPT" && e.scope === "creaturesYouControl" && e.duration === "UNTIL_END_OF_TURN" && ptSign(e.power) + ptSign(e.toughness) > 0)) return false;
    const blocksFinal = view.combat.attackers.length > 0 && (view.step === "DECLARE_BLOCKERS" || view.step === "FIRST_STRIKE_DAMAGE" || view.step === "COMBAT_DAMAGE");
    return !blocksFinal && !view.stack.some((s) => s.controller !== view.you);
  }

  /**
   * Book 169 (post-S71a, Chris's Glory Hound: "{B/G}{B/G}, Discard a card: Creatures you control get +1/+1 and gain menace
   * until end of turn"): a TEAM keyword grant with a team pump, until end of turn. Without a tap it can be activated again
   * and again, and the predictor prices it a hair above passing anywhere — so it is spent only where it changes a combat:
   *  · our attack, attackers declared, blocks not yet (the evasion's window — CR 702.111b, menace: no single blocker): when
   *    the damage through rises by 3 or more, or becomes lethal (their untapped creatures block our biggest; with menace
   *    each block takes two of them);
   *  · blocks final (either side): when the +N/+N flips a fight — our creature now kills its partner, or now survives it — or
   *    makes our unblocked damage lethal.
   * Otherwise held (the cost is a card). A second activation before blocks only for lethal. Keyed on the shape (a team
   * grantKeyword with a team modifyPT, both until end of turn). Off: "teamgrant". Exposed.
   */
  teamGrantGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("teamgrant")) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || ab.equip || ab.modes) return false;
    const grant = ab.effects.find((e) => e.type === "grantKeyword" && e.scope === "creaturesYouControl" && e.duration === "UNTIL_END_OF_TURN");
    const pump = ab.effects.find((e) => e.type === "modifyPT" && e.scope === "creaturesYouControl" && e.duration === "UNTIL_END_OF_TURN");
    if (!grant || !pump || grant.type !== "grantKeyword" || pump.type !== "modifyPT") return false;
    // a fixed pump, not paid with a creature (the Reaper's harvest — +X/+0 by the sacrificed power — is book 62's)
    if (typeof pump.power !== "number" || typeof pump.toughness !== "number" || ab.cost.sacrifice) return false;
    const dp = pump.power, dt = pump.toughness;
    const me = view.you, opp = (1 - me) as 0 | 1, ourTurn = view.activePlayer === me;
    const obj = (id: string) => view.battlefield.find((o) => o.id === id);
    const attackers = view.combat.attackers.map(obj).filter((o): o is NonNullable<typeof o> => !!o && o.power !== null);
    const blocked = new Set(view.combat.blocks.map((b) => b.attacker));
    // the evasion's window
    if (ourTurn && view.step === "DECLARE_ATTACKERS" && attackers.length > 0 && view.combat.blocks.length === 0) {
      const blockers = view.battlefield.filter((o) => o.controller === opp && o.power !== null && !o.tapped && !o.cantBlock).length;
      const through = (pows: number[], k: number) => [...pows].sort((a, b) => b - a).slice(Math.min(k, pows.length)).reduce((a, b) => a + Math.max(0, b), 0);
      const now = attackers.map((o) => o.power ?? 0);
      const has = attackers.every((o) => o.keywords.includes(grant.keyword));
      const before = through(now, has ? Math.floor(blockers / 2) : blockers);
      const after = through(now.map((p) => p + dp), Math.floor(blockers / 2));
      if (after >= view.life[opp]) return false;
      if (!has && this.teamGrantTurn === view.turn) return false; // concern 45: the declared attack counts on it
      return has || after - before < 3;
    }
    // blocks final: the pump flips a fight, or the unblocked damage is lethal
    if (view.step === "DECLARE_BLOCKERS" && view.combat.attackers.length > 0) {
      if (ourTurn && attackers.filter((o) => !blocked.has(o.id)).reduce((n, o) => n + Math.max(0, (o.power ?? 0) + dp), 0) >= view.life[opp]) return false;
      const flips = view.combat.blocks.some((b) => {
        const mine = obj(ourTurn ? b.attacker : b.blocker), theirs = obj(ourTurn ? b.blocker : b.attacker);
        if (!mine || !theirs || mine.power === null || theirs.power === null || mine.controller !== me) return false;
        const tTough = (theirs.toughness ?? 0) - theirs.damage, mTough = (mine.toughness ?? 0) - mine.damage;
        const dtTheirs = theirs.keywords.includes("deathtouch") && theirs.power > 0, dtMine = mine.keywords.includes("deathtouch") && mine.power > 0;
        const killsNow = dtMine || mine.power >= tTough, killsAfter = dtMine || mine.power + dp >= tTough;
        const diesNow = dtTheirs || theirs.power >= mTough, diesAfter = dtTheirs || theirs.power >= mTough + dt;
        return (killsAfter && !killsNow) || (diesNow && !diesAfter);
      });
      return !flips;
    }
    return true;
  }

  /** Post-S43 (Chris, the Cinquefont fight: the Ruby Tyrant cast, then Mystic Snake in response — its mandatory
   * trigger's only target was our own Tyrant). A permanent whose enter-the-battlefield trigger counters a spell is
   * never cast while no OPPONENT's spell is on the stack: the trigger must take a target, and ours would be the one.
   * Keyed on the shape (a mandatory ETB counter), not the card. Exposed for the book. */
  selfCounterGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    const etbCounter = (d?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && a.condition?.source === "self" && !a.optional && a.effects.some((e) => e.type === "counter"));
    if (!etbCounter) return false;
    if (view.stack.length === 0 && (this.ambushTaken(view, action) > 0 || this.counterAsBody(view, action))) return false; // S79 Part 2 (no spell on the stack: its trigger finds no target and is gone)
    return !view.stack.some((it) => it.kind === "spell" && it.controller !== view.you);
  }

  /** S79 Part 2: the block plan's worth against these attackers — each block's gain (a pair's as a pair), and the floor
   * when what is left unblocked kills us. */
  private blockPlanWorth(view: GameView, attackers: string[]): number {
    const cs = viewCreatures(view), at = (id: string) => cs.find((c) => c.id === id);
    const plan = this.greedyBlocks(view, cs, attackers, view.you as PlayerId, true), by = new Map<string, SimObject[]>();
    for (const b of plan) { const o = at(b.blocker); if (o) by.set(b.attacker, [...(by.get(b.attacker) ?? []), o]); }
    let worth = 0, through = 0;
    for (const id of attackers) {
      const a = at(id), bs = by.get(id) ?? []; if (!a) continue;
      if (bs.length === 0) through += Math.max(0, a.power);
      else worth += bs.length > 1 ? this.pairBlockGain(view, bs[0]!, bs[1]!, a) : this.blockGain(view, bs[0]!, a);
    }
    return worth - (through >= view.life[view.you] ? 50 : 0);
  }
  /**
   * Book 212 (S79 Part 2, `ambush`; +0.7 ± 0.3 in matches over four flash lists, none losing; concern 139 — the pilot took a flash play in 6 of the 130 attacks it had one for; Chris does it
   * every game): in the opponent's turn, their attackers declared and the stack empty, what casting this flash creature
   * as a BLOCKER adds to our block plan — the plan with its body on our side less the plan without it. Its enters trigger
   * and its body come either way at the end step (book 115), so only the block counts. Zero outside that window. Exposed.
   */
  ambushWorth(view: GameView, action: Action): number {
    if (action.type !== "castSpell" || view.activePlayer === view.you || view.step !== "DECLARE_ATTACKERS" || view.stack.length > 0 || view.combat.attackers.length === 0 || view.combat.blocks.length > 0) return 0;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    if (!d || !isFlashBody(d)) return 0;
    const memo = this.ambushMemo; if (memo?.view === view && memo.id === action.objectId) return memo.worth;
    const after = predictAction(view, action, this.defs, this.C).view;
    const worth = this.blockPlanWorth(after, view.combat.attackers) - this.blockPlanWorth(view, view.combat.attackers);
    this.ambushMemo = { view, id: action.objectId, worth };
    return worth;
  }
  private ambushMemo: { view: GameView; id: string; worth: number } | null = null;
  /** The ambush's worth when it is taken, else 0: any real gain for a plain body; AMBUSH_OVER_COUNTER when the body is
   * itself a counter, or its cost would leave a held counterspell unpayable, or it is held to protect one of ours. */
  ambushTaken(view: GameView, action: Action): number {
    if (this.profile.off?.includes("ambush") || action.type !== "castSpell") return 0;
    const worth = this.ambushWorth(view, action); if (worth < AMBUSH_FLOOR) return 0;
    const id = view.hand.find((c) => c.objectId === action.objectId)!.cardId, hold = this.heldCounter(view, action.objectId);
    const dear = countersWhat(this.def(id)!) !== null || this.protectionHeld(view, id) || (hold !== null && !reserveTaps(this.manaSources(view), this.def(id)!.manaCost, 0, hold));
    return dear && worth < AMBUSH_OVER_COUNTER ? 0 : worth;
  }
  /** On trial and off (S79 Part 2, `snakebody`; concern 47 — measured, worth nothing beside the ambush): a flash counter cast as a body at the opponent's end step, its mana about to
   * go unspent — when another counter stays in hand, or we are behind and holding is a luxury (`holdActive`). Exposed. */
  counterAsBody(view: GameView, action: Action): boolean {
    if (!this.profile.trial?.includes("snakebody") || action.type !== "castSpell" || view.activePlayer === view.you || view.step !== "END" || view.stack.length > 0) return false;
    return !this.holdActive(view) || view.hand.some((c) => { const d = this.def(c.cardId); return c.objectId !== action.objectId && !!d && countersWhat(d) !== null; });
  }

  /** S45 (the Guttersnipe — 69 of 90 spells cast while it waited in hand): a creature whose trigger pays on OUR
   * instant/sorcery casts (the shape: SPELL_CAST, controller you, type Instant/Sorcery — the Guttersnipe, Young
   * Pyromancer) makes a non-urgent spell worth holding until it is down. Held only while the payoff can land by next
   * turn (its mana value ≤ our lands + 1), our life is above 6, and the spell is not removal aimed at a creature or
   * lethal. Exposed for the book. */
  spellPayoffHoldGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const me = view.you;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !(d.types.includes("Instant") || d.types.includes("Sorcery"))) return false;
    const isPayoff = (cd: CardDef | undefined) => !!cd && (cd.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "SPELL_CAST" && a.condition?.controller === "you" && (a.condition?.type ?? []).some((t) => t === "Instant" || t === "Sorcery"));
    if (view.battlefield.some((o) => o.controller === me && isPayoff(this.def(o.cardId)))) return false; // it is out: cast away
    const lands = view.battlefield.filter((o) => o.controller === me && this.def(o.cardId)?.types.includes("Land")).length;
    const waiting = view.hand.some((c) => c.objectId !== action.objectId && isPayoff(this.def(c.cardId)) && this.mv(c.cardId) <= lands + 1);
    if (!waiting || view.life[me] <= 6) return false;
    const targets = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    if (targets.some((t) => t.kind === "object" && view.battlefield.some((o) => o.id === t.id && o.controller !== me))) return false; // removal is never held
    if (targets.some((t) => t.kind === "stackItem")) return false; // a counter answers now or never
    const faceDamage = (d.spellEffect ?? []).reduce((n, e) => n + (e.type === "damage" && typeof e.amount === "number" ? e.amount : 0), 0);
    const opp = (1 - me) as 0 | 1;
    if (faceDamage > 0 && targets.some((t) => t.kind === "player" && t.player === opp) && faceDamage >= view.life[opp]) return false; // lethal now
    return true;
  }

  /** Book 203: a permanent of ours whose trigger on our instant and sorcery casts GROWS within a turn — it gives itself a
   * counter and makes something for each (Clique Caller). Young Pyromancer and the Guttersnipe pay the same for the
   * first spell of a turn as for the fourth: they are not this. */
  scalingPayoffOut(view: GameView): boolean {
    if (this.profile.off?.includes("spellchain")) return false;
    return view.battlefield.some((o) => o.controller === view.you && (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "SPELL_CAST" && a.condition?.controller === "you"
      && (a.condition?.type ?? []).some((t) => t === "Instant" || t === "Sorcery")
      && a.effects.some((e) => e.type === "addCounters" && e.scope === "self")
      && a.effects.some((e) => "count" in e && typeof e.count === "object" && e.count !== null && "ref" in e.count && e.count.ref === "countersOnSelf")));
  }

  /** Book 203 (`spellchain` — post-S77, Chris's Clique Caller in his UR Storm sixty: one spell a turn in 119 of 140 turns
   * with it out, 52 of 170 spells on the opponent's turn). While a payoff that grows by the turn is out, an instant or
   * sorcery is cast in OUR OWN main phase: held on the opponent's turn and in our other steps, so the turn's spells
   * land together. (Tried and dropped, the probe showing nothing for it: also holding a lone spell in the main phase
   * until a second could be cast beside it — 45 wins and 369 Faeries of 120 with it, 46 and 376 without.) Never held: an answer (aimed at
   * their creature, or at a spell on the stack), a response to their spell, lethal damage, or at six life or less.
   * Book 198's own-turn Brainstorm gate stands aside (`cantripTimingGated`). Off: "spellchain". Exposed for the book. */
  spellChainGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || !this.scalingPayoffOut(view)) return false;
    const me = view.you, opp = (1 - me) as 0 | 1;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    const spell = (cd: CardDef | undefined) => !!cd && (cd.types.includes("Instant") || cd.types.includes("Sorcery"));
    if (!d || !spell(d) || view.life[me] <= 6) return false;
    if (view.stack.some((it) => it.controller !== me)) return false; // a response is its own moment
    const targets = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    if (targets.some((t) => t.kind === "stackItem" || (t.kind === "object" && view.battlefield.some((o) => o.id === t.id && o.controller !== me)))) return false;
    const faceDamage = (d.spellEffect ?? []).reduce((n, e) => n + (e.type === "damage" && typeof e.amount === "number" ? e.amount : 0), 0);
    if (faceDamage > 0 && targets.some((t) => t.kind === "player" && t.player === opp) && faceDamage >= view.life[opp]) return false;
    return view.activePlayer !== me || (view.step !== "MAIN1" && view.step !== "MAIN2");
  }

  /** S50 (book 89, Flametongue Kavu): a creature whose own ENTERS trigger is a mandatory harmful effect at target
   * creature (the shape: a self ENTERS_BATTLEFIELD trigger, not optional, with a creature target and damage / destroy
   * / exile on it). Returns the trigger's read of this board, or null for any other card. */
  private entersHarm(view: GameView, action: Action): { kills: number; bestKill: number; theirs: number; safeOurs: boolean; selfLegal: boolean; ours: number } | null {
    if (action.type !== "castSpell") return null;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d?.types.includes("Creature")) return null;
    const ab = (d.abilities ?? []).find((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && a.condition?.source === "self" && a.optional !== true && (a.targets ?? []).length === 1 && a.effects.some((e) => (e.type === "damage" || e.type === "destroy" || e.type === "exile") && "target" in e && e.target === 0));
    if (!ab || ab.kind !== "triggered") return null;
    const pred = String((ab.targets![0] as { predicate?: string }).predicate ?? "");
    if (!/creature(You(Dont)?Control)?$/i.test(pred)) return null;
    const dmg = ab.effects.reduce((n, e) => n + (e.type === "damage" && typeof e.amount === "number" ? e.amount : 0), 0);
    const hard = ab.effects.some((e) => e.type === "destroy" || e.type === "exile");
    const dies = (o: { toughness: number | null; damage: number }) => hard || (o.toughness !== null && dmg >= o.toughness - o.damage);
    // Book 118 (Chris, a Limited match: a Nekrataal cast with only black creatures across the table destroyed its own
    // side's creature): the sides are counted in LEGAL targets — "nonblack" and "nonartifact" read as the engine reads
    // them, a side-bound predicate by its side — not in creatures.
    const legal = (o: GameView["battlefield"][number]) => {
      const od = this.def(o.cardId);
      if (/nonblack/i.test(pred) && od && cardColors(od).includes("B")) return false;
      if (/nonartifact/i.test(pred) && od?.types.includes("Artifact")) return false;
      if (/YouDontControl$/.test(pred) && o.controller === view.you) return false;
      if (/YouControl$/.test(pred) && o.controller !== view.you) return false;
      // Book 126 (S62, Chris's Peasant games: a Kavu cast when the one creature across the table was a Dungrove Elder
      // shot itself): a creature we cannot target is not a target — an opponent's hexproof, anyone's shroud.
      if (!this.profile.off?.includes("untargetable") && (o.keywords.includes("shroud") || (o.keywords.includes("hexproof") && o.controller !== view.you))) return false;
      return true;
    };
    const creatures = view.battlefield.filter((o) => o.power !== null && legal(o));
    const theirs = creatures.filter((o) => o.controller !== view.you), ours = creatures.filter((o) => o.controller === view.you);
    const killed = theirs.filter(dies);
    return {
      kills: killed.length, bestKill: Math.max(0, ...killed.map((o) => objectValue(this.defs, o, this.C))), theirs: theirs.length, ours: ours.length,
      safeOurs: ours.some((o) => !dies(o)),
      selfLegal: pred === "creature" && (hard || dmg >= (d.toughness ?? 0)), // the entering creature is itself a legal target, and would die
    };
  }
  /**
   * Book 128 (Chris's Basilisk Collar, post-S62: in 40 games against Dungrove Auras the pilot attached 29 of some 55
   * Collars, four of them to a Wall of Reverence): the predictor prices every equip at a flat 0.4 — "statics will land
   * on the host next time the real view arrives" — so what the equipment grants and who carries it are not read. Here
   * the equipment's attached statics (power, toughness, keywords) are put on the host in the predicted view, so the
   * evaluator prices this host with them (deathtouch on a creature with no power is nothing; on a first striker it
   * holds off anything), and the flat worth drops to 0.15. Returns whether it did. Off: "equiphost". Exposed.
   */
  equipOnHost(view: GameView, action: Action, next: GameView): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("equiphost")) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.equip) return false;
    const t = action.targets[0], host = t?.kind === "object" ? next.battlefield.find((o) => o.id === t.id) : undefined;
    const eq = view.battlefield.find((o) => o.id === action.objectId), def = eq ? this.defs.get(eq.cardId) : undefined;
    if (!host || host.power === null || host.toughness === null || !def) return false;
    let any = false;
    for (const a of def.abilities ?? []) if (a.kind === "static") for (const e of a.effects) {
      if (e.type === "modifyPT" && e.scope === "attached" && typeof e.power === "number" && typeof e.toughness === "number") { host.power += e.power; host.toughness += e.toughness; any = true; }
      if (e.type === "grantKeyword" && e.scope === "attached") { if (!host.keywords.includes(e.keyword)) host.keywords = [...host.keywords, e.keyword]; any = true; }
    }
    return any;
  }

  /** Book 127 (S62, Chris's Peasant games: Rancor cast on a Wall of Blossoms, beside a 4/4 Baloth). An Aura that gives
   * its creature POWER and no toughness is for a creature that attacks: it is never put on one of ours that cannot
   * (a defender, a creature that cannot attack). With nothing else to put it on, it waits. Off: "attackaura". Exposed. */
  attackAuraOnNonAttackerGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("attackaura")) return false;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    if (!d || !(d.subtypes ?? []).includes("Aura")) return false;
    const pt = (d.abilities ?? []).flatMap((a) => (a.kind === "static" ? a.effects : [])).filter((e) => e.type === "modifyPT" && (e as { scope?: string }).scope === "attached") as { power?: unknown; toughness?: unknown }[];
    const adds = (x: unknown) => (typeof x === "number" ? x > 0 : x !== undefined && x !== 0); // a number above zero, or a count
    if (!pt.some((e) => adds(e.power)) || pt.some((e) => adds(e.toughness))) return false;
    const t = (action.targets ?? [])[0];
    const o = t?.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    return !!o && o.controller === view.you && (o.keywords.includes("defender") || !!o.cantAttack);
  }
  /** S50 (book 89): with no creature across the table the mandatory trigger turns on us — on our own creature, or on
   * the entering one (CR 603.3d: a target is chosen if one can be). The cast waits unless one of ours would survive
   * it. With creatures across the table it is cast whatever it can kill — the body is the point (the brief). Exposed. */
  entersHarmGated(view: GameView, action: Action): boolean {
    const h = this.entersHarm(view, action);
    if (!h || h.theirs > 0) return false;
    return (h.selfLegal || h.ours > 0) && !h.safeOurs;
  }
  /** S50 (book 89): the cast is worth more when its trigger kills — the predictor does not resolve an enters trigger,
   * so the best kill's value is credited here (half: the trigger can still be answered). Exposed. */
  entersKillBonus(view: GameView, action: Action): number {
    const h = this.entersHarm(view, action);
    return h && h.kills > 0 ? 0.5 * h.bestKill : 0;
  }

  /** S50 (book 90, Furnace Whelp): a repeatable SELF-PUMP (the shape: an activation paid in mana alone whose every
   * effect is +N/+0-or-more on its own source until end of turn) is not a mana sink — it scored +0.2 at any moment
   * and drained the lands in the first main phase (the Warhammer's churn, book 86, in another coat). It is a play
   * only in combat, after blocks: on an UNBLOCKED attacker (each activation is damage), or in a fight it then wins
   * and survives — the pump lifting its power to what kills the creature it fights, and that creature not killing
   * it. Never into a fight that kills it anyway (the brief). Exposed. */
  selfPumpGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const src = view.battlefield.find((b) => b.id === action.objectId);
    if (!src || src.controller !== view.you || src.power === null || src.toughness === null) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.mana || ab.cost.tap || ab.cost.sacrifice || ab.equip || ab.modes || (ab.zone && ab.zone !== "battlefield")) return false; // (a GRANTED pump is marked "battlefield": the red card of the basic-land cycle drained its lands in its own upkeep)
    const pump = ab.effects.length > 0 && ab.effects.every((e) => e.type === "modifyPT" && e.scope === "self" && e.duration === "UNTIL_END_OF_TURN" && typeof e.power === "number" && e.power > 0 && typeof e.toughness === "number" && e.toughness >= 0);
    if (!pump) return false;
    const toughUp = ab.effects.reduce((n, e) => n + (e.type === "modifyPT" && typeof e.toughness === "number" ? e.toughness : 0), 0);
    const afterBlocks = view.step === "DECLARE_BLOCKERS" || view.step === "FIRST_STRIKE_DAMAGE";
    if (!afterBlocks || view.stack.length > 0) return true;
    const combat = view.combat ?? { attackers: [], blocks: [] };
    const foes = combat.attackers.includes(src.id)
      ? combat.blocks.filter((b) => b.attacker === src.id).map((b) => b.blocker)
      : combat.blocks.filter((b) => b.blocker === src.id).map((b) => b.attacker);
    if (combat.attackers.includes(src.id) && foes.length === 0) return false; // unblocked: every activation is damage
    if (foes.length !== 1) return true; // not in combat, or a gang block: not priced
    const foe = view.battlefield.find((o) => o.id === foes[0]);
    if (!foe || foe.power === null || foe.toughness === null) return true;
    if (foe.power >= src.toughness - src.damage + toughUp) return true; // it dies anyway: never into that fight
    return src.power >= foe.toughness - foe.damage; // already enough to kill: no more
  }

  /** Book 210 (2026-12-26, the basic-land cycle's red card; Furnace Whelp's too): what a self-pump on an UNBLOCKED attacker
   * is worth. The predictor's flat 0.2 won over passing five times in six under the softmax, so a run of pumps stopped
   * early: 18 kills missed in 800 games with the mana open. Now: the damage through short of their life and the open mana
   * enough to make it up — the win; short of that, mana no castable card in hand wants is damage; mana one does want
   * keeps the old score. Off: "pumpface". Exposed. */
  selfPumpBonus(view: GameView, action: Action): number {
    if (action.type !== "activateAbility" || this.profile.off?.includes("pumpface") || view.activePlayer !== view.you || view.step !== "DECLARE_BLOCKERS") return 0;
    const src = view.battlefield.find((b) => b.id === action.objectId);
    const combat = view.combat ?? { attackers: [], blocks: [] };
    if (!src || src.controller !== view.you || !combat.attackers.includes(src.id) || combat.blocks.some((b) => b.attacker === src.id)) return 0;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.mana || ab.cost.tap || ab.cost.sacrifice || ab.equip || ab.modes || (ab.zone && ab.zone !== "battlefield")) return 0;
    if (ab.effects.length === 0 || !ab.effects.every((e) => e.type === "modifyPT" && e.scope === "self" && e.duration === "UNTIL_END_OF_TURN" && typeof e.power === "number" && e.power > 0)) return 0;
    const each = ab.effects.reduce((n, e) => n + (e.type === "modifyPT" && typeof e.power === "number" ? e.power : 0), 0);
    const cost = Math.max(1, manaValue(parseManaCost(ab.cost.mana))), open = this.manaSources(view).length + this.bonusUnits(view).length + Object.values(view.manaPool).reduce((n, x) => n + x, 0);
    const hits = (o: { keywords: string[] }) => (o.keywords.includes("double strike") ? 2 : 1);
    const through = view.battlefield.filter((o) => combat.attackers.includes(o.id) && !combat.blocks.some((b) => b.attacker === o.id)).reduce((n, o) => n + (o.power ?? 0) * hits(o), 0);
    const foe = view.life[1 - view.you]!;
    if (through >= foe) return 0; // already the win
    if (through + Math.floor(open / cost) * each * hits(src) >= foe) return 10;
    const wanted = Math.max(0, ...view.hand.map((c) => { const d = this.def(c.cardId); return !d || d.types.includes("Land") || this.mv(c.cardId) > open ? 0 : this.mv(c.cardId); }));
    return open - cost >= wanted ? 0.6 : 0;
  }

  /** S50 (book 91, Seasoned Pyromancer's second life — Mother Bear's word): a GRAVEYARD activation that only makes
   * tokens is taken with idle mana — in our second main phase with nothing castable left in hand, or at the
   * opponent's end step when its timing allows. Exposed. */
  graveyardTokensGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || ab.zone !== "graveyard" || ab.effects.length === 0 || !ab.effects.every((e) => e.type === "createToken")) return false;
    const me = view.you;
    if (view.activePlayer !== me) return view.step !== "END";
    if (view.step !== "MAIN2" || view.stack.length > 0) return true;
    const lands = view.battlefield.filter((o) => o.controller === me && !o.tapped && this.def(o.cardId)?.types.includes("Land")).length;
    return view.hand.some((c) => { const d = this.def(c.cardId); return !!d && !d.types.includes("Land") && !d.manaCost.includes("X") && this.mv(c.cardId) <= lands; });
  }

  /** Post-S52 (book 94; Chris: three Essence Scatters spent on one creature spell, the second creature then walking
   * in): a counter is aimed at a stack item that is still going to RESOLVE. An item is "answered" when a live counter
   * of the other side targets it; a counter is live unless it is itself answered — read down the stack from the top
   * (the last cast resolves first). So: our second counter at a spell our first already answers is refused; when the
   * opponent counters our counter, the spell is unanswered again and either their counter or the spell is a target.
   * Keyed on the shape (a stack item whose card has a `counter` effect and whose target is a stack item). Exposed. */
  stackLive(view: GameView): Map<string, boolean> {
    const counters = (cardId: string) => { const d = this.def(cardId); return !!d && ((d.spellEffect ?? []).some((e) => e.type === "counter") || (d.modes ?? []).some((m) => m.effects.some((e) => e.type === "counter")) || (d.abilities ?? []).some((a) => (a.kind === "triggered" || a.kind === "activated") && a.effects.some((e) => e.type === "counter"))); };
    const live = new Map<string, boolean>();
    for (const it of view.stack) live.set(it.id, true);
    // from the top of the stack down: a live counter makes its target not live
    for (let i = view.stack.length - 1; i >= 0; i--) {
      const it = view.stack[i]!;
      if (!live.get(it.id) || !counters(it.cardId)) continue;
      for (const t of it.targets ?? []) if (t.kind === "stackItem" && live.has(t.id)) live.set(t.id, false);
    }
    return live;
  }
  counterWarGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" && action.type !== "activateAbility") return false;
    const effects = this.actionEffects(view, action);
    if (!effects || !effects.some((e) => e.type === "counter")) return false;
    const targets = ((action as { targets?: ResolvedTarget[] }).targets ?? []).filter((t) => t.kind === "stackItem");
    if (!targets.length) return false;
    const live = this.stackLive(view);
    return targets.every((t) => t.kind === "stackItem" && live.get(t.id) === false); // every target is already answered
  }

  /** Post-S49 (book 88 — the Sealed probe: 69 of 195 Lightning Bolts went at the face of an opponent with an empty
   * board and thirteen or more life, on the first turns; the card's lift was −3.7 where Terror's was +1.7). A damage
   * spell that CAN hit a creature (the shape: numeric damage at an any-target slot) is removal first: aimed at the
   * opponent's face it waits, unless it is lethal, the opponent is within reach (eight life or less — the burn is
   * closing), or the deck's plan is the race (the aggro archetype: its burn is reach, as before). A creature target,
   * a planeswalker-less board and our own face are other gates' business. Exposed for the book. */
  faceBurnHoldGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    // S58 (book 112 — the play diff of Chris's Cinder: his burn went at the face with the opponent at a median of 6
    // life, the pilot's at 17; 62 holds in thirteen games): an AGGRO deck holds its face burn too — until the opponent
    // is at AGGRO_REACH or less — unless their list holds ten creatures or fewer (the burn then has no other use: held
    // against the Locks it cost the Tally twenty points). Measured: the Cinder +6.0 ± 1.9, the Tally +5.2 ± 1.9, the
    // Warband +3.6 ± 1.5, the Muster +3.2 ± 1.2 (eight and sixteen within a point of twelve).
    const aggro = this.profile.archetype === "aggro";
    if (aggro && (this.profile.off?.includes("faceburn") || this.profile.opponentDecklist.reduce((n, e) => n + (this.def(e.cardId)?.types.includes("Creature") ? e.count : 0), 0) <= 10)) return false;
    const reach = aggro ? AGGRO_REACH : 8;
    const me = view.you, opp = (1 - me) as 0 | 1;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !(d.types.includes("Instant") || d.types.includes("Sorcery"))) return false;
    const effects = d.modes && action.mode !== undefined ? (d.modes[action.mode]?.effects ?? []) : (d.spellEffect ?? []);
    // Book 172 (`scaledburn` — the RUW Spells sim: the pilot's Sacred Helix went at a healthy face for five with four or
    // five lands, where Chris's waited for a Highland Ritual and hit for eight to fifteen): a damage spell whose amount
    // the mana sets (X, or the mana spent) is burn like any other, read at the X it is cast for — held at a healthy face.
    // It also goes when it takes half their life or more (what a spell that grows is held FOR), and, if it heals us
    // as it hits, when our own life is within the same reach (the heal is then the point: Chris's Helix at 6 against 30).
    const scaled = !this.profile.off?.includes("scaledburn");
    const x = (action as { x?: number }).x ?? 0, mvD = manaValue(parseManaCost(d.manaCost));
    const amountOf = (a: unknown): number => typeof a === "number" ? a : !scaled ? 0 : a === "X" ? x : (a as { ref?: string } | undefined)?.ref === "manaSpent" ? x + mvD : 0;
    const dmg = effects.reduce((n, e) => n + (e.type === "damage" && e.target !== undefined ? amountOf((e as { amount?: unknown }).amount) : 0), 0);
    if (dmg <= 0 || !((d.targets ?? []) as { predicate?: string }[]).some((t) => t.predicate === "anyTarget")) return false;
    const targets = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    if (!targets.some((t) => t.kind === "player" && t.player === opp)) return false;
    if (scaled && effects.some((e) => e.type === "damage" && typeof (e as { amount?: unknown }).amount !== "number")) {
      if (dmg * 2 >= view.life[opp]) return false;
      if (effects.some((e) => e.type === "gainLife") && view.life[me] <= reach) return false;
    }
    return view.life[opp] > dmg && view.life[opp] > reach;
  }

  /** Post-S43 (Chris: the Pearl Cleric and Faerie Formation "exhaust mana as soon as it untaps", before the draw and
   * before the hand). A REPEATABLE value sink — a permanent's activation paid in mana (no tap, no sacrifice) whose
   * every effect is value for us (life, tokens, cards) — spends only mana that would otherwise idle: at the
   * opponent's end step, or in our own second main phase when nothing in hand is castable with what is untapped.
   * The end step is always open, so the sink is never locked out. Exposed for the book. */
  idleSinkGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const src = view.battlefield.find((b) => b.id === action.objectId);
    if (!src || src.controller !== view.you) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    // Book 201 (post-S77, Chris's Frontier Outpost — the pilot fired the enchanted Plains in its own upkeep, 1,008 times
    // in 120 games, two lands tapped before its main phase): a LAND's sink is the same sink. Its own tap is mana, not a
    // creature kept home, and its mode is read as chosen — a token, life, or a +1/+1 counter on a creature (which stays).
    const land = !!this.def(src.cardId)?.types.includes("Land") && !this.profile.off?.includes("landsink");
    if (!ab || ab.kind !== "activated" || !ab.cost.mana || (ab.cost.tap && !land) || ab.cost.sacrifice || ab.equip || (ab.modes && !land) || ab.zone === "hand") return false;
    const VALUE = new Set(["gainLife", "createToken", "draw"]); // team counters stay with the S40 sink gate (books 58–63)
    const effects = ab.modes ? (action.mode !== undefined ? (ab.modes[action.mode]?.effects ?? []) : []) : ab.effects;
    const counter = (e: Effect) => land && e.type === "addCounters" && e.kind === "+1/+1";
    if (effects.length === 0 || !effects.every((e) => counter(e) || (VALUE.has(e.type) && (!("who" in e) || e.who === "you" || e.who === undefined) && !("target" in e && e.target !== undefined)))) return false;
    const me = view.you;
    if (view.activePlayer !== me) return view.step !== "END";
    if (view.step !== "MAIN2" || view.stack.length > 0) return true;
    const sources = view.battlefield.filter((o) => o.controller === me && this.canActNow(o) && (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "activated" && a.cost.tap && a.effects.length > 0 && a.effects.every((e) => e.type === "addMana"))).length
      + Object.values(view.manaPool).reduce((a, b) => a + b, 0);
    return view.hand.some((c) => { const d = this.def(c.cardId); return !!d && !d.types.includes("Land") && !d.manaCost.includes("X") && this.mv(c.cardId) <= sources; });
  }

  /** Book 207 (`liferecur` — post-S77, Phyrexian Reclamation in Peasant's mono-black for its Gravediggers: 340
   * activations in 79 games, 131 in its own upkeep and 82 at six life or less — 36 wins of 120 to the Gravedigger's 60).
   * A permanent's repeatable ability that pays LIFE to return a card from our graveyard to our hand is used when the
   * card is wanted and the life is there: paying leaves us at eight or more; the hand holds four cards or fewer; and
   * the moment is the opponent's end step, or our own main phase on an empty stack with the mana left to cast what
   * comes back this turn. Off: "liferecur". Exposed for the book. */
  lifeRecursionGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("liferecur")) return false;
    const src = view.battlefield.find((b) => b.id === action.objectId);
    if (!src || src.controller !== view.you) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.life || ab.cost.tap || ab.cost.sacrifice || ab.modes) return false;
    if (ab.effects.length === 0 || !ab.effects.every((e) => e.type === "returnFromGraveyard" && e.to === "hand")) return false;
    const me = view.you;
    if (view.life[me] - ab.cost.life < 8 || view.hand.length > 4) return true;
    if (view.activePlayer !== me) return view.step !== "END";
    if ((view.step !== "MAIN1" && view.step !== "MAIN2") || view.stack.length > 0) return true;
    const t = action.targets[0];
    const back = t?.kind === "object" ? view.graveyardObjects[me].find((g) => g.objectId === t.id) : undefined;
    const sources = view.battlefield.filter((o) => o.controller === me && this.canActNow(o) && (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "activated" && a.cost.tap && a.effects.length > 0 && a.effects.every((e) => e.type === "addMana"))).length
      + Object.values(view.manaPool).reduce((a, b) => a + b, 0);
    const price = ab.cost.mana ? manaValue(parseManaCost(ab.cost.mana)) : 0;
    return !back || this.mv(back.cardId) > sources - price;
  }

  /** S32 (ADR-109, Diabolic Edict — book 50): an edict is worth the LEAST creature its target would
   * give up (the predictor already prices it so); it is never cast at a player with no creatures, at
   * a board whose cheapest creature is a token shielding a real one, or at our own face. Exposed. */
  edictWasteGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const effects = this.actionEffects(view, action);
    if (!effects || effects.length === 0 || !effects.every((e) => e.type === "sacrifice" && "who" in e && e.who === "target")) return false;
    const targets = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    for (const t of targets) {
      if (t.kind !== "player") continue;
      if (t.player === view.you) return true;
      const theirs = view.battlefield.filter((o) => o.controller === t.player && o.power !== null);
      if (theirs.length === 0) return true;
      const cheapest = [...theirs].sort((a, b) => objectValue(this.defs, a, this.C) - objectValue(this.defs, b, this.C))[0]!;
      if (this.def(cheapest.cardId)?.isTokenDef && theirs.some((o) => !this.def(o.cardId)?.isTokenDef)) return true;
    }
    return false;
  }

  /** S27 r2 (Chris: the AI threw away drawn Manafleurs to the legend rule): a legendary permanent
   * we already control is never cast again — the copy is worth more in hand as insurance against
   * removal. Exposed for the book. */
  legendDuplicateGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !(d.supertypes ?? []).includes("Legendary")) return false;
    // S55 (book 100, book 99's other door): a legend that LOOPS with its own copy is the exception — the second
    // Usher cast beside the first is the loop itself (the legend rule supplies the death; the newcomer returns it)
    const loop = this.loopWorth(view, d);
    if (loop > 0) return false;
    // S61 (book 124, the Hearth game): a cast whose enter trigger would have NOTHING to return but its own copy starts a
    // loop nobody can stop — when that loop is a bad one, the card stays in hand
    if (loop < 0 && !this.profile.off?.includes("loopnet") && this.loopForced(view, d)) return true;
    // Book 183: the second copy of a legend whose entering untaps each creature we control is that untap, once two or
    // more of our creatures have used a tap ability worth using again
    if (this.untapSpellInHand(view) === action.objectId && this.tapRebuys(view, undefined, true) >= 2) return false;
    return view.battlefield.some((o) => o.controller === view.you && o.cardId === d.id);
  }
  /** Would `d`'s enter trigger have only copies of `d` to return? (The yards its trigger reaches hold no other creature card.) */
  private loopForced(view: GameView, d: CardDef): boolean {
    const etb = (d.abilities ?? []).find((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && a.effects.some((e) => e.type === "returnFromGraveyard"));
    const yards = etb?.kind === "triggered" && etb.targets?.[0]?.who === "any" ? [0, 1] : [view.you];
    return !yards.some((p) => view.graveyardObjects[p as 0 | 1].some((g) => g.cardId !== d.id && !!this.def(g.cardId)?.types.includes("Creature")));
  }
  /** S55 (book 100): casting a legend whose entering starts its loop — a second copy stands on our battlefield or
   * lies in a graveyard its trigger reaches — is worth the game, plan or no plan (book 99 priced the return; this is
   * the cast). Exposed for the book. */
  loopCastBonus(view: GameView, action: Action): number {
    if (action.type !== "castSpell") return 0;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    const w = d && d.types.includes("Creature") ? this.loopWorth(view, d) : 0;
    return w > 0 ? w : 0; // (book 124: a loop that only gains is worth its passes, not the game)
  }

  /** The opponent's list's burn: copies of instants and sorceries that deal a number of damage to any target; and
   * (book 171, `landburn` — Chris's Grand Prix semifinal: the Witch paid 16 → 8 on its turn three against RUW Spells,
   * whose sideboarded list read as 6.3 burn while four Valakuts and a Hearthspire did most of its damage) each copy of
   * a land with an ability that deals a number of damage to any target, counted as one burn spell. */
  private burnAcrossMemo: number | null = null;
  burnAcross(): number {
    if (this.burnAcrossMemo === null) this.burnAcrossMemo = this.profile.opponentDecklist.reduce((n, e) => { const d = this.def(e.cardId); return n + (d && (d.types.includes("Instant") || d.types.includes("Sorcery")) && ((d.targets ?? []) as { predicate?: string }[]).some((t) => t.predicate === "anyTarget") ? e.count * this.burnWeight(d) : d && this.landBurns(d) ? e.count : 0); }, 0);
    return this.burnAcrossMemo;
  }
  /** Book 171: a land whose triggered or activated ability deals a fixed amount of damage to any target (Valakut,
   * Hearthspire). Off: "landburn". Exposed for the book. */
  landBurns(d: CardDef): boolean {
    if (this.profile.off?.includes("landburn") || !d.types.includes("Land")) return false;
    return (d.abilities ?? []).some((a) => (a.kind === "triggered" || a.kind === "activated") && ((a.targets ?? []) as { predicate?: string }[]).some((t) => t.predicate === "anyTarget") && a.effects.some((x) => x.type === "damage" && typeof (x as { amount?: unknown }).amount === "number"));
  }
  /** Book 164 (S71a, `digburn` — Chris's Earthrise final: the Pall paid 14 life into four Sacred Helixes, which read as
   * no burn): a burn spell's weight in book 113's count. A fixed amount counts one, as before. An X amount counts its
   * typical damage in Bolts (3): X at four — the probe: the Helix lists cast a mean X of 4.0 and 4.5, Blaze 3.5; the
   * mana in play overstates it by about one — and `manaSpent` (Sacred Helix) is that X plus the rest of its cost. So
   * Blaze 4/3, the Helix 8/3: four Helixes clear the threshold of eight. Off, an X spell counts nothing (the old read). */
  private burnWeight(d: CardDef): number {
    const dmg = (d.spellEffect ?? []).find((x) => x.type === "damage") as { amount?: unknown } | undefined;
    if (!dmg) return 0;
    if (typeof dmg.amount === "number") return 1;
    if (this.profile.off?.includes("digburn")) return 0;
    const X_TYPICAL = 4;
    if (dmg.amount === "X") return X_TYPICAL / 3;
    if ((dmg.amount as { ref?: string } | undefined)?.ref === "manaSpent") return (X_TYPICAL + manaValue(parseManaCost(d.manaCost))) / 3;
    return 0;
  }
  /** S27 r2 (Chris: the Jet Witch dumped as much life as it could into cards): life-for-cards is a
   * budgeted purchase, not a faucet. Pay only while the hand is thin (≤ 2 cards), only while the
   * life AFTER paying clears the opponent's untapped power on the board by a margin (3), and at most
   * twice per turn (per-instance memory keyed by turn, the S7 pattern). The pin-17 floor still holds
   * underneath. Exposed for the book. */
  private lifeDrawsThisTurn: { turn: number; n: number } = { turn: -1, n: 0 };
  lifeForCardsGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.life) return false;
    if (!ab.effects.some((e) => e.type === "draw")) return false;
    const me = view.you;
    // S58 (book 113 — Chris, after the Cinder's Open: "the Pall had a tendency to put itself in burn distance via the
    // Jet Witch"): against a list with eight or more burn spells, life is not paid for cards below BURN_FLOOR. Measured
    // for the Pall against the five lists with burn (2,000 games, paired): 62.3% → 65.0% (+2.7 ± 1.1; a floor of
    // fourteen +1.2); the Writ and the Hearth, which draw less this way, unmoved.
    if (!this.profile.off?.includes("burnfloor") && this.burnAcross() >= 8 && view.life[me] - ab.cost.life < BURN_FLOOR) return true;
    // S55 (book 102): a combo deck's dig answers to its plan (plan-play.ts)
    const dig = this.plans.digGated(view, action, ab.cost.life, this.lifeDrawsThisTurn.turn === view.turn ? this.lifeDrawsThisTurn.n : 0);
    // Book 164 (`digburn`): a plan's dig stops at a full hand too — book 159's count, the draws on the stack included
    // (the Pall drew six into a hand of four and threw three away at cleanup).
    if (dig !== null) return (!this.profile.off?.includes("digburn") && view.hand.length + this.pendingLifeDraws(view) >= 7) || dig;
    // S68 (Part 3, `off: ["witchearly"]` — the probe: the pilot's first Witch draw on turn 10.2 against Chris's 6.6, 4.8 a
    // game against 7.0; the rule below held every draw for a hand of two): life is paid for cards from the turn it is
    // SAFE — the life left above the opponent's board reach plus three a burn spell seen, and no untapped racer we
    // cannot block — not when the hand runs out. Book 113's floor (above) stays the stop; a full hand does not draw.
    if (!this.profile.off?.includes("witchearly")) {
      if (view.hand.length + this.pendingLifeDraws(view) >= 7) return true;
      if (this.lifePaySafe(view, ab.cost.life)) return false;
    }
    if (view.hand.length > 2) return true;
    const oppPower = view.battlefield.filter((o) => o.controller !== me && !o.tapped && o.power !== null && !o.keywords.includes("defender")).reduce((n, o) => n + (o.power ?? 0), 0);
    if (view.life[me] - ab.cost.life < oppPower + 3) return true;
    if (this.lifeDrawsThisTurn.turn === view.turn && this.lifeDrawsThisTurn.n >= 2) return true;
    return false;
  }

  /** Book 159 (post-S70, Chris's Valakut run: a Witch at six cards paid eight life for four draws held on the stack, in
   * answer to his Char, and threw two away at cleanup): the cards our life-for-cards activations on the stack will draw
   * count toward a full hand. Off: "pendingdraw". Exposed. */
  pendingLifeDraws(view: GameView): number {
    if (this.profile.off?.includes("pendingdraw")) return 0;
    return view.stack.filter((i) => i.controller === view.you && i.kind !== "spell" && (this.def(i.cardId)?.abilities ?? []).some((a) => a.kind === "activated" && !!a.cost.life && a.effects.some((e) => e.type === "draw"))).length;
  }

  /** Post-S70 book 162 (`landhit` — the land destruction study, Chris: counterplay to Valakut and the High Grounds): the
   * evaluator prices every land at 0.5, so a land destroyed was a land destroyed, and Implode at a basic scored as Implode
   * at Valakut. An opposing land that does more than make mana — a trigger, or an activated ability that is not a mana
   * ability — is worth what it does; any land while the opponent holds three or fewer is tempo. Exposed for the book. */
  landHitBonus(view: GameView, action: Action): number {
    if (this.profile.off?.includes("landhit")) return 0;
    let effects: readonly { type: string; target?: number }[] = [];
    if (action.type === "castSpell") effects = (this.def(view.hand.find((h) => h.objectId === action.objectId)?.cardId ?? "")?.spellEffect ?? []) as { type: string; target?: number }[];
    else if (action.type === "activateAbility") { const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex); effects = ab?.kind === "activated" ? ab.effects : []; }
    else return 0;
    let bonus = 0;
    for (const e of effects) {
      if (e.type !== "destroy" || e.target === undefined) continue;
      const t = action.targets[e.target];
      const o = t?.kind === "object" ? view.battlefield.find((x) => x.id === t.id) : undefined;
      const d = o ? this.def(o.cardId) : undefined;
      if (!o || !d || o.controller === view.you || !d.types.includes("Land")) continue;
      const utility = (d.abilities ?? []).some((a) => a.kind === "triggered" || (a.kind === "activated" && !a.effects.every((x) => x.type === "addMana")));
      const theirLands = view.battlefield.filter((x) => x.controller === o.controller && this.def(x.cardId)?.types.includes("Land")).length;
      bonus += (utility ? 1.5 : 0) + (theirLands <= 3 ? 0.4 : 0);
    }
    return bonus;
  }

  /** S26 (Lumen, the Hearth Fire — the sequencing pin, the Thundersnake's gate family): a resolved
   * gainControl (the threaten class) is worth its swing and nothing else — activate only on our
   * own MAIN1 (the attack search cashes the hasted steal; MAIN2 hands the creature back untouched),
   * and only at an OPPONENT's creature (the misaim cliff already forbids our own). Exposed for the
   * book of shame. */
  threatenGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated") return false;
    if (!ab.effects.some((e) => e.type === "gainControl" && e.target !== undefined)) return false;
    if (!(view.activePlayer === view.you && view.step === "MAIN1")) return true;
    // Post-S70 book 161 (Chris's Naya Valakut run: Lumen took a Wall of Blossoms fifteen times and attacked with none):
    // the swing is the stolen body's attack, and the steal taps the source. No swing (a defender, no power) is no steal,
    // and a ready source that hits harder itself attacks instead — unless the creature is the blocker between our
    // other ready attackers and lethal.
    if (this.profile.off?.includes("threatswing")) return false;
    const t = action.targets[0];
    const o = t?.kind === "object" ? view.battlefield.find((x) => x.id === t.id) : undefined;
    if (!o || o.controller === view.you) return false;
    const others = view.battlefield.filter((x) => x.controller === view.you && x.id !== action.objectId && x.power !== null && !x.keywords.includes("defender") && this.canActNow(x));
    if (others.reduce((n, x) => n + Math.max(0, x.power ?? 0), 0) >= view.life[1 - view.you]!) return false;
    const swing = o.power ?? 0;
    if (swing <= 0 || o.keywords.includes("defender")) return true;
    const src = view.battlefield.find((x) => x.id === action.objectId);
    return !!src && src.power !== null && !src.keywords.includes("defender") && this.canActNow(src) && (src.power ?? 0) > swing;
  }

  /** S26 (Clio, Lady of the Depths — the hold-vs-spend pin, the boss doc's sketch): the burst
   * (a remove-counters cost) spends the tax the static levies. Spend when the hand runs low
   * (≤ 2 cards) or the opponent's board is thin (≤ 1 creature); HOLD when the hand is stocked AND
   * the board threatens (≥ 2 opposing creatures — every depth counter is −1 power on each). The
   * enumerator already withholds the action under three counters. Exposed for the book of shame. */
  accumulatorSpendGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.removeCounters) return false;
    const me = view.you;
    if (!this.profile.off?.includes("cliohold")) {
      // Book 116 (`off: ["cliohold"]` is the S26 rule below) — Chris kept the counters on 17 of 33 turns the pilot would have spent them, and drew at
      // the opponent's end step): the spend is read against the board it would leave. `restored` is the power the
      // opposing creatures get back when the counters go (a creature held at −2 gets one back from three counters).
      // Spent only at the opponent's end step — the counter comes back at ours before they attack — or with the
      // source about to die to something on the stack; and only when the board it leaves is one we can face:
      // nothing restored to speak of, or a thin hand and little power across.
      const doomed = view.stack.some((it) => it.controller !== me && (it.targets ?? []).some((t) => t.kind === "object" && t.id === action.objectId));
      if (doomed) return false;
      if (!(view.activePlayer !== me && view.step === "END" && view.stack.length === 0)) return true;
      const n = ab.cost.removeCounters.count, theirs = view.battlefield.filter((o) => o.controller !== me && o.power !== null && !o.keywords.includes("defender"));
      const restored = theirs.reduce((k, o) => k + Math.max(0, (o.power ?? 0) + n) - Math.max(0, o.power ?? 0), 0);
      const after = theirs.reduce((k, o) => k + Math.max(0, (o.power ?? 0) + n), 0);
      if (restored <= CLIO_SLACK) return false;
      return !(view.hand.length <= 1 && after * 4 <= view.life[me]);
    }
    const oppCreatures = view.battlefield.filter((o) => o.controller !== me && o.power !== null).length;
    return view.hand.length >= 3 && oppCreatures >= 2;
  }

  /** Book 117 (Chris's Countersnake games: 51 turns he held a Swords the pilot would have cast, at Faerie tokens, a
   * Gladehart, a Valkyrie; `off: ["removalhold"]`): one-for-one creature removal (an instant or sorcery
   * whose effect destroys or exiles its one target) is held for a creature worth REMOVAL_FLOOR or more. Not held when
   * the opponent's list has nothing better to wait for, when we are under the gun (their power on the board is half
   * our life or more, or the target attacks us at eight life or less), or when the hand is full. Exposed. */
  /**
   * Book 195 (`off: ["heldanswer"]` — concern 123; the S76 probe: 169 of 599 Order Druids that lived to their
   * controller's next turn had an instant-speed answer castable at them in between, and the holder passed 638 times —
   * book 117's hold gated Doom Blade and Putrefy at a 2/2, book 114's floor kept the Forerunner's fight for a creature
   * worth more). A creature whose answer has a WINDOW: it leaves by its own tap ability (a tap-and-sacrifice search — once
   * it untaps the ability is used, in response if need be, and there is nothing left to answer), or the opponent's plan
   * names it and it holds a tap ability. The window is open while it cannot yet tap — summoning-sick, or tapped. Such a
   * creature is worth the removal now: the hold does not apply, a flash fighter is not kept for the end step, and the
   * fight's floor does not apply. Keyed on the ability's shape and the plan's words, never the card. Exposed.
   */
  windowClosing(view: GameView, o: GameView["battlefield"][number] | undefined): boolean {
    if (!o || o.controller === view.you || o.power === null || this.profile.off?.includes("heldanswer")) return false;
    if (!o.summoningSick && !o.tapped) return false; // it has had its untap: a removal is answered by the ability
    const d = this.def(o.cardId);
    const taps = (d?.abilities ?? []).filter((a) => a.kind === "activated" && !!a.cost.tap && !a.effects.every((e) => e.type === "addMana"));
    if (taps.some((a) => a.kind === "activated" && a.cost.sacrifice?.predicate === "self")) return true;
    const op = this.profile.opponentPlan;
    return taps.length > 0 && !!op && (op.setup.some((x) => x.card === o.cardId) || op.start.some((x) => x.card === o.cardId));
  }

  removalHoldGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("removalhold")) return false;
    const me = view.you, matchup = !this.profile.off?.includes("removalmatchup");
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    if (!d || !(matchup ? this.oneForOne(d) : this.killSpell(d))) return false;
    const t = ((action as { targets?: ResolvedTarget[] }).targets ?? [])[0];
    const o = t && t.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    if (!o || o.controller === me || o.power === null) return false;
    if (this.windowClosing(view, o)) return false; // book 195: its window closes at its controller's untap
    if (objectValue(this.defs, o, this.C) >= (matchup ? this.matchupFloor() : this.profile.trial?.includes("removalfloor3") ? 3 : REMOVAL_FLOOR)) return false; // S59 (Part 0): a floor of three on trial; book 129: the opponent's list sets it
    if (view.hand.length >= 7) return false;
    const theirPower = view.battlefield.filter((b) => b.controller !== me && b.power !== null).reduce((n, b) => n + Math.max(0, b.power ?? 0), 0);
    if (theirPower * 2 >= view.life[me]) return false;
    if (view.life[me] <= 8 && (view.combat?.attackers ?? []).includes(o.id)) return false;
    if (view.battlefield.some((b) => b.attachedTo === o.id && b.controller !== me)) return false; // it carries an Aura or Equipment: the pair is the threat
    return matchup ? this.listBest() > objectValue(this.defs, o, this.C) : this.worthWaitingFor() > 0; // book 129: nothing better in their list — no wait
  }
  /** Book 137 (post-S65, the Foxglove Dose study: 112 of 414 casts pumped a creature of theirs that lived — a Forerunner
   * 1/1 made a 3/1, in an upkeep). An instant or sorcery whose every effect is aimed at its one target, a creature the
   * opponent controls — a pump, and harm only under a condition — is REFUSED when the predictor says that creature is still there afterwards with neither its power
   * nor its toughness lowered: the kill's condition failed and only the pump landed. The score already sat under
   * passing, but a held instant meets many windows and the softmax takes a point-under move one window in several (book
   * 93's lesson). On OUR creature the same shape is the trick: refused outside combat (the pump evaporates) and where
   * the predictor says ours dies (the line crossed). Exposed for the book. Off: "misfire". */
  misfireGated(view: GameView, action: Action, after: GameView): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("misfire")) return false;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    if (!d || !(d.types.includes("Instant") || d.types.includes("Sorcery")) || action.targets.length !== 1 || d.modes) return false;
    const fx = d.spellEffect ?? [];
    // the shape: a pump on the target and harm only under a condition (R-112's `if`) — a tap, a steal or a Shock that
    // does not kill changes things the P/T does not show, and is not read here
    if (fx.length === 0 || !fx.every((e) => "target" in e && e.target === 0 && (e.type === "modifyPT" || e.if !== undefined)) || !fx.some((e) => e.if !== undefined)) return false;
    const t = action.targets[0]!;
    const before = t.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    if (!before || before.power === null || before.toughness === null) return false;
    const now = after.battlefield.find((b) => b.id === before.id);
    // on OUR creature it is the trick: in combat, and only where it lives (an idle pump evaporates; past the line it kills ours)
    if (before.controller === view.you) return !now || !(view.combat.attackers.includes(before.id) || view.combat.blocks.some((b) => b.blocker === before.id));
    return !!now && now.power !== null && now.toughness !== null && now.power >= before.power && now.toughness >= before.toughness;
  }
  /** Book 138 (post-S65, Tidal Shackle — Chris's card: "Sacrifice: tap target creature and put a stun counter on it").
   * A free activation meets every priority window, so the shape (a sacrifice-self ability whose effects tap a target and
   * put a stun counter on it, R-113) is REFUSED except where it is worth two turns of a creature:
   *  · THEIR turn, before attackers are declared (upkeep to the beginning of combat): at a creature of theirs, untapped,
   *    that could attack — it misses this attack and, the counter eating its next untap, the next;
   *  · OUR turn, before attackers (the first main phase, the beginning of combat): at an untapped creature of theirs
   *    that could block, while we have a creature ready to attack;
   *  · in answer: an item of theirs on the stack targets the Shackle itself (it is spent rather than lost).
   * A tapped attacker stays attacking (CR 506.4), so a stun after attacks only buys a block; it is refused with the rest.
   * Exposed for the book. Off: "stuntiming". */
  stunTimingGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("stuntiming")) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || ab.cost.sacrifice?.predicate !== "self") return false;
    if (!ab.effects.some((e) => e.type === "addCounters" && e.kind === "stun") || !ab.effects.some((e) => e.type === "tapTarget")) return false;
    const me = view.you;
    if (view.stack.some((s) => s.controller !== me && ((s as { targets?: ResolvedTarget[] }).targets ?? []).some((t) => t.kind === "object" && t.id === action.objectId))) return false; // in answer
    const t = action.targets?.[0];
    const o = t?.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    if (!o || o.controller === me || o.tapped || o.power === null) return true;
    const early = ["UPKEEP", "DRAW", "MAIN1", "COMBAT_BEGIN"].includes(view.step);
    if (!early) return true;
    // Amended (the UW Skies probe: Shackles spent on Goblin tokens and Soul Wardens beside bigger creatures, and on
    // ground blockers in front of an attack that was all fliers): the target is the BEST of the creatures that fill
    // the role — highest power, two or more — and on our turn it must be able to block one of ours.
    const kw = (b: { keywords?: string[] }) => b.keywords ?? [];
    const theirs = view.battlefield.filter((b) => b.controller !== me && !b.tapped && b.power !== null);
    let role: typeof theirs;
    if (view.activePlayer !== me) role = theirs.filter((b) => !b.cantAttack && (b.power ?? 0) > 0 && !kw(b).includes("defender"));
    else {
      const ours = view.battlefield.filter((b) => b.controller === me && this.canActNow(b) && b.power !== null && b.power > 0 && !b.cantAttack);
      if (ours.length === 0) return true;
      const canBlockOne = (b: (typeof theirs)[number]) => !b.cantBlock && ours.some((x) => !kw(x).includes("flying") || kw(b).includes("flying") || kw(b).includes("reach"));
      role = theirs.filter(canBlockOne);
    }
    if (!role.some((b) => b.id === o.id) || (o.power ?? 0) < 2) return true;
    return role.some((b) => (b.power ?? 0) > (o.power ?? 0));
  }
  /** Book 140 (S66, R-115 — Hallowed Rites and the Sexton, Chris's white answer to the Usher's loop): an action that puts
   * a graveyard card on the bottom of its owner's library is held for the moment it answers, book 105's discipline:
   *  · an opposing spell, ability or trigger on the stack aimed at a card in a graveyard — the Usher's return, a
   *    Zombify: then it is used only on THAT card (the return fizzles);
   *  · otherwise a REPEATABLE one (a tap ability, no sacrifice) is spent at the opponent's end step on their best
   *    creature card (it untaps for the next), and nothing else;
   *  · otherwise a one-shot (a spell, or a sacrifice ability) is kept against a list that returns cards from a
   *    graveyard to the battlefield; against one that does not, a SPELL is cast at their end step for what else it
   *    does (the Spirit), a sacrifice never.
   * Exposed for the book. Off: "hallow". */
  hallowGated(view: GameView, action: Action): boolean {
    if ((action.type !== "castSpell" && action.type !== "activateAbility") || this.profile.off?.includes("hallow")) return false;
    const me = view.you, opp = (1 - me) as 0 | 1;
    let effects: Effect[] = [], repeatable = false, spell = false;
    if (action.type === "castSpell") { const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? ""); effects = d?.spellEffect ?? []; spell = true; }
    else { const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex); if (!ab || ab.kind !== "activated") return false; effects = ab.effects; repeatable = !!ab.cost.tap && !ab.cost.sacrifice; }
    if (!effects.some((e) => e.type === "putOnBottom")) return false;
    // (a RIDER — the bottoming beside damage, as Pyre Rites': the gate stands aside; the damage decides the cast and the
    // rider's target is scored as ever, with book 140's answer bonus when it is aimed)
    if (effects.some((e) => e.type === "damage")) return false;
    const yard = (id: string) => [...view.graveyardObjects[0], ...view.graveyardObjects[1]].find((g) => g.objectId === id);
    const t = (action as { targets?: ResolvedTarget[] }).targets?.[0];
    const aimed = view.stack.filter((s) => s.controller !== me).flatMap((s) => (s.targets ?? []).filter((x) => x.kind === "object" && !!yard(x.id)).map((x) => (x as { id: string }).id));
    if (aimed.length) return !(t?.kind === "object" && aimed.includes(t.id));
    const theirEnd = view.activePlayer !== me && view.step === "END" && view.stack.length === 0;
    const best = [...view.graveyardObjects[opp]].filter((g) => this.def(g.cardId)?.types.includes("Creature")).sort((a, b) => reanimationWorth(this.def(b.cardId)) - reanimationWorth(this.def(a.cardId)))[0];
    if (repeatable) return !(theirEnd && !!best && t?.kind === "object" && t.id === best.objectId);
    const theyReturn = this.profile.opponentDecklist.some((e) => { const d = this.def(e.cardId); return !!d && [...(d.spellEffect ?? []), ...(d.abilities ?? []).flatMap((a) => ("effects" in a ? (a.effects as Effect[]) : []))].some((x) => x.type === "returnFromGraveyard" && x.to === "battlefield"); });
    // Amended (the grid: the Rites held all game against every Mardu list, 0.28 cast a game): against a list that
    // reanimates, a one-shot may also be spent at their end step on a card of theirs worth denying — a loop piece (a
    // legend whose return brings its own copy: the Usher) or a body worth four or more — book 105's pre-emptive Crypt.
    const g = t?.kind === "object" ? view.graveyardObjects[opp].find((x) => x.objectId === t.id) : undefined;
    const deny = !!g && (legendLoopWorth(view, this.defs, this.def(g.cardId)) > 0 || reanimationWorth(this.def(g.cardId)) >= 4);
    if (theyReturn) return !(theirEnd && deny);
    if (!spell) return true;
    return !(theirEnd && t?.kind === "object");
  }
  /** Book 140: a hallowing that passes its gate in ANSWER (aimed at the card an opposing return targets) is worth what
   * it stops — the card's reanimation worth, and the loop's when the card is one (the Usher returning the Usher); the
   * predictor cannot see the return fizzle. Exposed. */
  hallowAnswerBonus(view: GameView, action: Action): number {
    if ((action.type !== "castSpell" && action.type !== "activateAbility") || this.profile.off?.includes("hallow")) return 0;
    const t = (action as { targets?: ResolvedTarget[] }).targets?.[0];
    if (t?.kind !== "object") return 0;
    const effects = action.type === "castSpell" ? (this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "")?.spellEffect ?? []) : ((viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex) as { effects?: Effect[] } | undefined)?.effects ?? []);
    if (!effects.some((e) => e.type === "putOnBottom")) return 0;
    const aimedBy = view.stack.find((s) => s.controller !== view.you && (s.targets ?? []).some((x) => x.kind === "object" && x.id === t.id));
    const g = [...view.graveyardObjects[0], ...view.graveyardObjects[1]].find((x) => x.objectId === t.id);
    const d = g ? this.def(g.cardId) : undefined;
    // Amended: outside an answer (a use the gate let through — the tap Sexton at their end step, the pre-emptive
    // denial) the card denied is worth a share of its return, and the life its mana value gives (the predictor reads a
    // ref'd gain as nothing): the activation sat 0.05 under passing, and was taken 0.01 times a game.
    const lifeGain = effects.some((e) => e.type === "gainLife" && typeof e.amount === "object" && (e.amount as { ref?: string }).ref === "targetManaValue") && d ? manaValue(parseManaCost(d.manaCost ?? "")) * 0.15 : 0;
    if (!aimedBy) return g && view.graveyardObjects[(1 - view.you) as 0 | 1].some((x) => x.objectId === t.id) ? 0.3 * reanimationWorth(d) + lifeGain + 0.2 : lifeGain;
    return reanimationWorth(d) + (g && aimedBy.cardId === g.cardId ? LOOP_WORTH : 0) + lifeGain;
  }
  /** Book 117's shape: an instant or sorcery that destroys or exiles its one target. */
  private killSpell(d: CardDef): boolean {
    return (d.types.includes("Instant") || d.types.includes("Sorcery")) && (d.targets ?? []).length === 1 && (d.spellEffect ?? []).some((e) => (e.type === "destroy" || e.type === "exile") && "target" in e && e.target === 0);
  }
  /** Book 129: a one-for-one answer to a creature — book 117's kill spell, or an Aura that stops its creature attacking
   * and blocking (Pacifism). */
  oneForOne(d: CardDef): boolean {
    if (this.killSpell(d)) return true;
    return (d.subtypes ?? []).includes("Aura") && (d.targets ?? []).some((t) => t.predicate === "creature") && (d.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "restrict" && e.scope === "attached"));
  }
  /**
   * Book 129 (S64 Part 1, from Chris's White Skies and UW Skies runs — he held Swords against Auras' Coursers and
   * spent them on a Goblin token while racing the Rabble): removal is MATCHUP-RELATIVE. A one-for-one answer waits for
   * a creature worth three quarters of the opponent's LIST'S Nth-best creature we could answer (hexproof and shroud
   * left out), N being our own one-for-one answers (four when our list is unknown) — never below book 117's floor.
   * Against Dungrove Auras that is 3.3 (the Wurms earn a Swords; a Courser does not); against the Rabble 3.0 (a
   * Chieftain does, a Raging Goblin does not). Book 117's escapes (under the gun, a full hand, a carried Aura) stand.
   * Off: "removalmatchup" (book 117 as it was). Exposed.
   */
  private matchupFloorMemo: number | null = null;
  matchupFloor(): number {
    if (this.matchupFloorMemo !== null) return this.matchupFloorMemo;
    const ours = (this.profile.decklist ?? []).reduce((n, e) => { const c = this.def(e.cardId); return n + (c && this.oneForOne(c) ? e.count : 0); }, 0) || 4;
    const vals: number[] = [];
    for (const e of this.profile.opponentDecklist) {
      const c = this.def(e.cardId);
      if (!c || !c.types.includes("Creature") || (c.keywords ?? []).some((k) => k === "hexproof" || k === "shroud")) continue;
      const v = objectValue(this.defs, { id: "list", cardId: c.id, controller: 1, tapped: false, damage: 0, attachedTo: null, power: c.power ?? 0, toughness: c.toughness ?? 0, keywords: [...(c.keywords ?? [])] } as never, this.C);
      for (let i = 0; i < e.count; i++) vals.push(v);
    }
    vals.sort((a, b) => b - a);
    this.listBestMemo = vals[0] ?? 0;
    const nth = vals[Math.min(ours, vals.length) - 1] ?? 0;
    return (this.matchupFloorMemo = Math.max(REMOVAL_FLOOR, 0.75 * nth));
  }
  /** Book 129: the best answerable creature the opponent's list holds (by its printed body). */
  private listBestMemo: number | null = null;
  private listBest(): number { if (this.listBestMemo === null) this.matchupFloor(); return this.listBestMemo!; }
  /** The opponent's list's creatures worth a removal spell: copies with a printed body or cost that says so (mana
   * value four or more, or power three or more). */
  private worthWaitingMemo: number | null = null;
  private worthWaitingFor(): number {
    if (this.worthWaitingMemo === null) this.worthWaitingMemo = this.profile.opponentDecklist.reduce((n, e) => { const c = this.def(e.cardId); return n + (c && c.types.includes("Creature") && (manaValue(parseManaCost(c.manaCost)) >= 4 || (c.power ?? 0) >= 3) ? e.count : 0); }, 0);
    return this.worthWaitingMemo;
  }

  /** S23 (fun batch — the Thundersnake discipline, the r3 gate family; Chris-ruled at kickoff):
   * a hasty creature that sacrifices itself at end of step is a burn spell with legs — castable
   * only on its controller's own MAIN1 (so the haste cashes into an attack), and never into an
   * untapped defender big enough to eat it whole (toughness ≥ its power blanks the swing).
   * Exposed for the book of shame. */
  fleetingWasteGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? this.def(card.cardId) : undefined;
    if (!d || !d.types.includes("Creature") || !(d.keywords ?? []).includes("haste")) return false;
    const fleeting = (d.abilities ?? []).some(
      (a) => a.kind === "triggered" && a.event === "END_STEP" && a.effects.some((e) => e.type === "sacrifice"),
    );
    if (!fleeting) return false;
    if (!(view.activePlayer === view.you && view.step === "MAIN1")) return true;
    const wall = view.battlefield.some(
      (o) => o.controller !== view.you && !o.tapped && o.power !== null && (o.toughness ?? 0) >= (d.power ?? 0),
    );
    return wall;
  }

  /** S23 (fun batch — the Gallows Djinn's tax): the summed self-damage a creature's own ATTACKS or
   * BLOCKS triggers charge its controller (damage addressed to eventPlayer). */
  /** Post-S70 (book 155): what an attacker's own mill-on-attack takes from their library, on the S29 curve. */
  millOnAttack(view: GameView, objectId: string): number {
    const o = view.battlefield.find((b) => b.id === objectId);
    const lib = view.librarySizes[(1 - view.you) as 0 | 1] ?? 0;
    let v = 0;
    for (const a of (o ? this.def(o.cardId)?.abilities : undefined) ?? []) {
      if (a.kind !== "triggered" || a.event !== "ATTACKS" || a.condition?.source !== "self") continue;
      for (const e of a.effects) {
        if (e.type !== "mill" || e.who !== "opponent") continue;
        const n = typeof e.count === "number" ? e.count : e.count.ref === "sourcePower" ? Math.max(0, o!.power ?? 0) : 0;
        v += millValue(n, lib) + (lib > 0 && n >= lib ? 200 : 0);
      }
    }
    return v;
  }
  /** Post-S70 (book 156, `off: ["landuntap"]` — Chris's Sapwell Dryad): untapping a land is refused unless it pays now —
   * our own tapped land, and in our main phase the one mana makes a spell in hand castable, or the land has an ability
   * of its own and the mana for it is here (at their end step too: a High Ground used twice, the Library). */
  landUntapGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility" || this.profile.off?.includes("landuntap")) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.effects.some((e) => e.type === "untapTarget") || ab.targets?.[0]?.predicate !== "land") return false;
    const t = action.targets[0], land = t?.kind === "object" ? view.battlefield.find((o) => o.id === t.id) : undefined;
    if (!land || land.controller !== view.you || !land.tapped || view.stack.length > 0) return true;
    const ourMain = view.activePlayer === view.you && (view.step === "MAIN1" || view.step === "MAIN2");
    const theirEnd = view.activePlayer !== view.you && view.step === "END";
    if (!ourMain && !theirEnd) return true;
    const open = view.battlefield.filter((o) => o.controller === view.you && !o.tapped && this.def(o.cardId)?.types.includes("Land")).length;
    const own = (this.def(land.cardId)?.abilities ?? []).find((a) => a.kind === "activated" && !!a.cost.tap && a.effects.some((e) => e.type !== "addMana"));
    if (own?.kind === "activated" && open >= manaValue(parseManaCost((own.cost.mana ?? "").replace("{X}", "")))) return false;
    return !(ourMain && view.hand.some((c) => { const d = this.def(c.cardId); return !!d && !d.types.includes("Land") && this.mv(c.cardId) === open + 1; }));
  }
  /** S31: the value an attacker's edict-on-attack (annihilator) takes from `opp` — their `count`
   * least-valued permanents of the predicate (the chooser's rule), plus a half-point of tempo each. */
  private edictGainOnAttack(view: GameView, objectId: string, opp: PlayerId): number {
    const o = view.battlefield.find((b) => b.id === objectId);
    const d = o ? this.def(o.cardId) : undefined;
    let gain = 0;
    for (const a of d?.abilities ?? []) {
      if (a.kind !== "triggered" || a.event !== "ATTACKS") continue;
      for (const e of a.effects) {
        if (e.type !== "sacrifice" || !("who" in e) || e.who !== "opponent") continue;
        const cands = view.battlefield
          .filter((b) => b.controller === opp && (e.predicate === "permanent" || b.power !== null))
          .sort((x, y) => objectValue(this.defs, x, this.C) - objectValue(this.defs, y, this.C))
          .slice(0, typeof e.count === "number" ? e.count : 0); // an annihilator's count is a number (Balance is not an ATTACKS trigger)
        for (const b of cands) gain += objectValue(this.defs, b, this.C) + 0.5;
      }
    }
    return gain;
  }

  /** S69 (Part 2): is `p` the one dying — the opponent's board (the power that can attack) kills p within two turns.
   * (A comparison of the two clocks was tried first: a control deck with little power is "losing" every race by it,
   * and the rules never fired against a racer.) Exposed. */
  losingRace(view: GameView, p: PlayerId, turns = 2): boolean {
    const q = (1 - p) as PlayerId;
    const theirs = view.battlefield.filter((o) => o.controller === q && o.power !== null && !o.cantAttack && !o.keywords.includes("defender")).reduce((a, o) => a + Math.max(0, o.power ?? 0), 0);
    return theirs > 0 && Math.ceil(view.life[p] / theirs) <= turns;
  }
  /** S69 (Part 2, book 147, `off: ["sweepwait"]` — the sweeps probe: the pilot's Jeskai Sweepers swept a board of one
   * creature or none 64% of the time, Chris 13%): a board sweeper (each creature: damage, destruction, the Wave) waits
   * for a board worth the card — the value of their creatures it kills less ours, at or above its mana value — unless
   * we are losing the race. Exposed. */
  sweepWaitGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("sweepwait")) return false;
    const card = view.hand.find((h) => h.objectId === action.objectId)?.cardId, d = card ? this.def(card) : undefined;
    if (!d) return false;
    const e = (d.spellEffect ?? []).find((x) => (x.type === "damageAll" || x.type === "destroyAll") && (x as { scope?: string }).scope === "allCreatures") as { type: string; amount?: unknown; powerAtLeast?: number } | undefined;
    if (!e) return false;
    const x = (action as { x?: number }).x;
    const dies = (o: GameView["battlefield"][number]) => {
      if (o.power === null || o.toughness === null || o.keywords.includes("indestructible")) return false;
      if (e.type === "destroyAll") return e.powerAtLeast === undefined || (o.power ?? 0) >= e.powerAtLeast;
      const n = e.amount === "ownPower" ? Math.max(0, o.power) : typeof e.amount === "number" ? e.amount : e.amount === "X" && typeof x === "number" ? x : 0;
      return n >= o.toughness - o.damage;
    };
    const me = view.you;
    const worth = (o: GameView["battlefield"][number]) => objectValue(this.defs, o, this.C);
    const net = view.battlefield.filter((o) => dies(o)).reduce((a, o) => a + (o.controller === me ? -worth(o) : worth(o)), 0);
    // (the bar: HALF the card's mana value — at its full value four Goblin tokens (2.0) did not earn a Wrath, and the
    // Jeskai Sweepers held it into the Rabble's swarm: −4.1 against the red lists; "dying" read over three turns here)
    if (net >= Math.max(1, manaValue(parseManaCost(d.manaCost)) / 2)) return false;
    return !this.losingRace(view, me, 3);
  }
  /** S69 (Part 2, book 148, `off: ["payoffcost"]` — Chris's Massacrats final: at 1 life the Rabble Grenaded his Meliyan
   * under his Meathook Massacre, and the Massacre's drain killed it): a spell or ability that kills a creature of the
   * opponent's while THEIR death payoff is out (a Massacre's "a creature you control dies", Blood Artist, the Usher), or
   * sacrifices one of ours while their payoff for OUR deaths is out, is charged the life those payoffs take from us —
   * and refused when that life is the game. Exposed. */
  payoffCostGated(view: GameView, action: Action): boolean {
    if ((action.type !== "castSpell" && action.type !== "activateAbility") || this.profile.off?.includes("payoffcost")) return false;
    const me = view.you, opp = (1 - me) as PlayerId;
    let effects: readonly { type: string; amount?: unknown; target?: number }[] = [], sacrifice = false;
    if (action.type === "castSpell") { const c = view.hand.find((h) => h.objectId === action.objectId)?.cardId; const d = c ? this.def(c) : undefined; effects = (d?.spellEffect ?? []) as never; sacrifice = !!(d as { additionalCost?: { sacrifice?: unknown } } | undefined)?.additionalCost?.sacrifice; }
    else { const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex); if (ab && ab.kind === "activated") { effects = ab.effects as never; sacrifice = !!ab.cost.sacrifice && (ab.cost.sacrifice as { predicate?: string }).predicate !== "land" && (ab.cost.sacrifice as { predicate?: string }).predicate !== "self"; } }
    let drain = 0;
    for (const e of effects) {
      const t = (action as { targets?: ResolvedTarget[] }).targets?.[e.target ?? 0];
      if (!t || t.kind !== "object") continue;
      const o = view.battlefield.find((b) => b.id === t.id);
      if (!o || o.controller !== opp || o.toughness === null) continue;
      const kills = e.type === "destroy" || (e.type === "damage" && typeof e.amount === "number" && e.amount >= o.toughness - o.damage);
      if (kills) drain += this.payoffDrain(view, opp);
    }
    if (sacrifice) drain += this.deathCharge(view, me);
    return drain > 0 && view.life[me] - drain <= 0;
  }
  /** S69: the life OUR side loses when a creature of `dyingController`'s dies under `dyingController`'s own death
   * payoffs (the Massacre's "a creature you control dies, each opponent loses 1"; Blood Artist's and the Usher's "a
   * creature dies"). */
  payoffDrain(view: GameView, dyingController: PlayerId): number {
    let n = 0;
    for (const p of view.battlefield) {
      if (p.controller !== dyingController) continue;
      for (const a of this.def(p.cardId)?.abilities ?? []) {
        if (a.kind !== "triggered" || a.event !== "DIES") continue;
        const c = (a.condition ?? {}) as { source?: string; controller?: string; type?: string[] };
        if (!(c.source === "any" || c.source === "other")) continue;
        if (c.controller === "opponent") continue;
        if (c.type && !c.type.includes("Creature")) continue;
        for (const e of a.effects) { const x = e as { type: string; amount?: unknown; who?: string }; if (x.type === "loseLife" && typeof x.amount === "number" && (x.who === "target" || x.who === "opponent")) n += x.amount; }
      }
    }
    return n;
  }
  /** S68 (Part 2, `off: ["pingplan"]` — Chris's Grixis run: the Tyrant pinged a Witch twice where once killed, and sat
   * ten turns beside his Clio without stacking two on her): a repeatable ping at an opposing creature counts the pings
   * already on the stack at it; a target they already kill is not pinged again; a ping short of a kill is spent only
   * when the mana and life at hand pay for the rest of it this turn. Null: not a ping at an opposing creature. */
  pingPlanGated(view: GameView, ab: { cost: { mana?: string }; effects: readonly { type: string }[] }, objT: GameView["battlefield"][number] | undefined): boolean | null {
    if (this.profile.off?.includes("pingplan")) return null;
    const me = view.you, e0 = ab.effects[0] as { type: string; amount?: unknown };
    if (!objT || objT.controller === me || objT.toughness === null || e0.type !== "damage" || typeof e0.amount !== "number") return null;
    const n = e0.amount, left = objT.toughness - objT.damage - this.pendingDamageAt(view, objT.id, me);
    if (left <= 0) return true;
    if (n >= left) return false;
    const per = manaValue(parseManaCost(ab.cost.mana ?? "")) || 1, selfHit = (ab.effects.find((e) => e.type === "damage" && (e as { to?: string }).to === "you") as { amount?: number } | undefined)?.amount ?? 0;
    const pool = Object.values(view.manaPool).reduce((a, b) => a + b, 0);
    const sources = view.battlefield.filter((o) => o.controller === me && !o.tapped && (this.def(o.cardId)?.types.includes("Land") || (this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "activated" && a.effects.every((x) => x.type === "addMana") && !a.cost.sacrifice))).length;
    let k = Math.floor((sources + pool) / per);
    if (selfHit > 0) k = Math.min(k, Math.max(0, Math.floor((view.life[me] - 2) / selfHit)));
    return !(k * n >= left);
  }
  /** S68 (Part 3): is paying `life` safe — what is left above their board's reach (every creature that can attack us,
   * untapped next turn) plus three a burn spell in their graveyard, with no racer of theirs (power two or more) that
   * none of our creatures can block and survive? Exposed. */
  lifePaySafe(view: GameView, life: number): boolean {
    const me = view.you;
    const theirs = view.battlefield.filter((o) => o.controller !== me && o.power !== null && !o.cantAttack && !o.keywords.includes("defender"));
    const reach = theirs.reduce((n, o) => n + Math.max(0, o.power ?? 0), 0);
    const burn = view.graveyards[(1 - me) as 0 | 1].filter((id) => { const d = this.def(id); return !!d && (d.types.includes("Instant") || d.types.includes("Sorcery")) && (d.spellEffect ?? []).some((e) => e.type === "damage"); }).length;
    const ours = view.battlefield.filter((o) => o.controller === me && o.power !== null && !o.cantBlock);
    const racer = theirs.some((o) => (o.power ?? 0) >= 2 && !ours.some((b) => (b.toughness ?? 0) > (o.power ?? 0) && (!o.keywords.includes("flying") || b.keywords.includes("flying") || b.keywords.includes("reach"))));
    // (a cushion of WITCH_CUSHION over the line: measured on the Witch, without it −2.3 ± 0.8 — the earlier draws spent
    // the life the later turns needed; with it +2.3 ± 0.6)
    return view.life[me] - life > reach + 3 * burn + WITCH_CUSHION && !racer;
  }
  /** S68 (Part 2): the damage our own pending stack items (spells and abilities) will deal the object. */
  pendingDamageAt(view: GameView, objectId: string, me: PlayerId): number {
    let n = 0;
    for (const it of view.stack) {
      if (it.controller !== me || !(it.targets ?? []).some((t) => t.kind === "object" && t.id === objectId)) continue;
      const d = this.def(it.cardId); if (!d) continue;
      const effs = it.kind === "spell" ? d.spellEffect ?? [] : (d.abilities ?? []).flatMap((a) => (a.kind === "activated" || a.kind === "triggered" ? a.effects : []));
      const dmg = effs.find((e) => e.type === "damage" && typeof e.amount === "number") as { amount: number } | undefined;
      if (dmg) n += dmg.amount;
    }
    return n;
  }
  /** S70 (book 152, `off: ["groundtiming"]` — the still-pair High Grounds: Burnfallow fired in its own upkeep 98 times in 114,
   * the turn's mana spent before its main phase; Hearthspire and Nightbower the same at a creature): a land's ability
   * that kills, destroys, searches, copies or mills waits for the opponent's end step — the mana untaps at once — unless
   * what it kills must die sooner: a creature attacking or blocking now, or, before our attack, an untapped creature
   * that could block a creature of ours ready to swing (Chris, 2026-10-29). Damage at a player keeps the S40 rule (a
   * lethal shot at any time). Burnfallow (b)'s sacrifice: never with no basic left to find, never a land's last colour.
   * true = refuse, false = allow, null = the S40 rules decide. */
  groundTimingGated(view: GameView, ab: { cost: { sacrifice?: { predicate: string } }; effects: readonly Effect[] }, action: Action, objT: GameView["battlefield"][number] | undefined): boolean | null {
    const me = view.you, opp = (1 - me) as 0 | 1;
    const kinds = new Set(ab.effects.map((e) => e.type));
    if (![...kinds].some((k) => k === "damage" || k === "destroy" || k === "searchLibrary" || k === "copyToken" || k === "mill")) return null;
    const theirEnd = view.activePlayer !== me && view.step === "END";
    const preCombat = view.activePlayer === me && (view.step === "MAIN1" || view.step === "COMBAT_BEGIN");
    const targets = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    if (kinds.has("damage") && !kinds.has("searchLibrary") && targets[0]?.kind === "player") return null;
    if (ab.cost.sacrifice?.predicate === "otherLand") {
      if (this.basicsLeft(view) < 1) return true;
      if (!this.spareLandToSacrifice(view, action.type === "activateAbility" ? action.objectId : "")) return true;
    }
    const removal = (kinds.has("destroy") || (kinds.has("damage") && !kinds.has("searchLibrary"))) && !!objT && objT.controller === opp;
    if (removal && objT!.power !== null) {
      if (theirEnd) return null;
      if (view.combat.attackers.includes(objT!.id) || view.combat.blocks.some((b) => b.blocker === objT!.id)) return null;
      const ready = view.battlefield.some((o) => o.controller === me && o.power !== null && (o.power ?? 0) > 0 && this.canActNow(o) && !o.cantAttack && !o.tapped);
      if (preCombat && view.stack.length === 0 && !objT!.tapped && ready) return null;
      return true;
    }
    return theirEnd ? null : true;
  }
  /** S70: the basic lands still in our library, by the decklist less those seen (hand, battlefield we own, graveyard). */
  basicsLeft(view: GameView): number {
    const isBasic = (id: string) => !!this.def(id)?.supertypes?.includes("Basic") && !!this.def(id)?.types.includes("Land");
    const deck = (this.profile as { decklist?: { cardId: string; count: number }[] }).decklist;
    if (!deck) return 99;
    const total = deck.reduce((n, e) => n + (isBasic(e.cardId) ? e.count : 0), 0);
    const seen = view.hand.filter((c) => isBasic(c.cardId)).length + view.battlefield.filter((o) => o.controller === view.you && isBasic(o.cardId)).length + view.graveyardObjects[view.you].filter((g) => isBasic(g.cardId)).length;
    return Math.max(0, total - seen);
  }
  /** S70: the land a land-for-basics sacrifice gives up — a basic whose colour we hold most of, then a plain dual; never
   * the source, a land with an ability beyond mana (a High Ground, the Library), or the last land of a colour. */
  spareLandToSacrifice(view: GameView, sourceId: string): string | undefined {
    const me = view.you;
    const lands = view.battlefield.filter((o) => o.controller === me && o.id !== sourceId && this.def(o.cardId)?.types.includes("Land"));
    const colours = (id: string) => [...new Set((this.def(id)?.abilities ?? []).flatMap((a) => (a.kind === "activated" ? a.effects : [])).flatMap((e) => (e.type === "addMana" && e.mana ? (e.mana.match(/[WUBRG]/g) ?? []) : [])))];
    const plain = (id: string) => (this.def(id)?.abilities ?? []).every((a) => a.kind !== "activated" || a.effects.every((e) => e.type === "addMana"));
    const count: Record<string, number> = {};
    for (const o of lands) for (const c of colours(o.cardId)) count[c] = (count[c] ?? 0) + 1;
    const ok = lands.filter((o) => plain(o.cardId) && colours(o.cardId).every((c) => (count[c] ?? 0) >= 2));
    const basic = (id: string) => !!this.def(id)?.supertypes?.includes("Basic");
    const score = (o: (typeof lands)[number]) => (basic(o.cardId) ? 100 : 0) + Math.min(...colours(o.cardId).map((c) => count[c] ?? 0), 99);
    return [...ok].sort((a, b) => score(b) - score(a))[0]?.id;
  }
  /** S70 (R-119, Nightbower): an activation whose target's mana-value ceiling is X — X=0 takes a token or a Mox. */
  xCeilingTarget(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    return !!ab && ab.kind === "activated" && (ab.targets ?? []).some((t) => t.manaValueAtMostX);
  }
  /** Post-S69 (book 151): a cast of a noncreature permanent with an ability that does not read the announced X. */
  xFreePermanent(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell") return false;
    const d = this.def(view.hand.find((c) => c.objectId === action.objectId)?.cardId ?? "");
    if (!d || d.types.includes("Creature") || !d.types.some((t) => t === "Artifact" || t === "Enchantment")) return false;
    return (d.abilities ?? []).some((ab) => !JSON.stringify(ab).includes('"xPaid"'));
  }
  /** Post-S69 (book 150): the toughness our own pending stack items will take from the object (−X/−X shrinks). */
  pendingShrinkAt(view: GameView, objectId: string, me: PlayerId): number {
    let n = 0;
    for (const it of view.stack) {
      if (it.controller !== me || !(it.targets ?? []).some((t) => t.kind === "object" && t.id === objectId)) continue;
      const d = this.def(it.cardId); if (!d) continue;
      const effs = it.kind === "spell" ? d.spellEffect ?? [] : (d.abilities ?? []).flatMap((a) => (a.kind === "activated" || a.kind === "triggered" ? a.effects : []));
      const pt = effs.find((e) => e.type === "modifyPT" && typeof e.toughness === "number" && e.toughness < 0 && (e as { target?: number }).target !== undefined) as { toughness: number } | undefined;
      if (pt) n += -pt.toughness;
    }
    return n;
  }
  /** S68 (Part 2): the combat damage already committed to the object once blocks are declared — our blockers on their
   * attacker, our attackers it blocks. */
  committedCombatAt(view: GameView, objectId: string, me: PlayerId): number {
    if (view.step !== "DECLARE_BLOCKERS") return 0;
    const pw = (id: string) => { const o = view.battlefield.find((b) => b.id === id); return o && o.controller === me ? Math.max(0, o.power ?? 0) : 0; };
    if (view.combat.attackers.includes(objectId)) return view.combat.blocks.filter((b) => b.attacker === objectId).reduce((a, b) => a + pw(b.blocker), 0);
    return view.combat.blocks.filter((b) => b.blocker === objectId).reduce((a, b) => a + pw(b.attacker), 0);
  }
  /** S68 (Part 2, `off: ["burnkills"]` — Chris's Grixis run: 9 of 23 burn spells at his creatures did not kill alone,
   * 6 left them alive — Shocks on Nighthawk and Drana, a Bolt on Drana): a burn spell is aimed at an opposing
   * creature only when it kills — alone, or with what is already committed (combat damage once blocks are declared,
   * our pings and spells on the stack). The face, or holding, is scored as ever. Exposed. */
  /** Book 173 (`doubleaim` — Chris's Jeskai Convocation: Control Magic on his Young Pyromancer, then a Lightning Bolt at
   * it in response, which killed it and left the Aura nothing to enchant; a Flametongue Kavu's trigger at a 1/1 token,
   * then Swords to Plowshares at the same token): a spell or ability whose every opposing object target is already
   * ANSWERED by an item of ours on the stack is not put there. Answered: one of our stack items targets it and destroys,
   * exiles, bounces or takes it (an Aura that steals what it enchants), or our pending damage at it reaches its
   * toughness. Exposed for the book. */
  alreadyAnsweredGated(view: GameView, action: Action): boolean {
    if ((action.type !== "castSpell" && action.type !== "activateAbility") || this.profile.off?.includes("doubleaim")) return false;
    const me = view.you;
    const objs = ((action as { targets?: ResolvedTarget[] }).targets ?? []).filter((t): t is Extract<ResolvedTarget, { kind: "object" }> => t.kind === "object").map((t) => view.battlefield.find((o) => o.id === t.id)).filter((o): o is GameView["battlefield"][number] => !!o && o.controller !== me);
    if (objs.length === 0) return false;
    const TAKES = new Set(["destroy", "exile", "bounce", "gainControl"]);
    const answered = (o: GameView["battlefield"][number]): boolean => {
      for (const it of view.stack) {
        if (it.controller !== me || !(it.targets ?? []).some((t) => t.kind === "object" && t.id === o.id)) continue;
        const d = this.def(it.cardId); if (!d) continue;
        const effs = it.kind === "spell"
          ? [...(d.spellEffect ?? []), ...(d.subtypes?.includes("Aura") ? (d.abilities ?? []).flatMap((a) => (a.kind === "static" ? a.effects.filter((e) => (e as { scope?: string }).scope === "attached") : [])) : [])]
          : (d.abilities ?? []).flatMap((a) => (a.kind === "activated" || a.kind === "triggered" ? a.effects : []));
        if (effs.some((e) => TAKES.has(e.type))) return true;
        // Book 186 (`fightaim` — Chris's Mono-Black Midrange run: the Forerunner's fight trigger at a Nighthawk, then
        // Putrefy at the same Nighthawk in response): our own creature's fight on the stack answers its target when
        // the fighter is still there and kills it — deathtouch, or power to its toughness. A modal trigger's modes are
        // read (the view does not say which was chosen; only the fight aims at a creature).
        if (!this.profile.off?.includes("fightaim") && it.kind !== "spell") {
          const modal = (d.abilities ?? []).flatMap((a) => (a.kind === "triggered" ? (a.modes ?? []).flatMap((m) => m.effects) : []));
          const src = view.battlefield.find((b) => b.id === it.sourceId && b.controller === me);
          if ([...effs, ...modal].some((e) => e.type === "fight" && e.self) && src && src.power !== null && o.toughness !== null && ((src.keywords.includes("deathtouch") && src.power > 0) || src.power >= o.toughness - o.damage)) return true;
        }
      }
      return o.toughness !== null && this.pendingDamageAt(view, o.id, me) >= o.toughness - o.damage;
    };
    return objs.every(answered);
  }
  burnKillsGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("burnkills")) return false;
    const card = view.hand.find((h) => h.objectId === action.objectId)?.cardId, d = card ? this.def(card) : undefined;
    if (!d || !(d.types.includes("Instant") || d.types.includes("Sorcery"))) return false;
    const dmg = (d.spellEffect ?? []).find((e) => e.type === "damage") as { amount?: unknown; target?: number } | undefined;
    if (!dmg) return false;
    // (an X spell: Blaze's X; Sacred Helix's mana spent — X and the rest of its cost)
    const x = (action as { x?: number }).x, ref = (dmg.amount as { ref?: string } | undefined)?.ref;
    const n = typeof dmg.amount === "number" ? dmg.amount : typeof x !== "number" ? null : ref === "x" || dmg.amount === "X" ? x : ref === "manaSpent" ? x + manaValue(parseManaCost(d.manaCost ?? "")) : null;
    if (n === null) return false;
    const t = action.targets[dmg.target ?? 0];
    if (!t || t.kind !== "object") return false;
    const me = view.you, o = view.battlefield.find((b) => b.id === t.id);
    if (!o || o.controller === me || o.toughness === null || o.power === null) return false;
    return n < o.toughness - o.damage - this.pendingDamageAt(view, o.id, me) - this.committedCombatAt(view, o.id, me);
  }
  /** Book 160 (post-S70, Chris's Valakut run: six Bolts in three games at Burnfallow Exuberants and an Elemental token,
   * the Exuberants' fetch already on the stack): a burn spell is not aimed at a creature that is only a 1/1 body — power
   * one or less, nothing printed but haste and an enters trigger, which has already done its work. Book 117's escapes
   * stand (a full hand, under the gun, an attacker at eight life or less, a carried Aura), and book 129's: nothing
   * better in their list. Off: "burnhold". Exposed. */
  burnHoldGated(view: GameView, action: Action): boolean {
    if (action.type !== "castSpell" || this.profile.off?.includes("burnhold")) return false;
    const d = this.def(view.hand.find((h) => h.objectId === action.objectId)?.cardId ?? "");
    if (!d || !(d.types.includes("Instant") || d.types.includes("Sorcery"))) return false;
    const dmg = (d.spellEffect ?? []).find((e) => e.type === "damage") as { target?: number } | undefined;
    if (!dmg) return false;
    const t = action.targets[dmg.target ?? 0], me = view.you;
    const o = t && t.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    if (!o || o.controller === me || o.power === null || o.power > 1) return false;
    if (o.keywords.some((k) => k !== "haste") || (this.def(o.cardId)?.abilities ?? []).some((a) => { const c = a.kind === "triggered" ? (a.condition as { self?: boolean; source?: string } | undefined) : undefined; return !(a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && (c?.self === true || c?.source === "self")); })) return false;
    if (view.hand.length >= 7) return false;
    const theirPower = view.battlefield.filter((b) => b.controller !== me && b.power !== null).reduce((n, b) => n + Math.max(0, b.power ?? 0), 0);
    if (theirPower * 2 >= view.life[me]) return false;
    if (view.life[me] <= 8 && (view.combat?.attackers ?? []).includes(o.id)) return false;
    if (view.battlefield.some((b) => b.attachedTo === o.id && b.controller !== me)) return false;
    return this.listBest() > objectValue(this.defs, o, this.C);
  }
  /** S68 (Part 1; `off: ["triggercharge"]` — Chris's Jeskai runs: 210 of 260 attackers the pilot sent into his Powerstone
   * Minefield died to its trigger before blocks): the damage the battlefield's OTHER permanents' ATTACKS / BLOCKS
   * triggers deal a creature as it is declared — each Minefield's 2. (A creature's own tax is `selfTax`'s.) Exposed. */
  declarationCharge(view: GameView, objectId: string, event: "ATTACKS" | "BLOCKS"): number {
    if (this.profile.off?.includes("triggercharge")) return 0;
    const o = view.battlefield.find((b) => b.id === objectId); if (!o) return 0;
    let n = 0;
    for (const p of view.battlefield) {
      if (p.id === objectId) continue;
      for (const a of this.def(p.cardId)?.abilities ?? []) {
        if (a.kind !== "triggered" || a.event !== event) continue;
        const c = (a.condition ?? {}) as { source?: string; controller?: string };
        if (c.source === "self") continue;
        if (c.controller === "you" && o.controller !== p.controller) continue;
        if (c.controller === "opponent" && o.controller === p.controller) continue;
        for (const e of a.effects) if (e.type === "damage" && (e as { to?: string }).to === "eventObject" && typeof e.amount === "number") n += e.amount;
      }
    }
    return n;
  }
  /** Book 216 (`declaredpump` — post-S80, Chris's Marshal of the Pure; the probe: 23 attacks in 48 with one out, the bonus
   * unseen): the creatures as they stand once the battlefield's "whenever a creature you control attacks (blocks), it
   * gets …" triggers have resolved on the declared `ids` — each counts the others declared with it. Read for both
   * players' permanents. The blockers the defender has yet to choose are weighed without it. Exposed. */
  declarationPump(view: GameView, creatures: SimObject[], ids: readonly string[], event: "ATTACKS" | "BLOCKS"): SimObject[] {
    if (this.profile.off?.includes("declaredpump") || ids.length === 0) return creatures;
    const by = new Map<string, { p: number; t: number }>(), objs = ids.map((id) => view.battlefield.find((b) => b.id === id)).filter((o): o is GameView["battlefield"][number] => !!o);
    const fits = (o: (typeof objs)[number], who: number, c: { controller?: string; color?: string; subtype?: string; cardType?: string }, side: "you" | "any") => {
      const d = this.def(o.cardId), want = c.controller ?? side;
      return !!d && (want === "any" || (o.controller === who) === (want === "you")) && (!c.color || cardColors(d).includes(c.color as never)) && (!c.subtype || !!d.subtypes?.includes(c.subtype)) && (!c.cardType || d.types.includes(c.cardType as never));
    };
    for (const p of view.battlefield) for (const a of this.def(p.cardId)?.abilities ?? []) {
      if (a.kind !== "triggered" || a.event !== event || !(a.condition?.source === "any" || a.condition?.source === "other")) continue;
      for (const e of a.effects) {
        if (e.type !== "modifyPT" || !e.eventObject) continue;
        for (const o of objs) {
          if ((a.condition.source === "other" && o.id === p.id) || !fits(o, p.controller, { controller: a.condition.controller ?? "any", ...(a.condition.color ? { color: a.condition.color } : {}) }, "any")) continue;
          const val = (v: typeof e.power): number => {
            if (typeof v === "number") return v;
            if (typeof v !== "object" || v.ref !== "count" || (event === "ATTACKS" ? !v.predicate.attacking : !v.predicate.blocking)) return 0;
            const pred = v.predicate;
            return objs.filter((x) => !(pred.otherThanEvent && x.id === o.id) && !(pred.other && x.id === p.id) && fits(x, p.controller, pred as { controller?: string }, "you")).length;
          };
          const had = by.get(o.id) ?? { p: 0, t: 0 };
          by.set(o.id, { p: had.p + val(e.power), t: had.t + val(e.toughness) });
        }
      }
    }
    return by.size === 0 ? creatures : creatures.map((c) => { const b = by.get(c.id); return b ? { ...c, power: c.power + b.p, toughness: c.toughness + b.t } : c; });
  }
  /** S68 (Part 1): the creatures with the declaration charge applied to `ids` — and the ones it kills before combat
   * (they deal no damage: power 0, already lethal). */
  private charged(view: GameView, creatures: SimObject[], ids: readonly string[], event: "ATTACKS" | "BLOCKS", pump = true): { creatures: SimObject[]; dead: Set<string> } {
    const dead = new Set<string>();
    if (pump) creatures = this.declarationPump(view, creatures, ids, event); // book 216
    if (this.profile.off?.includes("triggercharge")) return { creatures, dead };
    const out = creatures.map((c) => {
      if (!ids.includes(c.id)) return c;
      const ch = this.declarationCharge(view, c.id, event); if (ch <= 0) return c;
      const hit = { ...c, damage: c.damage + ch };
      if (hit.toughness - hit.damage <= 0) { dead.add(c.id); return { ...hit, power: 0 }; }
      return hit;
    });
    return { creatures: out, dead };
  }
  /** S68 (Part 1; `off: ["deathcharge"]`): the life a creature of ours dying costs us through the OPPONENT's death
   * triggers (Blood Artist's 1, the Usher's 2, Poison-Tip Archer's 1). Exposed. */
  deathCharge(view: GameView, dyingController: PlayerId): number {
    if (this.profile.off?.includes("deathcharge")) return 0;
    let n = 0;
    for (const p of view.battlefield) {
      if (p.controller === dyingController) continue;
      for (const a of this.def(p.cardId)?.abilities ?? []) {
        if (a.kind !== "triggered" || a.event !== "DIES") continue;
        const c = (a.condition ?? {}) as { source?: string; controller?: string; type?: string[] };
        if (!(c.source === "any" || c.source === "other")) continue;
        if (c.controller === "you") continue; // its own creatures only (Meliyan)
        if (c.type && !c.type.includes("Creature")) continue;
        for (const e of a.effects) {
          const x = e as { type: string; amount?: unknown; who?: string };
          if (x.type === "loseLife" && typeof x.amount === "number" && (x.who === "target" || x.who === "opponent")) n += x.amount;
        }
      }
    }
    return n;
  }

  private selfTax(view: GameView, objectId: string, event: "ATTACKS" | "BLOCKS"): number {
    const o = view.battlefield.find((b) => b.id === objectId);
    const d = o ? this.def(o.cardId) : undefined;
    let tax = 0;
    for (const a of d?.abilities ?? []) {
      if (a.kind !== "triggered" || a.event !== event) continue;
      for (const e of a.effects) if (e.type === "damage" && e.to === "eventPlayer" && typeof e.amount === "number") tax += e.amount;
    }
    return tax;
  }

  sacrificeChoice(view: GameView, request: ActionRequest): Action {
    // S40 (the Reaper, book 62): a TEAM pump that reads the sacrificed creature's power wants the body that makes
    // the alpha biggest — (n−1)·power gained against the power lost — never the source himself.
    if (request.source && (request.source.effects ?? []).some((e) => e.type === "modifyPT" && e.scope === "creaturesYouControl" && typeof e.power === "object" && e.power.ref === "sacrificedPower")) {
      const pick = this.harvestPick(view, (request.actions.filter((a) => a.type === "sacrifice") as { type: "sacrifice"; objectId: string }[]).map((a) => a.objectId), request.source.cardId);
      const act = request.actions.find((a) => a.type === "sacrifice" && a.objectId === pick);
      if (act) return act;
    }
    // S29 (the Altar): the outlet that mills by POWER wants the biggest body when that closes the
    // library, and otherwise the creature already doomed (book 37).
    if (request.source && JSON.stringify(request.source.effects).includes('"sacrificedPower"')) {
      const me = view.you, opp = (1 - me) as 0 | 1;
      const cands = request.actions.filter((a) => a.type === "sacrifice") as { type: "sacrifice"; objectId: string }[];
      const pow = (id: string) => view.battlefield.find((o) => o.id === id)?.power ?? 0;
      const biggest = [...cands].sort((a, b) => pow(b.objectId) - pow(a.objectId))[0];
      if (biggest && pow(biggest.objectId) >= (view.librarySizes[opp] ?? 99)) return biggest;
      // Post-S43: of several doomed (a sweeper on the stack), the biggest body mills the most.
      const doomed = cands.filter((a) => this.creatureIsDoomed(view, a.objectId)).sort((a, b) => pow(b.objectId) - pow(a.objectId))[0];
      if (doomed) return doomed;
    }
    const candidates = request.actions.filter((a) => a.type === "sacrifice") as { type: string; objectId: string }[];
    if (candidates.length === 0) return request.actions[0]!;
    // S70 (Burnfallow (b)): a land given up for basics is the spare one (groundTimingGated's pick).
    if (!this.profile.off?.includes("groundtiming") && (request.source?.effects ?? []).some((e) => e.type === "searchLibrary" && e.predicate === "basicLand")) {
      const spare = this.spareLandToSacrifice(view, view.battlefield.find((o) => o.controller === view.you && o.cardId === request.source?.cardId)?.id ?? "");
      const act = spare ? candidates.find((a) => a.objectId === spare) : undefined;
      if (act) return act as Action;
    }
    // S31 (R-094 word 1 — the edict, book 46): when an opponent's annihilator (or an Edict) makes US
    // choose, tokens go first and lands go LAST (the brief's rule); the rest by board value.
    const edict = (request.source?.effects ?? []).some((e) => e.type === "sacrifice" && "who" in e);
    const boosted = new Set<string>();
    for (const e of request.source?.effects ?? []) {
      if (e.type === "addCounters" && "subtype" in e && typeof (e as { subtype?: string }).subtype === "string") boosted.add((e as { subtype: string }).subtype);
    }
    const cost = (objectId: string): number => {
      let v = this.boardValue(view, objectId);
      const o = view.battlefield.find((b) => b.id === objectId);
      const def = o ? this.defs.get(o.cardId) : undefined;
      if (!def) return v;
      if (edict) {
        if (def.isTokenDef) v -= 2;
        if (def.types.includes("Land")) v += 10;
      }
      for (const ab of def.abilities ?? []) {
        if (ab.kind !== "triggered" || ab.event !== "DIES") continue;
        const src = (ab.condition as { source?: string } | undefined)?.source;
        if (src === "any" || src === "other") {
          // S22 (pin 15 nudged for the Usher's doubled drain): an observed-DIES engine's keep-value
          // scales with its per-death swing (Blood Artist 1+1 → +1.5 exactly as before; the Usher
          // 2+2 → +3.0 — doubled rate, doubled keep-value). Ladder-neutral by construction.
          let swing = 0;
          for (const e of ab.effects) if ((e.type === "loseLife" || e.type === "gainLife" || e.type === "damage") && typeof e.amount === "number") swing += e.amount;
          v += 1.5 * Math.max(1, swing / 2);
        } else if (!ab.optional || ab.effects.some((e) => e.type === "draw")) v -= 0.5; // its own death pays us back
      }
      if ((def.subtypes ?? []).some((st) => boosted.has(st))) v += 1.0; // it would receive the counter
      return v;
    };
    const ranked = [...candidates].sort((a, b) => {
      const va = cost(a.objectId);
      const vb = cost(b.objectId);
      if (va !== vb) return va - vb;
      return a.objectId.localeCompare(b.objectId);
    });
    return ranked[0]! as Action;
  }

  // ---------- S40 (ADR-128): the flood's policies — shape-keyed, never card-keyed ----------

  /** Book 95 (Chris: the AI attacked into Voracious Cobra): the attack simulator knows keywords, not triggers — a
   * creature that destroys what it deals combat damage to is, for combat, a deathtoucher; it enters the simulation as
   * one (blocks already price it — S40's blockGain). Shape-keyed: the DEALS_DAMAGE → destroy-that-creature trigger. */
  private attackSimCreatures(view: GameView): SimObject[] {
    return viewCreatures(view).map((c) => (!c.keywords.includes("deathtouch") && this.destroysWhatItDamages(c.id, view) ? { ...c, keywords: [...c.keywords, "deathtouch"] as SimObject["keywords"] } : c));
  }
  /** Post-S71a (R-128, Daunting Terror): a creature whose damage taken comes back — Jackal Pup's shape, "whenever this creature
   * is dealt damage, it deals that much damage to you" — and, with `each`, to each opponent too ("to each player", the Terror).
   * Keyed on the SHAPE: a self DEALT_DAMAGE trigger whose damage goes to "you" for the eventDamage. Null: not a recoiler. */
  private recoilShape(objectId: string, view: GameView): { each: boolean } | null {
    const o = view.battlefield.find((b) => b.id === objectId);
    const d = o ? this.def(o.cardId) : undefined;
    const ref = (e: { type: string; to?: string; amount?: unknown }, to: string) => e.type === "damage" && e.to === to && typeof e.amount === "object" && e.amount !== null && (e.amount as { ref?: string }).ref === "eventDamage";
    for (const a of d?.abilities ?? []) {
      if (a.kind !== "triggered" || a.event !== "DEALT_DAMAGE" || !a.effects.some((e) => ref(e, "you"))) continue;
      return { each: a.effects.some((e) => ref(e, "opponent")) };
    }
    return null;
  }

  /** Post-S71a (R-128): the life a recoiler's combat costs its controller in a simulated combat — the damage it was dealt; 0
   * when it has lifelink and lives to deal the recoil (the recoil is its own damage: the gain matches it; CR 702.15b). */
  private recoilOf(view: GameView, id: string, outcome: { taken: Map<string, number>; dead: Set<string> }): number {
    const o = view.battlefield.find((b) => b.id === id);
    if (!o || !this.recoilShape(id, view)) return 0;
    if (o.keywords.includes("lifelink") && !outcome.dead.has(id)) return 0;
    return outcome.taken.get(id) ?? 0;
  }

  /** Post-S71a (R-128): what an each-player recoiler's combat deals its controller's OPPONENT (the damage it was dealt). */
  private recoilMirror(view: GameView, id: string, outcome: { taken: Map<string, number> }): number {
    return this.recoilShape(id, view)?.each ? outcome.taken.get(id) ?? 0 : 0;
  }

  private destroysWhatItDamages(objectId: string, view: GameView): boolean {
    const o = view.battlefield.find((b) => b.id === objectId);
    return (this.def(o?.cardId ?? "")?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "DEALS_DAMAGE" && a.condition?.recipient === "creature" && a.effects.some((e) => e.type === "destroy" && e.eventObject));
  }
  /** Our permanents (other than `dyingId`) that burn the opponent for a dying creature's power. */
  private deathBurnObservers(view: GameView, dyingId: string): number {
    let n = 0;
    for (const o of view.battlefield) {
      if (o.controller !== view.you || o.id === dyingId) continue;
      if ((this.def(o.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "DIES" && a.condition?.source === "other" && a.condition.controller === "you" && a.effects.some((e) => e.type === "damage" && typeof e.amount === "object" && e.amount.ref === "eventPower"))) n += 1;
    }
    return n;
  }
  /**
   * Book 132 (S64, Mentor of the Meek — the brief's "small rule"): a trigger whose "yes" PAYS mana for a card draw is
   * paid only with mana that is idle — when paying leaves every spell in hand that we could cast now still castable
   * (a sorcery-speed card counts only in our own main phase). Only for an optional cost whose effects are all draws:
   * the Phoenix's return is not this rule's. The trigger is named by the REQUEST's source: a resolving item has left
   * the stack the view shows (the top is the next trigger down, or nothing). Off: "optionalpay". Exposed.
   */
  paidDrawBlocksCast(view: GameView, sourceCardId: string): boolean {
    if (this.profile.off?.includes("optionalpay")) return false;
    const ab = (this.def(sourceCardId)?.abilities ?? []).find((a) => a.kind === "triggered" && a.optional === true && a.optionalCost && a.effects.length > 0 && a.effects.every((e) => e.type === "draw"));
    if (!ab || ab.kind !== "triggered" || !ab.optionalCost) return false;
    const sources = this.manaSources(view), extra = ab.optionalCost.mana;
    const ourMain = view.activePlayer === view.you && (view.step === "MAIN1" || view.step === "MAIN2");
    for (const h of view.hand) {
      const d = this.def(h.cardId); if (!d || d.types.includes("Land") || !d.manaCost) continue;
      const fast = d.types.includes("Instant") || (d.keywords ?? []).includes("flash");
      if (!fast && !ourMain) continue;
      if (payableBy(sources, d.manaCost) && !payableBy(sources, d.manaCost + extra)) return true;
    }
    return false;
  }
  /** Book 57: the optional trigger asking is ours, harmful, and every object it targets is ours. S65: the trigger is the
   * REQUEST's source (its effects and targets) — a resolving item has left the stack the view shows, so the old read of
   * the stack's top saw the next item down, or nothing (book 132's lesson). Off: "optionalsource" (the old read). */
  optionalHarmsOnlyUs(view: GameView, source?: { cardId: string; effects: readonly import("@shandalar/cards").Effect[]; targets?: readonly ResolvedTarget[] }): boolean {
    if (source && !this.profile.off?.includes("optionalsource")) {
      const objs = (source.targets ?? []).filter((t) => t.kind === "object");
      return classifyEffects([...source.effects]) === "harmful" && objs.length > 0 && objs.every((t) => targetSide(view, t) === view.you);
    }
    const top = view.stack[view.stack.length - 1];
    if (!top || top.controller !== view.you) return false;
    const harmful = (this.def(top.cardId)?.abilities ?? []).some((a) => a.kind === "triggered" && a.optional === true && classifyEffects(a.effects) === "harmful");
    const objs = (top.targets ?? []).filter((t) => t.kind === "object");
    return harmful && objs.length > 0 && objs.every((t) => targetSide(view, t) === view.you);
  }
  /** Book 62 and post-S71a: the harvest's read, for the gate and the score. Before combat only, never down to the last
   * body while behind. Open for a lethal or near-lethal alpha (half their life through their blockers: S41), or for
   * the lifelink swing — Chris's Bodies Snakes harvested in 9 of 9 Reaper games (the AI 1 in 43), his life going
   * 18→53, 16→42, 11→34, 20→44 against Mardu: every attacker gains its power whether it is blocked or not, so a wide
   * team turns one body into a race. The swing wants three or more attackers, the pump adding six power or more, and
   * eight life or more. The pump grants haste, so a creature cast this turn swings too; the mana past our untapped
   * lands is Snakes tapped (Manaba), so that many of the smallest bodies stay home. Off: "harvestswing" (book 62's
   * read: the S45 attackers, untapped and not sick; the half-life rule only; no score). */
  harvestRead(view: GameView, ab: { cost: { mana?: string } }, sourceCardId: string): { open: boolean; gain: number; through: number; swing: boolean } | null {
    const me = view.you, opp = (1 - me) as 0 | 1;
    const preCombat = view.activePlayer === me && (view.step === "MAIN1" || view.step === "COMBAT_BEGIN");
    const myCreatures = view.battlefield.filter((o) => o.controller === me && o.power !== null);
    if (!preCombat || myCreatures.length < 2) return { open: false, gain: 0, through: 0, swing: false };
    const pick = this.harvestPick(view, myCreatures.map((o) => o.id), sourceCardId);
    const p = Math.max(0, myCreatures.find((o) => o.id === pick)?.power ?? 0);
    const swing = !this.profile.off?.includes("harvestswing");
    const ready = myCreatures.filter((o) => o.id !== pick && !o.cantAttack && (swing ? !o.tapped : this.canActNow(o))).map((o) => Math.max(0, o.power ?? 0) + p).sort((a, b) => b - a);
    const untappedLands = view.battlefield.filter((o) => o.controller === me && !o.tapped && !!this.def(o.cardId)?.types.includes("Land")).length;
    const shortfall = swing && ab.cost.mana ? Math.max(0, manaValue(parseManaCost(ab.cost.mana)) - untappedLands) : 0;
    const attackers = ready.slice(0, Math.max(0, ready.length - shortfall));
    const blockers = view.battlefield.filter((o) => o.controller === opp && o.power !== null && !o.tapped).length;
    const through = attackers.slice(blockers).reduce((a, b) => a + b, 0); // their blockers stop our biggest
    const gain = attackers.reduce((a, b) => a + b, 0);
    const theirs = view.battlefield.filter((o) => o.controller === opp && o.power !== null).length;
    if (myCreatures.length - 1 <= 1 && myCreatures.length - 1 < theirs) return { open: false, gain, through, swing }; // never down to the last body while behind
    if (through >= Math.ceil(view.life[opp] * 0.5)) return { open: true, gain, through, swing }; // S41 (the planner's ruling): half, not three-fifths
    return { open: swing && attackers.length >= 3 && p * attackers.length >= 6 && gain >= 8, gain, through, swing };
  }
  /** Post-S71a: the evaluator sees the harvest as a body lost and a pump that ends at cleanup; the attack it sets up is
   * the point. An open harvest scores half the swing it buys — the life its lifelink gains (own-life weight) and the
   * damage past their blockers (opponent-life weight) — half, for the attackers their blocks take. */
  harvestSwingBonus(view: GameView, action: Action): number {
    if (action.type !== "activateAbility") return 0;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || !ab.cost.sacrifice || !ab.effects.some((e) => e.type === "modifyPT" && e.scope === "creaturesYouControl" && typeof e.power === "object" && e.power.ref === "sacrificedPower")) return 0;
    const src = view.battlefield.find((b) => b.id === action.objectId);
    const r = src ? this.harvestRead(view, ab, src.cardId) : null;
    if (!r?.open || !r.swing) return 0;
    const w = this.C.weights[this.profile.archetype];
    return 0.5 * (r.gain * w.ownLife + r.through * w.oppLife);
  }
  /** Book 62: which creature the harvest takes — maximise the team's added power net of the body spent; the
   * source never; ties to the cheaper body. */
  private harvestPick(view: GameView, candidates: string[], sourceCardId: string): string | undefined {
    const me = view.you;
    const team = view.battlefield.filter((o) => o.controller === me && o.power !== null);
    const score = (id: string): number => { const c = team.find((o) => o.id === id); const p = Math.max(0, c?.power ?? 0); return (team.length - 1) * p - p; };
    const pool = candidates.filter((id) => view.battlefield.find((o) => o.id === id)?.cardId !== sourceCardId);
    return [...(pool.length > 0 ? pool : candidates)].sort((a, b) => score(b) - score(a) || this.boardValue(view, a) - this.boardValue(view, b) || a.localeCompare(b))[0];
  }

  /**
   * Books 58–63 — the flood's repeatable sinks. One gate, dispatched on the ability's SHAPE:
   *  · a LAND's non-mana ability (the High Grounds; the Fordkeeper's granted ping): draw / return-to-hand at the
   *    opponent's end step; a ping there too (a kill, else face) or any time it kills or is lethal; put-on-top on
   *    their best creature at their end step or while it attacks; the team keyword grant before our combat with
   *    three or more ready creatures; reanimation-for-a-body when the best creature in our yard beats the
   *    cheapest body by two.
   *  · a CREATURE's free-repeat sink: a targeted shrink only where it kills (their end step, or in combat);
   *    a targeted mill at their end step; the team counters on our own main phase with three or more creatures;
   *    the harvest (sacrifice → team +X/+0) for a lethal or near-lethal (half their life) alpha, never the last blocker while
   *    behind; reanimation from a graveyard on the best creature card in either; the land-sacrifice rebuy with a
   *    SPARE land only (lands in play > the hand's top mana value + 1), on the best spell in the yard.
   */
  floodSinkGated(view: GameView, action: Action): boolean {
    if (action.type !== "activateAbility") return false;
    const src = view.battlefield.find((b) => b.id === action.objectId);
    if (!src) return false;
    const ab = viewAbilityAt(view, this.defs, action.objectId, action.abilityIndex);
    if (!ab || ab.kind !== "activated" || ab.effects.length === 0 || ab.effects.every((e) => e.type === "addMana") || ab.equip || ab.modes) return false;
    const me = view.you, opp = (1 - me) as 0 | 1;
    const srcDef = this.def(src.cardId);
    const onLand = !!srcDef?.types.includes("Land") && !!ab.cost.mana;
    const theirEnd = view.activePlayer !== me && view.step === "END";
    const ourMain = view.activePlayer === me && (view.step === "MAIN1" || view.step === "MAIN2") && view.stack.length === 0;
    const preCombat = view.activePlayer === me && (view.step === "MAIN1" || view.step === "COMBAT_BEGIN");
    const targets = (action as { targets?: ResolvedTarget[] }).targets ?? [];
    const objT = targets[0]?.kind === "object" ? view.battlefield.find((o) => o.id === (targets[0] as { id: string }).id) : undefined;
    const inCombat = (id: string) => view.combat.attackers.includes(id) || view.combat.blocks.some((b) => b.blocker === id);
    const myCreatures = view.battlefield.filter((o) => o.controller === me && o.power !== null);
    const e0 = ab.effects[0]!;
    const yardBest = (who: number[], pred: (d: CardDef) => boolean, worth: (d: CardDef) => number, extra?: (d: CardDef, objectId: string) => number): string | undefined => {
      let best: { id: string; w: number } | undefined;
      for (const p of who) for (const g of view.graveyardObjects[p as 0 | 1]) { const d = this.def(g.cardId); if (!d || !pred(d)) continue; const w = worth(d) + (extra ? extra(d, g.objectId) : 0); if (!best || w > best.w) best = { id: g.objectId, w }; }
      return best?.id;
    };
    const tId = targets[0]?.kind === "object" ? (targets[0] as { id: string }).id : undefined;

    // The harvest — before the generic branches (its cost is a creature, its payload the team).
    if (ab.cost.sacrifice && ab.effects.some((e) => e.type === "modifyPT" && e.scope === "creaturesYouControl" && typeof e.power === "object" && e.power.ref === "sacrificedPower")) {
      return !this.harvestRead(view, ab, src.cardId)?.open;
    }
    // Reanimation with a creature as the cost (the pyre), or free (the Reeve): the best card only, and worth the body.
    if (e0.type === "returnFromGraveyard" && e0.to === "battlefield" && e0.target !== undefined) {
      const spec = ab.targets?.[0];
      const best = yardBest(spec?.who === "any" ? [me, opp] : [me], (d) => d.types.includes("Creature"), reanimationWorth, (d, id) => this.loopWorth(view, d, id)); // book 99: the loop
      if (tId !== best) return true;
      if (ab.cost.sacrifice) {
        const cheapest = Math.min(...myCreatures.map((o) => objectValue(this.defs, o, this.C)));
        const g = [...view.graveyardObjects[me], ...view.graveyardObjects[opp]].find((o) => o.objectId === tId);
        if (!(reanimationWorth(g ? this.def(g.cardId) : undefined) >= cheapest + 2)) return true;
      }
      return !(ourMain || theirEnd);
    }
    // The rebuy that spends a land (the Dredger): a spare land only; the dearest spell in the yard.
    if (ab.cost.sacrifice?.predicate === "land") {
      const lands = view.battlefield.filter((o) => o.controller === me && this.def(o.cardId)?.types.includes("Land")).length;
      const topMv = Math.max(0, ...view.hand.filter((c) => !this.def(c.cardId)?.types.includes("Land")).map((c) => this.mv(c.cardId)));
      if (!(lands > topMv + 1)) return true;
      const best = yardBest([me], (d) => d.types.includes("Instant") || d.types.includes("Sorcery"), (d) => manaValue(parseManaCost(d.manaCost)) + (d.spellEffect?.some((x) => x.type === "counter") ? 0.5 : 0));
      if (tId !== best) return true;
      return !(theirEnd || (ourMain && view.step === "MAIN2"));
    }
    const repeatable = !ab.cost.tap && !ab.cost.sacrifice && !!ab.cost.mana && src.power !== null;
    if (!onLand && !repeatable) return false;
    const kills = (n: number) => !!objT && objT.controller === opp && objT.toughness !== null && objT.toughness - objT.damage <= n;
    // A creature's sinks are the shrink, the mill and the team counters only — every other creature ability keeps
    // its pre-S40 scoring (the Tyrant's gun, the Sower's Sphinx).
    // S68 (Part 2): a creature's repeatable ping at an opposing creature plans its kill (the Tyrant)
    if (!onLand && e0.type === "damage") { const g = this.pingPlanGated(view, ab, objT); if (g !== null) return g; }
    if (!onLand && e0.type !== "modifyPT" && e0.type !== "mill" && e0.type !== "addCounters") return false;
    if (onLand && !this.profile.off?.includes("groundtiming")) { const g = this.groundTimingGated(view, ab, action, objT); if (g !== null) return g; }
    switch (e0.type) {
      case "draw":
        return !theirEnd;
      case "returnFromGraveyard": // to hand (Shevelport)
        return !theirEnd;
      case "damage": {
        const n = typeof e0.amount === "number" ? e0.amount : 1;
        if (targets[0]?.kind === "player") return !(targets[0].player === opp && (view.life[opp] <= n || (theirEnd && !view.battlefield.some((o) => o.controller === opp && o.toughness !== null && o.toughness - o.damage <= n))));
        // S68 (Part 2, `off: ["pingplan"]` — Chris's Grixis run: the Tyrant pinged a Witch twice where once killed, and
        // sat ten turns beside his Clio without stacking two on her): the pings already on the stack at the target
        // count; a target they already kill is not pinged again; a ping short of a kill is spent only when the mana
        // and life at hand pay for the rest of the kill this turn.
        { const g = this.pingPlanGated(view, ab, objT); if (g !== null) return g; }
        return !kills(n);
      }
      case "modifyPT": {
        if (e0.target === undefined || typeof e0.toughness !== "number" || e0.toughness >= 0) return false;
        // Post-S69 (book 150, `off: ["shrinkplan"]` — Chris's Abzan run: Isaura shrank his 1/1 Soul Warden twice, the
        // second in response to the first): our shrinks already on the stack at the target count, as pings do (book 144).
        if (!this.profile.off?.includes("shrinkplan") && objT && objT.toughness !== null) {
          const left = objT.toughness - objT.damage - this.pendingShrinkAt(view, objT.id, me);
          if (left <= 0) return true;
          return !(-e0.toughness >= left && (theirEnd || inCombat(objT.id)));
        }
        return !(kills(-e0.toughness) && (theirEnd || (!!objT && inCombat(objT.id))));
      }
      case "mill":
        return !(theirEnd && targets[0]?.kind === "player" && targets[0].player === opp);
      case "bounce": {
        if (!objT || objT.controller !== opp) return true;
        const best = [...view.battlefield.filter((o) => o.controller === opp && o.power !== null)].sort((a, b) => objectValue(this.defs, b, this.C) - objectValue(this.defs, a, this.C))[0];
        // S74 (book 190, `off: ["ownturnbounce"]` — concern 95; the probe: Chris used Wrackroot 21 times in 7 games, 18
        // in his own first main phase, 16 with a hand empty or all lands; the pilot 7 times in 13 games, never on its
        // own turn): a land's bounce to the TOP of the library is removal that also takes their draw, and on our own
        // turn it is the turn's spare mana — allowed at their best creature when the mana sources left after it still
        // pay for the dearest spell in our hand (or the hand holds none).
        if (!this.profile.off?.includes("ownturnbounce") && onLand && ourMain && e0.to === "libraryTop" && best?.id === objT.id) {
          const sources = view.battlefield.filter((o) => o.controller === me && o.id !== src.id && !o.tapped && o.power === null && (this.def(o.cardId)?.abilities ?? []).some((x) => x.kind === "activated" && x.effects.some((e) => e.type === "addMana"))).length;
          const dearest = Math.max(0, ...view.hand.filter((c) => !this.def(c.cardId)?.types.includes("Land")).map((c) => this.mv(c.cardId)).filter((v) => v <= sources));
          if (sources - manaValue(parseManaCost(ab.cost.mana ?? "")) >= dearest) return false;
        }
        return !(view.combat.attackers.includes(objT.id) || (theirEnd && best?.id === objT.id));
      }
      case "grantKeyword":
        if (e0.scope !== "creaturesYouControl") return false;
        return !(preCombat && myCreatures.filter((o) => this.canActNow(o) && !o.cantAttack).length >= 3); // S45: ready attackers only
      case "addCounters":
        if (e0.scope !== "creaturesYouControl") return false;
        // Post-S69 (book 149, `off: ["teamcounters"]` — Chris's Abzan run: a lone Isaura sat eight turns beside seven
        // untapped lands): a +1/+1 counter is permanent, so the mana left at their end step buys one for any team.
        if (!this.profile.off?.includes("teamcounters") && e0.kind === "+1/+1" && theirEnd && view.stack.length === 0 && myCreatures.length >= 1) return false;
        return !(ourMain && myCreatures.length >= 3);
      default:
        return false;
    }
  }

  /** Post-S65 (R-114): the host an entering Aura is attached to — the one its CAST would be best on, read by the same
   * predictor (Pacifism on their best attacker, Rancor on our best, Spirit Link by book 35's fork, Protocol where its
   * shrink steals). The Aura is not cast; the predictor is asked as if it were, from a stand-in card in hand. */
  attachHostChoice(view: GameView, request: ActionRequest): Action {
    const cardId = request.source?.cardId;
    if (!cardId) return request.actions[0]!;
    const scored = request.actions.map((a) => ({ a, s: a.type === "chooseAttachHost" ? this.auraOnHost(view, cardId, a.objectId) : -Infinity }));
    return scored.sort((x, y) => y.s - x.s)[0]!.a;
  }
  /** What the Aura `cardId` is worth attached to `hostId` (the predictor's adjustment; a redundant one, -50). Exposed. */
  auraOnHost(view: GameView, cardId: string, hostId: string): number {
    const stand: GameView = { ...view, hand: [...view.hand, { objectId: "__aura", cardId }] };
    const pred = predictAction(stand, { type: "castSpell", objectId: "__aura", targets: [{ kind: "object", id: hostId }] }, this.defs, this.C);
    return pred.unchanged ? -50 : pred.adjustment;
  }
  /** Post-S65 (R-114): an Aura card returned to the battlefield is worth its best host — or nothing without one (it would
   * stay in the graveyard, CR 303.4g). The hosts are the view's creatures — or, for an Aura that enchants a land (book
   * 200, Frontier Outpost: R-136), the lands its enchant ability allows. */
  auraReturnWorth(view: GameView, cardId: string): number {
    const spec = this.def(cardId)?.targets?.[0];
    const landHost = (o: GameView["battlefield"][number]) => { const d = this.def(o.cardId); return !!d && d.types.includes("Land") && (!spec?.subtype || (d.subtypes ?? []).includes(spec.subtype)); };
    const hosts = spec?.predicate === "land" ? view.battlefield.filter(landHost) : view.battlefield.filter((o) => o.power !== null && (spec?.predicate !== "creatureYouControl" || o.controller === view.you));
    if (hosts.length === 0) return -50;
    return Math.max(...hosts.map((h) => this.auraOnHost(view, cardId, h.id)));
  }

  /** Post-S71a: the damage amounts the opponent's list can deal to a creature — targeted or to each (Bolt 3, the Kavu's
   * 4, Pyroclasm's 2), from spells, modes and abilities. */
  private damageReachMemo: number[] | null = null;
  private damageReach(): number[] {
    if (this.damageReachMemo !== null) return this.damageReachMemo;
    const out = new Set<number>();
    const walk = (effects: readonly Effect[] | undefined) => { for (const e of effects ?? []) if ((e.type === "damage" || e.type === "damageAll") && typeof (e as { amount?: unknown }).amount === "number") out.add((e as { amount: number }).amount); };
    for (const { cardId } of this.profile.opponentDecklist) {
      const d = this.def(cardId); if (!d) continue;
      walk(d.spellEffect); for (const m of d.modes ?? []) walk(m.effects);
      for (const a of d.abilities ?? []) { if ("effects" in a) walk(a.effects as Effect[]); if ("modes" in a) for (const m of (a as { modes?: { effects: Effect[] }[] }).modes ?? []) walk(m.effects); }
    }
    return (this.damageReachMemo = [...out].sort((a, b) => a - b));
  }
  private boardValue(view: GameView, objectId: string): number {
    const o = view.battlefield.find((b) => b.id === objectId);
    return o ? objectValue(this.defs, o, this.C) : 0;
  }

  private targetChoice(view: GameView, request: ActionRequest): Action {
    const variants = request.source
      ? preferSide(view, request.actions, request.source.effects)
      : request.actions;
    if (variants.length === 1) return variants[0]!;
    // Within the preferred side: harmful → hit their most valuable; helpful →
    // help our most valuable. Neutral → uniform.
    const cls = request.source ? classifyEffects(request.source.effects) : "neutral";
    // S45 (the Tidewall's return was a coin flip): a graveyard return is neutral by the table but never random — the
    // scorer below prices its card (a spell by mana value, a body by reanimationWorth). Gravedigger and the Usher gain too.
    const returnsFromYard = (request.source?.effects ?? []).some((e) => e.type === "returnFromGraveyard");
    const returnsToBattlefield = (request.source?.effects ?? []).some((e) => e.type === "returnFromGraveyard" && e.to === "battlefield");
    if (cls === "neutral" && !returnsFromYard) return this.rngPick(variants);
    // S50 (book 89, Flametongue Kavu): a harmful NUMERIC damage aims at the best creature it KILLS before the most
    // valuable one it only wounds; and when every legal target is our own (an empty table across), at the one that
    // survives it, else the one we lose least by.
    // Book 181 (Corontzasol): "damage equal to its power" is a number once the source is found on the battlefield.
    const srcPower = this.profile.off?.includes("powermode") || !request.source ? 0 : Math.max(0, view.battlefield.find((o) => o.controller === view.you && o.cardId === request.source!.cardId)?.power ?? 0);
    const dmgAmount = (request.source?.effects ?? []).reduce((n, e) => n + (e.type === "damage" && "target" in e && e.target !== undefined ? (typeof e.amount === "number" ? e.amount : (e.amount as { ref?: string }).ref === "sourcePower" ? srcPower : 0) : 0), 0);
    const diesTo = (id: string) => { const o = view.battlefield.find((b) => b.id === id); return !!o && o.toughness !== null && dmgAmount > 0 && dmgAmount >= o.toughness - o.damage; };
    const allOurs = cls === "harmful" && variants.every((a) => ((a as { targets?: { kind: string; id?: string }[] }).targets ?? []).every((t) => t.kind === "object" && view.battlefield.some((b) => b.id === t.id && b.controller === view.you)));
    if (allOurs && dmgAmount > 0) {
      const loss = (a: Action) => ((a as { targets?: { id?: string }[] }).targets ?? []).reduce((n, t) => n + (t.id && diesTo(t.id) ? this.boardValue(view, t.id) : 0), 0);
      return [...variants].sort((a, b) => loss(a) - loss(b))[0]!;
    }
    // Book 134 (S65, Chris: two Tidewalls' triggers both returned the same Doom Blade — the second fizzled): a target one of
    // OUR own pending items already points at is a second shot at the same thing — a return or a harm — taken last. Off: "distinctreturn".
    const taken = this.profile.off?.includes("distinctreturn") || !(returnsFromYard || cls === "harmful") ? new Set<string>() : new Set(view.stack.filter((it) => it.controller === view.you).flatMap((it) => ((it as { targets?: { kind: string; id?: string }[] }).targets ?? []).filter((t) => t.kind === "object" && t.id).map((t) => t.id!)));
    const score = (a: Action): number => {
      const ts = (a as { targets?: { kind: string; id?: string }[] }).targets ?? [];
      let s = 0;
      for (const t of ts) if (t.kind === "object" && t.id && taken.has(t.id)) s -= 1000;
      for (const t of ts) {
        if (t.kind === "object" && t.id) s += this.boardValue(view, t.id);
        if (t.kind === "object" && t.id && cls === "harmful" && dmgAmount > 0 && diesTo(t.id)) s += 100; // a kill before a wound
        // S32 (the Escort's ETB): a HELPFUL effect goes to the creature UNDER FIRE first — the one an
        // opponent's stack item is aimed at (the save is the point of the flash).
        if (t.kind === "object" && t.id && cls === "helpful" && this.creatureIsDoomed(view, t.id)) s += 10;
        // S46 (Vitalist — the brief's Part 3): +1/+1 counters go on the best EVASIVE creature we control (flying,
        // trample), else the best body; never the opponent's (preferSide keeps the helpful effect on our side).
        if (t.kind === "object" && t.id && cls === "helpful" && (request.source?.effects ?? []).some((e) => e.type === "addCounters" && e.kind === "+1/+1")) {
          const o = view.battlefield.find((b) => b.id === t.id);
          if (o && o.controller === view.you && (o.keywords.includes("flying") || o.keywords.includes("trample"))) s += 3;
          // Post-S71a (Chris: "get the most valuable creatures out of Pyroclasm/Flametongue Kavu range"; his Snakes put 6% of
          // Rage Cobra's counters on the Cobra, the AI 41%, building a 30/30 for one Doom Blade): counters that lift a body
          // out of the reach of the opponent's damage (any numeric damage in their list) are worth the body again; once
          // out of reach, the next ones go elsewhere. A count the stack does not state ("that many") reads as one. Off: "counterreach".
          if (o && o.controller === view.you && o.toughness !== null && !this.profile.off?.includes("counterreach")) {
            const n = (request.source?.effects ?? []).reduce((m, e) => (e.type === "addCounters" && e.kind === "+1/+1" ? Math.max(m, typeof e.count === "number" ? e.count : 1) : m), 0);
            const t = o.toughness - o.damage;
            const reach = this.damageReach();
            if (reach.some((d) => t <= d && d < t + n)) s += this.boardValue(view, o.id);
            else if (reach.length > 0 && t > reach[reach.length - 1]!) s -= 0.75 * this.boardValue(view, o.id); // already past all of it: the counter adds attack only, the lift saves a card
            // Book 197 (`counterspread` — Chris's Bant Flash Snakes final, game one: 48 counters on one Rage Cobra, 50/50
            // behind a single deathtouch blocker, where "a board of 6/6s" would have won; all 79 triggers of the run went
            // onto the pilot's largest creature): a creature that already out-sizes every creature across the table — its
            // power kills each, none kills it by size — gains nothing more from a counter, and neither does a defender;
            // the counter goes to the best creature that is not there yet, and when all are, to the smallest (evasion first).
            else if (!this.profile.off?.includes("counterspread") && o.power !== null) {
              const theirs = view.battlefield.filter((b) => b.controller !== view.you && b.power !== null && b.toughness !== null);
              const done = o.keywords.includes("defender") || (o.power >= Math.max(0, ...theirs.map((b) => b.toughness! - b.damage)) && t > Math.max(0, ...theirs.map((b) => b.power!)));
              if (done && this.counterTrickTarget(view, n) !== o.id) s -= this.boardValue(view, o.id) + 0.01 * o.power; // (book 187's combat counter still lands where it was tapped for)
            }
          }
        }
        // S36 (book 53, the Angel of the Ruins): a HARMFUL effect on an opponent's aura that sits on OUR creature
        // is worth the creature it holds (Control Magic, Pacifism) — before their other artifacts and enchantments.
        if (t.kind === "object" && t.id && cls === "harmful") {
          const o = view.battlefield.find((b) => b.id === t.id);
          const host = o?.attachedTo ? view.battlefield.find((b) => b.id === o.attachedTo) : undefined;
          if (o && o.controller !== view.you && host && host.controller === view.you) s += this.boardValue(view, host.id);
        }
        // S28 (Unearth): a GRAVEYARD target is worth its card — the best MV≤3 body comes back.
        if (t.kind === "object" && t.id && !view.battlefield.some((o) => o.id === t.id)) {
          const g = view.graveyardObjects[view.you].find((o) => o.objectId === t.id) ?? view.graveyardObjects[(1 - view.you) as 0 | 1].find((o) => o.objectId === t.id); // S40: the Reeve reaches either yard
          const gd = g ? this.def(g.cardId) : undefined;
          // S45 (the Tidewall): a SPELL back to hand is worth its mana value, a counter half again — the dearest comes back.
          if (gd && (gd.types.includes("Instant") || gd.types.includes("Sorcery"))) s += manaValue(parseManaCost(gd.manaCost)) + (gd.spellEffect?.some((e) => e.type === "counter") ? 0.5 : 0)
            + (!returnsToBattlefield && !this.profile.off?.includes("yardmode") && gd.spellEffect?.some((e) => e.type === "extraTurn") ? 50 : 0); // book 178: the extra turn comes back first
          // Post-S65 (R-114): an Aura back to the battlefield is worth its best host (nothing, without one).
          else if (gd && returnsToBattlefield && (gd.subtypes ?? []).includes("Aura")) s += this.auraReturnWorth(view, gd.id);
          else s += reanimationWorth(gd) + (returnsToBattlefield ? this.loopWorth(view, gd, t.id) : 0); // S31: the one valuation (evaluator.reanimationWorth); book 99: the loop
        }
        if (t.kind === "player") s += 2; // face is worth a couple of mana units
        const side = targetSide(view, t as never);
        if (side === null) continue;
      }
      return s;
    };
    return [...variants].sort((a, b) => score(b) - score(a))[0]!;
  }

  private rngPick<T>(items: readonly T[]): T {
    return items[this.rng.int(items.length, "pick")]!;
  }
}
