import { resolveEffect, type TargetSpec,
  parseManaProduction,
  cardColors,
  COLORS,
  type Color,
  type SearchFilter,
  parseManaCost,
  manaValue,
  type Amount,
  type CounterKind,
  type DiscardFilter,
  type DiscardMode,
  type Effect,
  type EffectContext,
  type ResolvedContinuousEffect,
  type ResolvedTarget,
  type Scope,
  type ValueRef,
  type Who,
} from "@shandalar/cards";
import type { Action } from "./actions.js";
import { chooseAuraHost } from "./attach.js";
import { untapPermanent } from "./untap.js";
import type { EngineCtx } from "./ctx.js";
import { sharePermanentType, isLegalTarget } from "./targeting.js";
import { dealDamage, discardCard, drawCard, gainLife, loseLife } from "./ops.js";
import { createObject, moveBatchToGraveyard, moveObject } from "./zones.js";
import { getObject, nextTimestamp, opponentOf, type PlayerId, type StackItem } from "./state.js";
import { characteristics, isCreature } from "./characteristics.js";

/**
 * Decision seam for effects that ask a player something (ADR-029 discard).
 * The Game provides its request(); the init context has none.
 */
export type EffectRequester = (
  player: PlayerId,
  purpose: "discard" | "searchLibrary" | "putOnTop" | "chooseSacrifice" | "chooseName" | "orderTop" | "mayShuffle" | "chooseAttachHost" | "chooseColor" | "chooseUntap" | "putLand",
  actions: Action[],
  revealed?: { objectId: string; cardId: string }[],
  source?: { cardId: string; effects: Effect[] },
) => Promise<Action>;

/** Last known information per target (CR 608.2h, ADR-028): captured at resolution start.
 * A10 (S22): mana value joins the snapshot (Aether Mutation counts the creature it just bounced;
 * X in a battlefield permanent's cost is 0 per CR 202.3b — tokens with no cost read 0). */
interface TargetLki {
  power: number;
  controller: PlayerId;
  manaValue: number;
  /** Post-S70 (R-123, Molten Rain): it had the Basic supertype. */
  basic?: boolean;
  /** Post-S70 (R-124): its toughness. */
  toughness?: number;
}

/** Engine implementation of the cards package's EffectContext seam. */
/** A8 (S20): fixed specs consume `count` flat slots in order; a range spec (validator: last) consumes the rest. */
export function specOfFlatIndex(specs: readonly TargetSpec[], flat: number): TargetSpec | undefined {
  let at = 0;
  for (const spec of specs) {
    if (typeof spec.count === "number") {
      if (flat < at + spec.count) return spec;
      at += spec.count;
    } else {
      return spec; // range: everything from here on
    }
  }
  return undefined;
}

function flatRangeOfSpec(specs: readonly TargetSpec[], si: number, totalTargets: number): { start: number; end: number; spec?: TargetSpec } {
  let at = 0;
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    const width = typeof spec.count === "number" ? spec.count : totalTargets - at;
    if (i === si) return { start: at, end: at + width, spec };
    at += width;
  }
  return { start: 0, end: 0 };
}

export function makeEffectContext(ctx: EngineCtx, item: StackItem, requester?: EffectRequester): EffectContext {
  let discardedNonland = 0; // S50 (R-102): the nonland cards this resolution has discarded
  const controller = item.controller;

  // LKI snapshot before any effect applies: an object exiled by effect 1 can
  // still feed effect 2's targetPower / controllerOfTarget (Swords).
  const lki: (TargetLki | null)[] = item.targets.map((t) => {
    if (t.kind !== "object") return null;
    const obj = ctx.state.objects[t.id];
    if (!obj) return null;
    // S66 (R-115, the Sexton's "life equal to its mana value"): a graveyard target is snapshotted too — its printed
    // power and mana value (no characteristics apply off the battlefield, CR 611.3c) — so a hallowed card still counts.
    if (obj.zone === "graveyard") { const d = ctx.defs.def(obj.cardId); return { power: d.power ?? 0, controller: obj.owner, manaValue: manaValue(parseManaCost(d.manaCost ?? "")) }; }
    if (obj.zone !== "battlefield") return null;
    return { power: characteristics(ctx, t.id).power, toughness: characteristics(ctx, t.id).toughness, controller: obj.controller, manaValue: manaValue(parseManaCost(ctx.defs.def(obj.cardId).manaCost)), basic: (ctx.defs.def(obj.cardId).supertypes ?? []).includes("Basic") };
  });

  // S40 (Undermine): the controllers of targeted stack items, snapshotted with the rest of the LKI.
  const spellLki: (PlayerId | null)[] = item.targets.map((t) => (t.kind === "stackItem" ? (ctx.state.stack.find((s) => s.id === t.id)?.controller ?? null) : null));

  const sourceForDamage = () => {
    // A spell's damage source is the spell object; an ability's is its source permanent.
    const id = item.objectId ?? item.sourceId ?? "";
    return { id, cardId: item.sourceCardId, controller };
  };

  return {
    target(i: number): ResolvedTarget | null {
      const t = item.targets[i];
      const spec = specOfFlatIndex(item.targetSpecs, i);
      if (!t || !spec) return null;
      return isLegalTarget(ctx, spec, t, controller, item.sourceId ?? item.objectId) ? t : null;
    },

    // A8 (S20): the still-legal targets a RANGE spec chose (per-target fizzle — one dying before
    // resolution never blanks its siblings).
    targetsOfSpec(si: number): ResolvedTarget[] {
      const { start, end, spec } = flatRangeOfSpec(item.targetSpecs, si, item.targets.length);
      if (!spec) return [];
      const out: ResolvedTarget[] = [];
      for (let i = start; i < end; i++) {
        const t = item.targets[i];
        if (t && isLegalTarget(ctx, spec, t, controller, item.sourceId ?? item.objectId)) out.push(t);
      }
      return out;
    },

    players(who: Who): PlayerId[] {
      switch (who) {
        case "you":
          return [controller];
        case "opponent":
          return [opponentOf(controller)];
        case "eachPlayer": {
          // APNAP order (CR 101.4).
          const active = ctx.state.activePlayer;
          return [active, opponentOf(active)];
        }
        case "target": {
          const t = item.targets[0];
          return t?.kind === "player" ? [t.player as PlayerId] : [];
        }
        case "eventPlayer": {
          // S31 (R-094): the triggering event's player — the damaged player of a damage trigger.
          const p = item.eventContext?.player;
          return p === undefined || p === null ? [] : [p as PlayerId];
        }
        case "controllerOfTarget": {
          // LKI controller of the first object target (ADR-028; Swords).
          const snap = lki.find((l) => l !== null);
          if (snap) return [snap.controller];
          // S40 (Undermine): "its controller" of a targeted SPELL — captured before the counter removes it.
          const spell = spellLki.find((c) => c !== null);
          return spell !== undefined && spell !== null ? [spell] : [];
        }
      }
    },

    objectsInScope(scope: Scope, params: { subtype?: string; cardType?: string; other?: boolean; tapped?: boolean; withCounter?: CounterKind; powerAtLeast?: number; color?: Color } = {}): string[] {
      // ADR-020 params on resolved effects (S17: Aristocrat's "each Vampire you control").
      const sourceId = item.sourceId ?? item.objectId;
      const narrow = (ids: string[]) =>
        ids.filter((id) => {
          if (params.other && id === sourceId) return false;
          const def = ctx.defs.def(getObject(ctx.state, id).cardId);
          if (params.subtype && !(def.subtypes ?? []).includes(params.subtype)) return false;
          if (params.cardType && !def.types.includes(params.cardType as never)) return false;
          if (params.color && !cardColors(def).includes(params.color)) return false; // R-137: a permanent of the chosen colour (a gold one is each of its colours, CR 105.2)
          // S40 (R-097): status filters — tapped objects (Odile), objects holding a counter of a kind (Static Sphere).
          if (params.tapped && !getObject(ctx.state, id).tapped) return false;
          if (params.withCounter && (getObject(ctx.state, id).counters[params.withCounter] ?? 0) <= 0) return false;
          // Post-S62 (R-109, Retribution of the Meek): live power as the effect resolves
          if (params.powerAtLeast !== undefined && characteristics(ctx, id).power < params.powerAtLeast) return false;
          return true;
        });
      switch (scope) {
        case "creaturesYouControl":
          return narrow(ctx.state.battlefield.filter(
            (id) => getObject(ctx.state, id).controller === controller && isCreature(ctx, id),
          ));
        case "creaturesYouDontControl":
          return narrow(ctx.state.battlefield.filter(
            (id) => getObject(ctx.state, id).controller !== controller && isCreature(ctx, id),
          ));
        case "laws":
          return ctx.state.battlefield.filter((id) => ctx.defs.def(getObject(ctx.state, id).cardId).law === true);
        case "allPermanents":
          return narrow([...ctx.state.battlefield]);
        case "permanentsYouControl":
          return narrow(ctx.state.battlefield.filter((id) => getObject(ctx.state, id).controller === controller));
        case "allCreatures":
          return narrow(ctx.state.battlefield.filter((id) => isCreature(ctx, id)));
        case "attached":
          throw new Error(`scope "attached" is only valid on static abilities`);
        case "self": {
          // The resolving item's source, wherever it now is — Drana pumps
          // herself on the battlefield; Rancor returns itself from the graveyard.
          const id = item.sourceId ?? item.objectId;
          return id && ctx.state.objects[id] ? [id] : [];
        }
        case "you":
        case "opponent":
        case "eachPlayer":
          return [];
      }
    },

    amount(a: Amount): number {
      if (a === "X") return item.x;
      if (typeof a === "number") return a;
      if (a.ref === "targetPower") {
        // ValueRef (ADR-028): last known information from the resolution snapshot.
        const snap = lki[a.target];
        return snap ? snap.power : 0;
      }
      if (a.ref === "targetToughness") return lki[a.target]?.toughness ?? 0; // R-124: the snapshot's toughness
      if (a.ref === "targetManaValue") {
        // A10 (S22): LKI mana value — the bounced creature still feeds the Saproling count.
        const snap = lki[a.target];
        return snap ? snap.manaValue : 0;
      }
      if (a.ref === "eventDamage") {
        // S23 (ADR-084, member six): the triggering event's damage amount × the bounded literal
        // multiplier (the Traumatizer's "twice that many"). Zero when the item carries no event
        // damage — the ref is validator-confined to damage-event triggers, so that's belt-and-braces.
        return (item.eventContext?.amount ?? 0) * (a.times ?? 1);
      }
      if (a.ref === "eventLife") return item.eventContext?.amount ?? 0; // S46 (R-100, Vitalist): the life gained
      if (a.ref === "discardedNonland") return discardedNonland; // S50 (R-102): counted as this resolution discards
      if (a.ref === "sacrificedPower") {
        // S29 (R-092, Altar of Dementia): the cost's sacrificed creature's power, captured at payment.
        return item.eventContext?.amount ?? 0;
      }
      // S40 (R-097): the spell's mana spent (captured at payment); the source's live power; the leaving creature's LKI power.
      if (a.ref === "manaSpent") return item.manaSpent ?? 0;
      if (a.ref === "sourceToughness") {
        // Post-S72 (R-133): live on the battlefield; gone, the toughness it had as it left (CR 608.2h).
        const src = item.sourceId ? ctx.state.objects[item.sourceId] : undefined;
        if (src && src.zone === "battlefield") return Math.max(0, characteristics(ctx, src.id).toughness);
        return Math.max(0, (item.sourceId ? ctx.state.lastKnownPT?.[item.sourceId]?.toughness : undefined) ?? 0);
      }
      if (a.ref === "sourcePower") {
        // S73 (R-097 amended): as sourceToughness reads — live on the battlefield; gone, the power it had as it left
        // (CR 608.2h). One `lastKnownPT`, two readers. Before S73 a source that had left read 0.
        const src = item.sourceId ? ctx.state.objects[item.sourceId] : undefined;
        if (src && src.zone === "battlefield") return Math.max(0, characteristics(ctx, src.id).power);
        return Math.max(0, (item.sourceId ? ctx.state.lastKnownPT?.[item.sourceId]?.power : undefined) ?? 0);
      }
      if (a.ref === "eventPower") return Math.max(0, item.eventContext?.power ?? 0);
      if (a.ref === "xPaid") {
        // S25 (ADR-088, member seven): the announced X, captured into the ETB trigger's event
        // context at collection (LKI — the Keeper's death in response does not blank the pump).
        // Fallback to the live object for belt-and-braces; zero when neither speaks.
        const live = item.sourceId ? ctx.state.objects[item.sourceId]?.xPaid : undefined;
        return (item.eventContext?.amount ?? live ?? 0) * (a.times ?? 1); // post-S68 (R-117): times −1 for "−X/−X"
      }
      // R-142 (Marshal of the Pure): "each other attacking …" — other than the event's object, not the source.
      if (a.ref === "count" && a.predicate.otherThanEvent) return evaluateValueRef(ctx, a, controller, item.sourceId ?? item.objectId, item.eventContext?.objectId);
      // A4 counting refs: evaluated NOW, from the controller's point of view (608.2h: Tendrils' X at resolution).
      return evaluateValueRef(ctx, a, controller, item.sourceId ?? item.objectId);
    },

    eventObject(): string | null {
      // S40 (R-097): the event's object while it is still on the battlefield (a dead attacker takes no Minefield damage).
      const id = item.eventContext?.objectId;
      return id && ctx.state.objects[id]?.zone === "battlefield" ? id : null;
    },

    eventPlayer(): number | null {
      // A10 (S22): the triggering event's player (the Warden's untapped-creature controller).
      return item.eventContext?.player ?? null;
    },

    fightSource(targetId: string): void {
      const src = item.sourceId ? ctx.state.objects[item.sourceId] : undefined;
      if (!src || src.zone !== "battlefield") return; // CR 701.14b: a creature no longer on the battlefield does not fight
      this.fight(item.sourceId!, targetId);
    },
    sacrificeSource(): void {
      // S23 (ADR-084): the resolving ability's own source pays with itself (the Thundersnake's
      // exit) — a SACRIFICE through the one zone-move primitive (DIES fires; indestructible is
      // no shield: sacrifice is not destruction). No-op if it already left the battlefield
      // (bounced or died in response — the trigger's source id is stale then).
      const src = item.sourceId ? ctx.state.objects[item.sourceId] : undefined;
      if (!src || src.zone !== "battlefield") return;
      ctx.bus.emit("SACRIFICED", { objectId: item.sourceId!, cardId: src.cardId }); // S24 r5: the cause marker
      moveObject(ctx, item.sourceId!, "graveyard");
    },

    targetMatches(cond: { target: number; subtype?: string; cardType?: string; powerAtLeast?: number; nonbasic?: true }): boolean {
      const t = item.targets[cond.target];
      if (!t || t.kind !== "object") return false;
      // R-123 (Molten Rain): "if that land was nonbasic" — the snapshot, wherever the object is now (CR 608.2h)
      if (cond.nonbasic) { const snap = lki[cond.target]; if (!snap || snap.basic) return false; }
      if (cond.nonbasic && cond.subtype === undefined && cond.cardType === undefined && cond.powerAtLeast === undefined) return true;
      const obj = ctx.state.objects[t.id];
      if (!obj || obj.zone !== "battlefield") return false;
      const ch = characteristics(ctx, t.id);
      if (cond.subtype && !ch.subtypes.includes(cond.subtype)) return false;
      if (cond.cardType && !ch.types.includes(cond.cardType)) return false;
      if (cond.powerAtLeast !== undefined && (ch.power ?? 0) < cond.powerAtLeast) return false; // R-112: live, after the pump before it
      return true;
    },

    lawCount(): number {
      return ctx.state.battlefield.filter((id) => ctx.defs.def(getObject(ctx.state, id).cardId).law === true).length;
    },
    exileGraveyard(player: number): void {
      // S55 (R-104): every card there now, each through the one zone-move primitive (a token never rests in a graveyard)
      for (const id of [...ctx.state.players[player as PlayerId].graveyard]) moveObject(ctx, id, "exile");
    },
    extraTurn(player: number): void {
      ctx.state.extraTurns.push(player as PlayerId);
      ctx.bus.emit("EXTRA_TURN", { player: player as PlayerId });
    },
    createLaw(order?: string[]): void {
      // S42a (R-098): a law-maker with its own order turns the duel's sequence to it (once — the pointer is the duel's).
      if (order && order.join() !== ctx.state.lawSequence.order.join()) { ctx.state.lawSequence.order = [...order]; ctx.state.lawSequence.next = 0; }
      // S27 (the Manafleur): the NEXT law of the game-level sequence, as a token (S26 r3: laws are
      // tokens by construction) under the effect's controller; the pointer advances. Random mode
      // draws from the logged game RNG, so replays reproduce the petal.
      const seq = ctx.state.lawSequence;
      if (seq.order.length === 0) return;
      let index: number;
      if (seq.mode === "random") index = ctx.rng.int(seq.order.length, "lawSequence");
      else index = seq.next % seq.order.length;
      const cardId = seq.order[index]!;
      seq.next = (index + 1) % seq.order.length;
      createObject(ctx, cardId, controller, "battlefield", { isToken: true });
    },
    lawMode(): "sequence" | "random" | "accumulate" | "tide" {
      return ctx.state.lawSequence.mode;
    },

    returnSelfAtCleanup(): void {
      // S36 (R-096 word 1): the resolving ability's source; created during a cleanup → the next turn's.
      const sourceId = item.sourceId ?? item.objectId;
      if (!sourceId || ctx.state.objects[sourceId]?.zone !== "battlefield") return;
      const dueTurn = ctx.state.step === "CLEANUP" ? ctx.state.turn + 1 : ctx.state.turn;
      ctx.state.cleanupReturns.push({ objectId: sourceId, dueTurn });
    },

    async untapLandsUpTo(count: number): Promise<void> {
      // R-139 (Snap, CR 608.2d): chosen while the effect is applied, one at a time — any player's lands, not targets.
      // Only tapped lands are offered (untapping an untapped one does nothing, CR 701.26b); with none, nothing is asked.
      for (let i = 0; i < count; i++) {
        const tapped = ctx.state.battlefield.filter((id) => { const o = getObject(ctx.state, id); return o.tapped && ctx.defs.def(o.cardId).types.includes("Land"); });
        if (tapped.length === 0) return;
        if (!requester) throw new Error("untapLandsUpTo needs an agent (not available at initialization)");
        const actions: Action[] = [...tapped.map((objectId) => ({ type: "untapLand" as const, objectId })), { type: "declineOptional" as const }];
        const pick = await requester(controller, "chooseUntap", actions, undefined, { cardId: item.sourceCardId, effects: item.effects });
        if (pick.type === "declineOptional") return;
        if (pick.type !== "untapLand" || !tapped.includes(pick.objectId)) throw new Error("chooseUntap: expected one of the offered lands");
        untapPermanent(ctx, pick.objectId);
      }
    },

    async putLandFromHand(filter: { subtype?: string; basic?: true }): Promise<void> {
      // R-144 (Gaea's Touch; CR 305.4, 608.2d): one matching land card, or none — not a land play. With none in hand nothing is asked.
      const seen = new Set<string>();
      const cards = ctx.state.players[controller].hand.filter((id) => {
        const def = ctx.defs.def(getObject(ctx.state, id).cardId);
        if (!def.types.includes("Land") || (filter.basic && !(def.supertypes ?? []).includes("Basic")) || (filter.subtype && !(def.subtypes ?? []).includes(filter.subtype))) return false;
        if (seen.has(def.id)) return false; // identical cards are one decision
        seen.add(def.id);
        return true;
      });
      if (cards.length === 0) return;
      if (!requester) throw new Error("putLandFromHand needs an agent (not available at initialization)");
      const actions: Action[] = [...cards.map((objectId) => ({ type: "putLand" as const, objectId })), { type: "declineOptional" as const }];
      const pick = await requester(controller, "putLand", actions, undefined, { cardId: item.sourceCardId, effects: item.effects });
      if (pick.type === "declineOptional") return;
      if (pick.type !== "putLand" || !cards.includes(pick.objectId)) throw new Error("putLand: expected one of the offered cards");
      moveObject(ctx, pick.objectId, "battlefield", { controller });
    },

    addTapManaBonus(subtype: string, mana: string): void {
      (ctx.state.tapManaBonuses ??= []).push({ player: controller, subtype, mana }); // R-145
    },

    async chooseColor(): Promise<Color> {
      // R-137 (Wash Out, CR 608.2d): chosen while the effect is applied — a logged decision among the five colours.
      if (!requester) throw new Error("chooseColor needs an agent (not available at initialization)");
      const actions: Action[] = COLORS.map((color) => ({ type: "chooseColor" as const, color }));
      const pick = await requester(controller, "chooseColor", actions, undefined, { cardId: item.sourceCardId, effects: item.effects });
      if (pick.type !== "chooseColor") throw new Error("expected chooseColor");
      return pick.color;
    },

    async revealRandomIfNamed(onHit: Effect[]): Promise<void> {
      // S36 (R-096 words 3–4, the Collector): name (a logged choice among the hand's distinct names —
      // forced and unlogged when there is one), reveal one at random (the game RNG), resolve on a hit.
      const hand = ctx.state.players[controller].hand;
      if (hand.length === 0) return;
      const names = new Map<string, string>();
      for (const id of hand) { const cid = getObject(ctx.state, id).cardId; if (!names.has(cid)) names.set(cid, ctx.defs.def(cid).name); }
      const actions: Action[] = [...names.entries()].map(([cardId, name]) => ({ type: "nameCard" as const, cardId, name }));
      let pick = actions[0]!;
      if (actions.length > 1) {
        if (!requester) throw new Error("revealRandomIfNamed needs an agent (not available at initialization)");
        pick = await requester(controller, "chooseName", actions, undefined, { cardId: item.sourceCardId, effects: item.effects });
      }
      if (pick.type !== "nameCard") throw new Error("expected nameCard");
      const idx = ctx.rng.int(hand.length, "reveal");
      const revealedCardId = getObject(ctx.state, hand[idx]!).cardId;
      const hit = revealedCardId === pick.cardId;
      ctx.bus.emit("REVEALED", { player: controller, cardId: revealedCardId, named: pick.name, hit });
      if (hit) for (const e of onHit) await resolveEffect(e, makeEffectContext(ctx, item, requester));
    },

    async exileThenReturn(objectId: string, under: "yourControl" | "owner" = "yourControl"): Promise<void> {
      // A8 blink: exile (not a death), then back under the effect controller's
      // control as a NEW object — ETB triggers fire from the second move.
      // Post-S71a (R-129, Discontinuous Flash): `owner` — back under its OWNER's control (CR 110.2: the controller is
      // whoever it enters under); a new object (400.7): out of combat, untapped, summoning sick, its counters and
      // damage gone, a spell aimed at it left without its target (608.2b).
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "battlefield") return;
      const exiled = moveObject(ctx, objectId, "exile");
      if (!exiled || !ctx.state.objects[exiled]) return; // tokens cease to exist in exile (CR 111.8)
      const back = under === "owner" ? (ctx.state.objects[exiled]!.owner as PlayerId) : controller;
      // R-114 (CR 303.4f-g): an Aura returning is attached to a host its new controller chooses as it enters (not
      // targeted); with no legal host it stays in exile.
      let attachedTo: string | undefined;
      if ((ctx.defs.def(ctx.state.objects[exiled]!.cardId).subtypes ?? []).includes("Aura")) {
        const host = await chooseAuraHost(ctx, ctx.state.objects[exiled]!.cardId, back, requester);
        if (!host) return;
        attachedTo = host;
      }
      moveObject(ctx, exiled, "battlefield", { controller: back, ...(attachedTo ? { attachedTo } : {}) });
    },

    dealDamage(target: ResolvedTarget, amount: number, from?: "eventObject"): void {
      if (target.kind === "stackItem") throw new Error("cannot damage a stack item");
      // A10 (S22): the Warden's law — the EVENT's object is the damage source, so its own
      // lifelink/deathtouch apply (lifelink walks free: its controller nets zero).
      if (from === "eventObject" && item.eventContext?.objectId) {
        const ec = item.eventContext;
        dealDamage(ctx, { id: ec.objectId!, cardId: ec.cardId ?? item.sourceCardId, controller: (ec.player ?? controller) as PlayerId }, target, amount, false);
        return;
      }
      // Post-S71a (concern 39): a source gone from the battlefield keeps the lifelink it had (CR 702.15b, last-known information)
      dealDamage(ctx, sourceForDamage(), target, amount, false, item.eventContext?.sourceLifelink ? { lifelink: true } : undefined);
    },

    bounce(objectId: string, to: "hand" | "libraryTop" = "hand"): void {
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "battlefield") return;
      // A10 (S22): libraryTop — Temporal Spring. Not a hand return: RETURNED_TO_HAND never fires.
      if (to === "libraryTop") moveObject(ctx, objectId, "library", { position: "top" });
      else moveObject(ctx, objectId, "hand");
    },

    counterSpell(stackItemId: string): void {
      const idx = ctx.state.stack.findIndex((s) => s.id === stackItemId);
      if (idx === -1) return;
      // "This spell can't be countered" (Blurred Mongoose): the counter
      // resolves but does nothing to it.
      const target = ctx.state.stack[idx]!;
      if ((ctx.defs.def(target.sourceCardId).keywords ?? []).includes("cant be countered")) return;
      const [countered] = ctx.state.stack.splice(idx, 1);
      if (countered!.objectId) moveObject(ctx, countered!.objectId, "graveyard");
    },

    draw(player: number, count: number): void {
      for (let i = 0; i < count; i++) drawCard(ctx, player as PlayerId);
    },

    exchangeControl(idA: string, idB: string): void {
      // Post-S71a (R-126; CR 701.12a, 611.2a). The relation is read again as it resolves: no longer sharing a
      // permanent type makes the second target illegal, and the exchange doesn't happen. One controller: nothing.
      const a = ctx.state.objects[idA], b = ctx.state.objects[idB];
      if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield") return;
      if (!sharePermanentType(ctx, idA, idB)) return;
      const ca = a.controller, cb = b.controller;
      if (ca === cb) return;
      for (const [objectId, controller] of [[idA, cb], [idB, ca]] as const) {
        ctx.state.continuousEffects.push({ kind: "gainControl", objectId, controller, duration: "INDEFINITELY", sourceStackItemId: item.id, ...(item.sourceCardId ? { sourceCardId: item.sourceCardId } : {}), timestamp: nextTimestamp(ctx.state) });
      }
    },

    addContinuousEffect(effect: ResolvedContinuousEffect): void {
      if (effect.duration === "WHILE_SOURCE_ON_BATTLEFIELD") {
        throw new Error("resolved effects cannot have static duration");
      }
      ctx.state.continuousEffects.push({
        kind: effect.kind,
        objectId: effect.objectId,
        ...(effect.power !== undefined && { power: effect.power }),
        ...(effect.toughness !== undefined && { toughness: effect.toughness }),
        ...(effect.keyword !== undefined && { keyword: effect.keyword }),
        ...(effect.what !== undefined && { what: effect.what }),
        ...(effect.controller !== undefined && { controller: effect.controller as PlayerId }),
        duration: effect.duration,
        sourceStackItemId: item.id,
        ...(item.sourceCardId ? { sourceCardId: item.sourceCardId } : {}),
        timestamp: nextTimestamp(ctx.state),
      });
    },

    addMana(player: number, mana: string): void {
      const pool = ctx.state.players[player as PlayerId].manaPool;
      for (const sym of parseManaProduction(mana)) pool[sym.symbol] += 1;
    },

    async sacrificeChoose(playerNum: number, count: number, predicate: "permanent" | "creature" | "land"): Promise<void> {
      // S31 (R-094 word 1 — annihilator / the edict shape): the stated player picks one permanent at a
      // time from what they still control (a lone candidate is forced, ADR-014; the request carries
      // the resolving ability as its source so the chooser sees WHAT is asking), then the picks leave
      // TOGETHER through the batch primitive — simultaneous per CR 701.17, DIES triggers pend, and
      // "sacrifices two permanents" with one permanent takes the one.
      const player = playerNum as PlayerId;
      const chosen: string[] = [];
      for (let n = 0; n < count; n++) {
        const cands = ctx.state.battlefield.filter((id) => !chosen.includes(id) && getObject(ctx.state, id).controller === player && (predicate === "permanent" || (predicate === "land" ? ctx.defs.def(getObject(ctx.state, id).cardId).types.includes("Land") : isCreature(ctx, id))));
        if (cands.length === 0) break;
        const actions: Action[] = cands.map((objectId) => ({ type: "sacrifice" as const, objectId }));
        let pick: Action = actions[0]!;
        if (actions.length > 1) {
          if (!requester) throw new Error("sacrifice (edict) needs an agent (not available at initialization)");
          pick = await requester(player, "chooseSacrifice", actions, undefined, { cardId: item.sourceCardId, effects: item.effects });
        }
        if (pick.type !== "sacrifice") throw new Error("expected sacrifice");
        chosen.push(pick.objectId);
      }
      for (const id of chosen) ctx.bus.emit("SACRIFICED", { objectId: id, cardId: getObject(ctx.state, id).cardId }); // S24 r5: the cause marker
      moveBatchToGraveyard(ctx, chosen);
    },

    ...sharedOps(ctx, controller, requester, item.sourceId),
    ...discardOp(ctx, controller, requester, (cardId) => { if (!ctx.defs.def(cardId).types.includes("Land")) discardedNonland += 1; }),
    ...searchOp(ctx, requester, { cardId: item.sourceCardId, effects: item.effects }),
  };
}

/** ADR-068 Amendment 1: search implementation. Candidates are the matching
 * library cards, deduplicated by cardId for the request (one action per
 * distinct card, like R-029's hand dedup); the chooser sees them as
 * `revealed`; decline is always actions[0] (ADR-014 auto-takes it when
 * nothing matches). The library is shuffled afterwards no matter what
 * (CR 701.19) through the logged game RNG, so replay reproduces it. */
function searchOp(ctx: EngineCtx, requester?: EffectRequester, source?: { cardId: string; effects: Effect[] }) {
  return {
    async searchLibrary(playerNum: number, predicate: "basicLand" | "landCard" | "anyCard" | "creatureCard" | `subtype:${string}`, to: "hand" | "battlefield" | "graveyard", entersTapped: boolean, count = 1, filter: SearchFilter = {}, libraryOf?: number): Promise<void> {
      const player = playerNum as PlayerId;
      // R-143 (Bribery): the searcher looks through another player's library; that library is the one shuffled.
      const owner = (libraryOf ?? player) as PlayerId;
      const p = ctx.state.players[owner];
      // S30 (R-093, Buried Alive): "up to N" — one logged pick per card (the picked card leaves the
      // library before the next pick's candidates are drawn), decline ends the search early.
      for (let n = 0; n < count; n++) {
        const matches = p.library.filter((id) => {
          const def = ctx.defs.def(getObject(ctx.state, id).cardId);
          // Post-S72 (R-132): the colour and mana-value filters (a card's colours from its mana cost, ADR-019).
          if (filter.color) { const cs = cardColors(def); if (!cs.includes(filter.color) || (filter.monocolored && cs.length !== 1)) return false; }
          if (filter.manaValueAtMost !== undefined && manaValue(parseManaCost(def.manaCost)) > filter.manaValueAtMost) return false;
          if (predicate === "anyCard") return true;
          if (predicate === "creatureCard") return def.types.includes("Creature");
          if (predicate === "landCard") return def.types.includes("Land"); // post-S70 (the green restricted card under study): any land card
          if (predicate.startsWith("subtype:")) return (def.subtypes ?? []).includes(predicate.slice("subtype:".length)); // ADR-076: Goblin Matron
          return def.types.includes("Land") && (def.supertypes ?? []).includes("Basic");
        });
        const seen = new Set<string>();
        const candidates: string[] = [];
        for (const id of matches) {
          const cardId = getObject(ctx.state, id).cardId;
          if (seen.has(cardId)) continue;
          seen.add(cardId);
          candidates.push(id);
        }
        const actions: Action[] = [{ type: "declineSearch" }, ...candidates.map((objectId) => ({ type: "searchPick" as const, objectId }))];
        let pick: Action = actions[0]!;
        if (candidates.length > 0) {
          if (!requester) throw new Error("searchLibrary needs an agent (not available at initialization)");
          const revealed = candidates.map((objectId) => ({ objectId, cardId: getObject(ctx.state, objectId).cardId }));
          // S31: the request carries the resolving effect as its source — a search TO THE GRAVEYARD
          // (Buried Alive) wants the best reanimation target, not the Tutor's castable-soon pick.
          pick = await requester(player, "searchLibrary", actions, revealed, source);
        }
        if (pick.type !== "searchPick") break; // nothing to find, or the player stops
        const foundCardId = getObject(ctx.state, pick.objectId).cardId; // before the move — ids die on zone moves
        moveObject(ctx, pick.objectId, to, to === "battlefield" ? { tapped: entersTapped, ...(owner !== player ? { controller: player } : {}) } : {});
        // S22 r4 (CR 701.19.4): a restricted search reveals its find (Goblin Matron's Goblin,
        // Rampant Growth's basic); anyCard (Demonic Tutor) stays hidden.
        if (predicate !== "anyCard") ctx.bus.emit("SEARCH_REVEAL", { player, cardId: foundCardId });
      }
      // Shuffle always follows a search (CR 701.19) — logged RNG, replay-covered.
      p.library = ctx.rng.shuffle(p.library, "shuffle");
      ctx.bus.emit("SHUFFLED", { player: owner }); // S24 r3: the shuffle sound's event
    },
  };
}

/** Ops with no dependency on a stack item, shared with the init context. `asController` = the
 * effect's controller — battlefield returns enter under THEIR control (CR 611.2-family: the player
 * instructed to put it there controls it). Own-graveyard customers never noticed (owner == effect
 * controller); the ADR-038 who:"any" amendment makes it load-bearing (the Usher claims the guest). */
/** `sourceId` (post-S72, R-130): the resolving ability's source — what a linked exile is linked to. */
function sharedOps(ctx: EngineCtx, asController: PlayerId, requester?: EffectRequester, sourceId?: string) {
  return {
    // Post-S70 (R-121, Balance): how many of `what` the player has above the fewest any player has, read now.
    overFewest(player: number, what: "land" | "hand" | "creature"): number {
      const n = (p: PlayerId) => what === "hand" ? ctx.state.players[p].hand.length
        : ctx.state.battlefield.filter((id) => getObject(ctx.state, id).controller === p && (what === "land" ? ctx.defs.def(getObject(ctx.state, id).cardId).types.includes("Land") : isCreature(ctx, id))).length;
      return Math.max(0, n(player as PlayerId) - Math.min(n(0), n(1)));
    },

    createToken(player: number, tokenId: string, count: number, pt?: { power: number; toughness: number }, tapped?: boolean): void {
      for (let i = 0; i < count; i++) {
        // A10 (S22): pt locks the token's base P/T at creation (Overload's X/X Weird). S40: `tapped` (Shadow Summoning).
        createObject(ctx, tokenId, player as PlayerId, "battlefield", { isToken: true, ...(pt ? { basePT: pt } : {}), ...(tapped ? { tapped: true } : {}) });
      }
    },

    // S70 (R-118, Ranksmere): a token copy — the original's def and the base P/T its creating effect locked (the
    // copiable values, CR 707.2 / 111.3); no counters, damage, tapped status or continuous effects come with it.
    createTokenCopy(objectId: string, count: number): void {
      const src = ctx.state.objects[objectId];
      if (!src || src.zone !== "battlefield" || !src.isToken) return;
      for (let i = 0; i < count; i++) createObject(ctx, src.cardId, asController, "battlefield", { isToken: true, ...(src.basePT ? { basePT: { ...src.basePT } } : {}) });
    },

    addCounters(objectId: string, kind: CounterKind, count: number): void {
      // S26: named kinds (Clio's depth) share the record with the P/T pair — inert to characteristics().
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "battlefield") return;
      obj.counters[kind] = (obj.counters[kind] ?? 0) + count;
    },

    removeAllCounters(objectId: string, kind: CounterKind): void {
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "battlefield" || !obj.counters[kind]) return;
      obj.counters[kind] = 0;
    },

    gainLife(player: number, amount: number): void {
      gainLife(ctx, player as PlayerId, amount);
    },

    /** ADR-070 Amendment 3 (R-046): mill is a zone move, not a draw — an
     * empty library mills what it can and never sets attemptedDrawFromEmpty. */
    mill(player: number, count: number): void {
      const p = ctx.state.players[player as PlayerId];
      for (let i = 0; i < count; i++) {
        const top = p.library[0];
        if (top === undefined) return;
        const cardId = getObject(ctx.state, top).cardId; // before the move: ids are reissued on zone change (CR 400.7)
        moveObject(ctx, top, "graveyard");
        ctx.bus.emit("MILLED", { player: player as PlayerId, objectId: top, cardId });
      }
    },

    loseLife(player: number, amount: number): void {
      loseLife(ctx, player as PlayerId, amount);
    },

    destroy(objectId: string): void {
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "battlefield") return;
      if (characteristics(ctx, objectId).keywords.has("indestructible")) return;
      moveObject(ctx, objectId, "graveyard");
    },

    destroyMany(objectIds: string[]): void {
      const ids = objectIds.filter((id) => {
        const obj = ctx.state.objects[id];
        return !!obj && obj.zone === "battlefield" && !characteristics(ctx, id).keywords.has("indestructible");
      });
      moveBatchToGraveyard(ctx, ids);
    },

    tap(objectId: string): void {
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "battlefield" || obj.tapped) return;
      obj.tapped = true;
      ctx.bus.emit("TAPPED", { objectId });
    },

    untap(objectId: string): void {
      untapPermanent(ctx, objectId); // post-S65 (R-113): a stun counter is removed instead (CR 122.1d)
    },

    exile(objectId: string, linked?: boolean): void {
      const obj = ctx.state.objects[objectId];
      if (!obj || (obj.zone !== "battlefield" && obj.zone !== "graveyard")) return; // S55: a graveyard card too (Faerie Macabre)
      // Post-S72 (R-130): "until this leaves the battlefield" — with the source already gone, nothing happens (CR 610.3b).
      const src = linked && sourceId ? ctx.state.objects[sourceId] : undefined;
      if (linked && (!src || src.zone !== "battlefield")) return;
      const exiled = moveObject(ctx, objectId, "exile"); // not a death: no DIES trigger fires (700.4)
      if (linked && exiled) (ctx.state.linkedExiles ??= []).push({ sourceId: sourceId!, exiledId: exiled }); // a token is gone (CR 111.7)
    },

    putOnBottom(objectId: string): void {
      // S66 (R-115): from a graveyard only — to the bottom of its OWNER's library (zone arrays are owner-keyed).
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "graveyard") return;
      moveObject(ctx, objectId, "library", { position: "bottom" });
    },

    async returnFromGraveyard(objectId: string, to: "battlefield" | "hand", opts?: { temporary?: boolean; withCounters?: { kind: "+1/+1"; count: number }; tapped?: boolean }): Promise<void> {
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "graveyard") return; // raced away: nothing to return
      // Post-S65 (R-114, CR 303.4f-g): an Aura put onto the battlefield without being cast is attached to a host its
      // controller chooses as it enters (not targeted); with no legal host it stays in the graveyard.
      let attachedTo: string | undefined;
      if (to === "battlefield" && (ctx.defs.def(obj.cardId).subtypes ?? []).includes("Aura")) {
        const host = await chooseAuraHost(ctx, obj.cardId, asController, requester);
        if (!host) return;
        attachedTo = host;
      }
      // Battlefield returns enter under the effect controller's control (the Usher's guest is
      // HERS); hand returns go to the owner's hand as ever (zone arrays are owner-keyed).
      // S30 (the Skeleton): `tapped` — it returns tapped.
      const newId = moveObject(ctx, objectId, to, to === "battlefield" ? { controller: asController, ...(opts?.tapped ? { tapped: true } : {}), ...(attachedTo ? { attachedTo } : {}) } : {}); // to battlefield fires ETB triggers normally
      if (!newId || to !== "battlefield" || !ctx.state.objects[newId]) return;
      // A10 (S22): Graceful Restoration's rider — it enters with counters.
      if (opts?.withCounters) {
        const back = ctx.state.objects[newId]!;
        back.counters[opts.withCounters.kind] = (back.counters[opts.withCounters.kind] ?? 0) + opts.withCounters.count;
      }
      // A10 word 3 (S22): the temporary package — haste (riding THIS object; a blinked guest is a
      // new object and sheds it — the launder) and the end-step sacrifice. During/after the END
      // step the toll falls due next turn (the delayed trigger's "next end step").
      if (opts?.temporary) {
        ctx.state.continuousEffects.push({
          kind: "grantKeyword",
          objectId: newId,
          keyword: "haste",
          duration: "UNTIL_SOURCE_LEAVES",
          sourceStackItemId: "temporary-reanimate",
          timestamp: nextTimestamp(ctx.state),
        });
        const atOrPastEnd = ctx.state.step === "END" || ctx.state.step === "CLEANUP";
        ctx.state.endStepSacrifices.push({ objectId: newId, dueTurn: atOrPastEnd ? ctx.state.turn + 1 : ctx.state.turn });
      }
    },

    eachDamagesItself(ids: string[]): void {
      // S62 (R-108): simultaneous — every power is read first; a creature of power 0 or less deals nothing
      const hits = ids.map((id) => ({ id, o: ctx.state.objects[id], power: ctx.state.objects[id]?.zone === "battlefield" ? characteristics(ctx, id).power : 0 })).filter((h) => h.o && h.o.zone === "battlefield" && h.power > 0);
      for (const h of hits) dealDamage(ctx, { id: h.id, cardId: h.o!.cardId, controller: h.o!.controller }, { kind: "object", id: h.id }, h.power, false);
    },

    fight(idA: string, idB: string): void {
      const a = ctx.state.objects[idA];
      const b = ctx.state.objects[idB];
      if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield") return;
      // Simultaneous (CR 701.14a): read both powers before dealing either side.
      const powerA = characteristics(ctx, idA).power;
      const powerB = characteristics(ctx, idB).power;
      if (powerA > 0) {
        dealDamage(ctx, { id: idA, cardId: a.cardId, controller: a.controller }, { kind: "object", id: idB }, powerA, false);
      }
      if (powerB > 0) {
        dealDamage(ctx, { id: idB, cardId: b.cardId, controller: b.controller }, { kind: "object", id: idA }, powerB, false);
      }
    },
  };
}

/** ADR-029 discard implementation. `caster` = controller of the discarding effect. */
function discardOp(ctx: EngineCtx, caster: PlayerId, requester?: EffectRequester, onDiscard?: (cardId: string) => void) {
  const matchesFilter = (cardId: string, filter?: DiscardFilter): boolean => {
    if (!filter) return true;
    const def = ctx.defs.def(cardId);
    if (filter === "nonland") return !def.types.includes("Land"); // post-S70 (Thought Replacement)
    return !def.types.includes("Creature") && !def.types.includes("Land"); // noncreatureNonland
  };

  return {
    // S28 (ADR-098, Brainstorm): N picks from hand (one representative per cardId — identical cards
    // are one decision), then the picks go to the library top in REVERSE pick order so the first
    // pick ends on top. A short hand puts back what it has.
    async putOnTop(playerNum: number, count: number): Promise<void> {
      const player = playerNum as PlayerId;
      const picks: string[] = [];
      for (let i = 0; i < count; i++) {
        const hand = ctx.state.players[player].hand.filter((id) => !picks.includes(id));
        if (hand.length === 0) break;
        const seen = new Set<string>();
        const candidates: string[] = [];
        for (const id of hand) {
          const cardId = getObject(ctx.state, id).cardId;
          if (seen.has(cardId)) continue;
          seen.add(cardId);
          candidates.push(id);
        }
        let pick = candidates[0]!;
        if (candidates.length > 1) {
          if (!requester) throw new Error("putOnTop needs an agent (not available at initialization)");
          const a = await requester(player, "putOnTop", candidates.map((objectId) => ({ type: "putOnTop", objectId })));
          if (a.type !== "putOnTop") throw new Error("expected putOnTop");
          pick = a.objectId;
        }
        picks.push(pick);
      }
      for (const id of [...picks].reverse()) moveObject(ctx, id, "library", { position: "top" });
    },
    // S46 (R-100, Ponder): look at the top N and put them back in any order — the player picks which goes on top next
    // (one representative per cardId), the first pick ends on top; then, if the card allows, the player may shuffle.
    // A reorder within the library is not a zone change (no moveObject): the shuffle's own precedent.
    async reorderTop(playerNum: number, count: number, mayShuffle: boolean): Promise<void> {
      const player = playerNum as PlayerId;
      const p = ctx.state.players[player];
      const top = p.library.slice(0, count);
      if (top.length === 0) return;
      const revealed = top.map((id) => ({ objectId: id, cardId: getObject(ctx.state, id).cardId }));
      const order: string[] = [];
      let rest = [...top];
      while (rest.length > 1) {
        const seen = new Set<string>();
        const candidates: string[] = [];
        for (const id of rest) { const c = getObject(ctx.state, id).cardId; if (seen.has(c)) continue; seen.add(c); candidates.push(id); }
        let pick = candidates[0]!;
        if (candidates.length > 1) {
          if (!requester) throw new Error("reorderTop needs an agent (not available at initialization)");
          const a = await requester(player, "orderTop", candidates.map((objectId) => ({ type: "putOnTop", objectId })), revealed);
          if (a.type !== "putOnTop") throw new Error("expected putOnTop");
          pick = a.objectId;
        }
        order.push(pick);
        rest = rest.filter((id) => id !== pick);
      }
      order.push(...rest);
      p.library = [...order, ...p.library.slice(order.length)];
      if (mayShuffle) {
        if (!requester) throw new Error("reorderTop needs an agent (not available at initialization)");
        const a = await requester(player, "mayShuffle", [{ type: "acceptOptional" }, { type: "declineOptional" }], revealed);
        if (a.type === "acceptOptional") {
          p.library = ctx.rng.shuffle(p.library, "shuffle");
          ctx.bus.emit("SHUFFLED", { player });
        }
      }
    },
    async discard(playerNum: number, count: number | "all", mode: DiscardMode, filter?: DiscardFilter): Promise<void> {
      const player = playerNum as PlayerId;
      // S50 (R-102): the resolution hears each card it discards (Seasoned Pyromancer counts the nonland ones).
      const toss = (id: string) => { onDiscard?.(getObject(ctx.state, id).cardId); discardCard(ctx, id); };
      // S45 (R-099, Dragon Mage): "discards their hand" — every card, no choice (CR 701.8a); in hand order.
      if (count === "all") {
        for (const id of [...ctx.state.players[player].hand]) toss(id);
        return;
      }
      for (let i = 0; i < count; i++) {
        const hand = ctx.state.players[player].hand;
        if (hand.length === 0 && mode !== "casterChooses") return;

        if (mode === "random") {
          const idx = ctx.rng.int(hand.length, "discard");
          toss(hand[idx]!);
          continue;
        }

        // Choice modes: one representative per cardId (identical picks are one decision).
        const chooser = mode === "casterChooses" ? caster : player;
        const seen = new Set<string>();
        const candidates: string[] = [];
        for (const id of hand) {
          const cardId = getObject(ctx.state, id).cardId;
          if (seen.has(cardId)) continue;
          if (mode === "casterChooses" && !matchesFilter(cardId, filter)) continue;
          seen.add(cardId);
          candidates.push(id);
        }

        // S19 round 2 (Chris's Duress note): the CASTER's choice always reveals the hand and always
        // asks — CR-wise Duress reveals regardless of matches ("target opponent reveals their hand"),
        // and with 0 or 1 legal picks the old fast path skipped the request, so the caster never saw
        // anything. 0 candidates → a single acknowledge action (declineOptional) beside the reveal.
        if (mode === "casterChooses") {
          if (!requester) throw new Error("discard choice modes need an agent (not available at initialization)");
          const revealed = hand.map((id) => ({ objectId: id, cardId: getObject(ctx.state, id).cardId }));
          const actions: Action[] =
            candidates.length > 0 ? candidates.map((objectId) => ({ type: "discard", objectId })) : [{ type: "declineOptional" }];
          const pick = await requester(chooser, "discard", actions, revealed);
          if (pick.type === "discard") toss(pick.objectId);
          else if (candidates.length > 0) throw new Error("expected discard action");
          else return; // nothing to take; the reveal was the effect
          continue;
        }

        if (candidates.length === 0) return;
        let pickId = candidates[0]!;
        if (candidates.length > 1) {
          if (!requester) throw new Error("discard choice modes need an agent (not available at initialization)");
          const actions: Action[] = candidates.map((objectId) => ({ type: "discard", objectId }));
          const pick = await requester(chooser, "discard", actions, undefined);
          if (pick.type !== "discard") throw new Error("expected discard action");
          pickId = pick.objectId;
        }
        toss(pickId);
      }
    },
  };
}

/**
 * Stack-item-less EffectContext for initialization-time effects — MatchSpec
 * `effectAtStart` modifiers (ADR-012). No targets, no X, no agent choices.
 */
export function makeInitEffectContext(ctx: EngineCtx, player: PlayerId): EffectContext {
  return {
    target(): ResolvedTarget | null {
      throw new Error("initialization effects cannot target");
    },
    players(who: Who): PlayerId[] {
      switch (who) {
        case "you":
          return [player];
        case "opponent":
          return [opponentOf(player)];
        case "eachPlayer":
          return [0, 1];
        case "target":
        case "controllerOfTarget":
        case "eventPlayer":
          throw new Error("initialization effects cannot reference targets");
      }
    },
    targetsOfSpec(): ResolvedTarget[] {
      return []; // initialization effects have no targets (ADR-012)
    },
    objectsInScope(scope: Scope): string[] {
      switch (scope) {
        case "creaturesYouControl":
          return ctx.state.battlefield.filter(
            (id) => getObject(ctx.state, id).controller === player && isCreature(ctx, id),
          );
        case "creaturesYouDontControl":
          return ctx.state.battlefield.filter(
            (id) => getObject(ctx.state, id).controller !== player && isCreature(ctx, id),
          );
        case "laws":
          return ctx.state.battlefield.filter((id) => ctx.defs.def(getObject(ctx.state, id).cardId).law === true);
        case "allCreatures":
          return ctx.state.battlefield.filter((id) => isCreature(ctx, id));
        case "allPermanents":
          return [...ctx.state.battlefield];
        case "permanentsYouControl":
          return ctx.state.battlefield.filter((id) => getObject(ctx.state, id).controller === player);
        default:
          return []; // no source at initialization: "self"/"attached" select nothing
      }
    },
    amount(a: Amount): number {
      if (typeof a === "number") return a;
      return 0; // no X, no LKI at initialization
    },
    eventPlayer(): number | null {
      return null; // initialization has no triggering event
    },
    eventObject(): string | null {
      return null;
    },
    sacrificeSource(): void {
      throw new Error("initialization effects have no source to sacrifice");
    },
    fightSource(): void {
      throw new Error("initialization effects have no source to fight with");
    },
    createLaw(): void {
      throw new Error("initialization effects cannot create laws");
    },
    lawCount(): number {
      return 0;
    },
    exileGraveyard(player: number): void {
      for (const id of [...ctx.state.players[player as PlayerId].graveyard]) moveObject(ctx, id, "exile");
    },
    extraTurn(): void {
      throw new Error("initialization effects cannot grant turns");
    },
    lawMode(): "sequence" | "random" | "accumulate" | "tide" {
      return ctx.state.lawSequence.mode;
    },
    dealDamage(target: ResolvedTarget, amount: number): void {
      if (target.kind === "stackItem") throw new Error("cannot damage a stack item");
      dealDamage(ctx, { id: "init", cardId: "init", controller: player }, target, amount, false);
    },
    bounce(objectId: string, to: "hand" | "libraryTop" = "hand"): void {
      const obj = ctx.state.objects[objectId];
      if (!obj || obj.zone !== "battlefield") return;
      if (to === "libraryTop") moveObject(ctx, objectId, "library", { position: "top" });
      else moveObject(ctx, objectId, "hand");
    },
    counterSpell(): void {
      throw new Error("initialization effects cannot counter");
    },
    draw(player_: number, count: number): void {
      for (let i = 0; i < count; i++) drawCard(ctx, player_ as PlayerId);
    },
    exchangeControl(): void { throw new Error("exchangeControl outside a resolving spell"); },
    addContinuousEffect(): void {
      throw new Error("initialization effects cannot create continuous effects (no source to bound them)");
    },
    targetMatches(): boolean {
      return false; // no targets at initialization
    },
    exileThenReturn(): void {
      throw new Error("initialization effects cannot blink");
    },
    addMana(): void {
      throw new Error("initialization effects cannot add mana (pools empty before turn 1)");
    },
    async sacrificeChoose(): Promise<void> {
      throw new Error("initialization effects cannot ask a player to sacrifice");
    },
    returnSelfAtCleanup(): void {
      throw new Error("initialization effects have no source to return");
    },
    async chooseColor(): Promise<Color> {
      throw new Error("initialization effects cannot choose a colour");
    },
    async putLandFromHand(): Promise<void> {
      throw new Error("initialization effects cannot put a land from hand");
    },
    addTapManaBonus(): void {
      throw new Error("initialization effects cannot add mana");
    },
    async untapLandsUpTo(): Promise<void> {
      throw new Error("initialization effects cannot choose lands to untap");
    },
    async revealRandomIfNamed(): Promise<void> {
      throw new Error("initialization effects cannot ask a player to name a card");
    },
    ...sharedOps(ctx, player),
    ...discardOp(ctx, player), // random mode works; choice modes throw without a requester
    ...searchOp(ctx), // throws if a match exists (no agent at initialization); no-match shuffles
  };
}


/** A4: counting value refs, evaluated live. `count`/`maxPower` scan battlefield permanents
 * from `controller`'s point of view; `graveyardCount` counts cards. Used by resolved effects
 * (Tendrils), statics (Gaean Wurm, Werebear's threshold) and cost reduction (Baru). */
/** Refs that only a resolving stack item can answer (its targets, its event, its payment) — statics and cost
 * reductions read them as zero. S40: one guard for the three live-evaluation sites. */
export type StackOnlyRef = Extract<ValueRef, { ref: "targetPower" | "targetToughness" | "targetManaValue" | "eventDamage" | "xPaid" | "sacrificedPower" | "manaSpent" | "sourcePower" | "sourceToughness" | "eventPower" | "eventLife" | "discardedNonland" }>;
const STACK_ONLY = new Set(["targetPower", "targetToughness", "targetManaValue", "eventDamage", "xPaid", "sacrificedPower", "manaSpent", "sourcePower", "sourceToughness", "eventPower", "eventLife", "discardedNonland"]);
export function isStackOnlyRef(v: ValueRef): v is StackOnlyRef {
  return STACK_ONLY.has(v.ref);
}

export function evaluateValueRef(ctx: EngineCtx, ref: Exclude<ValueRef, StackOnlyRef>, controller: PlayerId, sourceId?: string, eventObjectId?: string): number {
  if (ref.ref === "countersOnSelf") {
    // S26 (member eight — Clio): the source's own counters of a kind, live, times the bounded literal.
    // Zero when the source is gone (a graveyard card holds no counters — CR 122.2 by construction).
    const src = sourceId ? ctx.state.objects[sourceId] : undefined;
    if (!src || src.zone !== "battlefield") return 0;
    return (src.counters[ref.kind] ?? 0) * (ref.times ?? 1);
  }
  if (ref.ref === "attachedPower") {
    // S56 (R-105, Protocol): the enchanted creature's power, live; zero when the Aura is attached to nothing.
    const src = sourceId ? ctx.state.objects[sourceId] : undefined;
    const host = src?.attachedTo ? ctx.state.objects[src.attachedTo] : undefined;
    return host && host.zone === "battlefield" ? characteristics(ctx, host.id).power ?? 0 : 0;
  }
  if (ref.ref === "handCount") {
    // Post-S72 (R-131, Nyxathid): a hand's size, live. `chosen` reads the source's stamped choice — zero without one.
    const src = sourceId ? ctx.state.objects[sourceId] : undefined;
    const who = ref.who === "you" ? controller : ref.who === "opponent" ? opponentOf(controller) : src?.chosenPlayer;
    return who === undefined ? 0 : ctx.state.players[who].hand.length * (ref.times ?? 1);
  }
  if (ref.ref === "graveyardCount") {
    const who = ref.who === "you" ? controller : opponentOf(controller);
    const yard = ctx.state.players[who].graveyard;
    // A10 (S22): typed counts (Overload's instants-and-sorceries).
    if (!ref.types) return yard.length;
    return yard.filter((id) => {
      const def = ctx.defs.def(getObject(ctx.state, id).cardId);
      return ref.types!.some((t) => def.types.includes(t));
    }).length;
  }
  const pred = ref.predicate;
  const ids = ctx.state.battlefield.filter((id) => {
    const obj = getObject(ctx.state, id);
    const want = pred.controller ?? "you";
    if (want === "you" && obj.controller !== controller) return false;
    if (want === "opponent" && obj.controller === controller) return false;
    if (pred.other && sourceId && id === sourceId) return false;
    const def = ctx.defs.def(obj.cardId);
    if (pred.cardType && !def.types.includes(pred.cardType)) return false;
    if (pred.subtype && !(def.subtypes ?? []).includes(pred.subtype)) return false;
    if (pred.basic && !(def.supertypes ?? []).includes("Basic")) return false; // R-140
    if (pred.attacking && !ctx.state.combat.attackers.includes(id)) return false;
    if (pred.blocking && !ctx.state.combat.blocks.some((b) => b.blocker === id)) return false; // R-142
    if (pred.color && !cardColors(def).includes(pred.color)) return false; // R-142
    if (pred.otherThanEvent && id === eventObjectId) return false; // R-142
    return true;
  });
  if (ref.ref === "count") return ids.length;
  let best = 0;
  for (const id of ids) best = Math.max(best, characteristics(ctx, id).power);
  return best;
}
