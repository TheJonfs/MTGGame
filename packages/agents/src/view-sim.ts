import { cardColors, parseManaCost, manaValue, type CardDef, type Effect, type ResolvedTarget } from "@shandalar/cards";
import type { Action, GameView } from "@shandalar/engine";
import { classifyEffects, effectsForAction } from "./effect-classification.js";
import { viewAbilityAt } from "./granted-view.js";
import { DEFAULT_CONSTANTS, legendLoopWorth, millPerDamage, millValue, objectValue, reanimationWorth, type EvalConstants } from "./evaluator.js";

/**
 * View-level action prediction (S8 brief Part 2): apply an action's visible
 * consequences to a copy of the view so the evaluator can score the result.
 * Only public information moves — no hidden zones are touched, no engine
 * rules re-implemented (deaths here are the plain lethal-damage check; the
 * real engine remains the arbiter in actual play). Anything not predictable
 * contributes through `adjustment` instead (counterspells, pumps, steals).
 */

export interface Prediction {
  view: GameView;
  /** Score delta for consequences the view copy can't express, in mana units. */
  adjustment: number;
  /** True when the action visibly changed nothing (friction applies). */
  unchanged: boolean;
}

/** Hand-rolled deep copy — GameView is plain data and structuredClone was
 * the single hottest call in priority scoring (S9 Part 0.2 perf pass). */
function clone(view: GameView): GameView {
  return {
    ...view,
    life: [view.life[0], view.life[1]],
    librarySizes: [view.librarySizes[0], view.librarySizes[1]], // S16: mill mutates it
    hand: view.hand.map((c) => ({ ...c })),
    combat: {
      attackers: [...view.combat.attackers],
      blocks: view.combat.blocks.map((b) => ({ ...b })),
    },
    battlefield: view.battlefield.map((o) => ({ ...o, keywords: [...o.keywords] })),
    stack: view.stack.map((s) => ({ ...s })),
    graveyards: [[...view.graveyards[0]], [...view.graveyards[1]]],
    // post-S54: the Skeleton's predicted return removed its card from the CALLER's list (the tuple was shared) — every
    // action scored after it in the same decision read a graveyard without it
    graveyardObjects: [[...view.graveyardObjects[0]], [...view.graveyardObjects[1]]],
  };
}

/** Post-S70 (R-123, Molten Rain): what a removal took — its card and controller — so a later clause of the same
 * resolution reads the object as it last existed (CR 608.2h). Object ids are never reused, so the map is safe across
 * copies; it is cleared past a bound. */
const lastKnown = new Map<string, { cardId: string; controller: 0 | 1 }>();
/**
 * Post-S71a (R-129, Discontinuous Flash — book 167): "exile target permanent, then return it to the battlefield under its
 * owner's control", priced as the board it leaves. A token is gone (CR 111.8): theirs is removal, ours a loss. A stolen
 * permanent goes home — ours back (little if it was only borrowed until end of turn: it was coming home), theirs given back.
 * The returned object is new (400.7): its Auras fall off (each Aura's controller loses it), its enters trigger fires again
 * (good for its owner), it leaves combat (their attacker deals nothing), it returns untapped (ours a blocker on their turn;
 * theirs a blocker too) and summoning sick (ours cannot attack this turn), and a spell of theirs aimed at it loses its
 * target (608.2b — the save). Mutates the view: the object changes hands or leaves.
 */
function ownerBlinkValue(view: GameView, defs: Map<string, CardDef>, constants: EvalConstants, me: 0 | 1, o: GameView["battlefield"][number] | undefined): number {
  if (!o) return 0;
  const val = objectValue(defs, o, constants);
  const before = o.controller;
  if (o.token) { removeObject(view, o.id); return before === me ? -val : val; }
  const owner = o.owner ?? o.controller;
  let v = 0;
  if (owner !== before) v += (owner === me ? 1 : -1) * (o.controlUntilEndOfTurn ? 0.5 : 2 * val);
  const sign = owner === me ? 1 : -1;
  const d = defs.get(o.cardId);
  if ((d?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD")) v += sign * 0.8;
  for (const a of view.battlefield) if (a.attachedTo === o.id) v += a.controller === me ? -1.0 : 1.0;
  v -= sign * 0.5 * ((o.counters?.["+1/+1"] ?? 0) - (o.counters?.["-1/-1"] ?? 0)); // its counters go (400.7)
  // the save: a spell or ability of theirs aimed at one of ours fizzles
  if (before === me && view.stack.some((it) => it.controller !== me && (it.targets ?? []).some((t) => t.kind === "object" && t.id === o.id))) v += val;
  const theirTurn = view.activePlayer !== me, creature = o.power !== null;
  // their attacker leaves combat: what it would have dealt
  if (creature && before !== me && view.combat.attackers.includes(o.id)) v += 0.6 * Math.max(0, o.power ?? 0);
  if (creature && o.tapped) v += sign * (theirTurn && view.combat.attackers.length > 0 && view.combat.blocks.length === 0 ? 0.6 : 0.2);
  if (!creature && o.tapped && (d?.types ?? []).includes("Land") && owner === me) v += 0.2; // a tapped land of ours untaps
  // concern 41: their creature returns fresh — its damage healed — so with nothing else at stake a land of ours is the cantrip's target
  if (creature && before !== me && owner !== me) v -= 0.1 + (o.damage > 0 ? 0.3 : 0);
  if (creature && owner === me && !theirTurn && !o.summoningSick && (view.step === "UPKEEP" || view.step === "DRAW" || view.step === "MAIN1" || view.step === "BEGIN_COMBAT")) v -= 0.5; // it cannot attack this turn
  for (const a of view.battlefield) if (a.attachedTo === o.id) a.attachedTo = null;
  removeObject(view, o.id);
  const { counters: _c, owner: _o, controlUntilEndOfTurn: _u, summoningSick: _s, ...rest } = o;
  view.battlefield.push({ ...rest, controller: owner as 0 | 1, tapped: false, damage: 0, ...(creature ? { summoningSick: true } : {}) });
  return v;
}

/**
 * Book 168 (post-S71a, Chris's {R/W}{R/W} flash Aura: double strike at −1/−0 or −1/−1): an Aura that grants keywords and
 * shrinks its host, priced as the host would stand. A host the shrink kills (an X/1 under −1/−1) is removal on theirs and a
 * card and a body thrown away on ours. Otherwise, on ours: the host's value after less before (objectValue), plus double
 * strike's second hit (0.4 a point of power — the evaluator's keyword bonus is flat), plus the fight it changes when blocks
 * are final (CR 510.4: a first striker that kills is not struck back; 702.4b: double strike deals in both steps) — the
 * blocker or attacker it now kills and the host it now saves, each at its value; an unblocked attacker's second hit, 0.3 a
 * point. On theirs (a gift), −1.2. Mutates nothing (the statics are the engine's).
 */
function mixedAuraValue(view: GameView, defs: Map<string, CardDef>, constants: EvalConstants, me: 0 | 1, h: GameView["battlefield"][number], effects: Effect[]): number {
  if (h.power === null || h.toughness === null) return 0;
  let dp = 0, dt = 0;
  const kws = new Set(h.keywords);
  for (const e of effects) {
    if (e.type === "modifyPT" && e.scope === "attached") { dp += typeof e.power === "number" ? e.power : 0; dt += typeof e.toughness === "number" ? e.toughness : 0; }
    if (e.type === "grantKeyword" && e.scope === "attached") kws.add(e.keyword);
  }
  const hv = objectValue(defs, h, constants);
  const p = h.power + dp, t = h.toughness + dt;
  if (t <= 0 || h.damage >= t) return h.controller === me ? -hv - 1 : hv; // the shrink kills it (SBA, CR 704.5f/g)
  if (h.controller !== me) return -1.2;
  const after = { ...h, power: p, toughness: t, keywords: [...kws] };
  let v = objectValue(defs, after, constants) - hv;
  const ds = kws.has("double strike") && !h.keywords.includes("double strike");
  if (ds) v += 0.4 * Math.max(0, p);
  const blocksFinal = view.combat.attackers.length > 0 && view.step === "DECLARE_BLOCKERS"; // after first-strike damage, too late for the first hit
  if (!blocksFinal || !ds) return v;
  const first = (o: { keywords: string[] }) => o.keywords.includes("first strike") || o.keywords.includes("double strike");
  /** Does `a` (p, t, first) kill `b` and survive, against `b`'s (power, toughness less damage, first)? */
  const duel = (ap: number, at: number, af: boolean, adbl: boolean, b: GameView["battlefield"][number]) => {
    const bp = b.power ?? 0, bt = (b.toughness ?? 0) - b.damage, bf = first(b), bdt = b.keywords.includes("deathtouch") && bp > 0, adt = kws.has("deathtouch") && ap > 0;
    let aHp = at - h.damage, bHp = bt, aDead = false, bDead = false;
    if (af || bf) { if (af) bHp -= adt ? 999 : ap; if (bf) aHp -= bdt ? 999 : bp; aDead = aHp <= 0; bDead = bHp <= 0; }
    if (!aDead && !bDead) { if (!af || adbl) bHp -= adt ? 999 : ap; if (!bf || b.keywords.includes("double strike")) aHp -= bdt ? 999 : bp; aDead = aHp <= 0; bDead = bHp <= 0; }
    else if (!aDead && bDead) { /* struck down first: no damage back */ }
    else if (aDead && !bDead) { /* we died first */ }
    return { kills: bDead, dies: aDead };
  };
  const oppIds = h.controller === view.activePlayer
    ? view.combat.blocks.filter((b) => b.attacker === h.id).map((b) => b.blocker)
    : view.combat.blocks.filter((b) => b.blocker === h.id).map((b) => b.attacker);
  if (h.controller === view.activePlayer && view.combat.attackers.includes(h.id) && oppIds.length === 0) return v + 0.3 * Math.max(0, p);
  if (oppIds.length !== 1) return v;
  const b = view.battlefield.find((o) => o.id === oppIds[0]);
  if (!b || b.power === null) return v;
  const was = duel(h.power, h.toughness, first(h), h.keywords.includes("double strike"), b);
  const now = duel(p, t, true, true, b);
  return v + (Number(now.kills) - Number(was.kills)) * objectValue(defs, b, constants) + (Number(was.dies) - Number(now.dies)) * hv;
}

/** Post-S71a (concern 37): a creature whose damage taken comes back (R-128) — "self" (to its controller, Jackal Pup's shape) or
 * "each" (to each player, Daunting Terror's); undefined for the rest. */
function recoilKind(defs: Map<string, CardDef>, cardId: string): "self" | "each" | undefined {
  const ref = (e: Effect, to: string) => e.type === "damage" && e.to === to && typeof e.amount === "object" && e.amount !== null && (e.amount as { ref?: string }).ref === "eventDamage";
  for (const a of defs.get(cardId)?.abilities ?? []) {
    if (a.kind !== "triggered" || a.event !== "DEALT_DAMAGE" || !a.effects.some((e) => ref(e, "you"))) continue;
    return a.effects.some((e) => ref(e, "opponent")) ? "each" : "self";
  }
  return undefined;
}

/**
 * Post-S77 (R-137, Wash Out): the colour to name for "return all permanents of the colour of your choice", and what the
 * return is worth beyond the material the view shows leaving. By swing: a permanent of theirs counts its value — whole
 * if a token (it is gone, CR 111.7), half if a card (they recast it: the single bounce's price) — and one of ours counts
 * against, the same way. The best colour; ties to the earlier in W U B R G. A swing of 0 or less means nothing to gain.
 */
export function bounceColorChoice(view: GameView, defs: Map<string, CardDef>, constants: EvalConstants, me: number): { color: "W" | "U" | "B" | "R" | "G"; swing: number } {
  let best: { color: "W" | "U" | "B" | "R" | "G"; swing: number } = { color: "W", swing: -Infinity };
  for (const color of ["W", "U", "B", "R", "G"] as const) {
    let swing = 0;
    for (const o of view.battlefield) {
      const d = defs.get(o.cardId);
      if (!d || !cardColors(d).includes(color)) continue;
      const worth = (d.isTokenDef ? 1 : 0.5) * objectValue(defs, o, constants);
      swing += o.controller === me ? -worth : worth;
    }
    if (swing > best.swing) best = { color, swing };
  }
  return best;
}

function removeObject(view: GameView, id: string): void {
  const gone = view.battlefield.find((o) => o.id === id);
  if (gone) { if (lastKnown.size > 4096) lastKnown.clear(); lastKnown.set(id, { cardId: gone.cardId, controller: gone.controller as 0 | 1 }); }
  view.battlefield = view.battlefield.filter((o) => o.id !== id);
  if (gone && simDefs) revertStatics(view, gone, simDefs);
  // Book 174 (R-130, the Banishing Cleric): what it held in exile comes back to its owner as it leaves (CR 610.3c) — so
  // removing a Banisher is priced as handing the card back, not as killing a 2/2. A returning Aura's host choice is not
  // modelled (it stays out of the prediction); everything else returns fresh: untapped, a creature summoning-sick.
  for (const h of simOff.includes("heldback") ? [] : (gone?.holding ?? [])) {
    const d = simDefs?.get(h.cardId);
    if (!d || (d.subtypes ?? []).includes("Aura")) continue;
    const creature = d.types.includes("Creature");
    view.battlefield.push({ id: `pred_${predSeq++}`, cardId: d.id, controller: h.owner, tapped: false, damage: 0, attachedTo: null,
      power: creature ? (d.power ?? 0) : null, toughness: creature ? (d.toughness ?? 0) : null, keywords: [...(d.keywords ?? [])], ...(creature ? { summoningSick: true } : {}) });
  }
}
/** Book 174 (R-131, Nyxathid): an entering creature's P/T after its own hand-count static (−1/−1 for each card in the
 * chosen player's hand) — the printed 7/7 is a 0/0 into a full hand. `me` is the caster; `handAfter` its hand once the
 * spell has left it. Other self statics keep the printed numbers (unchanged behaviour). */
export function entryPT(d: CardDef, view: GameView, me: 0 | 1, handAfter: number, defs?: Map<string, CardDef> | null): { power: number; toughness: number; known: boolean } {
  let p = d.power ?? 0, t = d.toughness ?? 0, known = true;
  for (const a of d.abilities ?? []) {
    if (a.kind !== "static") continue;
    for (const e of a.effects) {
      if (e.type !== "modifyPT" || e.scope !== "self") continue;
      const read = (v: unknown): number => {
        if (typeof v === "number") return v;
        const r = v as { ref?: string; who?: string; times?: number };
        // S73a: a count of permanents (Dungrove Elder's Forests) is read off the view; book 174 read it as zero and
        // dropped the Elder, printed 0/0, from every predicted board. A reference not read here leaves the size unknown.
        if (r?.ref === "count") {
          const q = (v as { predicate?: { subtype?: string; cardType?: string; controller?: string } }).predicate ?? {};
          if (!defs || Object.keys(q).some((k) => k !== "subtype" && k !== "cardType" && k !== "controller")) { known = false; return 0; }
          return view.battlefield.filter((o) => {
            const od = defs.get(o.cardId);
            return !!od && (q.controller === undefined || (q.controller === "you") === (o.controller === me)) && (!q.subtype || (od.subtypes ?? []).includes(q.subtype)) && (!q.cardType || od.types.includes(q.cardType as never));
          }).length * (r.times ?? 1);
        }
        if (r?.ref !== "handCount") { known = false; return 0; }
        const n = r.who === "you" ? handAfter : view.you === me ? view.opponentHandCount : view.hand.length; // "chosen"/"opponent": the caster's opponent
        return n * (r.times ?? 1);
      };
      p += read(e.power); t += read(e.toughness);
    }
  }
  return { power: p, toughness: t, known };
}
/**
 * Post-S69 (Chris: the pilot's Massacres killed 26 of its own creatures to 15 of theirs): the life the deaths of a
 * batch move through the death payoffs on the battlefield — both sides', the dying ones' included (they see the batch
 * they die in, CR 603.10a). A DIES trigger of `source: "any"` (or "self", for a payoff that is itself dying) on a
 * creature of the side its `controller` names: `loseLife` at a target or each opponent drains its controller's
 * opponent; `gainLife` for you gains its controller. Read before the dying leave. Exposed for the books.
 */
export function deathPayoffs(view: GameView, dying: readonly GameView["battlefield"][number][], defs: Map<string, CardDef>): void {
  const ids = new Set(dying.map((o) => o.id));
  for (const src of view.battlefield) {
    for (const a of defs.get(src.cardId)?.abilities ?? []) {
      if (a.kind !== "triggered" || a.event !== "DIES") continue;
      const c = (a.condition ?? {}) as { source?: string; controller?: string; type?: string[] };
      const n = dying.filter((o) => {
        if ((c.source ?? "self") === "self") return o.id === src.id;
        if (c.type && !c.type.includes("Creature")) return false;
        if (o.power === null) return false;
        return c.controller === "you" ? o.controller === src.controller : c.controller === "opponent" ? o.controller !== src.controller : true;
      }).length;
      if (n === 0 || ((c.source ?? "self") === "self" && !ids.has(src.id))) continue;
      const foe = (1 - src.controller) as 0 | 1;
      for (const e of a.effects) {
        const x = e as { type: string; amount?: unknown; who?: string };
        if (typeof x.amount !== "number") continue;
        if (x.type === "loseLife" && (x.who === "target" || x.who === "opponent")) view.life[foe] -= n * x.amount;
        if (x.type === "gainLife" && x.who === "you") view.life[src.controller] += n * x.amount;
      }
    }
  }
}
/** The defs of the prediction in progress (set by predictAction) — removeObject reads the removed permanent's statics. */
let simDefs: Map<string, CardDef> | null = null;
/** Book 174: the prediction's `off` switches (heldback, nyxsize). */
let simOff: readonly string[] = [];
/** Book 175 (R-132, the Order Druid): the card ids the predicting player's library still holds — its decklist less what
 * it can see (hand, its permanents, its graveyard) — set by the agent before it scores; null when unknown. */
let simLibrary: readonly string[] | null = null;
export function setSimLibrary(cards: readonly string[] | null): void { simLibrary = cards; }
/** Book 217 (`bribery` — post-S80): the opponent's list, for a search of THEIR library (R-143); null when it is not known. */
let simTheirLibrary: readonly string[] | null = null;
export function setSimTheirLibrary(cards: readonly string[] | null): void { simTheirLibrary = cards; }
/** Book 175: the best card a search to the battlefield can find in the predicted library — by the reanimator's body worth. */
export function bestSearchFind(e: { predicate: string; color?: string; monocolored?: true; manaValueAtMost?: number }, library: readonly string[], defs: Map<string, CardDef>): CardDef | null {
  let best: CardDef | null = null, bestW = -1;
  for (const id of new Set(library)) {
    const d = defs.get(id);
    if (!d) continue;
    if (e.predicate === "creatureCard" && !d.types.includes("Creature")) continue;
    if (e.predicate !== "creatureCard" && e.predicate !== "anyCard") continue; // lands and subtypes keep the flat credit
    if (e.color) { const cs = cardColors(d); if (!cs.includes(e.color as never) || (e.monocolored && cs.length !== 1)) continue; }
    if (e.manaValueAtMost !== undefined && manaValue(parseManaCost(d.manaCost)) > e.manaValueAtMost) continue;
    const w = reanimationWorth(d);
    if (w > bestW) { best = d; bestW = w; }
  }
  return best;
}
/** Book 96: the credit a removal earns beyond the board it leaves — a GROWING lock's next step (see revertStatics),
 * banked by removeObject and collected by the effect loops. */
let removalCredit = 0;
const takeRemovalCredit = (): number => { const c = removalCredit; removalCredit = 0; return c; };
/** Book 96 (Chris: the field burned its removal on anything but Clio, whose depth counters locked its whole board):
 * the view's P/T are LIVE, so a permanent removed in a prediction left its static P/T effects on everything else —
 * killing Clio looked like killing any 2/4. Its statics are undone on the creatures that remain: an anthem's bonus
 * leaves its controller's creatures, a debuff leaves the opponent's (Clio: −1/−0 a depth counter, read off the view's
 * counters). Shape-keyed on the static modifyPT's scope; literal amounts and counters-on-self. */
/** Book 172: `sign` +1 applies the statics (a permanent arriving under its controller), −1 reverts them (leaving — the
 * book 96 removal, which alone earns the growing lock's removal credit). */
function revertStatics(view: GameView, gone: GameView["battlefield"][number], defs: Map<string, CardDef>, sign: 1 | -1 = -1): void {
  for (const a of defs.get(gone.cardId)?.abilities ?? []) {
    if (a.kind !== "static") continue;
    for (const e of a.effects) {
      if (e.type !== "modifyPT") continue;
      const scope = (e as { scope?: string }).scope;
      if (scope !== "creaturesYouControl" && scope !== "creaturesYouDontControl" && scope !== "allCreatures") continue;
      const amt = (v: unknown): number | null => typeof v === "number" ? v : v && typeof v === "object" && (v as { ref?: string }).ref === "countersOnSelf" ? (gone.counters?.[(v as { kind: string }).kind] ?? 0) * ((v as { times?: number }).times ?? 1) : null;
      const p = amt(e.power), t = amt(e.toughness);
      if (p === null || t === null) continue; // a count-scaled lord: left as it stands
      const x = e as { subtype?: string; other?: boolean; withKeyword?: string; withoutKeyword?: string };
      // a lock that GROWS — its counters added to itself at every end step (Clio's depth) — would take one more point
      // from each creature it covers next turn: removing it saves that too (0.4 a point, the P/T rate)
      const ref = (v: unknown) => (v && typeof v === "object" && (v as { ref?: string }).ref === "countersOnSelf" ? (v as { kind: string; times?: number }) : null);
      const grows = (r: { kind: string } | null) => !!r && (defs.get(gone.cardId)?.abilities ?? []).some((ab) => ab.kind === "triggered" && ab.event === "END_STEP" && ab.effects.some((f) => f.type === "addCounters" && (f as { kind?: string }).kind === r.kind && (f as { scope?: string }).scope === "self"));
      const growP = grows(ref(e.power)) ? Math.abs(ref(e.power)!.times ?? 1) : 0;
      for (const o of view.battlefield) {
        if (o.power === null || o.toughness === null) continue;
        if (scope === "creaturesYouControl" && o.controller !== gone.controller) continue;
        if (scope === "creaturesYouDontControl" && o.controller === gone.controller) continue;
        if (x.subtype && !(defs.get(o.cardId)?.subtypes ?? []).includes(x.subtype)) continue;
        if (x.withKeyword && !o.keywords.includes(x.withKeyword)) continue;
        if (x.withoutKeyword && o.keywords.includes(x.withoutKeyword)) continue;
        o.power += sign * p; o.toughness += sign * t;
        if (sign < 0 && growP && p < 0 === (o.controller !== gone.controller)) removalCredit += 0.4 * growP; // only a lock on the remover's side is a saving
      }
    }
  }
}

/** Book 172 (`exchangestatic` — Chris's Grand Prix: his Correspondence took Clio and the lock turned on her owner; the
 * pilot's took a Vampire Nighthawk in 11 of 12 casts): what an exchange does through the swapped permanents' statics —
 * a lord or a lock leaves one side's creatures and covers the other's. The board after the swap with the statics
 * reverted and re-applied under the new controllers, against the same swap with them left as they stood: each
 * creature's change in worth, ours added and theirs taken away. Zero for permanents without such statics. */
export function exchangeStaticsGain(view: GameView, aId: string, bId: string, defs: Map<string, CardDef>, constants: EvalConstants): number {
  if (constants.off?.includes("exchangestatic")) return 0;
  const me = view.you;
  const swapped = (withStatics: boolean): GameView => {
    const v = clone(view);
    const a = v.battlefield.find((o) => o.id === aId)!, b = v.battlefield.find((o) => o.id === bId)!;
    if (withStatics) { revertStatics(v, a, defs, -1); revertStatics(v, b, defs, -1); }
    const ca = a.controller; a.controller = b.controller; b.controller = ca;
    if (withStatics) { revertStatics(v, a, defs, 1); revertStatics(v, b, defs, 1); }
    return v;
  };
  const credit = removalCredit;
  const worth = (v: GameView) => v.battlefield.reduce((n, o) => n + (o.power === null ? 0 : (o.controller === me ? 1 : -1) * objectValue(defs, o, constants)), 0);
  const gain = worth(swapped(true)) - worth(swapped(false));
  removalCredit = credit;
  return gain;
}

let predSeq = 0;

/** Post-S71a (book 165): the worth of the card an exchange spends — a swap must gain more than this to be cast. */
const EXCHANGE_CARD_WORTH = 1;

export function predictAction(
  view: GameView,
  action: Action,
  defs: Map<string, CardDef>,
  constants: EvalConstants = DEFAULT_CONSTANTS,
): Prediction {
  const me = view.you;
  const next = clone(view);
  let adjustment = 0;
  simDefs = defs; // book 96: removeObject undoes a removed permanent's statics
  simOff = constants.off ?? []; // book 174's switches

  const def = (cardId: string) => defs.get(cardId);

  if (action.type === "playLand") {
    const card = view.hand.find((c) => c.objectId === action.objectId);
    next.hand = next.hand.filter((c) => c.objectId !== action.objectId);
    if (card) {
      next.battlefield.push({
        id: action.objectId, cardId: card.cardId, controller: me, tapped: false,
        damage: 0, attachedTo: null, power: null, toughness: null, keywords: [],
      });
    }
    // A land's mana access is worth more than its standing objectValue says.
    adjustment += 0.8;
    return { view: next, adjustment, unchanged: false };
  }

  if (action.type !== "castSpell" && action.type !== "activateAbility") {
    return { view, adjustment: 0, unchanged: true };
  }

  const targets: ResolvedTarget[] = action.targets ?? [];
  const x = action.x ?? 0;

  if (action.type === "castSpell") {
    const card = view.hand.find((c) => c.objectId === action.objectId);
    const d = card ? def(card.cardId) : undefined;
    next.hand = next.hand.filter((c) => c.objectId !== action.objectId);
    if (!d) return { view: next, adjustment: 0.2, unchanged: false };
    adjustment += spellCastDraws(view, d, defs); // S40 (Ovna): the cast itself draws
    if (!simOff.includes("spellchain")) spellCastPayoffs(next, d, defs, me); // book 203: and makes what our payoffs make of it
    // A7 (S17): an additional sacrifice cost spends our cheapest matching creature (the engine asks
    // later; sacrificeChoice picks the lowest value) — Goblin Grenade is priced net of the Goblin.
    if (d.additionalCost?.sacrifice) removeCheapestMatching(next, me, d.additionalCost.sacrifice.predicate, defs, constants);

    const isPermanent = d.types.some((t) => ["Creature", "Artifact", "Enchantment"].includes(t));
    const isAura = d.subtypes?.includes("Aura") ?? false;
    if (isPermanent && !isAura) {
      // S29 (Part 4, the Sparkwright): a creature that TRIGGERS ON OUR SPELLS (Young Pyromancer) is
      // the engine — with fuel in hand it comes down before the cheap spells it feeds (book 40).
      if ((d.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "SPELL_CAST" && a.condition?.controller === "you")) {
        const fuel = next.hand.filter((c) => { const cd = defs.get(c.cardId); return !!cd && (cd.types.includes("Instant") || cd.types.includes("Sorcery")); }).length;
        adjustment += Math.min(1.2, 0.4 * fuel);
      }
      // Deploy playtest r1 (Chris: a Phyrexian Rager cast at 1 life killed its caster): a mandatory
      // ETB that costs US life (loseLife you / damage to you) is paid in the prediction, so the
      // evaluator's lethal floor (-1000 at life ≤ 0) prices the suicide (book 34).
      for (const a of d.abilities ?? []) {
        if (a.kind !== "triggered" || a.event !== "ENTERS_BATTLEFIELD" || a.optional) continue;
        if (a.condition && "source" in a.condition && a.condition.source !== "self") continue;
        for (const e of a.effects) {
          if (e.type === "loseLife" && e.who === "you" && typeof e.amount === "number") next.life[me] -= e.amount;
          if (e.type === "damage" && e.to === "you" && typeof e.amount === "number") next.life[me] -= e.amount;
        }
      }
      // S31 (R-094, Artisan of Kozilek): a "when you cast" trigger that returns a creature card from
      // our graveyard is worth the best creature there (the Unearth valuation) — the cast IS a Zombify.
      if ((d.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "SPELL_CAST" && a.zone === "stack" && a.effects.some((e) => e.type === "returnFromGraveyard" && e.to === "battlefield"))) {
        let best = 0;
        for (const id of view.graveyards[me] ?? []) best = Math.max(best, reanimationWorth(defs.get(id)));
        adjustment += best;
      }
      // S32 (ADR-109, Plumecreed Escort — book 49): a creature whose ETB grants HEXPROOF to a creature
      // we control is a save when an opponent's stack item is aimed at one of ours — worth the
      // threatened creature (the removal fizzles); the biggest one under fire.
      const savesEtb = (d.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && a.effects.some((e) => e.type === "grantKeyword" && (e.keyword === "hexproof" || e.keyword === "shroud") && e.target !== undefined));
      if (savesEtb) {
        let saved = 0;
        for (const it of view.stack) {
          if (it.controller === me) continue;
          for (const t of it.targets ?? []) {
            if (t.kind !== "object") continue;
            const o = view.battlefield.find((b) => b.id === t.id && b.controller === me);
            if (o) saved = Math.max(saved, objectValue(defs, o, constants));
          }
        }
        adjustment += saved;
      }
      // S28 (ADR-096, the turn-one flower): a permanent that GROWS LAWS (a `createLaw` trigger — the
      // Manafleur's engine) is worth a petal a turn on top of its body; without this the master
      // priced Faerie Formation a hair above the flower and bloomed a turn late (heart-sim, seed 510).
      if ((d.abilities ?? []).some((a) => a.kind === "triggered" && a.effects.some((e) => e.type === "createLaw"))) adjustment += 2.5;
      // Book 174: a hand-count creature enters at its live size, and a 0-toughness one dies on arrival (CR 704.5f).
      // (S73a: a size the prediction cannot read keeps its body, and the switch restores the old push whole.)
      const ept = simOff.includes("nyxsize") ? { power: d.power ?? 0, toughness: d.toughness ?? 0, known: false } : entryPT(d, view, me as 0 | 1, view.hand.length - 1, defs);
      if (!d.types.includes("Creature") || ept.toughness > 0 || !ept.known) next.battlefield.push({
        id: `pred_${predSeq++}`, cardId: d.id, controller: me, tapped: false, damage: 0,
        attachedTo: null,
        power: d.types.includes("Creature") ? ept.power : null,
        toughness: d.types.includes("Creature") ? ept.toughness : null,
        keywords: [...(d.keywords ?? [])],
      });
      // Post-S69 (the Massacre): an enters trigger that shrinks every creature in a scope (−X/−X, X the announced one)
      // is the sweep it is — the deaths and their payoffs, the entering permanent's own among them.
      for (const a of d.abilities ?? []) {
        if (a.kind !== "triggered" || a.event !== "ENTERS_BATTLEFIELD" || a.optional || (a.condition && "source" in a.condition && a.condition.source !== "self")) continue;
        for (const e of a.effects) if (e.type === "modifyPT" && e.target === undefined) adjustment += sweepPT(next, e, x, defs) ?? 0;
      }
      // S9 Part 2b: an ETB trigger that counters a spell (Mystic Snake) is
      // worth the countered spell's mana when an opponent spell is on the
      // stack right now — the flash cast IS the counterspell.
      const etbCounter = (d.abilities ?? []).some(
        (a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && a.effects.some((e) => e.type === "counter"),
      );
      if (etbCounter) {
        const oppSpell = [...view.stack].reverse().find((it) => it.controller !== me && it.kind === "spell");
        if (oppSpell) {
          const sd = defs.get(oppSpell.cardId);
          adjustment += sd ? Math.max(1, manaValue(parseManaCost(sd.manaCost))) : 1;
        }
      }
      return { view: next, adjustment, unchanged: false };
    }
    if (isAura) {
      // The aura's payload lands on the host: harmful on theirs neutralizes
      // most of the host; helpful on ours adds a little. (Steal auras —
      // gainControl — effectively transfer the whole host.)
      const host = targets[0];
      const hostObj = host?.kind === "object" ? view.battlefield.find((o) => o.id === host.id) : undefined;
      const effects = (d.abilities ?? []).flatMap((a) => ("effects" in a ? (a.effects as Effect[]) : []));
      const cls = classifyEffects(effects);
      // S56 (Protocol, R-105): a steal CONDITIONAL on the host's power ("as long as its power is 0 or less") is a steal
      // only on a host the Aura's own shrink brings that low; on any other it is the shrink alone.
      const condSteal = (d.abilities ?? []).find((a) => a.kind === "static" && a.condition?.value.ref === "attachedPower" && a.condition.atMost !== undefined && a.effects.some((e) => e.type === "gainControl"));
      const shrink = effects.reduce((n, e) => n + (e.type === "modifyPT" && e.scope === "attached" && typeof e.power === "number" ? e.power : 0), 0);
      const condHolds = !!condSteal && !!hostObj && hostObj.power !== null && hostObj.power + shrink <= (condSteal.kind === "static" ? condSteal.condition!.atMost! : 0);
      const steals = condSteal ? condHolds : effects.some((e) => e.type === "gainControl");
      // ADR-056: the aura's standing value is ~0 in the evaluator now, so no
      // standing-value patch is needed — self-steal ordering follows from
      // accounting (book of shame verifies).
      // S28 (ADR-098, Spirit Link): a LIFELINK AURA (a DEALS_DAMAGE trigger that gains life) is
      // neutral to rule 8 — priced by the host's power: on our own evasive creature it is a clock's
      // worth of life; on THEIR biggest creature it neutralizes the damage (Chris's neutralizer
      // line) when their biggest out-powers ours. Book 35 pins the fork.
      const lifelinkAura = (d.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "DEALS_DAMAGE" && a.effects.some((e) => e.type === "gainLife"));
      // Deploy playtest r9 (Chris: a second Pacifism on a pacified creature; a Spirit Link on one): what already
      // HANGS on the host. The same aura twice does nothing; any aura on a creature a restrict aura already holds
      // (it can neither attack nor block, so it neither deals damage nor needs neutralizing) does nothing —
      // both score as "unchanged" (strictly below passing, the re-equip rule). Book 54.
      if (hostObj) {
        const hanging = view.battlefield.filter((o) => o.attachedTo === hostObj.id);
        const sameAlready = hanging.some((o) => o.cardId === d.id);
        const restricts = (id: string) => (defs.get(id)?.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "restrict" && e.scope === "attached"));
        const hostRestricted = hanging.some((o) => restricts(o.cardId));
        if (sameAlready || (hostRestricted && !steals)) return { view, adjustment: 0, unchanged: true };
      }
      // Book 168 (post-S71a, Chris's double-strike Aura study): a keyword grant with a debuff is priced as the host would stand.
      const mixed = cls === "neutral" && effects.some((e) => e.type === "grantKeyword" && e.scope === "attached") && effects.some((e) => e.type === "modifyPT" && e.scope === "attached");
      if (hostObj && mixed) adjustment += mixedAuraValue(view, defs, constants, me, hostObj, effects);
      else if (hostObj && lifelinkAura) {
        const power = hostObj.power ?? 0;
        const myBest = Math.max(0, ...view.battlefield.filter((o) => o.controller === me && o.power !== null).map((o) => o.power ?? 0));
        const theirBest = Math.max(0, ...view.battlefield.filter((o) => o.controller !== me && o.power !== null).map((o) => o.power ?? 0));
        if (hostObj.controller === me) adjustment += 0.25 * power + (hostObj.keywords.includes("flying") ? 0.3 : 0);
        else adjustment += theirBest > myBest && power === theirBest ? 0.35 * power + 0.3 : 0.05 * power;
      } else if (hostObj) {
        const hv = objectValue(defs, hostObj);
        // (S56: a conditional steal takes a body with no power left — its abilities and its absence from their side,
        // 1.3; where the condition fails the Aura is its shrink: the share of the host's power it takes, at 0.5)
        if (cls === "harmful" && hostObj.controller !== me) adjustment += condSteal ? (steals ? 1.3 * hv : 0.5 * hv * Math.min(1, -shrink / Math.max(1, hostObj.power ?? 1))) : steals ? 1.6 * hv : 0.7 * hv;
        else if (cls === "helpful" && hostObj.controller === me) {
          adjustment += 1.0;
          // S29 (Part 4, the Wardener / Ysolde): an aura on a HEXPROOF or shroud body is safer than on
          // one that can be answered; Blanchwood Armor is worth the Forests it counts. Book 39.
          if (hostObj.keywords.includes("hexproof") || hostObj.keywords.includes("shroud")) adjustment += 0.6;
          const forestArmor = effects.some((e) => e.type === "modifyPT" && typeof e.power === "object" && e.power !== null && "ref" in e.power && e.power.ref === "count" && e.power.predicate.subtype === "Forest");
          if (forestArmor) adjustment += 0.2 * view.battlefield.filter((o) => o.controller === me && (defs.get(o.cardId)?.subtypes ?? []).includes("Forest")).length;
        }
        // Harmful aura pointed at our own creature: the view can't show the
        // downside, so charge it directly.
        else if (cls === "harmful" && hostObj.controller === me) adjustment -= steals ? 0.2 : 0.7 * hv;
        // S22 playtest r3 (Chris's seed-42 run: a Rancor cast on HIS creature): a
        // helpful aura on an opponent's creature buffs THEIR board and spends our
        // card doing it — the statics don't apply in the copy, so charge it here.
        else if (cls === "helpful" && hostObj.controller !== me) adjustment -= 1.2;
      }
      next.battlefield.push({
        id: `pred_${predSeq++}`, cardId: d.id, controller: me, tapped: false, damage: 0,
        attachedTo: host?.kind === "object" ? host.id : null, power: null, toughness: null, keywords: [],
      });
      return { view: next, adjustment, unchanged: false };
    }
    // Instant/sorcery: apply its effects (A6: the chosen mode's), card leaves hand.
    const effects = d.modes && action.mode !== undefined ? (d.modes[action.mode]?.effects ?? []) : (d.spellEffect ?? []);
    // S40 (R-097, Sacred Helix): the mana spent is the printed cost with the announced X — substituted here
    // (the ref reads 0 in the view), so X for a kill or for lethal prices itself and the life rides along.
    const spent = manaValue(parseManaCost(d.manaCost)) + x * (d.manaCost.match(/\{X\}/g)?.length ?? 0);
    const substituted = JSON.parse(JSON.stringify(effects).replaceAll('{"ref":"manaSpent"}', String(spent))) as Effect[];
    for (const e of substituted) adjustment += applyEffect(next, e, targets, x, defs, constants) + takeRemovalCredit();
    return { view: next, adjustment, unchanged: false };
  }

  // activateAbility — from the battlefield, or (A5, S17) from hand / graveyard.
  const objEntry = view.battlefield.find((o) => o.id === action.objectId);
  const handEntry = view.hand.find((c) => c.objectId === action.objectId);
  const gyEntry = view.graveyardObjects[me].find((c) => c.objectId === action.objectId);
  const cardId = objEntry?.cardId ?? handEntry?.cardId ?? gyEntry?.cardId;
  const d = cardId ? def(cardId) : undefined;
  // A10 word 8 (S22): the index runs over the VIRTUAL list — granted abilities (the Stoker's
  // cycling, the Felidar's tapper) resolve through the view-side mirror of abilitiesOf.
  const ability = viewAbilityAt(view, defs, action.objectId, action.abilityIndex);
  if (!d || !ability || ability.kind !== "activated") return { view, adjustment: 0.1, unchanged: true };

  if (ability.cost.tap) {
    const self = next.battlefield.find((o) => o.id === action.objectId);
    if (self) self.tapped = true;
    adjustment -= 0.15; // tapping out a creature is a real (small) cost
  }
  // S29 (R-092, the Altar): an outlet whose payload reads the sacrificed creature's POWER — predict
  // the chooser's pick (the biggest body when that closes the library, else the cheapest) and price
  // the mill by its power; the ref itself reads 0 in the view.
  let sacrificedPower: number | null = null;
  const readsPower = JSON.stringify(ability.modes ? ability.modes.flatMap((m) => m.effects) : ability.effects).includes('"sacrificedPower"');
  if (ability.cost.sacrifice?.predicate === "self") {
    removeObject(next, action.objectId);
  } else if (ability.cost.sacrifice && readsPower) {
    const cands = next.battlefield.filter((o) => o.controller === me && o.power !== null);
    if (cands.length > 0) {
      const opp = (1 - me) as 0 | 1;
      const biggest = [...cands].sort((a, b) => (b.power ?? 0) - (a.power ?? 0))[0]!;
      const pick = (biggest.power ?? 0) >= (next.librarySizes[opp] ?? 99) ? biggest : [...cands].sort((a, b) => objectValue(defs, a, constants) - objectValue(defs, b, constants))[0]!;
      sacrificedPower = pick.power ?? 0;
      adjustment -= 0.5 * objectValue(defs, pick, constants); // the body is spent (the mill below pays it back when it closes)
      removeObject(next, pick.id);
    }
  } else if (ability.cost.sacrifice?.predicate === "land") {
    // S40 (the Dredger): a land is spent — a tapped one first (the chooser's pick); the spare-land pin decides WHEN.
    const mine = next.battlefield.filter((o) => o.controller === me && (defs.get(o.cardId)?.types ?? []).includes("Land"));
    const spentLand = mine.find((o) => o.tapped) ?? mine[0];
    if (spentLand) removeObject(next, spentLand.id);
    adjustment += 0.4; // the gate admits a SPARE land only — the evaluator's standing land value overcharges it
  } else if (ability.cost.sacrifice) {
    // Aristocrat / Prospector: the cheapest matching creature goes (sacrificeChoice picks it).
    removeCheapestMatching(next, me, ability.cost.sacrifice.predicate, defs, constants);
  }
  if (ability.cost.discardSelf && handEntry) next.hand = next.hand.filter((c) => c.objectId !== action.objectId); // cycling spends the card
  if (ability.cost.discard) next.hand.length = Math.max(0, next.hand.length - ability.cost.discard); // Bouncer: a card from hand
  // S25 (the Witch): a life cost lands in the predicted view — the evaluator's life weight prices
  // the blood; the pin-17 floor (costFloorBlocked) holds the cliff. Worth slightly more than raw
  // life at low totals falls out naturally (the evaluator's race terms read the new total).
  if (ability.cost.life) next.life[me] -= ability.cost.life;
  // S25 (the Cleric): an exile-top cost thins the predicted library — DECKED-adjacent races read it.
  if (ability.cost.exileTop) next.librarySizes[me] = Math.max(0, next.librarySizes[me] - ability.cost.exileTop);
  if (ability.cost.returnToHand) {
    // A10 word 2 (S22): the bounce cost — a land (the Unwinder) leaves play for the hand: real but
    // recoverable tempo. The activation-discipline pin decides WHEN; this prices the WHAT.
    adjustment -= 0.2;
    const mine = next.battlefield.filter((o) => o.controller === me && (defs.get(o.cardId)?.types ?? []).includes("Land"));
    const bounced = mine.find((o) => o.tapped) ?? mine[0]; // the chooser prefers a spent land
    if (bounced) removeObject(next, bounced.id);
  }
  // S30 (Reassembling Skeleton): a graveyard-zone ability that returns ITSELF to the battlefield —
  // the body comes back (tapped): price it as the creature it is.
  if (gyEntry && ability.zone === "graveyard" && ability.effects.some((e) => e.type === "returnFromGraveyard" && e.scope === "self" && e.to === "battlefield")) {
    const tapped = ability.effects.some((e) => e.type === "returnFromGraveyard" && e.tapped === true);
    const back = { id: `pred_${predSeq++}`, cardId: gyEntry.cardId, controller: me, tapped, damage: 0, attachedTo: null, power: d.power ?? 0, toughness: d.toughness ?? 0, keywords: [...(d.keywords ?? [])] };
    next.battlefield.push(back);
    next.graveyardObjects[me] = next.graveyardObjects[me].filter((c) => c.objectId !== action.objectId);
    return { view: next, adjustment: adjustment + 0.2, unchanged: false };
  }
  if (ability.equip) {
    const host = targets[0];
    const equip = view.battlefield.find((o) => o.id === action.objectId);
    if (host?.kind === "object" && equip) {
      if (equip.attachedTo === host.id) {
        return { view, adjustment: 0, unchanged: true }; // re-equip same host: nothing happens
      }
      // Post-S48 (book 86; Chris: the Warhammer passed back and forth until the mana ran out): equipment already on
      // a creature of ours MOVES — the +0.4 below is the worth of attaching, and a move re-attaches nothing new. A
      // move is a play only when it puts the equipment to work this turn: the new host can attack and the old cannot
      // (tapped, or entered this turn). Otherwise it is churn — "unchanged", strictly below passing.
      const oldHost = equip.attachedTo ? view.battlefield.find((o) => o.id === equip.attachedTo && o.controller === me) : undefined;
      if (oldHost) {
        const newHost = view.battlefield.find((o) => o.id === host.id);
        const ready = (o: typeof oldHost | undefined) => !!o && !o.tapped && !o.summoningSick;
        if (!(ready(newHost) && !ready(oldHost) && view.activePlayer === me && view.step === "MAIN1")) return { view, adjustment: 0, unchanged: true };
      }
      const e2 = next.battlefield.find((o) => o.id === action.objectId);
      if (e2) e2.attachedTo = host.id;
      adjustment += oldHost ? 0.1 : 0.4; // statics will land on the host next time the real view arrives
    }
    return { view: next, adjustment, unchanged: false };
  }
  const before = JSON.stringify(next);
  // S29 (R-092, Arc Mage): a modal activation applies its chosen mode's effects.
  const abilityEffects = (ability.modes && action.mode !== undefined ? (ability.modes[action.mode]?.effects ?? []) : ability.effects)
    .map((e) => (sacrificedPower !== null && e.type === "mill" && typeof e.count === "object" && "ref" in e.count && e.count.ref === "sacrificedPower" ? { ...e, count: sacrificedPower } : e));
  for (const e of abilityEffects) adjustment += applyEffect(next, e, targets, x, defs, constants, { creatureSource: !!objEntry && objEntry.power !== null && objEntry.controller === me, ...(objEntry?.toughness != null ? { sourceToughness: objEntry.toughness } : {}) }) + takeRemovalCredit();
  const unchanged = adjustment === 0 && JSON.stringify(next) === before && !ability.cost.tap;
  return { view: next, adjustment, unchanged };
}

/** Remove our cheapest creature matching a sacrifice predicate ("creature" | "creature.subtype:X") from the view copy. */
function removeCheapestMatching(view: GameView, me: number, predicate: string, defs: Map<string, CardDef>, constants: EvalConstants): void {
  const sub = predicate.startsWith("creature.subtype:") ? predicate.slice("creature.subtype:".length) : null;
  const cands = view.battlefield.filter((o) => o.controller === me && o.power !== null && (!sub || (defs.get(o.cardId)?.subtypes ?? []).includes(sub)));
  if (cands.length === 0) return;
  const cheapest = [...cands].sort((a, b) => objectValue(defs, a, constants) - objectValue(defs, b, constants))[0]!;
  removeObject(view, cheapest.id);
}

/** Apply one effect to the view copy; returns the unpredictable-part adjustment. */
/**
 * Post-S69 (Chris's Abzan run; the Massacre's −X/−X and Infest's −2/−2 were a flat 0.2, so X was chosen blind): a
 * shrink of every creature in a scope — `allCreatures`, `creaturesYouControl`, `creaturesYouDontControl` — kills what
 * its toughness reaches (damage counted), through the death payoffs; the survivors are left as they stand (the shrink
 * ends with the turn). Null: not a shrink (a pump, or an amount not read) — the caller's flat credit stands.
 */
function sweepPT(view: GameView, e: Effect, x: number, defs: Map<string, CardDef>): number | null {
  if (e.type !== "modifyPT" || e.target !== undefined) return null;
  const scope = (e as { scope?: string }).scope;
  if (scope !== "allCreatures" && scope !== "creaturesYouControl" && scope !== "creaturesYouDontControl") return null;
  const v = (a: unknown): number | null => typeof a === "number" ? a : a === "X" ? x : a === "-X" ? -x : a && typeof a === "object" && (a as { ref?: string }).ref === "xPaid" ? x * ((a as { times?: number }).times ?? 1) : null;
  const tv = v(e.toughness);
  if (tv === null || tv >= 0) return null;
  const me = view.you;
  const dying = view.battlefield.filter((o) => o.toughness !== null && (scope === "allCreatures" || (scope === "creaturesYouControl") === (o.controller === me)) && o.toughness + tv - o.damage <= 0); // indestructible does not save it (CR 704.5f)
  deathPayoffs(view, dying, defs);
  for (const o of dying) removeObject(view, o.id);
  return 0;
}

/** Post-S70 (R-121, Balance): the view's reading of "how many of `what` this player has above the fewest" — our hand
 * by its cards, theirs by its count; lands by type, creatures by a power. */
export function viewOverFewest(view: GameView, p: 0 | 1, what: "land" | "hand" | "creature", defs: Map<string, CardDef>): number {
  const n = (q: 0 | 1) => what === "hand" ? (q === view.you ? view.hand.length : view.opponentHandCount)
    : view.battlefield.filter((o) => o.controller === q && (what === "land" ? !!defs.get(o.cardId)?.types.includes("Land") : o.power !== null)).length;
  return Math.max(0, n(p) - Math.min(n(0), n(1)));
}

/** Post-S70 (book 153): what the caster's choice of their best spell adds over a random discard (evaluator units; a card
 * in hand weighs 0.18–0.55 by archetype). Their best spell for a random card — about two in five a land — is worth more
 * than the card spent at midrange (0.4), so the replacing discard is cast. */
export const CASTER_PICK_WORTH = 0.6;

function applyEffect(
  view: GameView,
  e: Effect,
  targets: ResolvedTarget[],
  x: number,
  defs: Map<string, CardDef>,
  constants: EvalConstants,
  /** S31: the effect's source is a creature we control (an Arc Mage ping) — the Traumatizer's trigger rides it.
   * Post-S72 (R-133): `sourceToughness` — the activating creature's toughness, for "X is this creature's toughness". */
  opts: { creatureSource?: boolean; sourceToughness?: number } = {},
): number {
  const me = view.you;
  const opp = me === 0 ? 1 : 0;
  // Post-S65 (R-112, Foxglove Dose): a clause conditioned on its target's power reads the PREDICTED power — after the
  // effects before it in the copy (the pump), as the engine reads it live. (The subtype/cardType `if` stays unread here.)
  if (e.if?.powerAtLeast !== undefined) {
    const t = targets[e.if.target], o = t?.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined;
    if (!o || o.power === null || o.power < e.if.powerAtLeast) return 0;
  }
  // R-123 (Molten Rain): the target as it last existed — on the battlefield still, or what the removal before took.
  const lastOf = (i: number) => { const t = targets[i]; if (t?.kind !== "object") return undefined; const o = view.battlefield.find((b) => b.id === t.id); return o ? { cardId: o.cardId, controller: o.controller as 0 | 1 } : lastKnown.get(t.id); };
  if (e.if?.nonbasic) { const l = lastOf(e.if.target); if (!l || (defs.get(l.cardId)?.supertypes ?? []).includes("Basic")) return 0; }
  // S31 (R-094): damage to the opponent by OUR creature also mills under our Traumatizers.
  const traumaMill = (amount: number): number => {
    if (!opts.creatureSource || amount <= 0) return 0;
    const per = millPerDamage(view, defs, me);
    if (per === 0) return 0;
    const n = per * amount;
    const before = Math.max(0, view.librarySizes[opp] ?? 0);
    view.librarySizes[opp] = Math.max(0, before - n);
    return millValue(n, before);
  };
  // Value refs (ADR-028/A4): targetPower and counting refs aren't modelled — a count-ref amount
  // predicts as a small fixed number (Tendrils ≈ "some") rather than zero.
  // S27 r2 (Chris: Experimental Overload cast into an empty graveyard): a graveyardCount ref reads the
  // VIEW's public graveyard (typed when the ref names types) instead of the old "some" (3).
  const gyCount = (ref: { who?: string; types?: string[] }): number => {
    const p = ref.who === "opponent" ? opp : me;
    const yard = view.graveyards[p] ?? [];
    if (!ref.types) return yard.length;
    return yard.filter((id) => { const d = defs.get(id); return !!d && ref.types!.some((t) => d.types.includes(t as never)); }).length;
  };
  // Post-S48 (book 85; Chris: Tendrils for two at a three-toughness creature): a `count` ref reads the VIEW's
  // battlefield through its predicate (printed types and subtypes; the controller defaults to us) instead of the old
  // "some" (3) — the spell is worth what it would do now. `attacking` / `other` are not read (no damage counts them).
  const countRef = (p: { cardType?: string; subtype?: string; controller?: string } | undefined): number =>
    view.battlefield.filter((o) => {
      const who = p?.controller ?? "you";
      if (who === "you" ? o.controller !== me : who === "opponent" ? o.controller === me : false) return false;
      const d = defs.get(o.cardId);
      return !!d && (!p?.cardType || d.types.includes(p.cardType as never)) && (!p?.subtype || (d.subtypes ?? []).includes(p.subtype));
    }).length;
  const amt = (a: number | "X" | { ref: string; who?: string; types?: string[]; predicate?: { cardType?: string; subtype?: string; controller?: string } }): number =>
    typeof a === "number" ? a : a === "X" ? x : a.ref === "xPaid" ? x : a.ref === "sourceToughness" ? Math.max(0, opts.sourceToughness ?? 0) : a.ref === "graveyardCount" ? gyCount(a) : a.ref === "count" ? countRef(a.predicate)
    // R-124: the target's power and toughness, as it stands before the effects (the engine's snapshot) — read from the target or, gone, nothing
    : a.ref === "targetPower" || a.ref === "targetToughness" ? ((o) => (o ? ((a.ref === "targetPower" ? o.power : o.toughness) ?? 0) : 0))(((t) => (t?.kind === "object" ? view.battlefield.find((b) => b.id === t.id) : undefined))(targets[(a as { target?: number }).target ?? 0])) : 0;
  const objAt = (i: number) => {
    const t = targets[i];
    return t?.kind === "object" ? view.battlefield.find((o) => o.id === t.id) : undefined;
  };

  switch (e.type) {
    case "damage": {
      // S25 (the Tyrant's recoil): a to:"you" rider charges our own life — a real cost, priced
      // below the misuse penalty (it is the ability's fixed tax, not an aimable waste).
      if (e.to === "you") {
        view.life[me] -= amt(e.amount);
        return -0.4 * amt(e.amount);
      }
      if (e.to === "opponent") { // S45 (Guttersnipe): each opponent, no target
        view.life[opp as 0 | 1] -= amt(e.amount);
        return traumaMill(amt(e.amount));
      }
      if (e.to === "controllerOfTarget") { // R-123 (Molten Rain): the first object target's last known controller
        const i = targets.findIndex((t) => t?.kind === "object"), l = i >= 0 ? lastOf(i) : undefined;
        if (!l) return 0;
        view.life[l.controller] -= amt(e.amount);
        return l.controller === me ? -0.8 * amt(e.amount) : traumaMill(amt(e.amount));
      }
      if (e.target === undefined) {
        // A8 range fan-out (Drakuseth): value every chosen target from the remainder of the list.
        let v = 0;
        for (let i = 1; i < targets.length; i++) {
          const rt = targets[i];
          if (rt?.kind === "player") { view.life[rt.player as 0 | 1] -= amt(e.amount); if (rt.player === me) v += -0.8 * amt(e.amount); }
          else { const ro = objAt(i); if (ro && ro.toughness !== null) { ro.damage += amt(e.amount); if (ro.damage >= ro.toughness) removeObject(view, ro.id); } }
        }
        return v;
      }
      const t = targets[e.target];
      if (!opts.creatureSource) view.life[me] += noncreatureDamageGain(view, defs, me) * amt(e.amount); // S40: the Fordkeeper
      if (t?.kind === "player") {
        view.life[t.player as 0 | 1] -= amt(e.amount);
        // Nothing in this pool profits from hurting yourself: self-face
        // damage carries a strategic penalty beyond the life term (book of
        // shame: burn at own face loses to every other use).
        return t.player === me ? -0.8 * amt(e.amount) : traumaMill(amt(e.amount));
      }
      const o = objAt(e.target!);
      let recoilV = 0;
      if (o && o.toughness !== null) {
        // Post-S71a (concern 37): a recoiler hit by our burn sends the damage back — to its controller, and with "each player"
        // to us too (the life lands on the view; ours charged as burn at our own face)
        const rc = recoilKind(defs, o.cardId), n = amt(e.amount);
        if (rc) {
          // its lifelink (kept by last-known information, concern 39) pays its controller for each half it deals
          const ll = o.keywords.includes("lifelink");
          view.life[o.controller as 0 | 1] += ll ? (rc === "each" ? n : 0) : -n;
          if (rc === "each") view.life[(1 - o.controller) as 0 | 1] -= n;
          const ours = o.controller === me ? (ll ? 0 : n) : rc === "each" ? n : 0;
          recoilV -= 0.8 * ours;
        }
        o.damage += n;
        if (o.damage >= o.toughness) removeObject(view, o.id);
      }
      return recoilV;
    }
    case "damageAll": {
      const gainPer = opts.creatureSource ? 0 : noncreatureDamageGain(view, defs, me); // S40: once per creature hit
      if (e.amount === "ownPower") { // S62 (R-108, Wave of Reckoning): each by its own power — its own deathtouch kills it, its lifelink pays its controller
        for (const o of [...view.battlefield]) {
          const pw = o.power ?? 0;
          if (o.toughness === null || pw <= 0) continue;
          if (o.keywords.includes("lifelink")) view.life[o.controller] += pw;
          if (pw + o.damage >= o.toughness || o.keywords.includes("deathtouch")) removeObject(view, o.id);
        }
        return 0;
      }
      const n = amt(e.amount);
      for (const o of [...view.battlefield]) {
        if (o.toughness === null) continue;
        if (e.tapped && !o.tapped) continue; // S40 (Odile's shape)
        view.life[me] += gainPer * n;
        if (n + o.damage >= o.toughness) removeObject(view, o.id);
      }
      return 0;
    }
    case "destroy": {
      // A10 (S22): the targetSpec (any-number) form removes every chosen target — the loop's picks
      // all sit in `targets` (Purge; pin work may refine the valuation later).
      if (e.target === undefined) {
        for (const t of targets) {
          if (t.kind !== "object") continue;
          const o = view.battlefield.find((b) => b.id === t.id);
          if (o && !o.keywords.includes("indestructible")) removeObject(view, o.id);
        }
        return 0;
      }
      const o = objAt(e.target);
      if (o && !o.keywords.includes("indestructible")) removeObject(view, o.id);
      return 0;
    }
    case "destroyAll": {
      // S29 (Part 4, Vael's Wrath): a creature we control that drains on ANY creature's death (Blood
      // Artist, the Usher) is counted — every body the Wrath kills is a ping, ours included (the
      // observer sees the batch it dies in). Book 38.
      const dying = view.battlefield.filter((o) => o.power !== null && !o.keywords.includes("indestructible") && (e.powerAtLeast === undefined || o.power >= e.powerAtLeast)); // R-109
      // (post-S69: every payoff on the battlefield, both sides', through deathPayoffs — was: ours on the dying only)
      deathPayoffs(view, dying, defs);
      for (const o of dying) removeObject(view, o.id);
      return 0;
    }
    case "exile": {
      // S27: the scope form (the Manafleur's laws) is not modelled beyond a flat credit.
      if (e.target === undefined) return 0.2;
      const o = objAt(e.target);
      if (o) removeObject(view, o.id);
      return 0;
    }
    case "putOnBottom": {
      // S66 (R-115): a graveyard card hallowed to the bottom of its owner's library — out of the predicted graveyard;
      // a small credit for one of theirs (its timing — the answer to a return — is book 140's, not the predictor's).
      const t = e.target !== undefined ? targets[e.target] : undefined;
      if (t?.kind !== "object") return 0;
      for (const p of [0, 1] as const) {
        const i = view.graveyardObjects[p].findIndex((g) => g.objectId === t.id);
        if (i < 0) continue;
        const [g] = view.graveyardObjects[p].splice(i, 1);
        const j = view.graveyards[p].indexOf(g!.cardId); if (j >= 0) view.graveyards[p].splice(j, 1);
        return p === me ? -0.05 : 0.1;
      }
      return 0;
    }
    case "bounce": {
      if (e.target === undefined && e.chosenColor) {
        // R-137 (Wash Out): the colour we would name; every permanent of it leaves — ours to our hand, theirs to theirs,
        // tokens to nowhere. Their cards come back at a cost to them, so half their value is charged back (as below).
        const { color } = bounceColorChoice(view, defs, constants, me);
        let back = 0;
        for (const o of [...view.battlefield]) {
          const d = defs.get(o.cardId);
          if (!d || !cardColors(d).includes(color)) continue;
          removeObject(view, o.id);
          if (d.isTokenDef) continue;
          if (o.controller === me) view.hand.push({ objectId: `pred_${predSeq++}`, cardId: o.cardId });
          else { view.opponentHandCount += 1; back -= 0.5 * objectValue(defs, o, constants); }
        }
        return back;
      }
      if (e.target === undefined) return 0; // scope-form bounce (Arcanis self-return): neutral in view-sim
      const o = objAt(e.target);
      if (!o) return 0;
      removeObject(view, o.id);
      if (o.controller === me) {
        view.hand.push({ objectId: `pred_${predSeq++}`, cardId: o.cardId });
        return 0;
      }
      view.opponentHandCount += 1;
      // S9 Part 2c: bouncing an opponent permanent is tempo, not removal —
      // they can recast it, so charge back roughly half its board value. The
      // rest (recast cost, lost enchant/equip investment, sickness reset)
      // is the real tempo profit the material swing keeps.
      return -0.5 * objectValue(defs, o, constants);
    }
    case "counter": {
      const t = targets[e.target];
      const item = t && view.stack.find((s) => s.id === (t as { id?: string }).id);
      if (!item) return 0;
      view.stack = view.stack.filter((s) => s.id !== item.id);
      const d = defs.get(item.cardId);
      const worth = d ? Math.max(1, manaValue(parseManaCost(d.manaCost))) : 1;
      // S22 playtest r3 (Chris's seed-42 run: an opponent countered its OWN Swords):
      // the credit is SIGNED — countering the opponent's spell wins its mana;
      // countering our own pays that mana to no one and loses the spell besides.
      return item.controller === me ? -worth : worth;
    }
    case "putOnTop": {
      // S28 (Brainstorm): the put-back — the predicted hand shrinks by the count (the draws above
      // are blank cards; net Brainstorm = +1 card and a tidier top, which the evaluator can't see).
      for (let i = 0; i < e.count && view.hand.length > 0; i++) view.hand.pop();
      return 0.1;
    }
    case "draw": {
      // (book 125, S62: `who: "target"` is the TARGET player — it read as both players, so Sign in Blood at either head scored alike)
      for (const p of e.who === "you" ? [me] : e.who === "opponent" ? [opp] : e.who === "target" ? targets.flatMap((t) => (t.kind === "player" ? [t.player] : [])) : [me, opp]) {
        const n = amt(e.count as Parameters<typeof amt>[0]);
        if (p === me) for (let i = 0; i < n; i++) view.hand.push({ objectId: `pred_${predSeq++}`, cardId: "" });
        else view.opponentHandCount += n;
      }
      return 0;
    }
    case "discard": {
      // S11 (playtest): resolve WHO actually discards. The old code debited
      // the opponent for every who:"target" discard, so Hymn-at-own-head
      // scored identically to Hymn-at-theirs and softmax coin-flipped it.
      const ps =
        e.who === "you" ? [me]
        : e.who === "opponent" ? [opp]
        : e.who === "eachPlayer" ? [me, opp]
        : targets.flatMap((t) => (t.kind === "player" ? [t.player] : []));
      // Post-S70 (book 153, Chris's Thought Replacement — the discard is replaced by a draw, so the hand counts net to
      // nothing): the CASTER's pick from their hand takes their best spell, not a random card — worth more than the count
      // says (Duress gains it too). Their hand only; a pick from our own hand is ours to lose.
      let pick = 0;
      const counts = ps.map((p) => (typeof e.count === "object" ? viewOverFewest(view, p as 0 | 1, e.count.what, defs) : e.count)); // post-S70 (R-121): Balance's hands
      ps.forEach((p, i) => {
        const n = counts[i]!;
        if (p !== me && e.mode === "casterChooses" && n !== "all" && view.opponentHandCount > 0) pick += CASTER_PICK_WORTH;
        // S45: "all" — the whole hand (Dragon Mage's wheel discards before it draws).
        if (p === me) view.hand.length = n === "all" ? 0 : Math.max(0, view.hand.length - n);
        else view.opponentHandCount = n === "all" ? 0 : Math.max(0, view.opponentHandCount - n);
      });
      return pick;
    }
    case "gainLife": {
      // S63 (Part 0, the "target player" audit): `who: "target"` is the target player, as for draw (book 125) — no card
      // in the pool has the shape yet; it read as both players
      for (const p of e.who === "you" ? [me] : e.who === "opponent" ? [opp] : e.who === "target" ? targets.flatMap((t) => (t.kind === "player" ? [t.player] : [])) : [me, opp]) {
        view.life[p as 0 | 1] += typeof e.amount === "number" ? e.amount : 0;
      }
      return 0;
    }
    case "loseLife": {
      const ps =
        e.who === "you" ? [me] : e.who === "opponent" ? [opp] : e.who === "target"
          ? targets.flatMap((t) => (t.kind === "player" ? [t.player] : []))
          : [me, opp];
      for (const p of ps) view.life[p as 0 | 1] -= typeof e.amount === "number" ? e.amount : 0;
      return 0;
    }
    case "createToken": {
      const td = defs.get(e.tokenId);
      // A10 (S22): count may be a value ref (Aether Mutation) — predict one token as the floor
      // until a pin prices the ref (Part 3 territory).
      const tokenCount = typeof e.count === "number" ? e.count : 1;
      // S27 r2: a locked P/T (Overload's Weird) reads its ref — a 0/0 is no token at all (it dies to
      // the SBA), so the cast prices only its other clauses.
      const pt = e.pt !== undefined ? amt(e.pt as { ref: string; who?: string; types?: string[] }) : null;
      if (pt !== null && pt <= 0) return 0;
      for (let i = 0; i < tokenCount; i++) {
        view.battlefield.push({
          id: `pred_${predSeq++}`, cardId: e.tokenId, controller: me, tapped: false, damage: 0,
          attachedTo: null, power: pt ?? td?.power ?? 1, toughness: pt ?? td?.toughness ?? 1,
          keywords: [...(td?.keywords ?? [])],
        });
      }
      return 0;
    }
    case "addCounters": {
      // S25: count may be a ref — xPaid predicts as the action's announced X (the Keeper's
      // X-choice scores itself); other refs keep the small-fixed-number convention.
      const count = typeof e.count === "number" ? e.count : e.count.ref === "xPaid" ? x : amt(e.count);
      // S26: a NAMED kind (Clio's depth) is inert material — the static that reads it lands in the
      // real view next window; a small flat credit keeps the accumulation from scoring as nothing.
      if (e.kind !== "+1/+1" && e.kind !== "-1/-1") return 0.25 * count;
      if (e.target === undefined) {
        // S25 (the Keeper): the creaturesYouControl scope applies its delta to each matching
        // own-side creature in the predicted view — the evaluator's material scoring then yields
        // board-count × X naturally (the flat 0.3·count credit undervalued wide boards;
        // Aristocrat included). Other scopes keep the old flat convention.
        if (e.scope !== "creaturesYouControl") return 0.3 * count;
        const delta = e.kind === "+1/+1" ? count : -count;
        let applied = 0;
        for (const o of [...view.battlefield]) {
          if (o.controller !== me || o.power === null || o.toughness === null) continue;
          const d = defs.get(o.cardId);
          if (!d?.types.includes("Creature")) continue;
          if ("subtype" in e && e.subtype && !(d.subtypes ?? []).includes(e.subtype)) continue;
          o.power += delta;
          o.toughness += delta;
          applied++;
          if (o.toughness <= 0) removeObject(view, o.id);
        }
        // The caster itself may not be on the predicted battlefield yet (cast valuation): keep a
        // modest floor credit so an empty-board Keeper still prices its own future counters.
        return applied === 0 ? 0.3 * count : 0;
      }
      const o = objAt(e.target);
      if (o && o.power !== null && o.toughness !== null) {
        const delta = e.kind === "+1/+1" ? count : -count;
        o.power += delta;
        o.toughness += delta;
        if (o.toughness <= 0) removeObject(view, o.id);
      }
      return 0;
    }
    case "tapTarget": {
      // A10 (S22): the targetSpec form taps every chosen target (the Warden's up-to-two) — sum the
      // same per-target valuation.
      const ids = e.target !== undefined ? [e.target] : [];
      let total = 0;
      const evalTap = (o: { tapped: boolean; controller: number; power: number | null } | undefined): number => {
        if (!o) return 0;
        const wasUntapped = !o.tapped;
        o.tapped = true;
        // Tempo value when it taps down an opponent's untapped creature; a
        // small cost when it wastes our own (book of shame: no-benefit taps).
        if (!wasUntapped) return 0;
        if (o.controller === me) return -0.15;
        // Deploy playtest r1 (Chris: the Scepter pointed at lands): a creature is the prize — the
        // bigger, the better; a land or other permanent is nearly worthless to tap (book 33).
        return o.power === null ? 0.05 : 0.3 + 0.05 * Math.max(0, o.power);
      };
      if (e.target === undefined) {
        for (const t of targets) {
          if (t.kind !== "object") continue;
          total += evalTap(view.battlefield.find((b) => b.id === t.id));
        }
        return total;
      }
      for (const i of ids) total += evalTap(objAt(i));
      return total;
    }
    case "untapLands": { // R-139 (Snap): our own tapped lands stand up again — the spell is free, or better
      let n = 0;
      for (const b of view.battlefield) if (n < e.count && b.controller === me && b.tapped && defs.get(b.cardId)?.types.includes("Land")) { b.tapped = false; n++; }
      return 0.5 * n;
    }
    case "untapTarget": {
      if (e.scope !== undefined) { // S73a (R-134): the mass form — our creatures stand up again; no credit taken here (a book's to price)
        for (const b of view.battlefield) if (b.controller === me && b.power !== null && (e.scope === "creaturesYouControl" || e.scope === "allCreatures")) b.tapped = false;
        return 0;
      }
      const o = objAt(e.target!);
      const land = !!o && o.tapped && !!defs.get(o.cardId)?.types.includes("Land"); // post-S70 (book 156): the land is another use this turn
      if (o) o.tapped = false;
      return land ? 0.5 : 0;
    }
    case "modifyPT": {
      // Targeted pump/shrink: apply to the live numbers so lethal -X/-X
      // (Drana) reads as removal and saves read as survival. Scope'd or
      // static pumps stay a small flat bonus (combat context not modeled).
      if (e.target === undefined) { const sw = sweepPT(view, e, x, defs); return sw ?? (e.duration === "UNTIL_END_OF_TURN" ? 0.2 : 0.3); }
      const o = objAt(e.target);
      if (!o || o.power === null || o.toughness === null) return 0.1;
      const pv = e.power === "X" ? x : e.power === "-X" ? -x : typeof e.power === "number" ? e.power : 1;
      const tv = e.toughness === "X" ? x : e.toughness === "-X" ? -x : typeof e.toughness === "number" ? e.toughness : 1;
      // S22 playtest r3 (Chris's seed-42 run: Giant Growth "to maximize mana usage"):
      // an UNTIL_END_OF_TURN pump on our own creature OUTSIDE combat is not material —
      // it evaporates at cleanup. Don't apply it to the copy (the evaluator would read
      // it as a permanent +N/+N) and charge the wasted card instead. In combat (the
      // target attacks or blocks) the material credit stands in for the exchange won.
      if (e.duration === "UNTIL_END_OF_TURN" && pv + tv > 0 && o.controller === me) {
        const inCombat = view.combat.attackers.includes(o.id) || view.combat.blocks.some((b) => b.blocker === o.id);
        if (!inCombat) return -0.3;
      }
      o.power += pv;
      o.toughness += tv;
      if (o.toughness <= 0) removeObject(view, o.id);
      return 0.05;
    }
    case "grantKeyword":
      return 0.15;
    case "gainControl": {
      // S26 (Lumen — the threaten class, resolved form): the target fights for us THIS turn and
      // reverts at cleanup, so the copy must not read it as permanent material. Credit the swing
      // (its power, hasted) plus the blocker it stops being; the sequencing pin keeps this to
      // our own MAIN1, where the attack search cashes it. The static (aura) form never reaches here.
      if (e.target === undefined) return 0;
      const o = objAt(e.target);
      if (!o || o.power === null || o.controller === me) return 0;
      return 0.6 + 0.45 * o.power + (o.tapped ? 0 : 0.3);
    }
    case "exchangeControl": {
      // Post-S71a (R-126, Correspondence; the book with it): a permanent exchange — the copy swaps the two controllers and
      // the evaluator reads the board as it will stand. An exchange between permanents one player controls does nothing.
      // A borrowed permanent (Lumen's, until end of turn) is ours on the copy but going home at cleanup anyway, so giving
      // it costs nothing: its worth is credited back (the Lumen line — borrow the small one, exchange it for the big one).
      const ta = targets[e.targets[0]], tb = targets[e.targets[1]];
      const a = ta?.kind === "object" ? view.battlefield.find((o) => o.id === ta.id) : undefined;
      const b = tb?.kind === "object" ? view.battlefield.find((o) => o.id === tb.id) : undefined;
      if (!a || !b || a.controller === b.controller) return -EXCHANGE_CARD_WORTH - 1; // nothing happens: the card is wasted
      const mine = a.controller === me ? a : b, theirs = mine === a ? b : a;
      // Priced directly, not left to the board read (the study's first runs: the copy's swap read as a small gain for a
      // Mountain against a dual, and the pilot spent the card on lands in its upkeep): what we gain, less what we give
      // (nothing for a borrowed one), less the card itself. A swap of like for like is then a loss, as it is.
      const gain = objectValue(defs, theirs, constants) - (mine.controlUntilEndOfTurn ? 0 : objectValue(defs, mine, constants));
      return gain + exchangeStaticsGain(view, a.id, b.id, defs, constants) - EXCHANGE_CARD_WORTH;
    }
    case "searchLibrary": {
      // Book 175 (R-132): a creature search onto the battlefield puts the library's best match into the prediction
      // (summoning-sick; its enter trigger is not played out). Off "orderfind", or an unknown library: the flat credit.
      // S73a: a land search keeps the flat credit. Book 175 sent it through the creature find, which returns nothing for a
      // land, so Rampant Growth, Wood Elves, Evolving Wilds and the Glaciers were priced at no credit at all.
      const library = e.whose === "target" ? simTheirLibrary : simLibrary;
      if (e.to !== "battlefield" || simOff.includes("orderfind") || !library || (e.predicate !== "creatureCard" && e.predicate !== "anyCard")) return 0.5;
      const d = bestSearchFind(e, library, defs);
      if (!d) return 0;
      const creature = d.types.includes("Creature");
      view.battlefield.push({ id: `pred_${predSeq++}`, cardId: d.id, controller: me as 0 | 1, tapped: e.entersTapped === true, damage: 0, attachedTo: null,
        power: creature ? (d.power ?? 0) : null, toughness: creature ? (d.toughness ?? 0) : null, keywords: [...(d.keywords ?? [])], ...(creature ? { summoningSick: true } : {}) });
      return 0;
    }
    case "returnSelfAtCleanup":
      return 0; // the Glaciers: the fetch is the value; the return is its cost of doing business
    case "revealRandomIfNamed": {
      // S36 (the Collector): the expected value of the hit — the best name's share of the hand times the onHit's worth.
      const counts = new Map<string, number>();
      for (const c of view.hand) counts.set(c.cardId, (counts.get(c.cardId) ?? 0) + 1);
      const best = Math.max(0, ...counts.values());
      const p = view.hand.length ? best / view.hand.length : 0;
      const worth = e.onHit.reduce((n, x) => n + (x.type === "draw" ? 0.9 * (typeof x.count === "number" ? x.count : 1) : 0.5), 0);
      return p * worth;
    }
    case "addMana":
      return 0; // Ritual/Prospector: the agent-level mana-burst policy decides (book of shame 12)
    case "exileThenReturn": {
      if (e.under === "owner") return ownerBlinkValue(view, defs, constants, me, objAt(e.target));
      // A8: blinking our own creature re-buys its ETB and shakes off auras/damage; a flat modest credit,
      // more if the target carries an ETB trigger or an opposing aura.
      // S22 (A10 word 3, the launder pin): a pending-sacrifice target is about to be LOST — blinking
      // it makes the reanimation permanent, worth the whole body (the Usher's signature line).
      const o = objAt(e.target);
      if (!o) return 0;
      const d = defs.get(o.cardId);
      const hasEtb = (d?.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD");
      const hostile = view.battlefield.some((a) => a.attachedTo === o.id && a.controller !== o.controller);
      const laundered = view.pendingEndStepSacrifices.includes(o.id) ? ((o.power ?? 0) + (o.toughness ?? 0)) / 2 + 1 : 0;
      return 0.3 + (hasEtb ? 0.8 : 0) + (hostile ? 1.0 : 0) + laundered;
    }
    case "fight": {
      // S28 (ADR-096, Prey Upon in the sixty): a fight is removal when OUR fighter kills theirs and
      // survives; a trade when both die; a blunder when only ours dies. Priced through the live
      // numbers so the 7/7 flower fights a ≤7-toughness creature for its full value (book 35).
      if (!e.targets) return 0; // (S58: the self form is an enters trigger's — priced by the agent, not here)
      const a = objAt(e.targets[0]), b = objAt(e.targets[1]);
      if (!a || !b || a.power === null || a.toughness === null || b.power === null || b.toughness === null) return 0;
      const aDies = b.power >= a.toughness - a.damage || (b.power > 0 && b.keywords.includes("deathtouch")); // book 122: no power, no touch
      const bDies = a.power >= b.toughness - b.damage || (a.power > 0 && a.keywords.includes("deathtouch"));
      let v = 0;
      if (bDies) { v += objectValue(defs, b, constants); removeObject(view, b.id); } else b.damage += a.power;
      if (aDies) { v -= objectValue(defs, a, constants); removeObject(view, a.id); } else a.damage += b.power;
      return v - (bDies ? 0 : 0.5);
    }
    case "mill": {
      // ADR-070: mill valuation v1 — a nuisance, not an archetype (the Adept
      // is a starter check). Resolve WHO is milled (book of shame 10: the
      // Adept milled its own controller half the time when this was a flat
      // 0.1): milling the opponent is worth a little, more as their library
      // thins; milling yourself is a real cost in 30-card decks.
      const ps =
        e.who === "you" ? [me]
        : e.who === "opponent" || e.who === "eventPlayer" ? [opp] // S31: the damaged player — ours hit theirs
        : e.who === "eachPlayer" ? [me, opp]
        : targets.flatMap((t) => (t.kind === "player" ? [t.player as 0 | 1] : []));
      let v = 0;
      const n = amt(e.count); // S23: count may be a ref (the Traumatizer's eventDamage — 0 in prediction)
      for (const p of ps) {
        const before = Math.max(0, view.librarySizes[p] ?? 0);
        const lib = Math.max(0, before - n);
        view.librarySizes[p] = lib;
        if (p === me) v -= 1.5 * n + (lib <= 5 ? 2 : 0);
        else {
          // S29 (Part 4, the mill decks — the Crab, the Adept, the Traumatizer, the Altar): mill is
          // DAMAGE AGAINST THE LIBRARY (book 37; the curve lives in evaluator.millValue since S31).
          v += millValue(n, before);
        }
      }
      return v;
    }
    case "sacrifice": {
      if ("scope" in e) return 0.2; // S23: the self form (the Thundersnake) keeps its old default
      // S31 (R-094 word 1 — the edict / annihilator): each stated player loses their `count` LEAST
      // valued permanents of the predicate (the chooser's own rule); theirs credits, ours debits,
      // plus a tempo half-point per permanent they lose.
      const ps =
        e.who === "you" ? [me]
        : e.who === "opponent" || e.who === "eventPlayer" ? [opp]
        : e.who === "eachPlayer" ? [me, opp]
        : targets.flatMap((t) => (t.kind === "player" ? [t.player as 0 | 1] : []));
      let v = 0;
      const counts = ps.map((p) => (typeof e.count === "number" ? e.count : viewOverFewest(view, p as 0 | 1, e.count.what, defs))); // post-S70 (R-121): Balance
      for (const [i, p] of ps.entries()) {
        const cands = view.battlefield
          .filter((o) => o.controller === p && (e.predicate === "permanent" || (e.predicate === "land" ? !!defs.get(o.cardId)?.types.includes("Land") : o.power !== null)))
          .sort((a, b) => objectValue(defs, a, constants) - objectValue(defs, b, constants))
          .slice(0, counts[i]!);
        for (const o of cands) {
          v += (p === me ? -1 : 1) * objectValue(defs, o, constants) + (p === me ? 0 : 0.5);
          removeObject(view, o.id);
        }
      }
      return v;
    }
    case "returnFromGraveyard": {
      // S31 (book 48 — the S11 tie lesson, again): a TARGETED return is worth its target — the
      // Artisan over the Serra over the Aristocrat — where a flat 0.6 had every Zombify aim tie and
      // softmax coin-flip it. To the battlefield: the full reanimation worth (the body lands on the
      // predicted board too); to hand: a card, priced at a third. Untargeted (self) forms keep 0.6.
      const t = e.target !== undefined ? targets[e.target] : undefined;
      if (t?.kind === "object") {
        const g = view.graveyardObjects[me].find((o) => o.objectId === t.id) ?? view.graveyardObjects[opp].find((o) => o.objectId === t.id);
        const d = g ? defs.get(g.cardId) : undefined;
        if (d) {
          const worth = reanimationWorth(d) + (e.to === "battlefield" ? legendLoopWorth(view, defs, d, t.id) : 0); // book 99: the loop
          if (e.to === "battlefield") {
            view.battlefield.push({ id: `pred_${predSeq++}`, cardId: d.id, controller: me, tapped: e.tapped === true, damage: 0, attachedTo: null, power: d.types.includes("Creature") ? (d.power ?? 0) : null, toughness: d.types.includes("Creature") ? (d.toughness ?? 0) : null, keywords: [...(d.keywords ?? [])] });
            return worth;
          }
          // S40 (the Dredger, Shevelport): a NONCREATURE card back in hand is a card — reanimationWorth reads 0 for it.
          return d.types.includes("Creature") ? Math.max(0.3, worth / 3) : 0.6 + 0.15 * manaValue(parseManaCost(d.manaCost));
        }
      }
      return 0.6;
    }
    case "extraTurn":
      // S42a (Time Walk): a whole turn — an untap, a draw, a land drop, and another attack: a card and a half, plus half
      // our standing power (the swing the turn buys). On an empty board it is an Explore, and a body comes first.
      { const power = view.battlefield.reduce((n, o) => n + (o.controller === me && o.power !== null ? Math.max(0, o.power) : 0), 0); return (e.who === "opponent" ? -1 : 1) * (1.5 + 0.5 * power); }
    default:
      return 0.2; // unknown vocabulary: casting is mildly better than nothing
  }
}

/** S40 (the Fordkeeper): how many of OUR permanents gain life whenever a noncreature source we control deals
 * damage ("you gain that much life") — the multiplier on a burn spell's or a land ping's amount. */
function noncreatureDamageGain(view: GameView, defs: Map<string, CardDef>, me: number): number {
  let n = 0;
  for (const o of view.battlefield) {
    if (o.controller !== me) continue;
    for (const a of defs.get(o.cardId)?.abilities ?? []) {
      if (a.kind === "triggered" && a.event === "DEALS_DAMAGE" && a.condition?.controller === "you" && (a.condition.notType ?? []).includes("Creature") && a.effects.some((e) => e.type === "gainLife" && typeof e.amount === "object" && e.amount.ref === "eventDamage")) n += 1;
    }
  }
  return n;
}

/**
 * Book 203 (`spellchain` — post-S77, Chris's Clique Caller: with it out the pilot cast one spell a turn in 119 of 140
 * turns, because a cast was priced as the spell alone). A permanent of ours that triggers on our cast of this card's
 * type does its work in the predicted view: the tokens it makes (a fixed count — Young Pyromancer — or one for each
 * counter on itself after the counter the same trigger adds — the Caller: the second spell of a turn makes two), the
 * damage it deals the opponent (the Guttersnipe), and the counters it gives itself.
 */
function spellCastPayoffs(next: GameView, cast: CardDef, defs: Map<string, CardDef>, me: number): void {
  const opp = (1 - me) as 0 | 1;
  for (const o of [...next.battlefield]) {
    if (o.controller !== me) continue;
    for (const a of defs.get(o.cardId)?.abilities ?? []) {
      if (a.kind !== "triggered" || a.event !== "SPELL_CAST" || a.condition?.controller !== "you" || (a.zone ?? "battlefield") !== "battlefield") continue;
      if (a.condition.type && !a.condition.type.some((t) => cast.types.includes(t as never))) continue;
      const held = o as { counters?: Record<string, number> };
      for (const e of a.effects) {
        if (e.type === "addCounters" && e.scope === "self" && typeof e.count === "number") held.counters = { ...(held.counters ?? {}), [e.kind]: (held.counters?.[e.kind] ?? 0) + e.count };
        else if (e.type === "createToken" && e.who === "you") {
          const n = typeof e.count === "number" ? e.count : e.count.ref === "countersOnSelf" ? (held.counters?.[e.count.kind] ?? 0) : 1;
          const td = defs.get(e.tokenId);
          for (let i = 0; i < n; i++) next.battlefield.push({ id: `pred_${predSeq++}`, cardId: e.tokenId, controller: me as 0 | 1, tapped: false, damage: 0, attachedTo: null, power: td?.power ?? 1, toughness: td?.toughness ?? 1, keywords: [...(td?.keywords ?? [])] });
        } else if (e.type === "damage" && (e as { to?: string }).to === "opponent" && typeof e.amount === "number") next.life[opp] -= e.amount;
      }
    }
  }
}

/** S40 (Ovna): a permanent of ours that DRAWS when we cast a spell of this card's type makes the cast a
 * cantrip — worth most of a card, so the enchantments come down before the creatures while she is out. */
function spellCastDraws(view: GameView, cast: CardDef, defs: Map<string, CardDef>): number {
  let v = 0;
  for (const o of view.battlefield) {
    if (o.controller !== view.you) continue;
    for (const a of defs.get(o.cardId)?.abilities ?? []) {
      if (a.kind !== "triggered" || a.event !== "SPELL_CAST" || a.condition?.controller !== "you" || (a.zone ?? "battlefield") !== "battlefield") continue;
      if (a.condition.type && !a.condition.type.some((t) => cast.types.includes(t as never))) continue;
      if (a.effects.some((e) => e.type === "draw" && e.who === "you")) v += 0.9;
    }
  }
  return v;
}

