import type { CardDef, ManaSymbol } from "@shandalar/cards";
import type { ResolvedTarget, Effect, TargetSpec, Keyword } from "@shandalar/cards";

export type PlayerId = 0 | 1;

export function opponentOf(p: PlayerId): PlayerId {
  return p === 0 ? 1 : 0;
}

/** S12: "ante" is the stakes zone (CR 407 lineage, see R-043) — set aside at
 * setup, invisible to every predicate/scope/count; only the overworld reads it. */
export type ZoneName = "library" | "hand" | "battlefield" | "graveyard" | "stack" | "exile" | "ante";

export const STEPS = [
  "UNTAP",
  "UPKEEP",
  "DRAW",
  "MAIN1",
  "COMBAT_BEGIN",
  "DECLARE_ATTACKERS",
  "DECLARE_BLOCKERS",
  "FIRST_STRIKE_DAMAGE",
  "COMBAT_DAMAGE",
  "COMBAT_END",
  "MAIN2",
  "END",
  "CLEANUP",
] as const;
export type Step = (typeof STEPS)[number];

export interface GameObject {
  id: string;
  cardId: string;
  owner: PlayerId;
  /** Effective controller — what every "you control" check reads. Kept in sync with control statics (ADR-033). */
  controller: PlayerId;
  /** Controller absent any control-changing static; set on battlefield entry. */
  baseController: PlayerId;
  zone: ZoneName;
  isToken: boolean;
  // Battlefield-only state; stripped by moveObject on leaving.
  tapped: boolean;
  damage: number;
  /** True when any of the marked damage came from a deathtouch source (R-014). Cleared with damage. */
  deathtouchDamage: boolean;
  summoningSick: boolean;
  attachedTo: string | null;
  /** Post-S74 (R-087, CR 613.7): the timestamp at which this permanent became attached — where a control Aura
   * stands among the resolved control effects (an exchange). Absent on anything never attached. */
  attachedAt?: number;
  counters: Record<string, number>;
  /** A10 (S22): base P/T locked at creation, overriding the def's printed values (Overload's X/X
   * Weird — the printed ruling: set once, never fluctuates). Tokens only today. */
  basePT?: { power: number; toughness: number };
  /** S25 (ADR-088): the X announced at this permanent's own cast, stamped at battlefield entry —
   * its ETB trigger reads it (via eventContext LKI; the Emerald Keeper). Battlefield-only state. */
  xPaid?: number;
  /** Post-S72 (R-131, Nyxathid): the player chosen as this permanent entered (`entersChoose`). Battlefield-only state. */
  chosenPlayer?: PlayerId;
  /** Post-S80 (R-144, Gaea's Touch): the once-each-turn abilities (by index) activated on `turn`. Battlefield-only state; it
   * stays with the object when its controller changes (CR 602.5b). */
  activatedOnce?: { turn: number; indices: number[] };
}

/** Pool slots per producible symbol; {C} is colorless, spendable only on generic costs (S3). */
export type ManaPool = Record<ManaSymbol, number>;

export function emptyPool(): ManaPool {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
}

export interface PlayerState {
  life: number;
  library: string[]; // object ids, index 0 = top
  hand: string[];
  graveyard: string[];
  exile: string[];
  /** S12 ante stakes (R-043): set aside at setup; never drawn, searched, or counted. */
  ante: string[];
  manaPool: ManaPool;
  landsPlayedThisTurn: number;
  /** London mulligans taken (ADR-048: surfaced in the owner's view). */
  mulligans: number;
  attemptedDrawFromEmpty: boolean;
  lost: boolean; // set by SBAs; game end computed from these
  lostReason: "LIFE" | "DECKED" | null;
}

export type StackItemKind = "spell" | "ability" | "trigger";

export interface StackItem {
  id: string;
  kind: StackItemKind;
  /** Spell: the card object sitting in the stack zone. */
  objectId?: string;
  /** Ability/trigger: the battlefield object it came from. */
  sourceId?: string;
  sourceCardId: string;
  controller: PlayerId;
  targetSpecs: TargetSpec[];
  targets: ResolvedTarget[];
  effects: Effect[];
  x: number;
  /** S40 (R-097, Sacred Helix): the total mana spent to cast this spell (X included), captured at payment. */
  manaSpent?: number;
  /** Equip ability (CR 702.6): resolution attaches the source to the target. */
  isEquip?: boolean;
  /** "You may" trigger (ADR-027): controller is asked yes/no on resolution. */
  isOptionalTrigger?: boolean;
  /** A6: the chosen mode index of a modal spell/trigger (display; effects/targetSpecs already reflect it). */
  mode?: number;
  /** A10 (S22): the triggering event's identity, for effects that address it (the Warden's law) and
   * for unlessPay's payer (the Stoker's caster). Captured at collection time — LKI by construction. */
  eventContext?: { objectId?: string; cardId?: string; player?: PlayerId; amount?: number; power?: number; sourceLifelink?: true };
  /** A10 word 7 (S22): the punisher fork — resolution asks the event's player pay-or-suffer. */
  unlessPay?: { life: number };
  /** A10 word 9 rider (S22): an optional trigger whose "yes" pays this mana at resolution. */
  optionalCost?: { mana: string };
  /** Post-S70 (R-120): an intervening "if", re-checked on resolution (CR 603.4). */
  interveningIf?: import("@shandalar/cards").InterveningIf;
}

/** A continuous effect created by a resolved spell/ability. Statics are computed live, not stored. */
export interface StoredContinuousEffect {
  kind: "modifyPT" | "grantKeyword" | "restrict" | "gainControl";
  objectId: string;
  /** S26 (gainControl — Lumen's threaten): the seat that controls the object while this stands.
   * Read by syncControl beside the aura statics; expires with the turn like any EOT effect. */
  controller?: PlayerId;
  power?: number;
  toughness?: number;
  keyword?: Keyword;
  what?: "attack" | "block" | "both";
  duration: "UNTIL_END_OF_TURN" | "UNTIL_SOURCE_LEAVES" | "WHILE_SOURCE_ON_BATTLEFIELD" | "INDEFINITELY";
  sourceStackItemId: string;
  /** S65 (the play screen's "in play" note): the card whose spell or ability made this effect — presentation only. */
  sourceCardId?: string;
  timestamp: number;
}

export interface PendingTrigger {
  sourceId: string;
  sourceCardId: string;
  controller: PlayerId;
  abilityIndex: number;
  timestamp: number;
  /** A10 (S22): the triggering event's identity, carried onto the StackItem. */
  eventContext?: { objectId?: string; cardId?: string; player?: PlayerId; amount?: number; power?: number; sourceLifelink?: true };
  /** S46 (R-100, Angelic Destiny): the trigger's source is an Aura whose "enchanted creature dies" fired while it was still
   * on the battlefield; when the Aura itself then goes to the graveyard (the SBA), the trigger follows it to its new
   * identity so "return this card" reaches the card (CR 400.7 — the ability refers to the new object). */
  followsSource?: true;
}

export interface CombatState {
  attackers: string[]; // object ids, declaration order
  /** blocker id -> attacker id */
  blocks: { blocker: string; attacker: string }[];
  /** attacker id -> ordered blocker ids (damage order) */
  blockOrder: Record<string, string[]>;
  /** attackers that were blocked (stays true even if blockers leave) */
  blocked: Record<string, boolean>;
}

export function emptyCombat(): CombatState {
  return { attackers: [], blocks: [], blockOrder: {}, blocked: {} };
}

export interface GameResult {
  winner: PlayerId | null;
  reason: "LIFE" | "DECKED" | "CONCEDE" | "MAX_TURNS" | "DRAW";
}

export interface GameState {
  /** S12: the life both players began at (world life in the overworld); agents read it from the view. */
  startingLife: number;
  turn: number;
  activePlayer: PlayerId;
  step: Step;
  players: [PlayerState, PlayerState];
  objects: Record<string, GameObject>;
  battlefield: string[]; // shared, in timestamp order
  stack: StackItem[]; // index 0 = bottom
  continuousEffects: StoredContinuousEffect[];
  pendingTriggers: PendingTrigger[];
  combat: CombatState;
  timestamp: number; // monotonic, for continuous-effect ordering
  result: GameResult | null;
  /** A10 word 3 (S22): temporary reanimations awaiting their end-step sacrifice. `dueTurn` = the
   * first turn whose END step collects it (created at/after END → the next turn's). The id is the
   * battlefield object; if it left (died, bounced, blinked — the launder) the entry is inert. */
  endStepSacrifices: { objectId: string; dueTurn: number }[];
  /** S36 (R-096 word 1, Thawing Glaciers): permanents due to return to their owner's hand at the beginning of the
   * cleanup step of `dueTurn` (created during a cleanup → the next turn's). Inert if the object left. */
  cleanupReturns: { objectId: string; dueTurn: number }[];
  /** S27 (ADR-093): the game-level LAW SEQUENCE the Manafleur reads — the order of law card ids,
   * the pointer to the next one, and the mode (`sequence` walks the ring; `random` draws from the
   * logged RNG; `accumulate` walks the ring without the exile). Set by the `lawSequence` modifier;
   * the default is the WBRUG ring beginning with white. Lives in state, not on the creature, so
   * copies, reanimations and thefts continue the sequence. */
  lawSequence: LawSequence;
  /** S42a (R-098, Time Walk): extra turns owed, in creation order — the LAST created is taken first (CR 500.7). */
  extraTurns: PlayerId[];
  /** Post-S72 (R-130, the Banisher): cards exiled "until this leaves the battlefield" — the source permanent's id and the
   * exiled card's id. Once the source is no longer on the battlefield the card returns under its owner's control
   * (CR 610.3), applied before the next SBA check; an entry whose card has left exile some other way is dropped. */
  linkedExiles: { sourceId: string; exiledId: string }[];
  /** Post-S72 (R-133): a creature's last-known P/T as it left the battlefield, keyed by its battlefield id (CR 608.2h) — read
   * by `sourceToughness` and (S73) `sourcePower` when the ability's source is gone. Cleared whenever the stack and the pending triggers are empty. */
  lastKnownPT?: Record<string, { power: number; toughness: number }>;
  /** Post-S80 (R-145, Molten Tide): "until end of turn, whenever you tap a <subtype> for mana, add an additional <mana>" —
   * one entry a resolution; emptied with the other until-end-of-turn effects at cleanup. */
  tapManaBonuses?: { player: PlayerId; subtype: string; mana: string }[];
}

export interface LawSequence {
  order: string[];
  next: number;
  mode: "sequence" | "random" | "accumulate" | "tide";
}
/** The WBRUG ring of laws, beginning with white (the Intake). */
export const DEFAULT_LAW_ORDER = ["law_intake", "law_tithe", "law_toll", "law_risen_tide", "law_season"];

export function initialPlayerState(life: number): PlayerState {
  return {
    life,
    library: [],
    hand: [],
    graveyard: [],
    exile: [],
    ante: [],
    manaPool: emptyPool(),
    landsPlayedThisTurn: 0,
    mulligans: 0,
    attemptedDrawFromEmpty: false,
    lost: false,
    lostReason: null,
  };
}

export function initialGameState(startingLife: number): GameState {
  return {
    startingLife,
    turn: 0,
    activePlayer: 0,
    step: "CLEANUP", // advanced to turn 1 UNTAP by the game loop
    players: [initialPlayerState(startingLife), initialPlayerState(startingLife)],
    objects: {},
    battlefield: [],
    stack: [],
    continuousEffects: [],
    pendingTriggers: [],
    combat: emptyCombat(),
    timestamp: 0,
    result: null,
    endStepSacrifices: [],
    cleanupReturns: [],
    lawSequence: { order: [...DEFAULT_LAW_ORDER], next: 0, mode: "sequence" },
    extraTurns: [],
    linkedExiles: [],
  };
}

export function getObject(state: GameState, id: string): GameObject {
  const obj = state.objects[id];
  if (!obj) throw new Error(`No such object: ${id}`);
  return obj;
}

export function nextTimestamp(state: GameState): number {
  state.timestamp += 1;
  return state.timestamp;
}

/** The card pool the game reads definitions from. */
export interface DefSource {
  def(cardId: string): CardDef;
}

export function makeDefSource(cards: Map<string, CardDef>): DefSource {
  return {
    def(cardId: string): CardDef {
      const d = cards.get(cardId);
      if (!d) throw new Error(`Unknown cardId: ${cardId}`);
      return d;
    },
  };
}
