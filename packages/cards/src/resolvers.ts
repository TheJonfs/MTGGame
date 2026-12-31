import type { Color } from "./mana.js";
import type { Amount, CounterKind, DiscardFilter, DiscardMode, Duration, Effect, EffectCondition, EffectType, Keyword, PTAmount, Scope, Who } from "./types.js";

/**
 * The seam between vocabulary and engine (engine-design §1 dependency rule):
 * resolvers live here, but state mutation happens through EffectContext,
 * which the engine implements. Resolvers never see engine internals.
 */

export type ResolvedTarget =
  | { kind: "object"; id: string }
  | { kind: "player"; player: number }
  | { kind: "stackItem"; id: string };

/** A continuous effect created by a resolved spell/ability (pump, EOT restrict). */
export interface ResolvedContinuousEffect {
  kind: "modifyPT" | "grantKeyword" | "restrict" | "gainControl";
  objectId: string;
  /** S26 (gainControl): the seat that gains control — the effect's controller. */
  controller?: number;
  power?: number;
  toughness?: number;
  keyword?: Keyword;
  what?: "attack" | "block" | "both";
  duration: Duration;
}

/** Player selection that needs target LKI resolves through the context (ADR-028). */

/** Post-S72 (R-132): a search's colour and mana-value filters. */
export interface SearchFilter { color?: "W" | "U" | "B" | "R" | "G"; monocolored?: true; manaValueAtMost?: number }
export interface EffectContext {
  /** Re-checked target by index; null if the target is now illegal (skip it, CR 608.2b). */
  target(i: number): ResolvedTarget | null;
  /** A8 (S20): every STILL-LEGAL target chosen for spec index `i` (range specs; per-target fizzle). */
  targetsOfSpec(i: number): ResolvedTarget[];
  /** Players selected by a `who` param. */
  players(who: Who): number[];
  /** Object ids selected by a scope, evaluated now (ADR-020 params: subtype/cardType/other). */
  /** R-139: the controller untaps up to `count` lands of their choice, one logged pick at a time (or stops). */
  untapLandsUpTo(count: number): Promise<void>;
  /** R-144: the controller may put one matching land card from hand onto the battlefield (a logged choice; not a land play). */
  putLandFromHand(filter: { subtype?: string; basic?: true }): Promise<void>;
  /** R-145: until end of turn, each time the controller taps a permanent with this subtype for mana, this much more. */
  addTapManaBonus(subtype: string, mana: string): void;
  /** R-137: the controller chooses a colour as the effect resolves (a logged decision among the five). */
  chooseColor(): Promise<Color>;
  objectsInScope(scope: Scope, params?: { subtype?: string; cardType?: string; other?: boolean; tapped?: boolean; withCounter?: CounterKind; powerAtLeast?: number; color?: Color }): string[];
  /** S40 (R-097): the triggering event's OBJECT, if it is still on the battlefield (the Minefield's attacker, the Cobra's victim). */
  eventObject(): string | null;
  /** ADR-076: does the target at index i currently match these characteristics? (Little Bear's "if it's a Bear".) */
  targetMatches(cond: EffectCondition): boolean;
  /** Numeric value of an amount ("X" resolves from the stack item). */
  amount(a: Amount): number;
  /** A10 (S22): the triggering event's player (the untapped creature's controller, the caster), or
   * null when the item carries no event context. */
  eventPlayer(): number | null;

  /** A10 (S22): `from: "eventObject"` makes the event's object the damage source (the Warden's law —
   * the untapped creature's own lifelink/deathtouch apply). */
  dealDamage(target: ResolvedTarget, amount: number, from?: "eventObject"): void;
  /** A10 (S22): `to: "libraryTop"` — Temporal Spring (default hand). */
  bounce(objectId: string, to?: "hand" | "libraryTop"): void;
  counterSpell(stackItemId: string): void;
  draw(player: number, count: number): void;
  /** ADR-070 Amendment 3: mill — top `count` cards of the player's library to their graveyard (zone-change events fire per card; not a draw). */
  mill(player: number, count: number): void;
  addContinuousEffect(effect: ResolvedContinuousEffect): void;
  addMana(player: number, mana: string): void;
  /**
   * ADR-068 Amendment 1: search the player's library for cards matching the
   * predicate; the chooser sees the candidates (request payload, ADR-032
   * pattern) and may take one (to hand, or to the battlefield, tapped if
   * asked) or decline; the library is ALWAYS shuffled after (CR 701.19),
   * through the logged game RNG. Async: it is a DecisionRequest.
   */
  searchLibrary(player: number, predicate: "basicLand" | "landCard" | "anyCard" | "creatureCard" | `subtype:${string}`, to: "hand" | "battlefield" | "graveyard", entersTapped: boolean, count?: number, filter?: SearchFilter, libraryOf?: number): Promise<void>;
  /** ADR-075 A8: exile the object and return it to the battlefield under the effect controller's control as a new object (ETBs fire). */
  exileThenReturn(objectId: string, under?: "yourControl" | "owner"): Promise<void> | void;
  /** S36 (R-096 word 1): schedule the resolving ability's SOURCE to return to its owner's hand at the beginning of the next cleanup step. */
  returnSelfAtCleanup(): void;
  /** S36 (R-096 words 3–4): the controller names a card from the hand's distinct names, a random hand card is revealed, `onHit` resolves on a match. */
  revealRandomIfNamed(onHit: Effect[]): Promise<void>;
  /** A10 (S22): `pt` sets the tokens' base P/T, locked at creation (Overload's Weird). */
  createToken(player: number, tokenId: string, count: number, pt?: { power: number; toughness: number }, tapped?: boolean): void;
  /** S70 (R-118): a token copy of the battlefield token `objectId` under the effect's controller (CR 707.2; populate 701.36a). */
  createTokenCopy(objectId: string, count: number): void;
  addCounters(objectId: string, kind: CounterKind, count: number): void;
  /** R-138: every `kind` counter comes off the object. */
  removeAllCounters(objectId: string, kind: CounterKind): void;
  gainLife(player: number, amount: number): void;
  /** Destruction by effect (CR 701.7); honors indestructible. Death itself is still the SBA's call. */
  destroy(objectId: string): void;
  /** ADR-076: destroy several at once (Wrath) — a simultaneous batch for look-back purposes. */
  destroyMany(objectIds: string[]): void;
  /** Tap by effect (CR 701.27a): no-op if already tapped or gone. */
  tap(objectId: string): void;
  /** Untap by effect (CR 701.21a): no-op if already untapped or gone. */
  untap(objectId: string): void;
  /**
   * Two creatures fight (CR 701.14): each deals damage equal to its power to
   * the other, simultaneously, with the creatures as damage sources (so
   * deathtouch/lifelink apply). Callers have already verified both are legal.
   */
  fight(idA: string, idB: string): void;
  /** Post-S71a (R-126): exchange control of two permanents, indefinitely (CR 701.12). */
  exchangeControl(idA: string, idB: string): void;
  /** S62 (R-108, Wave of Reckoning): each of these objects deals damage to itself equal to its power — the object is
   * the source (deathtouch, lifelink), every power read before any damage is dealt. */
  eachDamagesItself(ids: string[]): void;
  /** S58 (R-106): the resolving ability's own SOURCE fights `targetId`; nothing happens if the source has left the battlefield (CR 701.14b). */
  fightSource(targetId: string): void;
  /** Exile (CR 700.4: not a death — no DIES trigger). S55: a permanent, or a card in a graveyard (Faerie Macabre). */
  /** Post-S72 (R-130): `linked` — exile until the resolving ability's source leaves the battlefield (CR 610.3). */
  exile(objectId: string, linked?: boolean): void;
  /** S66 (R-115): a graveyard card to the bottom of its owner's library. */
  putOnBottom(objectId: string): void;
  /** S23 (ADR-084): sacrifice the resolving ability's own SOURCE (the Thundersnake) — a sacrifice,
   * not a destruction (no indestructible shield); DIES fires; no-op if the source left already. */
  sacrificeSource(): void;
  /** S31 (R-094 word 1 — the edict): `player` chooses `count` of their permanents matching the predicate
   * (one logged pick each — ADR-013's incremental shape; a lone candidate is forced), then all leave
   * together (CR 701.17; DIES triggers pend). Fewer candidates than count: every one goes. */
  sacrificeChoose(player: number, count: number, predicate: "permanent" | "creature" | "land"): Promise<void>;
  /** Post-S70 (R-121): how many of `what` the player has above the fewest any player has (Balance). */
  overFewest(player: number, what: "land" | "hand" | "creature"): number;
  /** Move a card from a graveyard to the battlefield or its owner's hand (Zombify, Gravedigger, Rancor's self-return).
   * A10 (S22): `temporary` — the package rule (haste; sacrificed at the beginning of the next end
   * step); `withCounters` — it enters with counters (Graceful Restoration). */
  returnFromGraveyard(objectId: string, to: "battlefield" | "hand", opts?: { temporary?: boolean; withCounters?: { kind: "+1/+1"; count: number }; tapped?: boolean }): Promise<void> | void;
  loseLife(player: number, amount: number): void;
  /**
   * Discard N from a player's hand per ADR-029. Chooser interaction makes
   * this the one async op: ownerChooses/casterChooses issue DecisionRequests;
   * random draws from the game RNG (logged).
   */
  discard(player: number, count: number | "all", mode: DiscardMode, filter?: DiscardFilter): Promise<void>;
  /** S46 (R-100, Ponder): the top `count` of the player's library, reordered by the player; then an optional shuffle. */
  reorderTop(player: number, count: number, mayShuffle: boolean): Promise<void>;
  /** S28 (ADR-098, Brainstorm): the player puts `count` cards from hand on top of the library, a
   * logged pick per card; the FIRST pick ends on top. Fewer cards than count: what is there goes. */
  putOnTop(player: number, count: number): Promise<void>;
  /** S27 (the Manafleur): manifest the next law of the game-level sequence as a token under the
   * effect's controller and advance the pointer (random mode draws from the logged game RNG). */
  createLaw(order?: string[]): void;
  /** S42a (R-098): how many laws stand on the battlefield, both sides. */
  lawCount(): number;
  /** S42a (R-098, Time Walk): the player takes an extra turn after this one. */
  extraTurn(player: number): void;
  /** S55 (R-104): exile every card in the player's graveyard. */
  exileGraveyard(player: number): void;
  /** S27: the law-sequence mode (`accumulate` skips the Manafleur's exile). */
  lawMode(): "sequence" | "random" | "accumulate" | "tide";
}

export class NotImplementedError extends Error {
  constructor(readonly word: string) {
    super(`Effect resolver not implemented: "${word}" (add it via a session brief, not ad hoc)`);
    this.name = "NotImplementedError";
  }
}

export type EffectResolver = (effect: Effect, ctx: EffectContext) => void | Promise<void>;

function targeted(effect: Effect & { target?: number; scope?: Scope; targetSpec?: number }, ctx: EffectContext): ResolvedTarget[] {
  // Effects address objects by declared-target index, by scope, or (A8) by SPEC index — every
  // still-legal target the range spec chose (fizzle independence per target).
  if (effect.target !== undefined) {
    const t = ctx.target(effect.target);
    return t ? [t] : [];
  }
  if (effect.targetSpec !== undefined) return ctx.targetsOfSpec(effect.targetSpec);
  if (effect.scope !== undefined) {
    return ctx.objectsInScope(effect.scope).map((id) => ({ kind: "object" as const, id }));
  }
  throw new Error(`Effect "${effect.type}" has neither target nor scope`);
}

const implemented: Partial<Record<EffectType, EffectResolver>> = {
  damage: (e, ctx) => {
    if (e.type !== "damage") throw new Error("resolver mismatch");
    // A10: the Warden's law addresses the event — the untapped creature damages its own controller.
    if (e.to === "eventPlayer") {
      const p = ctx.eventPlayer();
      if (p !== null) ctx.dealDamage({ kind: "player", player: p }, ctx.amount(e.amount), e.from);
      return;
    }
    // S25: the controller's own recoil (the Ruby Tyrant) — the resolving source deals it.
    // S40 (R-097): the event's object takes it (Powerstone Minefield's attacker or blocker).
    if (e.to === "eventObject") {
      const id = ctx.eventObject();
      if (id !== null) ctx.dealDamage({ kind: "object", id }, ctx.amount(e.amount));
      return;
    }
    if (e.to === "you") {
      ctx.dealDamage({ kind: "player", player: ctx.players("you")[0]! }, ctx.amount(e.amount));
      return;
    }
    // S45 (R-099, Guttersnipe): "each opponent" — no target; the resolving source deals it.
    if (e.to === "opponent") {
      for (const p of ctx.players("opponent")) ctx.dealDamage({ kind: "player", player: p }, ctx.amount(e.amount));
      return;
    }
    // Post-S70 (R-123, Molten Rain): the destroyed land's controller — its last known controller (CR 608.2h).
    if (e.to === "controllerOfTarget") {
      for (const p of ctx.players("controllerOfTarget")) ctx.dealDamage({ kind: "player", player: p }, ctx.amount(e.amount));
      return;
    }
    for (const t of targeted(e, ctx)) ctx.dealDamage(t, ctx.amount(e.amount), e.from); // A8: targetSpec fans out
  },

  bounce: async (e, ctx) => {
    if (e.type !== "bounce") throw new Error("resolver mismatch");
    // R-137 (Wash Out): the colour is chosen as the effect resolves; the set is every permanent of it at that moment
    if (e.chosenColor) { const color = await ctx.chooseColor(); for (const id of ctx.objectsInScope(e.scope!, { color })) ctx.bounce(id, e.to); return; }
    for (const t of targeted(e, ctx)) if (t.kind === "object") ctx.bounce(t.id, e.to); // S20: Arcanis self-bounce via scope
  },

  counter: (e, ctx) => {
    if (e.type !== "counter") throw new Error("resolver mismatch");
    const t = ctx.target(e.target);
    if (t && t.kind === "stackItem") ctx.counterSpell(t.id);
  },

  draw: (e, ctx) => {
    if (e.type !== "draw") throw new Error("resolver mismatch");
    for (const p of ctx.players(e.who)) ctx.draw(p, ctx.amount(e.count)); // R-124: the count may be a value ref
  },

  reorderTop: async (e, ctx) => {
    if (e.type !== "reorderTop") throw new Error("resolver mismatch");
    for (const p of ctx.players("you")) await ctx.reorderTop(p, e.count, e.mayShuffle ?? false);
  },

  mill: (e, ctx) => {
    if (e.type !== "mill") throw new Error("resolver mismatch");
    // S23: count may be a value ref (the Traumatizer's eventDamage ×2).
    for (const p of ctx.players(e.who)) ctx.mill(p, ctx.amount(e.count));
  },

  sacrifice: async (e, ctx) => {
    if (e.type !== "sacrifice") throw new Error("resolver mismatch");
    // S23 (ADR-084): the self form — the Thundersnake's exit. No-op if the source raced away.
    if ("scope" in e) { ctx.sacrificeSource(); return; }
    // S31 (R-094 word 1): the edict — each stated player chooses and sacrifices.
    // Post-S70 (R-121): a count read per player — every player's read before anyone sacrifices (Balance's sacrifices are
    // simultaneous; down to the fewest never moves the fewest, so the order of the picks cannot change a count).
    const ps = ctx.players(e.who), counts = ps.map((p) => (typeof e.count === "number" ? e.count : ctx.overFewest(p, e.count.what)));
    for (let i = 0; i < ps.length; i++) await ctx.sacrificeChoose(ps[i]!, counts[i]!, e.predicate);
  },

  modifyPT: (e, ctx) => {
    if (e.type !== "modifyPT") throw new Error("resolver mismatch");
    // P/T deltas may reference X, positively or negated (Drana: -0/-X and +X/+0).
    const pt = (v: PTAmount): number =>
      v === "X" ? ctx.amount("X") : v === "-X" ? -ctx.amount("X") : typeof v === "number" ? v : ctx.amount(v);
    if (e.eventObject) { // R-142 (Marshal of the Pure): the attacker or blocker, while it is still on the battlefield
      const id = ctx.eventObject();
      if (id !== null) ctx.addContinuousEffect({ kind: "modifyPT", objectId: id, power: pt(e.power), toughness: pt(e.toughness), duration: e.duration });
      return;
    }
    // S73a (R-135, Abyssalume's "other creatures get -1/-1 until end of turn"): the RESOLVED mass form honours the scope's
    // filters as the static form does — `other` spares the source. The set is fixed as the effect resolves (611.2c).
    const filtered = e.target === undefined && e.scope !== undefined && (e.other || e.subtype || e.cardType);
    const objs = filtered ? ctx.objectsInScope(e.scope!, { ...(e.subtype ? { subtype: e.subtype } : {}), ...(e.cardType ? { cardType: e.cardType } : {}), ...(e.other ? { other: true } : {}) }).map((id) => ({ kind: "object" as const, id })) : targeted(e, ctx);
    for (const t of objs) {
      if (t.kind !== "object") continue;
      ctx.addContinuousEffect({
        kind: "modifyPT",
        objectId: t.id,
        power: pt(e.power),
        toughness: pt(e.toughness),
        duration: e.duration,
      });
    }
  },

  grantKeyword: (e, ctx) => {
    // S25 word 5 (ADR-088): keyword-until-EOT as a RESOLVED effect (the Pearl Cleric's
    // indestructible) — grantKeyword had been static-only; the resolved form rides the
    // modifyPT/restrict continuous-effect machinery unchanged. characteristics() already
    // merges stored grantKeyword effects (the temporary-reanimation haste rider proved it).
    if (e.type !== "grantKeyword") throw new Error("resolver mismatch");
    for (const t of targeted(e, ctx)) {
      if (t.kind !== "object") continue;
      ctx.addContinuousEffect({
        kind: "grantKeyword",
        objectId: t.id,
        keyword: e.keyword,
        duration: e.duration,
      });
    }
  },

  restrict: (e, ctx) => {
    if (e.type !== "restrict") throw new Error("resolver mismatch");
    for (const t of targeted(e, ctx)) {
      if (t.kind !== "object") continue;
      ctx.addContinuousEffect({
        kind: "restrict",
        objectId: t.id,
        what: e.what,
        duration: e.duration,
      });
    }
  },

  addMana: (e, ctx) => {
    if (e.type !== "addMana") throw new Error("resolver mismatch");
    // Choice-bearing production (Lotus) is resolved at activation, not here:
    // the engine adds the chosen colour directly (CR 605: no stack). A
    // fixed-production ability that somehow reaches the stack still works.
    const times = e.times === undefined ? 1 : ctx.amount(e.times);
    if (e.mana) for (const p of ctx.players("you")) for (let i = 0; i < times; i++) ctx.addMana(p, e.mana);
  },

  searchLibrary: async (e, ctx) => {
    if (e.type !== "searchLibrary") throw new Error("resolver mismatch");
    // R-143 (Bribery): the target player's library — nothing if the target is illegal (the spell fizzled before this)
    if (e.whose === "target" && ctx.players("target").length === 0) return;
    for (const p of ctx.players("you")) await ctx.searchLibrary(p, e.predicate, e.to, e.entersTapped === true, e.count ?? 1, { ...(e.color ? { color: e.color } : {}), ...(e.monocolored ? { monocolored: true as const } : {}), ...(e.manaValueAtMost !== undefined ? { manaValueAtMost: e.manaValueAtMost } : {}) }, e.whose === "target" ? ctx.players("target")[0] : undefined);
  },

  putLandFromHand: async (e, ctx) => {
    if (e.type !== "putLandFromHand") throw new Error("resolver mismatch");
    await ctx.putLandFromHand({ ...(e.subtype ? { subtype: e.subtype } : {}), ...(e.basic ? { basic: true as const } : {}) });
  },

  tapManaBonus: (e, ctx) => {
    if (e.type !== "tapManaBonus") throw new Error("resolver mismatch");
    ctx.addTapManaBonus(e.subtype, e.mana);
  },

  createToken: (e, ctx) => {
    if (e.type !== "createToken") throw new Error("resolver mismatch");
    // A10: count-as-ref (Aether Mutation's X) and pt locked at resolution (Overload's Weird).
    const count = ctx.amount(e.count);
    const pt = e.pt ? { power: ctx.amount(e.pt), toughness: ctx.amount(e.pt) } : undefined;
    for (const p of ctx.players(e.who)) ctx.createToken(p, e.tokenId, count, pt, e.tapped === true);
  },

  copyToken: (e, ctx) => {
    if (e.type !== "copyToken") throw new Error("resolver mismatch");
    const t = ctx.target(e.target); // re-checked: a token gone or no longer ours fizzles the copy (CR 608.2b)
    if (t?.kind === "object") ctx.createTokenCopy(t.id, e.count ?? 1);
  },

  removeCounters: (e, ctx) => {
    if (e.type !== "removeCounters") throw new Error("resolver mismatch");
    for (const id of ctx.objectsInScope(e.scope)) ctx.removeAllCounters(id, e.kind);
  },

  addCounters: (e, ctx) => {
    if (e.type !== "addCounters") throw new Error("resolver mismatch");
    // S25: count may be a value ref (the Keeper's xPaid); zero counters is a clean no-op.
    const count = typeof e.count === "number" ? e.count : ctx.amount(e.count);
    if (count <= 0) return;
    // ADR-076: target OR scope ("each Vampire you control" — Indulgent Aristocrat).
    if (e.target !== undefined) {
      const t = ctx.target(e.target);
      if (t && t.kind === "object") ctx.addCounters(t.id, e.kind, count);
      return;
    }
    if (e.scope !== undefined) {
      for (const id of ctx.objectsInScope(e.scope, { ...(e.subtype ? { subtype: e.subtype } : {}), ...(e.cardType ? { cardType: e.cardType } : {}), ...(e.other ? { other: true } : {}) })) ctx.addCounters(id, e.kind, count);
    }
  },

  returnSelfAtCleanup: (e, ctx) => {
    if (e.type !== "returnSelfAtCleanup") throw new Error("resolver mismatch");
    ctx.returnSelfAtCleanup();
  },

  revealRandomIfNamed: async (e, ctx) => {
    if (e.type !== "revealRandomIfNamed") throw new Error("resolver mismatch");
    await ctx.revealRandomIfNamed(e.onHit);
  },

  exileThenReturn: async (e, ctx) => {
    if (e.type !== "exileThenReturn") throw new Error("resolver mismatch");
    const t = ctx.target(e.target);
    if (t && t.kind === "object") await ctx.exileThenReturn(t.id, e.under);
  },

  gainControl: (e, ctx) => {
    // S26 (Lumen, the Hearth Fire): the RESOLVED form — a stored control effect for the turn
    // (the static form never resolves; the validator keeps the two apart). The control layer
    // reads it beside the aura statics at the next SBA pass; cleanup expires it.
    if (e.type !== "gainControl") throw new Error("resolver mismatch");
    if (e.target === undefined) return; // static form — interpreted live, never here
    const t = ctx.target(e.target);
    if (!t || t.kind !== "object") return;
    ctx.addContinuousEffect({ kind: "gainControl", objectId: t.id, controller: ctx.players("you")[0]!, duration: e.duration ?? "UNTIL_END_OF_TURN" });
  },

  exchangeControl: (e, ctx) => {
    // Post-S71a (R-126, Correspondence). Both targets must still be legal (CR 701.12b; the Role Reversal ruling:
    // "If one of the target permanents is an illegal target when Role Reversal resolves, the exchange won't happen").
    if (e.type !== "exchangeControl") throw new Error("resolver mismatch");
    const a = ctx.target(e.targets[0]), b = ctx.target(e.targets[1]);
    if (!a || !b || a.kind !== "object" || b.kind !== "object") return;
    ctx.exchangeControl(a.id, b.id);
  },

  gainLife: (e, ctx) => {
    if (e.type !== "gainLife") throw new Error("resolver mismatch");
    for (const p of ctx.players(e.who)) ctx.gainLife(p, ctx.amount(e.amount));
  },

  loseLife: (e, ctx) => {
    if (e.type !== "loseLife") throw new Error("resolver mismatch");
    for (const p of ctx.players(e.who)) ctx.loseLife(p, ctx.amount(e.amount));
  },

  destroy: (e, ctx) => {
    if (e.type !== "destroy") throw new Error("resolver mismatch");
    // S40 (R-097): the event's object (Voracious Cobra destroys the creature it damaged).
    if (e.eventObject) {
      const id = ctx.eventObject();
      if (id !== null) ctx.destroy(id);
      return;
    }
    // A10: targetSpec fans out (Purge destroys every still-legal pick; per-target fizzle).
    for (const t of targeted(e, ctx)) if (t.kind === "object") ctx.destroy(t.id);
  },

  putOnBottom: (e, ctx) => {
    if (e.type !== "putOnBottom") throw new Error("resolver mismatch");
    for (const t of targeted(e, ctx)) if (t.kind === "object") ctx.putOnBottom(t.id);
  },

  exile: (e, ctx) => {
    if (e.type !== "exile") throw new Error("resolver mismatch");
    // S27: the scope form (the Manafleur's "exile all laws"); accumulate mode keeps the petals.
    if (e.scope === "laws" && ctx.lawMode() === "accumulate") return;
    // S42a (the Cinquefont): the wash comes only at the full tide.
    if (e.ifLawsAtLeast !== undefined && ctx.lawCount() < e.ifLawsAtLeast) return;
    for (const t of targeted(e, ctx)) if (t.kind === "object") ctx.exile(t.id, e.untilSourceLeaves === true);
  },

  createLaw: (e, ctx) => {
    if (e.type !== "createLaw") throw new Error("resolver mismatch");
    ctx.createLaw(e.order);
  },

  extraTurn: (e, ctx) => {
    if (e.type !== "extraTurn") throw new Error("resolver mismatch");
    for (const p of ctx.players(e.who)) ctx.extraTurn(p);
  },

  exileGraveyard: (e, ctx) => {
    if (e.type !== "exileGraveyard") throw new Error("resolver mismatch");
    for (const p of ctx.players(e.who)) ctx.exileGraveyard(p);
  },

  putOnTop: async (e, ctx) => {
    if (e.type !== "putOnTop") throw new Error("resolver mismatch");
    for (const p of ctx.players("you")) await ctx.putOnTop(p, e.count);
  },

  discard: async (e, ctx) => {
    if (e.type !== "discard") throw new Error("resolver mismatch");
    const ps = ctx.players(e.who), counts = ps.map((p) => (typeof e.count === "object" ? ctx.overFewest(p, e.count.what) : e.count)); // post-S70 (R-121)
    for (let i = 0; i < ps.length; i++) { const n = counts[i]!; if (n === 0) continue; await ctx.discard(ps[i]!, n, e.mode, e.filter); }
  },

  returnFromGraveyard: async (e, ctx) => {
    if (e.type !== "returnFromGraveyard") throw new Error("resolver mismatch");
    for (const t of targeted(e, ctx)) {
      if (t.kind === "object") await ctx.returnFromGraveyard(t.id, e.to, { ...(e.temporary ? { temporary: true } : {}), ...(e.withCounters ? { withCounters: e.withCounters } : {}), ...(e.tapped ? { tapped: true } : {}) });
    }
  },

  destroyAll: (e, ctx) => {
    if (e.type !== "destroyAll") throw new Error("resolver mismatch");
    ctx.destroyMany(ctx.objectsInScope(e.scope, e.powerAtLeast !== undefined ? { powerAtLeast: e.powerAtLeast } : {}));
  },

  damageAll: (e, ctx) => {
    if (e.type !== "damageAll") throw new Error("resolver mismatch");
    const ids = ctx.objectsInScope(e.scope, e.tapped ? { tapped: true } : {});
    if (e.amount === "ownPower") return ctx.eachDamagesItself(ids); // S62 (R-108)
    const amount = ctx.amount(e.amount);
    for (const id of ids) ctx.dealDamage({ kind: "object", id }, amount);
  },

  fight: (e, ctx) => {
    if (e.type !== "fight") throw new Error("resolver mismatch");
    // ADR-022: all-or-nothing. If either target is illegal at resolution,
    // neither creature deals or takes damage.
    if (e.self) { // S58 (R-106): the source itself fights — no fight if it has left the battlefield (CR 701.14b)
      const t = ctx.target(e.target!);
      if (t && t.kind === "object") ctx.fightSource(t.id);
      return;
    }
    const a = ctx.target(e.targets![0]);
    const b = ctx.target(e.targets![1]);
    if (!a || !b || a.kind !== "object" || b.kind !== "object") return;
    ctx.fight(a.id, b.id);
  },

  tapTarget: (e, ctx) => {
    if (e.type !== "tapTarget") throw new Error("resolver mismatch");
    // First user: Cunning Tactician (ADR-053). Tapping neither removes a
    // declared blocker nor undoes an attack (CR 506.4c-adjacent: nothing in
    // tapping removes a creature from combat).
    // S40 (R-097, Static Sphere): the mass form — every object in scope (holding the counter, when asked).
    if (e.scope !== undefined) {
      for (const id of ctx.objectsInScope(e.scope, e.withCounter ? { withCounter: e.withCounter } : {})) ctx.tap(id);
      return;
    }
    for (const t of targeted(e, ctx)) {
      if (t.kind === "object") ctx.tap(t.id);
    }
  },

  untapLands: async (e, ctx) => {
    if (e.type !== "untapLands") throw new Error("resolver mismatch");
    await ctx.untapLandsUpTo(e.count);
  },

  untapTarget: (e, ctx) => {
    if (e.type !== "untapTarget") throw new Error("resolver mismatch");
    // First user: Little Bear (S17). Untap by effect (CR 701.26b in the rules of 2026-11-06): no-op if already untapped or gone.
    // S73a (R-134, Whelkin): the mass form — every object in scope. An attacker untapped this way stays in combat (506.4b).
    if (e.scope !== undefined) { for (const id of ctx.objectsInScope(e.scope, {})) ctx.untap(id); return; }
    for (const t of targeted(e, ctx)) {
      if (t.kind === "object") ctx.untap(t.id);
    }
  },
};

export const IMPLEMENTED_EFFECT_TYPES: ReadonlySet<EffectType> = new Set(
  Object.keys(implemented) as EffectType[],
);

/** Resolve one effect. Unimplemented vocabulary throws NotImplementedError by design (brief Part 2). */
export async function resolveEffect(effect: Effect, ctx: EffectContext): Promise<void> {
  const resolver = implemented[effect.type];
  if (!resolver) throw new NotImplementedError(effect.type);
  // ADR-076: a conditioned clause is skipped when its target no longer matches (evaluated at resolution).
  if (effect.if && !ctx.targetMatches(effect.if)) return;
  await resolver(effect, ctx);
}
