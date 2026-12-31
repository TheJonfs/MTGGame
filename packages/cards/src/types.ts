/**
 * Card definition schema and effect vocabulary (data-model §1–§4).
 * Types exist for every vocabulary word; resolvers only for the slice words.
 * The vocabulary grows only by manifest decision (ADR-001).
 */

export type CardType = "Land" | "Creature" | "Instant" | "Sorcery" | "Enchantment" | "Artifact";

export const KEYWORDS = [
  "flying",
  "reach",
  "first strike",
  "double strike",
  "trample",
  "haste",
  "vigilance",
  "deathtouch",
  "lifelink",
  "menace",
  "defender",
  "flash",
  "hexproof",
  "shroud",
  "indestructible",
  "cant be countered",
] as const;
export type Keyword = (typeof KEYWORDS)[number];

/** Post-S71a (R-126): INDEFINITELY — a resolved effect with no stated duration lasts as long as its object (CR 611.2a; Correspondence's exchange). */
export type Duration = "WHILE_SOURCE_ON_BATTLEFIELD" | "UNTIL_END_OF_TURN" | "UNTIL_SOURCE_LEAVES" | "INDEFINITELY";

/**
 * Scopes select sets of objects/players without targeting.
 * "attached" is how aura/equipment statics reach the object they enchant/equip.
 */
export const SCOPES = [
  "creaturesYouControl",
  // S26 (Clio's tax): the mirror scope — creatures the source's controller does NOT control.
  "creaturesYouDontControl",
  // S27 (the Manafleur): every LAW on the battlefield, both sides (defs flagged `law: true`).
  "laws",
  "allCreatures",
  // S40 (R-097, Static Sphere): every permanent on the battlefield, both sides — the mass-tap's reach
  // (narrowed by `withCounter`).
  "allPermanents",
  // S40 (R-097, the Fordkeeper): permanents the source's controller controls — "lands you control" with cardType Land.
  "permanentsYouControl",
  "attached",
  "self",
  "you",
  "opponent",
  "eachPlayer",
] as const;
export type Scope = (typeof SCOPES)[number];

/** S31 (R-094, the Traumatizer's "that player mills"): `eventPlayer` addresses the triggering event's
 * player (the damaged player of a damage trigger) — validator-confined to damage triggers, the
 * eventDamage ref's confinement. */
export type Who = "you" | "opponent" | "eachPlayer" | "target" | "controllerOfTarget" | "eventPlayer";
/** ADR-029 discard modes. */
export type DiscardMode = "ownerChooses" | "random" | "casterChooses";
export const DISCARD_FILTERS = ["noncreatureNonland", "nonland"] as const; // "nonland": post-S70 (Chris's Thought Replacement)
export type DiscardFilter = (typeof DISCARD_FILTERS)[number];

/** Targeting predicates known to the engine (engine-design §10). */
export const TARGET_PREDICATES = [
  "creature",
  "creatureYouControl",
  "creatureYouDontControl",
  "anyTarget",
  "spell",
  "permanent",
  "nonblackCreature",
  "nonartifactNonblackCreature",
  "player",
  "opponentPlayer",
  "cardInYourGraveyard",
  "landCardInYourGraveyard",
  "creatureCardInYourGraveyard",
  // ADR-076 (S17)
  "artifact",
  "enchantment",
  "nonlandPermanent",
  /** S36 (Angel of the Ruins): "artifacts and/or enchantments" — one predicate so a range spec can span both. */
  "artifactOrEnchantment",
  "creatureSpell",
  // A10 (S22): Experimental Overload's regrowth predicate.
  "instantOrSorceryCardInYourGraveyard",
  // S40 (R-097, Shevelport): "artifact, enchantment, or land card" — the typed graveyard-to-hand family's third member.
  "artifactEnchantmentOrLandCardInYourGraveyard",
  // S64 (Chris's Karmic Mentor): "non-Aura permanent card" — artifact, creature, enchantment (not an Aura) or land.
  // An Aura put onto the battlefield must be attached as it enters (CR 303.4f); the engine has no such return.
  "nonAuraPermanentCardInYourGraveyard",
  // Post-S65 (R-114: an Aura entering is attached to a host chosen as it enters): any permanent card — artifact,
  // creature, enchantment (an Aura included) or land.
  "permanentCardInYourGraveyard",
  // S25 (the Sapphire Sage): controller-scoped permanent predicates — the creatureYouControl
  // pattern widened to permanents ("for each player, choose target permanent that player controls").
  "permanentYouControl",
  "permanentYouDontControl",
  // Post-S72 (R-130, the Banisher): "target nonland permanent an opponent controls" (two players: one you don't control).
  "nonlandPermanentYouDontControl",
  // S26 (Seraphina, the Initiative): the status-predicate door — a creature that is tapped.
  // Re-checked at resolution like every predicate: an untap in response fizzles the kill (CR 608.2b).
  "tappedCreature",
  // S70 (R-118, Ranksmere): "target creature token you control" — the token-copy word's target.
  "creatureTokenYouControl",
  // Post-S70 (Chris's Sapwell Dryad): "target land".
  "land",
] as const;
export type TargetPredicate = (typeof TARGET_PREDICATES)[number];

/** ADR-076 (S17): predicate-layer filters composed onto a base predicate. */
export interface TargetSpec {
  /** A8 (S20): a fixed count, or an "up to" range ({min:0,max:2} — Drakuseth). A range spec must be
   * the LAST spec (validator-enforced); its chosen targets are always mutually distinct.
   * A10 word 4 (S22): "any" = any-number targeting — the cast enters a logged choose-target/done
   * DecisionRequest loop instead of enumerating combinations (Phyrexian Purge). Must be the SOLE spec. */
  count: number | { min: number; max: number } | "any";
  predicate: TargetPredicate;
  zone: "battlefield" | "stack" | "any" | "graveyard";
  /** A10 / ADR-038 amendment: whose graveyard a graveyard predicate scans (default "you").
   * The Usher is the sole "any" customer; every prior card keeps the default. */
  who?: "you" | "any";
  /** A10 (S22): power ceiling on the candidate (Graceful Restoration's "power 2 or less"). */
  powerAtMost?: number;
  /** S28 (ADR-098): mana-value ceiling on the candidate (Unearth's "mana value 3 or less"); printed
   * cost — a token or a costless card reads 0 (CR 202.3). */
  manaValueAtMost?: number;
  /** S70 (R-119, Nightbower: "with mana value X or less"): the ceiling is the X announced for this spell or ability — X is
   * announced before targets are chosen (CR 601.2b–c, through 602.2b for abilities), so a candidate's legality reads it. */
  manaValueAtMostX?: true;
  /** Or-predicate: legal if ANY of these alternative specs accepts the target (Airship Crash, Disenchant). */
  anyOf?: TargetSpec[];
  /** Post-S70 (R-124; Topple's "with the greatest power among creatures …"): the candidate's power is the greatest, or
   * tied for it, among the creatures the caster's opponents control — read on announcement and again on resolution
   * (Topple's 2004-10-04 ruling: no longer the greatest, the target is illegal). */
  greatestPower?: "opponents";
  /** Keyword filters ("creature with flying" / "without flying"). */
  withKeyword?: Keyword;
  withoutKeyword?: Keyword;
  /** Exclude a subtype ("non-Angel creature"). */
  notSubtype?: string;
  /** Post-S77 (R-136; Chris's Frontier Outpost, "Enchant Plains"): the candidate has this subtype — live
   * characteristics, so a dual land with the Plains type counts (CR 205.3i, 702.5a). */
  subtype?: string;
  /** Post-S71a (R-127, Chris's Terrain Collapse: "target nonbasic land"): the candidate has no Basic supertype (CR 205.4c). */
  nonbasic?: true;
  /** "another target …": the ability's own source is never legal. */
  other?: boolean;
  /** A8: targets of this spec must differ from every target chosen by EARLIER specs (the Drakuseth
   * ruling's no-stacking — "each of up to two OTHER targets"). */
  distinctFromPrior?: boolean;
  /** Post-S71a (R-126, Correspondence: "two target permanents that share a permanent type"): this spec's target must
   * share a permanent type (artifact, creature, enchantment, land, planeswalker — CR 701.12 rulings) with the target
   * the spec before it chose. */
  sharesTypeWithPrior?: boolean;
}

/** ADR-075 A4: a battlefield-permanent predicate for counting / max-power refs. */
/** Post-S70 (R-121, Balance: "a number … equal to the number … controlled by the player who controls the fewest, then
 * sacrifices the rest"): a count read for EACH player as the effect resolves — how many of `what` that player has above
 * the fewest any player has. Counted at its own step (Balance's lands, then hands, then creatures — the 2016 ruling). */
export interface FewestCount { ref: "overFewest"; what: "land" | "hand" | "creature" }

/** Post-S70 (R-120): an intervening-if count condition (CR 603.4). */
export interface InterveningIf { count: CountPredicate; atLeast: number; otherThanEvent?: true }

export interface CountPredicate {
  cardType?: CardType;
  subtype?: string;
  /** Post-S77 (R-140, Chris's basic-land cycle: "two or more basic Plains"): only permanents with the Basic supertype
   * (CR 205.4a) — a dual land with the Plains type is not one. */
  basic?: true;
  /** Default "you". */
  controller?: "you" | "opponent" | "any";
  /** Exclude the source itself ("other attacking Goblins"). */
  other?: boolean;
  attacking?: boolean;
  /** Post-S80 (R-142, Chris's Marshal of the Pure: "each other attacking white creature you control"): only permanents of
   * this colour (CR 105.2 — a gold or hybrid card is each of its colours; ADR-019). */
  color?: "W" | "U" | "B" | "R" | "G";
  /** R-142: declared as a blocker this combat. */
  blocking?: true;
  /** R-142: leave out the triggering event's own object ("each OTHER attacking …" said of the attacker). Resolved
   * triggered abilities only; nothing is left out where there is no event. */
  otherThanEvent?: true;
}
/** ADR-028: amounts are literals, "X", or a minimal value reference (no arithmetic).
 * ADR-075 A4 adds counting refs: permanents matching a predicate, cards in a graveyard,
 * and the greatest power among matching permanents (Baru's reduction input). */
export type ValueRef =
  | { ref: "targetPower"; target: number }
  /** Post-S70 (R-124, Chris's greatest-power draw): the target's toughness, from the resolution snapshot. */
  | { ref: "targetToughness"; target: number }
  | { ref: "count"; predicate: CountPredicate }
  /** A10 (S22): `types` narrows the count to cards with any of these types (Overload's instant/sorcery). */
  | { ref: "graveyardCount"; who: "you" | "opponent"; types?: CardType[] }
  | { ref: "maxPower"; predicate: CountPredicate }
  /** A10 (S22): the target's mana value, from the resolution LKI snapshot (Aether Mutation — the
   * bounced creature is gone by token time; X for battlefield permanents is 0 per CR 202.3b). */
  | { ref: "targetManaValue"; target: number }
  /** S29 (R-092, Altar of Dementia): the power of the creature sacrificed to pay THIS ability's cost —
   * last-known information captured as the cost is paid (CR 608.2h). Activated abilities with a
   * sacrifice cost only (validator-confined). */
  | { ref: "sacrificedPower" }
  /** S56 (R-105, Protocol): the power of the creature this Aura is attached to, live — "as long as enchanted
   * creature's power is 0 or less". The condition of a static whose only effect is `gainControl` on the attached
   * creature (validator-confined: read by the control layer alone, never inside characteristics). */
  | { ref: "attachedPower" }
  /** S23 (ADR-084, family member six): the triggering EVENT's damage amount, times a bounded
   * literal multiplier (the Traumatizer's "mills twice that many"). ADR-028's no-arithmetic
   * doctrine is reaffirmed around it — a fixed `times` param is not a calculator; general
   * arithmetic remains excluded. Triggered-ability effects only (validator-confined). */
  | { ref: "eventDamage"; times?: number }
  /** S26 (family member eight — Clio, Lady of the Depths): the number of `kind` counters on the
   * ability's own source, live, times a bounded literal (−1 for a tax: "−1/−0 for each depth
   * counter"). Statics evaluate it live; resolved effects read it at resolution. */
  | { ref: "countersOnSelf"; kind: CounterKind; times?: number }
  /** S25 (ADR-088, family member seven): the X announced for the source permanent's own cast,
   * persisted onto the object at battlefield entry and carried into its ETB trigger's event
   * context (LKI by construction — the Emerald Keeper's pump survives the Keeper's death in
   * response, CR 603.3). ETB-trigger effects on X-cost permanents only (validator-confined). */
  | { ref: "xPaid"; /** post-S68 (R-117, The Meathook Massacre: "each creature gets −X/−X"): a bounded literal multiplier, as
   * `countersOnSelf`'s — −1 only (ADR-028: not a calculator). */ times?: -1 }
  /** S40 (R-097, Sacred Helix): the total mana spent to cast the resolving SPELL (X included), captured on
   * the stack item as the cost is paid (CR 601.2h). Spell effects only (validator-confined). */
  | { ref: "manaSpent" }
  /** S40 (R-097, Odile): the resolving ability's own SOURCE's power — live while it is on the battlefield; once it has
   * left, its LAST-KNOWN power as it left (CR 608.2h; S73 — before S73 it read zero, a registered simplification). */
  | { ref: "sourcePower" }
  /** Post-S72 (R-133, Chris's Silt Spirit — "X is this creature's toughness"): the resolving ability's SOURCE's toughness,
   * live while it is on the battlefield; once it has left, its LAST-KNOWN toughness as it left (CR 608.2h), as
   * sourcePower reads since S73. Stack-only. */
  | { ref: "sourceToughness" }
  /** S40 (R-097, Zinnia / Meliyan): the last-known POWER of the triggering zone-change event's creature
   * (captured as it leaves the battlefield, CR 603.10a). DIES / LEAVES_BATTLEFIELD observers only
   * (validator-confined). */
  | { ref: "eventPower" }
  /** S46 (R-100, Vitalist): the life GAINED in the triggering LIFE_GAINED event ("that many"). LIFE_GAINED triggers only
   * (validator-confined). */
  | { ref: "eventLife" }
  /** S50 (R-102, Seasoned Pyromancer): the nonland cards discarded so far by THIS resolution ("for each nonland card
   * discarded this way"). Stack-only; zero anywhere else. */
  | { ref: "discardedNonland" }
  /** Post-S72 (R-131, Nyxathid): the number of cards in a player's hand, live, times a bounded literal (−1 only:
   * "−1/−1 for each card in the chosen player's hand"). `chosen` is the player this permanent chose as it entered
   * (`entersChoose`); it stays fixed through control changes (CR 614.12, the printed ruling). */
  | { ref: "handCount"; who: "you" | "opponent" | "chosen"; times?: -1 };
/** Counter kinds. +1/+1 and −1/−1 are the P/T pair characteristics() reads (S1 slots); S26 opens the
 * accumulator class — a NAMED kind (lowercase word) is inert state the card's own refs and costs
 * read (Clio's depth counters). Named kinds never touch P/T. */
export type CounterKind = "+1/+1" | "-1/-1" | (string & {});
export type Amount = number | "X" | ValueRef;
/** P/T deltas may reference the stack item's X, positively or negated (Drana); statics may carry
 * count refs, evaluated live (A4: Gaean Wurm's "+1/+1 for each Forest you control"). */
export type PTAmount = number | "X" | "-X" | ValueRef;

/** ADR-076: an effect clause may be conditioned on a target's CURRENT characteristics
 * (Little Bear: "if that creature is a Bear"). Attached as `if` on any effect. */
export interface EffectCondition {
  target: number;
  subtype?: string;
  cardType?: CardType;
  /** Post-S65 (R-112, Foxglove Dose): the target's power, read live when the clause resolves — after the effects
   * before it in the same resolution (CR 608.2c: the instructions are followed in order). */
  powerAtLeast?: number;
  /** Post-S70 (R-123, Molten Rain: "if that land was nonbasic"): the target as it LAST existed had no Basic supertype —
   * read from the snapshot taken as the spell began to resolve (CR 608.2h), so it holds after an earlier clause destroyed it. */
  nonbasic?: true;
}

/** Effect vocabulary v1 (data-model §3). Reserved words are commented at the bottom.
 * ADR-076 (S17): every effect may carry `if` — a condition on a target's current characteristics. */
export type Effect = EffectBase & { if?: EffectCondition };
export type EffectBase =
  /** A10 (S22): `to: "eventPlayer"` / `from: "eventObject"` address the triggering event's object and
   * its controller (the Warden's law: the untapped creature ITSELF deals 1 to ITS controller — the
   * source matters: lifelink on the untapped creature nets its controller zero). */
  /** S25: `to: "you"` — the effect's controller takes the damage from the resolving source (the
   * Ruby Tyrant's recoil; the Djinn's event addressing can't reach activated abilities). */
  /** S40 (R-097, Powerstone Minefield): `to: "eventObject"` — the triggering event's OBJECT takes the damage
   * from the resolving source (the attacker or blocker); a no-op if it left the battlefield. */
  | { type: "damage"; amount: Amount; target?: number; targetSpec?: number; to?: "eventPlayer" | "you" | "eventObject" | "opponent" | "controllerOfTarget"; from?: "eventObject" } // S45 (R-099): to "opponent" — each opponent (Guttersnipe). Post-S70 (R-123, Molten Rain): to "controllerOfTarget" — the controller of the first object target as it last existed
  /** S40 (R-097, Odile): `tapped` narrows the scope to tapped objects. */
  /** S62 (R-108, Wave of Reckoning): `amount: "ownPower"` — each object in scope deals damage to ITSELF equal to its
   * power, the object as the source (its deathtouch and lifelink apply), all read before any is dealt. */
  | { type: "damageAll"; amount: Amount | "ownPower"; scope: Scope; tapped?: true }
  /** A10 (S22): `targetSpec` fans out over a spec's still-legal chosen targets (Purge's any-number). */
  /** S40 (R-097, Voracious Cobra): `eventObject` — destroy the triggering event's object (the creature it damaged). */
  | { type: "destroy"; target?: number; targetSpec?: number; eventObject?: true }
  /** Post-S62 (R-109, Retribution of the Meek): `powerAtLeast` — only creatures whose power, as the spell resolves, is N or more (CR 608.2h: the effect reads the board as it resolves). */
  | { type: "destroyAll"; scope: Scope; powerAtLeast?: number }
  /** S27 (the Manafleur): `scope` — exile-by-predicate on the Wrath-class scope machinery ("exile all laws").
   * A `laws` scope is a no-op under the `accumulate` law-sequence mode (the reserved all-five climax). */
  /** S36: `targetSpec` fans out over a range spec (the Angel of the Ruins' "up to two"), as tapTarget's does. */
  /** S42a (R-098, the Cinquefont): `ifLawsAtLeast` — the scope-laws exile happens only while that many laws stand on the
   * battlefield, BOTH sides counted (a stolen law is still a law); otherwise the clause does nothing. */
  /** Post-S72 (R-130, the Banisher): `untilSourceLeaves` — "exile … until this leaves the battlefield" (CR 610.3): the
   * exiled card is linked to the ability's source and returns under its owner's control once the source has left;
   * if the source has already left as the ability resolves, nothing is exiled (CR 610.3b). ETB triggers only. */
  | { type: "exile"; target?: number; targetSpec?: number; scope?: Scope; ifLawsAtLeast?: number; untilSourceLeaves?: true }
  /** S66 (R-115, Chris's white graveyard answer — Hallowed Rites, the Sexton): a card in a graveyard is put on the bottom
   * of its owner's library (a hallowing, not an exile: the card may come again). A no-op if it has left the graveyard. */
  | { type: "putOnBottom"; target?: number; targetSpec?: number }
  /** S70 (R-118, Ranksmere): "create a token that's a copy of target creature token" — a new token of the target's
   * def under the effect's controller, with the base P/T its creating effect locked (CR 707.2: the copiable values are
   * the token's as created, CR 111.3); counters, damage, tapped status and other effects are not copied. `count`
   * defaults to one. */
  | { type: "copyToken"; target: number; count?: number }
  /** S36 (R-096 word 1, Thawing Glaciers): return this permanent to its owner's hand at the beginning of the NEXT
   * cleanup step — a self-contained package rule beside the temporary guest's end-step exit (CR 514.1a's
   * "beginning of the cleanup step" is a trigger point the engine keeps as a due list, not a stack trigger:
   * nothing else pends there). Self-only (validator-confined); a no-op if the source already left. */
  | { type: "returnSelfAtCleanup" }
  /** S36 (R-096 words 3–4, Arcane Collector): the controller NAMES a card (a logged choice among the hand's
   * distinct names — naming a card not in hand is never right; a single name is forced and unlogged), then a
   * card is REVEALED at random from the hand (the game RNG, logged; a REVEALED event; the card stays in hand);
   * if it is the named card, `onHit` resolves. An empty hand does nothing. */
  | { type: "revealRandomIfNamed"; onHit: Effect[] }
  /** A10 (S22): `to: "libraryTop"` — Temporal Spring. Deliberately NOT a hand return: it never
   * fires RETURNED_TO_HAND (the Spring unwinds too far for the tide to taste — ratified). */
  /** Post-S77 (R-137, Wash Out: "all permanents of the color of your choice"): `chosenColor` — the controller chooses a
   * colour as the effect resolves (CR 608.2d), and the scope is narrowed to the permanents of that colour. */
  | { type: "bounce"; target?: number; scope?: Scope; to?: "hand" | "libraryTop"; chosenColor?: true }
  | { type: "counter"; target: number }
  | { type: "draw"; count: Amount; who: Who } // post-S70 (R-124): a count may be a value ref (the target's toughness)
  /** S28 (ADR-098, Brainstorm): the controller puts N cards from hand on top of the library in any
   * order — a logged pick per card (ADR-013's incremental shape); the FIRST pick ends on top. With
   * fewer than N cards in hand, what is there goes back. */
  | { type: "putOnTop"; count: number }
  | { type: "discard"; count: number | "all" | FewestCount; who: Who; mode: DiscardMode; filter?: DiscardFilter } // S45 (R-099): "all" — the whole hand (Dragon Mage)
  /** ADR-070 Amendment 3: top N of the library to its owner's graveyard via moveObject; NOT a draw (no empty-draw loss).
   * S23: count may be a value ref (the Traumatizer's eventDamage). */
  | { type: "mill"; count: number | ValueRef; who: Who }
  | { type: "gainLife"; amount: number | ValueRef; who: Who }
  | { type: "loseLife"; amount: number | ValueRef; who: Who }
  | {
      type: "modifyPT";
      power: PTAmount;
      toughness: PTAmount;
      target?: number;
      scope?: Scope;
      subtype?: string;
      cardType?: string;
      other?: boolean;
      /** R-142 (Marshal of the Pure: "it gets +1/+0"): the triggering event's object — the attacker or blocker; a no-op if
       * it has left the battlefield. Instead of target/scope. */
      eventObject?: true;
      /** ADR-076: keyword-filtered scopes ("creatures with flying" / "without flying" — Gravitational Shift). */
      withKeyword?: Keyword;
      withoutKeyword?: Keyword;
      duration: Duration;
    }
  | { type: "grantKeyword"; keyword: Keyword; target?: number; scope?: Scope; subtype?: string; cardType?: string; other?: boolean; withKeyword?: Keyword; withoutKeyword?: Keyword; duration: Duration }
  | { type: "restrict"; what: "attack" | "block" | "both"; target?: number; scope?: Scope; subtype?: string; cardType?: string; other?: boolean; duration: Duration }
  /** A10 (S22): `count` may be a value ref (Aether Mutation's X Saprolings); `pt` sets the token's
   * base P/T, locked at resolution (Overload's X/X Weird — the printed ruling: it does not fluctuate). */
  /** S40 (Shadow Summoning): `tapped` — the tokens enter tapped. */
  | { type: "createToken"; tokenId: string; count: number | ValueRef; who: Who; pt?: ValueRef; tapped?: true }
  | { type: "addCounters"; kind: CounterKind; count: number | ValueRef; target?: number; scope?: Scope; subtype?: string; cardType?: string; other?: boolean }
  /** A10 (S22): `targetSpec` fans out (the Warden's "tap up to two target creatures"). */
  /** S40 (R-097, Static Sphere): the MASS form — `scope` (+ `withCounter`: only objects holding a counter of that kind). */
  /** Post-S77 (R-138, Chris's spells creature: "remove all charge counters from this creature"): every counter of a
   * kind comes off the permanents in the scope (CR 122.1). */
  | { type: "removeCounters"; kind: CounterKind; scope: Scope }
  | { type: "tapTarget"; target?: number; targetSpec?: number; scope?: Scope; withCounter?: CounterKind }
  /** S73a (R-134, Whelkin): the MASS form — `scope` ("untap each creature you control"), as `tapTarget` has it. */
  | { type: "untapTarget"; target?: number; scope?: Scope }
  /** Post-S77 (R-139, Snap: "Untap up to two lands."): the controller chooses up to `count` lands as the effect
   * resolves — not targets, and any player's (CR 608.2d) — and untaps them. */
  | { type: "untapLands"; count: number }
  /** S23 (ADR-084): sacrifice the ability's own SOURCE — A10 word 3's internal delayed-sac path
   * surfaced as an effect word (the Thundersnake's end-step exit). Self-only v1 (validator-confined);
   * a no-op if the source already left the battlefield. A sacrifice: no destroy, no indestructible
   * shield, the DIES trigger fires. */
  | { type: "sacrifice"; scope: "self" }
  /** S31 (R-094 word 1 — the EDICT shape): the stated player(s) sacrifice `count` permanents of their
   * choice matching `predicate` ("permanent" | "creature"), simultaneously (CR 701.17). Annihilator N
   * is an ATTACKS trigger carrying it at who:"opponent" (the defending player of a two-player game);
   * Diabolic Edict would be the same word at who:"target", count 1, creature. */
  | { type: "sacrifice"; who: Who; count: number | FewestCount; predicate: "permanent" | "creature" | "land" }
  /** A10 word 3 (S22): `temporary: true` — the reanimated object gains haste and is sacrificed at the
   * beginning of the next end step (a self-contained package rule, not a delayed-trigger subsystem;
   * the Usher's entrance). A blinked guest is a NEW object and sheds both riders (the launder).
   * `withCounters` (S22): it enters with counters (Graceful Restoration's +1/+1 rider). */
  | { type: "returnFromGraveyard"; target?: number; targetSpec?: number; scope?: Scope; to: "battlefield" | "hand"; temporary?: true; withCounters?: { kind: "+1/+1"; count: number }; /** S30 (Reassembling Skeleton): enters tapped. */ tapped?: true }
  /** S58 (R-106, Reaper's Forerunner): `self` — the resolving ability's own SOURCE fights the target ("this creature
   * fights target creature you don't control"); the two-target form is Prey Upon's. Exactly one of the two. */
  | { type: "fight"; targets?: [number, number]; self?: true; target?: number }
  /** ADR-033: the static form (scope "attached" — Control Magic). S26 (Lumen, the Hearth Fire): the
   * RESOLVED form — `target` + `duration: "UNTIL_END_OF_TURN"` — the threaten class: a stored control
   * effect the control layer reads beside the statics; expires at cleanup (the creature stays tapped
   * if it attacked); survives the source leaving (CR 611.2c — the duration is the turn's, not hers). */
  | { type: "gainControl"; scope?: Scope; target?: number; duration?: Duration }
  /** Post-S71a (R-126, Correspondence): exchange control of the two targets (CR 701.12) — indefinitely; nothing happens if either is illegal on resolution, they no longer share a permanent type, or one player controls both. */
  | { type: "exchangeControl"; targets: [number, number] }
  /** ADR-068 Amendment 1: find-may-fail search; chooser sees matching library cards in the request payload; always shuffles after (CR 701.19).
   * ADR-076: predicate may be `subtype:<Subtype>` (Goblin Matron). */
  /** S30 (R-093, Buried Alive): `to: "graveyard"` and `count` ("up to N" — one logged pick per card, decline
   * ends it); `creatureCard` beside the land/any/subtype predicates. */
  /** Post-S72 (R-132, the Order Druid: "a green creature card"): `color` narrows the find to cards of that colour (CR 105.2,
   * 202.2 — read off the mana cost, ADR-019); the study filters `monocolored` (that colour alone) and `manaValueAtMost`. */
  | { type: "searchLibrary"; predicate: "basicLand" | "landCard" | "anyCard" | "creatureCard" | `subtype:${string}`; to: "hand" | "battlefield" | "graveyard"; entersTapped?: boolean; count?: number; color?: "W" | "U" | "B" | "R" | "G"; monocolored?: true; manaValueAtMost?: number; /** Post-S80 (R-143, Bribery): the TARGET player's library, the find entering under the searcher's control; that player's library is shuffled. */ whose?: "target" }
  /** Post-S80 (R-144, Gaea's Touch: "You may put a basic Forest card from your hand onto the battlefield"): a choice as the
   * effect resolves, one card or none. Not a land play (CR 305.4): the turn's land drop is untouched and LAND_PLAYED does
   * not fire; landfall does. */
  | { type: "putLandFromHand"; subtype?: string; basic?: true }
  /** Post-S80 (R-145, Molten Tide: "Until end of turn, whenever you tap a Mountain for mana, add an additional {R}"): a
   * triggered mana ability for the turn (CR 605.1b) — it resolves at once, without the stack (605.4a). One a resolution. */
  | { type: "tapManaBonus"; subtype: string; mana: string; duration: "UNTIL_END_OF_TURN" }
  /** ADR-075 A8: blink — exile the target and return it to the battlefield under your control as a new object (ETBs fire).
   * Post-S71a (R-129, Chris's Discontinuous Flash): `under: "owner"` — under its OWNER's control (a stolen permanent goes home). */
  | { type: "exileThenReturn"; target: number; under: "yourControl" | "owner" }
  /** ADR-068 Amendment 2: `mana` (fixed production) OR `choice` (Lotus: N mana of any one colour — a five-option choice at activation, no stack). */
  /** Post-S70 (R-122, Koth's "Add {R} for each Mountain you control"): `times` repeats `mana`, counted as it resolves. */
  | { type: "addMana"; mana?: string; times?: ValueRef; choice?: { count: number; anyOneColor: true } | { count: number; anyCombinationOf: ("W" | "U" | "B" | "R" | "G")[] } }
  /** A10 word 8 (S22): STATIC-ONLY — a battlefield permanent confers an activated ability on cards in
   * a zone and scope. `zone: "hand"` grants to every card in the static's controller's hand (the
   * Stoker's cycling — enumeration-time grant on A5's machinery, no ADR-003 layer contact);
   * `zone: "battlefield"` grants to permanents the scope selects (Frondland Felidar: withKeyword
   * vigilance + creaturesYouControl; per the printed ruling he grants to himself too). */
  | { type: "grantAbility"; zone: "hand" | "battlefield"; ability: ActivatedAbilityDef; scope?: Scope; withKeyword?: Keyword; cardType?: CardType }
  /** A10 law-word (S22b): STATIC-ONLY — the controller may play `count` additional lands each turn.
   * A rules counter the land-play legality check reads (the Risen Tide). */
  | { type: "extraLandDrops"; count: number }
  /** S45 (R-099, Seedborn Muse): static — the controller untaps all their permanents during each OTHER player's untap step (CR 502.3). */
  | { type: "untapDuringOthersUntap" }
  /** S66 (R-116, the Hallowed Warder / Vigil Keeper): static — if a creature an OPPONENT of this permanent's controller
   * controls would die, it is exiled instead (a replacement, CR 614.1a): it never reaches the graveyard, and it does
   * not die (no "dies" trigger — the Usher's drain, Blood Artist — sees it). */
  | { type: "exileOpponentsDying" }
  /** S46 (R-100, Angelic Destiny): static — the scoped object has these subtypes in addition to its own (a characteristic:
   * Restoration Angel's "non-Angel" reads it). `subtypes` (plural) so it is never read as a scope filter. */
  | { type: "grantSubtype"; subtypes: string[]; scope: Scope }
  /** S46 (R-100, Ponder): look at the top `count` cards of your library and put them back in any order; then you MAY
   * shuffle (`mayShuffle`). The controller orders them (the first chosen goes on top). */
  | { type: "reorderTop"; count: number; mayShuffle?: boolean }
  /** A10 law-word (S22b): STATIC-ONLY — matching permanents entering under a `who`-selected player's
   * control (relative to the static's controller) enter tapped, whatever put them there (the
   * sanctioned enters-tapped special case, extended; the Intake). */
  | { type: "imposeEntersTapped"; who: "you" | "opponent" | "eachPlayer"; cardType?: CardType }
  /** S27 (ADR-093 — the Manafleur's rider): manifest a copy of the NEXT law in the game-level law
   * sequence as a token under the effect's controller, and advance the pointer. The sequence lives in
   * game state (`lawSequence`: order + pointer + mode), set by a match modifier; the default is the
   * WBRUG ring beginning with white. Validator-confined to the Manafleur's own end-step trigger. */
  /** S42a (R-098): `order` — the law-maker's OWN order (the Cinquefont's tide, U G W B R). When the game's sequence
   * does not already run in that order it adopts it and the pointer restarts: the pointer is the DUEL's, not the
   * card's — a blinked or copied fount continues the tide, it does not begin it again. */
  | { type: "createLaw"; sequence: "next"; order?: string[] }
  /** S42a (R-098, Time Walk): the stated player takes an extra turn after this one (CR 500.7 — the most recently
   * created extra turn is taken first; afterwards the turn passes as it would have). */
  | { type: "extraTurn"; who: Who }
  /** S55 (R-104, Tormod's Crypt): exile every card in that player's graveyard — one zone emptied at once (the
   * targeted player's, or each addressed player's). Not a death (CR 700.4) and not a per-card target. */
  | { type: "exileGraveyard"; who: Who };
// Reserved, not implemented (data-model §3): copy, setPT, preventDamage, changeType.

export type EffectType = EffectBase["type"];

export const EFFECT_TYPES: readonly EffectType[] = [
  "damage",
  "damageAll",
  "destroy",
  "destroyAll",
  "exile",
  "bounce",
  "counter",
  "draw",
  "discard",
  "mill",
  "gainLife",
  "loseLife",
  "modifyPT",
  "grantKeyword",
  "returnSelfAtCleanup",
  "revealRandomIfNamed",
  "restrict",
  "createToken",
  "addCounters",
  "removeCounters",
  "tapTarget",
  "untapTarget",
  "untapLands",
  "sacrifice",
  "returnFromGraveyard",
  "fight",
  "gainControl",
  "exchangeControl",
  "searchLibrary",
  "putLandFromHand", // post-S80 (R-144)
  "tapManaBonus", // post-S80 (R-145)
  "addMana",
  "exileThenReturn",
  "grantAbility",
  "extraLandDrops",
  "untapDuringOthersUntap",
  "exileOpponentsDying", // S66 (R-116)
  "grantSubtype",
  "reorderTop",
  "imposeEntersTapped",
  "createLaw",
  "putOnTop",
  "extraTurn",
  "exileGraveyard",
  "putOnBottom", // S66 (R-115)
  "copyToken", // S70 (R-118)
];

export type TriggerEvent =
  | "ENTERS_BATTLEFIELD"
  | "DIES"
  | "LEAVES_BATTLEFIELD"
  | "ATTACKS"
  | "BLOCKS"
  | "DEALS_DAMAGE_TO_PLAYER"
  | "DEALS_COMBAT_DAMAGE_TO_PLAYER"
  /** S28 (ADR-098, Spirit Link): damage to ANY recipient — creature or player — with the amount in
   * the event context (the S23 collector shape); `player` is set only when a player was damaged. */
  | "DEALS_DAMAGE"
  /** Post-S71a (R-128, Chris's B/R two-drop study; Jackal Pup's shape): this permanent was dealt damage — any source, combat
   * or not; the amount in the context (`eventDamage`). Self only: the trigger's source is the damaged permanent (CR 603.2). */
  | "DEALT_DAMAGE"
  | "UPKEEP"
  | "END_STEP"
  | "LAND_ENTERS_UNDER_YOUR_CONTROL"
  | "SPELL_CAST"
  /** ADR-076 (S17): a player discarded a card (Waste Not). Condition `player` = who discarded; type/notType = the card's types. */
  | "DISCARD"
  /** A10 word 1 (S22): a permanent was returned from the battlefield to a hand. Observed form (any
   * controller, any cause); rides the ZONE_CHANGE payload; lookback covers self-observation. */
  | "RETURNED_TO_HAND"
  /** A10 word 5 (S22): a permanent untapped (untap step or effect). Observed form (the Warden's law). */
  | "UNTAPPED"
  /** A10 activation (S22): the play-land special action announced itself — distinct from
   * enters-the-battlefield; effect-placed lands do not fire it (the Sower). */
  | "LAND_PLAYED"
  /** S26 (the Corolla batch): a player drew a card — DISCARD's sibling, the first collector counts
   * as skeleton (Faldor, the Muster). Condition `controller` = who drew, relative to the observer's
   * controller (default "you"). Opening hands are not draws (CR 103.4) — the collector is gated. */
  | "DRAW"
  /** S46 (R-100, Vitalist): a player gained life (a positive LIFE_CHANGE). Condition `controller` = who gained, relative to
   * the observer's controller (default "you"); the context carries the amount (the `eventLife` ref). */
  | "LIFE_GAINED";

export const TRIGGER_EVENTS: readonly TriggerEvent[] = [
  "ENTERS_BATTLEFIELD",
  "DIES",
  "LEAVES_BATTLEFIELD",
  "ATTACKS",
  "BLOCKS",
  "DEALS_DAMAGE_TO_PLAYER",
  "DEALS_COMBAT_DAMAGE_TO_PLAYER",
  "DEALS_DAMAGE",
  "DEALT_DAMAGE",
  "UPKEEP",
  "END_STEP",
  "LAND_ENTERS_UNDER_YOUR_CONTROL",
  "SPELL_CAST",
  "DISCARD",
  "RETURNED_TO_HAND",
  "UNTAPPED",
  "LAND_PLAYED",
  "DRAW",
  "LIFE_GAINED",
];

/**
 * Trigger condition object (ADR-021). Default {source: "self"}. `player`
 * narrows player-affecting events (damage), relative to the ability's
 * controller. The legacy `{self: true}` shorthand is still accepted.
 */
export interface TriggerCondition {
  self?: boolean;
  source?: "self" | "attached" | "other" | "any";
  controller?: "you" | "opponent" | "any";
  type?: string[];
  /** ADR-076: none of these types ("noncreature, nonland card"). */
  notType?: string[];
  subtype?: string[];
  player?: "opponentOfController" | "controller" | "any";
  /** S40 (R-097, Voracious Cobra): DEALS_DAMAGE only — combat damage only / damage dealt to a creature only. */
  combat?: true;
  recipient?: "creature";
  /** Post-S80 (R-142, Marshal of the Pure): observed ATTACKS / BLOCKS only — the declared creature is of this colour. */
  color?: "W" | "U" | "B" | "R" | "G";
  /** S64 (R-110, Mentor of the Meek): ENTERS_BATTLEFIELD only — the entering creature's power, as it is on the
   * battlefield immediately after it enters (an Anthem counts), is at most N (CR 603.2, 603.6a). */
  powerAtMost?: number;
}

/** ADR-075 A6: one mode of a modal spell/trigger ("choose one —"). */
export interface ModeDef {
  label: string;
  targets?: TargetSpec[];
  effects: Effect[];
}

export interface TriggeredAbilityDef {
  kind: "triggered";
  event: TriggerEvent;
  condition?: TriggerCondition;
  targets?: TargetSpec[];
  effects: Effect[];
  optional?: boolean;
  /** A6: modal trigger — the controller picks a mode when it is put on the stack (CR 603.3c); `effects` must be empty. */
  modes?: ModeDef[];
  /** A10 word 9 (S22): where the card must be for this trigger to collect (default battlefield).
   * First non-battlefield zone: graveyard (Tainted Phoenix's upkeep return — the Squee class).
   * S31 (R-094): `stack` — "when you cast this spell" (Artisan of Kozilek): collected from the cast
   * spell's own SPELL_CAST event, so it resolves ABOVE the spell and survives its countering (CR 603.2). */
  zone?: "battlefield" | "graveyard" | "stack";
  /** A10 word 9 rider (S22): an ADR-027 optional trigger whose "yes" PAYS — the accept option is
   * offered only when the cost is payable; auto-pays on accept (Tainted Phoenix's {B}). Requires `optional`. */
  optionalCost?: { mana: string };
  /** Post-S70 (R-120, Valakut, the Molten Pinnacle: "if you control at least five other Mountains"): an intervening
   * "if" — checked when the event happens (the trigger is not collected otherwise) and again on resolution (it does
   * nothing if false then), CR 603.4. A count of permanents the controller's predicate matches; `otherThanEvent`
   * leaves out the event's own object (the Mountain that entered). */
  interveningIf?: InterveningIf;
  /** Post-S77 (R-141, Chris's basic-land cycle: "As long as you control two or more basic Islands, this creature has …
   * 'Whenever this creature attacks, …'"): the permanent has this triggered ability only while the condition holds. Read
   * when the event happens and not again — an ability on the stack is independent of its source (CR 113.7a) — which is
   * what sets it apart from `interveningIf`. On self-triggers of a permanent on the battlefield only. */
  onlyWhile?: StaticCondition;
  /** A10 word 7 (S22) — the punisher package: on resolution the stated player (the event's player,
   * else the controller's opponent) chooses to pay or let `effects` happen. Pay = lose that much life;
   * offered only at life STRICTLY above the cost (the ruled auto-resolve at life ≤ cost — ADR-014
   * takes the lone "don't pay" silently). The Stoker; Browbeat's class rides in. */
  unlessPay?: { life: number };
}

/**
 * Sacrifice-cost predicates (R-023): "self", "creature", or
 * "creature.subtype:<Subtype>" (e.g. Siege-Gang's "creature.subtype:Goblin").
 */
export interface ActivatedCost {
  mana?: string;
  tap?: boolean;
  sacrifice?: { predicate: string };
  /** ADR-076: discard N cards from hand (Waterfront Bouncer). */
  discard?: number;
  /** A5: discard this card (hand-zone abilities — cycling). */
  discardSelf?: boolean;
  /** A5: exile this card (graveyard-zone abilities — Mother Bear). */
  exileSelf?: boolean;
  /** ADR-076: the generic part of `mana` is reduced by this value, floored at the coloured pips (Baru). */
  reduceBy?: ValueRef;
  /** A10 word 2 (S22): return a matching permanent you control to your hand as a cost — structurally
   * parallel to sacrifice costs (choose from set, move, then stack). Predicates: "self" | "creature" |
   * "land" | "permanent" | "creature.subtype:<Subtype>". The Unwinder's engine. */
  returnToHand?: { predicate: string };
  /** A10 word 6 (S22): tap `count` untapped creatures you control as a cost (convoke-lite; summoning
   * sickness does NOT block it — CR 602.5.1 governs only the source's own {T}). Glare of Subdual. */
  tapCreature?: { predicate: string; count: number };
  /** S25 word 3 (ADR-088): pay N life as an activation cost (the Jet Witch — the A9/Purge pay-life
   * primitive priced into tap-abilities). CR 118.4: activatable only while life ≥ N; paying to
   * exactly 0 is legal (and the SBA speaks next). */
  life?: number;
  /** S25 word 4 (ADR-088): exile the top `count` cards of your library as an activation cost
   * (the Pearl Cleric — parameterized count). Activatable only while the library is that deep. */
  exileTop?: number;
  /** S26 (Clio): remove `count` counters of `kind` from the ability's own source as a cost
   * (CR 601.2h — paid at activation, never refunded). Activatable only while the source holds
   * that many; the enumerator gates it (the burst is legal at three, not two). */
  removeCounters?: { kind: CounterKind; count: number };
}

export interface ActivatedAbilityDef {
  kind: "activated";
  cost: ActivatedCost;
  /** S36 (R-096 word 2, Library of Alexandria): "Activate only if …" — an activation condition on the controller's
   * hand size (exactly N cards), checked at enumeration and at activation. */
  activateOnlyIf?: { handSize: number };
  
  timing?: "instant" | "sorcery";
  /** Post-S80 (R-144, Gaea's Touch): "Activate only once each turn" — it follows the object through a control change (CR
   * 602.5b); a new object starts fresh (400.7). */
  oncePerTurn?: true;
  targets?: TargetSpec[];
  effects: Effect[];
  /** Equip ability (CR 702.6): sorcery-timing attach of this permanent to the target. Effects must be empty. */
  equip?: boolean;
  /** S29 (R-092, Arc Mage): a MODAL activated ability — one activation per mode × that mode's targets
   * (the A6 spell shape on an ability); `effects` must be empty. "2 damage divided among one or two
   * targets" is the two modes {2→A} and {1→A, 1→B}. */
  modes?: ModeDef[];
  /** A5: where the card must be for this ability to be activatable (default battlefield). */
  zone?: "battlefield" | "hand" | "graveyard";
}

/** A4: a static may be conditional on a live value (Werebear's threshold: graveyardCount ≥ 7). */
export interface StaticCondition {
  value: ValueRef;
  /** Exactly one of the two. S56 (R-105, Protocol): `atMost` — "as long as … is N or less". */
  atLeast?: number;
  atMost?: number;
}

export interface StaticAbilityDef {
  kind: "static";
  effects: Effect[];
  condition?: StaticCondition;
}

export type AbilityDef = TriggeredAbilityDef | ActivatedAbilityDef | StaticAbilityDef;

export interface CardDef {
  id: string;
  name: string;
  source: "real" | "custom";
  scryfallId?: string;
  manaCost: string;
  types: CardType[];
  subtypes?: string[];
  supertypes?: string[];
  power?: number;
  toughness?: number;
  /** ADR-019: explicit colors; derived from manaCost when absent; REQUIRED on token defs. */
  colors?: ("W" | "U" | "B" | "R" | "G")[];
  keywords?: Keyword[];
  /** Custom cards only (ADR-053): rules text for the frame. Real cards source oracle.json. */
  text?: string;
  abilities?: AbilityDef[];
  spellEffect?: Effect[];
  targets?: TargetSpec[];
  /** A6: modal spell — one castSpell action per (mode, targets); `spellEffect`/`targets` must be absent. */
  modes?: ModeDef[];
  /** A7: additional cost paid at cast (CR 601.2h) — Goblin Grenade's sacrifice. A10 word 4 companion
   * (S22): `life` + `perTarget` — N life per chosen target, computed at 601.2h from the final count,
   * paid at cast, never refunded on counter/fizzle (Phyrexian Purge; the printed ruling agrees). */
  additionalCost?: { sacrifice?: { predicate: string }; life?: number; perTarget?: true };
  /** A10 small piece (S22): the spell exiles itself on resolution instead of going to the graveyard
   * (Experimental Overload). Countered/fizzled copies still go to the graveyard (CR 608.2b). */
  selfExileOnResolve?: true;
  /** A5: cycling {cost} — compiled by the loader into a hand-zone ability {cost, discardSelf; draw 1}. */
  cycling?: string;
  /** S36 (R-096, plainscycling): typed cycling — the compiled hand-zone ability SEARCHES for a card matching this
   * predicate (`subtype:Plains`) to hand instead of drawing (the Tutor's word, revealed like every typed search). */
  cyclingSearch?: `subtype:${string}` | "basicLand";
  /** A9 (S20, ADR-079): conditional enters-tapped (the shock clause). On resolving the LAND PLAY the
   * controller chooses: pay (life) → untapped, else tapped. Payable only at life ≥ pay.life (paying to
   * exactly 0 is legal and lethal). Anything PUT onto the battlefield by other means enters tapped,
   * choice-free (keeps initialization request-free; matches the printed ruling's spirit). */
  entersChoice?: { pay: { life: number }; else: "tapped" };
  /** S20: unconditional "this land enters tapped" (the cycling-land cycle). Play and put paths both tap. */
  entersTapped?: boolean;
  /** Post-S72 (R-131, Nyxathid): "As this enters, choose an opponent" (CR 614.12 — a replacement on entry, not a
   * trigger). Two-player games: the choice is forced (the one opponent of the controller it enters under), so it
   * asks nothing; it is stamped on the object (`chosenPlayer`) and never re-chosen while it stays. */
  entersChoose?: "opponent";
  art?: { asset?: string; fallback: "rendered" };
  /** ADR-082 (S22): custom cards' printed-view image (Chris-produced via an external card creator) —
   * the parallel of real cards' Scryfall `normal`. Filename under the printed-art asset root; the
   * ADR-066 our-frame fallback on printed-default surfaces is retired for cards that carry this. */
  printedAsset?: string;
  /** S22b (the stronghold laws): this card can never be cast — the enumerator offers no castSpell/
   * playLand for it. The blessed Boomerang quirk rides on it: a zero-cost law bounced to hand is
   * stuck there for the battle (laws are real objects, not tokens — they must SURVIVE the bounce). */
  uncastable?: true;
  /** S27: a stronghold LAW — the five uncastable artifact-enchantments the Manafleur cycles through.
   * Tokens by construction (S26 r3); the `laws` scope and the law sequence read this flag. */
  law?: true;
  isTokenDef?: boolean;
  /** ADR-068: never shop stock — boss/lair treasure only (Black Lotus). Pool-registry column mirrored here so the world can filter. */
  prizeOnly?: boolean;
  /** ADR-078 (S19): shop availability tier — a town stocks cards with shopTier ≤ its ring (civilized 1,
   * approach 2, wild 3); price × shopTierMultiplier[tier]. "R" = never shop stock (ante/quest/treasure
   * circulation only — distinct from prizeOnly). Required on every non-token, non-basic, non-prizeOnly def. */
  shopTier?: 1 | 2 | 3 | "R";
  /** S20 (ADR-079): absolute shop price in gold, replacing the mv formula — mv-0 lands break it
   * (a shock would price at 6g). Generic registry column; rides with the land batch. */
  priceOverride?: number;
}

/** An activated ability is a mana ability iff it has no targets and could add mana (CR 605.1a). Until the Manaba
 * (post-S59) every one in the pool did nothing else, and the test was "every effect is addMana"; a mana ability may
 * carry other effects ("Add one mana of any color. Each opponent gains 1 life."), which resolve with it at once. */
export function isManaAbility(a: AbilityDef): boolean {
  return (
    a.kind === "activated" &&
    (a.targets ?? []).length === 0 &&
    a.effects.some((e) => e.type === "addMana")
  );
}
/** A mana ability's effects beyond its mana (post-S59): resolved immediately after the mana is added. */
export function manaAbilityRiders(a: AbilityDef): Effect[] {
  return a.kind === "activated" && isManaAbility(a) ? a.effects.filter((e) => e.type !== "addMana") : [];
}

/** ADR-068 Amendment 2: a mana ability that carries a colour choice (Lotus) or a
 * sacrifice cost is activated DELIBERATELY (one action per colour) — never by
 * auto-pay, never by the bare `tapForMana` path. */
export function isChoiceManaAbility(a: AbilityDef): boolean {
  return isManaAbility(a) && a.kind === "activated" && (a.effects.some((e) => e.type === "addMana" && !!e.choice) || !!a.cost.sacrifice || !!a.cost.tapCreature || a.effects.some((e) => e.type !== "addMana")); // post-S59: a cost that taps another creature, or an effect beyond the mana, is deliberate too
}

export const MANA_COLORS = ["W", "U", "B", "R", "G"] as const;
export type ManaColor = (typeof MANA_COLORS)[number];

/** Effective colors per ADR-019: the explicit field, else derived from mana cost symbols. */
export function cardColors(def: CardDef): ("W" | "U" | "B" | "R" | "G")[] {
  if (def.colors) return def.colors;
  const out: ("W" | "U" | "B" | "R" | "G")[] = [];
  for (const c of ["W", "U", "B", "R", "G"] as const) {
    // R-125: a hybrid symbol ({U/R}) gives the card both its colours (CR 202.2d)
    if (def.manaCost.includes(`{${c}}`) || def.manaCost.includes(`{${c}/`) || def.manaCost.includes(`/${c}}`)) out.push(c);
  }
  return out;
}
