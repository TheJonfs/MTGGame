import { ArrayLog, SeededRng } from "@shandalar/core";
import { cardColors, isManaAbility, manaValue, parseManaCost, type CardDef, type ResolvedTarget } from "@shandalar/cards";
import { audio, castTypeSfxCue, enterSfxCue } from "../audio/audio.js";
import { UNDO_ENABLED, UndoLedger } from "./undo.js";
import { LoopRecorder, REPEAT_ENABLED, REPEAT_MAX_CYCLES, describeAction, fingerprint, objectSigs, type LoopOffer, type LoopStep } from "./repeat.js";
import {
  DEFAULT_RULES,
  Game,
  abilitiesOf,
  blockerChoices,
  canBlock,
  characteristics,
  deriveFacts,
  eligibleBlockers,
  expandDecklist,
  stableStringify,
  validateDecklist,
  type Action,
  type ActionRequest,
  type ActionSource,
  type Agent,
  type GameView,
  type MatchResult,
  type MatchSpec,
  type Modifier,
  type PlayerId,
  type RequestSource,
  type Step,
} from "@shandalar/engine";
import {
  DelayedAgent,
  HeuristicAgent,
  HumanAgent,
  difficultyProfile,
  viewAbilityAt,
  type Difficulty,
} from "@shandalar/agents";
import { autoAimAction } from "./auto-aim.js";
import { abilityLabels, type AbilityLabelSource } from "./ability-label.js";
import { DECKS, DECK_ARCHETYPES, type DeckKey } from "@shandalar/sim/decks";

/**
 * MatchController (S10, ADR-058): the play-mode brain. Owns the live Game,
 * the HumanAgent promise bridge, and the interaction state machine that turns
 * DecisionRequests into UI phases (priority / targeting / staging / dialogs).
 *
 * Deliberately React-free: the acceptance test drives exactly the same event
 * path the UI's clicks drive (clickHand, clickBattlefield, confirm, …).
 * The UI subscribes via onChange and re-renders from `game.ctx`.
 *
 * ADR-058 invariants honored here:
 * - Auto-pass only priority windows with no meaningful action (no cast /
 *   activation / land in the enumerated set), unless a per-step stop or an
 *   armed hold-priority pauses anyway. All non-priority requests pause.
 * - Combat staging is UI-local until Confirm; the engine's incremental
 *   declare actions are then streamed, and committed actions are final.
 * - Every legality question is answered by the enumerated action set —
 *   nothing is re-derived in the UI.
 */

/** S12 (Part 2b): an explicit duel — what the overworld hands the play
 * client (ADR-002 consumed from the world side): named decklists, the enemy's
 * AI profile inputs, world-life starting life, ante, and modifiers. */
/** Post-S43: the shape of a def's target spec / effect the client reads for slots and labels (a subset of the card schema). */
type TargetSpecLite = { count?: number | { min?: number; max?: number }; predicate?: unknown };
type EffectLite = { type: string; target?: number; targetSpec?: number; amount?: number; keyword?: string; power?: number; toughness?: number };

export interface CustomMatch {
  /** r9: `portrait` = the player's portrait slug ("you" | "mage-female" → /portrait-<slug>.png); absent = the default. */
  human: { name: string; decklist: { cardId: string; count: number }[]; portrait?: string };
  enemy: {
    name: string;
    decklist: { cardId: string; count: number }[];
    difficulty: Difficulty;
    archetype: "aggro" | "midrange" | "control" | "combo";
    portrait?: string;
  };
  rules: { startingLife: number; ante: number; startingPlayer?: 0 | 1 };
  modifiers: Modifier[];
}

export interface MatchOptions {
  humanSeat: PlayerId;
  /** Slice-deck form (setup screen). Ignored when `custom` is given. */
  humanDeck?: DeckKey;
  aiDeck?: DeckKey;
  difficulty?: Difficulty;
  /** Explicit-spec form (the overworld's duel handoff). */
  custom?: CustomMatch;
  /** Omit for a random seed (it is generated once and displayed). */
  seed?: number;
  /** Per-AI-decision pacing delay; live-tunable. Default 400ms. */
  aiDelayMs?: number;
}

export type UiPhase =
  | { kind: "waiting" } // engine running / AI thinking
  | {
      kind: "priority";
      /** hand objectId → its castSpell variants */
      castable: Map<string, Action[]>;
      /** hand objectId → its playLand action */
      lands: Map<string, Action>;
      /** battlefield objectId → its activateAbility variants (all abilities) */
      activatable: Map<string, Action[]>;
      /** r9 (Chris: tap the Birds in response): the producers that can be tapped for mana in a RESPONSE window
       * (the stack is not empty) — clicking one floats its mana for a spell cast in the same window. */
      manaTappable: Map<string, Action[]>;
      canPass: boolean;
    }
  | {
      kind: "chooseX";
      sourceObjectId: string;
      xs: number[];
      variants: Action[];
    }
  | {
      /** Post-S53 (Chris — The Reeve): a permanent with two or more activated abilities on offer asks WHICH first;
       * the targeting then holds only that ability's targets (a player for the mill, a graveyard card to return). */
      kind: "chooseAbility";
      sourceObjectId: string;
      options: { abilityIndex: number; label: string; variants: Action[] }[];
    }
  | {
      /** Post-S71a (Chris — Command of the Depths, "choose two"): a modal spell or ability whose modes share target shapes
       * (draw + −2/−2 and −2/−2 + a Faerie both aim at one creature) asks WHICH mode first, by its printed label; the
       * targeting then holds only that mode's targets (CR 700.2a: the modes are chosen as part of casting). */
      kind: "chooseMode";
      sourceObjectId: string;
      options: { mode: number; label: string; variants: Action[] }[];
    }
  | {
      /** S15 (ADR-068 Amendment 2): a choice-bearing mana ability — pick the colour. */
      kind: "chooseColor";
      sourceObjectId: string;
      variants: Action[];
    }
  | {
      kind: "targeting";
      sourceObjectId: string;
      variants: Action[];
      chosen: ResolvedTarget[];
      /** Legal next targets, from the surviving variants. */
      highlightObjects: Set<string>;
      highlightPlayers: Set<PlayerId>;
      /** The MOST targets any variant takes ("up to N" ranges stop early — see canFinish). */
      targetsNeeded: number;
      /** S26 r3 (Chris): a variant with exactly the chosen targets exists — "Done" commits it
       * (zero chosen = "no targets"). Range specs pick successively instead of listing combinations. */
      canFinish: boolean;
      /** S26 r3: the phase answers a trigger's chooseTarget REQUEST (not a cast) — Cancel restarts it. */
      fromRequest?: true;
      /** Post-S43: the source's target slots (widths), for the slot-wise matcher; null = one slot. */
      slots: number[] | null;
      /** Post-S43: a trigger request's source (the card and its effects), for the slots and the label. */
      source?: RequestSource;
      /** Post-S43 (Chris): WHICH effect the next pick is for, when the source's target slots are distinct
       * ("Return to its owner's hand" · "3 damage") — absent for a single slot or an unknown source. */
      slotLabel?: string;
    }
  | {
      kind: "confirmCast";
      sourceObjectId: string;
      action: Action;
      /** S11 (Chris's note 5): surplus mana exists — offer manual tapping. */
      offerManualTap: boolean;
    }
  | {
      /** S11 manual tapping: click lands (tapForMana) to float mana, then cast.
       * Auto-pay covers only the remaining shortfall, pool first. */
      kind: "manualTap";
      sourceObjectId: string;
      action: Action;
      tappable: Set<string>;
    }
  | {
      /** S25 r4 (Chris: clicking Airship Crash with cycling did nothing): a hand card offering
       * BOTH a cast and a hand-zone activation (cycling) — the player picks which. */
      kind: "castOrActivate";
      objectId: string;
      casts: Action[];
      activations: Action[];
    }
  | {
      /** S20: a dual was clicked during manual tapping — pick which color it taps for. */
      kind: "chooseTapColor";
      objectId: string;
      options: Extract<Action, { type: "tapForMana" }>[];
      back: Extract<UiPhase, { kind: "manualTap" | "priority" }>;
    }
  | {
      /** S11 (Chris's note 2): the opponent's spell is on the stack and you
       * have no response — pause anyway so it doesn't fly by. */
      kind: "stackStop";
      view: GameView;
    }
  | { kind: "attackers"; eligible: Set<string>; staged: Set<string> }
  | {
      kind: "blockers";
      /** blocker → attackers it may block (from the offered pairs) */
      options: Map<string, Set<string>>;
      stagedPairs: { blocker: string; attacker: string }[];
      pendingBlocker: string | null;
      /** True when the engine withholds "done" (menace pair owed). */
      mustAddBlocker: boolean;
    }
  | { kind: "dialog"; request: ActionRequest; view: GameView; selected: number | null }
  | { kind: "gameOver"; result: MatchResult };

/** A run of automatic passes. "myTurn" (ADR-059) ends at the player's next turn; "acts" (post-S77, the playtest's item 3)
 * also ends the moment the opponent does something, and otherwise at the player's next first main phase. */
export type FastForwardMode = "myTurn" | "acts";
interface FastForward {
  mode: FastForwardMode; sinceTurn: number; wasOwnTurn: boolean;
  /** "acts": armed on the player's own turn with its first main phase reached — this turn's is not the one to stop at. */
  mainSeen: boolean;
  /** "turn:step" where it was armed: a menu stop on that step has been had. */
  armedAt: string;
}

export class MatchController {
  /** The live game and its log. Post-S54: a take-back replaces both with a rewound game's (never cache them). */
  game: Game;
  log: ArrayLog<Action>;
  private built: { game: Game; log: ArrayLog<Action>; isLive: () => boolean };
  private ai!: Agent;
  private rules!: ConstructorParameters<typeof Game>[5];
  /** Post-S54: the take-back's ledger (play/undo.ts). */
  private readonly undoLedger = new UndoLedger();
  /** The decision on screen, as the log's action count before it — marked when the player answers it. */
  private undoPending: number | null = null;
  readonly spec: MatchSpec;
  readonly seed: number;
  readonly humanSeat: PlayerId;
  aiDelayMs: number;
  /** S13: display names per seat (the world's enemy names; "You"/deck name otherwise). */
  readonly names: [string, string];
  /** S13: portrait image per seat (world opponents carry one); null = default art. */
  readonly portraits: [string | null, string | null];

  /** Per-step stops (persisted by the UI in localStorage). */
  stops = new Set<Step>();
  /** Hold-priority: armed for the next own window (set by the toggle / per-cast modifier). */
  holdArmed = false;
  /** S11: pause whenever the opponent casts a spell, even with no response
   * (default on; menu toggle, persisted by the UI). */
  stopOnOpponentSpells = true;
  /** S12 rider (S11 concern 4): pause at declare blockers even when no block is
   * legal (menace/flying) while I control any untapped creature — so an
   * unblockable attack is seen, not auto-skipped. Default off; Chris to trial. */
  pauseBlockersWithUntapped = false;
  /** S13 (Chris): combat was zooming by — pause once when attackers are
   * declared against you, and once when blocks are declared against your
   * attack, even with nothing to do, so the lane is seen. Default on. */
  stopOnCombat = true;
  /** Post-S69 (Chris): a trigger that only hurts its target player (Blood Artist) is aimed at the opponent without
   * asking (play/auto-aim.ts). Default on; menu toggle, persisted by the UI. */
  autoAimDrains = true;
  /** Post-S70 (Chris: Sapwell Dryad — tap a land, float, untap it, then cast): every producer can be tapped for mana
   * whenever you hold priority, not only in a response window. Off at the start of each match, so a stray click on a
   * land can't tap it; while on, a click on a producer taps it for mana even if it also has an activated ability. */
  tapForManaAnytime = false;
  private combatSeen = new Set<string>();
  /** Why the current pause happened, for the prompt ("Opponent cast X"). */
  stopReason: string | null = null;
  /** S18 (Part 5 dialogs): the last spell cast submitted by you — the A7 sacrifice dialog shows its staged targets. */
  lastCast: Action | null = null;
  /** Opponent stack items already paused for (stack ids are unique per item). */
  private seenStackItems = new Set<string>();
  private stackStopResolve: (() => void) | null = null;
  /** Manual tapping in progress: the cast we will submit once mana is floated. */
  private manualTapPending: { sourceObjectId: string; action: Action; /** r9: this session's taps, for cancel's takeback */ tapped: string[] } | null = null;
  /** r9 (Chris: cancelling a manual payment stranded the tapped lands): the takebacks still to submit after a cancel. */
  private untapQueue: string[] | null = null;

  phase: UiPhase = { kind: "waiting" };
  result: MatchResult | null = null;
  /** Every object id ever seen → its cardId (CR 400.7 re-ids; play-log names). */
  readonly idNames = new Map<string, string>();
  /** Last spell to hit the stack (S10 playtest: the inspector snaps to it). */
  snapCardId: string | null = null;
  /** S24 r3–r5 SFX bookkeeping: per-cue burst throttles (one ring per simultaneous batch —
   * untap steps, opening draws, combat damage, wrath deaths), the end-turn rollover detector,
   * and the sacrifice cause markers (SACRIFICED fires just before the zone move). */
  private lastSfxAt = new Map<string, number>();
  private lastSfxTurn = 0;
  private pendingSacIds = new Set<string>();

  private throttledSfx(cue: `sfx.${string}`): void {
    const now = Date.now();
    if (now - (this.lastSfxAt.get(cue) ?? 0) > 150) {
      this.lastSfxAt.set(cue, now);
      audio.sfx(cue);
    }
  }

  /** The colours a permanent "enters as": a land's identity is what it taps for (a Swamp is B);
   * everything else is its colour identity. */
  private enterColorsOf(d: CardDef): string[] {
    if (!d.types.includes("Land")) return cardColors(d);
    const produced = new Set<string>();
    for (const ab of d.abilities ?? []) {
      if (ab.kind !== "activated") continue;
      for (const ef of ab.effects) if (ef.type === "addMana" && ef.mana) for (const ch of ef.mana.replace(/[^WUBRG]/g, "")) produced.add(ch);
    }
    return [...produced];
  }
  /** Transient combat narration (S10 playtest: with no legal blockers there is
   * no pause, so an incoming attack could resolve invisibly — narrate it). */
  combatNotice: string | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  private human = new HumanAgent();
  /** S26: the human seat's current view for the UI's chooser labels (the S25 modal reached into the private agent). */
  currentView(): GameView | null {
    return this.human.current()?.view ?? null;
  }
  private conceding = false;
  private runPromise: Promise<MatchResult> | null = null;
  private listeners = new Set<() => void>();
  /** Queue of staged declarations being streamed after a combat Confirm. */
  private declQueue: Action[] | null = null;
  /** Post-S53 (Chris: "not offered the block" in the Convocation): the stage a declQueue belongs to. When the last
   * staged declaration leaves only "done", the engine auto-takes it (ADR-014) and never asks — so the queue was left
   * set, and the human's NEXT request (a tapped-out player's next ask is the opponent's declare-blockers) was answered
   * from it with "done". A queue now answers only its own stage, on its own turn; anything else drops it. */
  private declStage: { purpose: string; turn: number } | null = null;
  /** Last own-turn anchor stop already shown ("turn:step") — anchors pause once. */
  private anchorSeen: string | null = null;
  /** Fast-forward to my next turn (ADR-059): auto-pass every priority window
   * until the human's next turn begins, any non-priority request arrives, or
   * an opponent stack item targets the human or their permanents. */
  private ff: FastForward | null = null;

  constructor(
    private readonly pool: Map<string, CardDef>,
    opts: MatchOptions,
  ) {
    this.humanSeat = opts.humanSeat;
    this.aiDelayMs = opts.aiDelayMs ?? 400;
    this.seed = opts.seed ?? Math.floor(Math.random() * 1_000_000);

    const custom = opts.custom;
    if (!custom && (!opts.humanDeck || !opts.aiDeck || !opts.difficulty)) {
      throw new Error("MatchController: give either custom or humanDeck/aiDeck/difficulty");
    }
    const humanPlayer = custom
      ? { name: custom.human.name, decklist: custom.human.decklist.map((e) => ({ ...e })), agent: "human" }
      : { name: "You", decklist: [...DECKS[opts.humanDeck!].decklist], agent: "human" };
    const aiDifficulty: Difficulty = custom ? custom.enemy.difficulty : opts.difficulty!;
    const aiPlayer = custom
      ? { name: custom.enemy.name, decklist: custom.enemy.decklist.map((e) => ({ ...e })), agent: `heuristic:${aiDifficulty}` }
      : { name: DECKS[opts.aiDeck!].name, decklist: [...DECKS[opts.aiDeck!].decklist], agent: `heuristic:${aiDifficulty}` };
    const startingLife = custom ? custom.rules.startingLife : 20;
    const ante = custom ? custom.rules.ante : DEFAULT_RULES.ante;
    const startingPlayer = custom?.rules.startingPlayer; // S22 r2: the world's coin flip rides the spec
    this.spec = {
      seed: this.seed,
      players: opts.humanSeat === 0 ? [humanPlayer, aiPlayer] : [aiPlayer, humanPlayer],
      rules: { startingLife, handSize: 7, mulligan: "london", maxTurns: 120, ante, ...(startingPlayer !== undefined ? { startingPlayer } : {}) },
      modifiers: custom ? custom.modifiers.map((m) => ({ ...m })) : [],
    };
    for (const p of this.spec.players) validateDecklist(pool, p.decklist);
    this.names = [this.spec.players[0].name, this.spec.players[1].name];
    const enemyPortrait = custom?.enemy.portrait ? `/portraits/${custom.enemy.portrait}.png` : null;
    const humanPortrait = custom?.human.portrait ? `/portrait-${custom.human.portrait}.png` : null;
    this.portraits = opts.humanSeat === 0 ? [humanPortrait, enemyPortrait] : [enemyPortrait, humanPortrait];

    const aiArchetype = custom ? custom.enemy.archetype : DECK_ARCHETYPES[opts.aiDeck!];
    const aiInner = new HeuristicAgent(
      this.seed * 2 + 7,
      pool,
      difficultyProfile(aiDifficulty, aiArchetype, humanPlayer.decklist.map((e) => ({ ...e })), aiPlayer.decklist.map((e) => ({ ...e }))), // S55: its own list too — a combo deck's plan is matched to it
    );
    const delayed = new DelayedAgent(aiInner, () => (this.conceding || this.repeat ? 0 : this.aiDelayMs));
    const ai: Agent = {
      chooseAction: async (view: GameView, request: ActionRequest): Promise<Action> => {
        const a = await delayed.chooseAction(view, request);
        this.emit(); // play-by-play: re-render after each AI decision
        return a;
      },
    };

    this.human.onRequest = (view, request) => this.onHumanRequest(view, request);
    this.ai = ai;
    this.rules = { startingLife, handSize: 7, maxTurns: DEFAULT_RULES.maxTurns, ante, ...(startingPlayer !== undefined ? { startingPlayer } : {}) }; // S22 r2: the coin flip
    const built = this.buildGame([]);
    this.game = built.game; this.log = built.log; this.built = built;

    // Dev handle for debugging live matches from the console.
    (globalThis as { __mc?: MatchController }).__mc = this;
  }

  /**
   * The game and everything hung on it — its log, its seeded RNG, the two seats' action source and the event hooks.
   * Post-S54 (the take-back): built from a PREFIX of logged actions, it replays them silently (same seed + same
   * actions ⇒ the same game, principle 1: the hooks, the sounds and both agents stay out of it) and goes LIVE at the
   * first decision past the prefix — `onLive` runs there, before the request reaches the human. With an empty prefix
   * it is live from the start: the game the constructor builds.
   */
  private buildGame(prefix: { player: PlayerId; action: Action }[], onLive?: () => void): { game: Game; log: ArrayLog<Action>; isLive: () => boolean } {
    const pool = this.pool;
    const st = { live: prefix.length === 0 };
    const log = new ArrayLog<Action>();
    // a random draw is irreversible: it seals the take-back (the replay's own draws are the same draws again)
    const rngLog = { append: (e: Parameters<ArrayLog<Action>["append"]>[0]) => { if (st.live) this.undoLedger.sealNow(); log.append(e); } };
    const rng = new SeededRng(this.seed, rngLog);
    let cursor = 0;
    const source: ActionSource = async (req, view) => {
      if (cursor < prefix.length) {
        const e = prefix[cursor]!;
        if (e.player !== req.player) throw new Error(`take-back: the replay diverged at decision ${cursor}`);
        cursor += 1;
        return e.action;
      }
      if (!st.live) { st.live = true; onLive?.(); }
      if (req.player === this.humanSeat) return this.human.chooseAction(view, req);
      const a = await this.ai.chooseAction(view, req);
      // the opponent DID something: nothing before it comes back. Passing priority is not that (Chris, taking it out
      // for a spin: a Dark Ritual cast in the draw step could not be taken back — the opponent is asked to pass after
      // nearly every spell, so a pass that sealed closed the take-back the moment anything resolved).
      if (a.type !== "pass") this.undoLedger.sealNow();
      return a;
    };
    const decklists: [string[], string[]] = [expandDecklist(this.spec.players[0].decklist), expandDecklist(this.spec.players[1].decklist)];
    const game = new Game(pool, decklists, rng, log, source, this.rules);

    // S11: observe lone-pass windows so an opponent's spell can be shown
    // before it resolves even when nobody can respond (ADR-014 auto-take).
    game.onLonePass = (player, view) => (st.live ? this.onLonePass(player, view) : Promise.resolve());

    // every hook below is silent while a prefix replays
    const on = ((name: never, fn: (e: never) => void) => game.ctx.bus.on(name, ((e: never) => { if (st.live) fn(e); }) as never)) as typeof game.ctx.bus.on;
    // the take-back's seals: a card leaves a library, a hidden card is shown, a library is shuffled ...
    on("ZONE_CHANGE", (e) => { if (e.from === "library" || (e.from === "hand" && e.owner !== this.humanSeat)) this.undoLedger.sealNow(); });
    on("SHUFFLED", () => this.undoLedger.sealNow());
    // ... and the scoreboard moves: damage dealt and life gained or lost are done (an attack is not taken back after it lands)
    on("DAMAGE", () => this.undoLedger.sealNow());
    on("LIFE_CHANGE", () => this.undoLedger.sealNow());
    on("REVEALED", () => this.undoLedger.sealNow());
    on("SEARCH_REVEAL", () => this.undoLedger.sealNow());

    // Combat visibility (S10 playtest): re-render on step changes so the lane
    // paints during auto-resolved combat, and narrate incoming attacks/damage
    // that produce no human pause (ADR-014 auto-takes pass-only windows).
    const bus = game.ctx.bus;
    // Objects get fresh ids on every zone move (CR 400.7); track every id's
    // cardId from live ZONE_CHANGE events so the play log can name historical
    // actions. (Display-side masking keeps hidden info hidden.)
    on("SACRIFICED", (e) => this.pendingSacIds.add(e.objectId)); // S24 r5: the cause marker rings Sacrifice, not Destroy
    on("ZONE_CHANGE", (e) => {
      this.idNames.set(e.oldId, e.cardId);
      this.idNames.set(e.newId, e.cardId);
      // S24 r3: ENTERING PLAY rings the permanent's colour — resolved creatures, played and
      // effect-fetched lands, tokens, reanimations: everything through the one zone-move event.
      if (e.to === "battlefield") {
        const d = pool.get(e.cardId);
        if (d) audio.sfx(enterSfxCue(this.enterColorsOf(d), d.types));
      }
      // S24 r5: a death rings — Sacrifice when the cause marker named this object, Destroy
      // otherwise (SBA deaths, destroy effects, the legend rule). Batch-throttled (wraths).
      if (e.from === "battlefield" && e.to === "graveyard") {
        if (this.pendingSacIds.delete(e.oldId)) this.throttledSfx("sfx.sacrifice");
        else this.throttledSfx("sfx.destroy");
      }
    });
    on("DISCARD", () => this.throttledSfx("sfx.discard")); // S24 r5 (a Mind Rot's two rings once)
    on("BLOCKERS_DECLARED", (e) => {
      if (e.blocks.length > 0) audio.sfx("sfx.block"); // S24 r5: ONE ring at the block commit
    });
    on("STEP_BEGIN", () => {
      // S24 r3: End Turn — the turn number rolling over IS the previous turn ending.
      const turn = game.state.turn;
      if (turn > this.lastSfxTurn) {
        if (this.lastSfxTurn > 0) audio.sfx("sfx.end-turn"); // silent at the game's first turn
        this.lastSfxTurn = turn;
      }
      this.emit();
    });
    // Bursts ring once (opening hands, the untap step); singles ring normally.
    on("CARD_DRAWN", () => this.throttledSfx("sfx.draw"));
    on("SHUFFLED", () => audio.sfx("sfx.shuffle"));
    on("TAPPED", () => audio.sfx("sfx.tap"));
    on("UNTAPPED", () => this.throttledSfx("sfx.untap"));
    on("SPELL_CAST", (e) => {
      this.snapCardId = e.cardId; // inspector snap — event-driven, so it fires
      this.emit(); //              even when the spell resolves render-free
      // S24 r3 (Chris's sequencing): the CAST rings the card's TYPE — Summon for a creature,
      // then its colour rings separately when it ENTERS play (the ZONE_CHANGE hook below).
      const d = pool.get(e.cardId);
      const cue = d && castTypeSfxCue(d.types);
      if (cue) audio.sfx(cue);
    });
    on("ATTACKERS_DECLARED", (e) => {
      // S24 r3: ONE Attack sound at the commit (either seat), not one per attacker.
      if (e.attackers.length > 0) audio.sfx("sfx.attack");
      const state = game.state;
      if (state.activePlayer === this.humanSeat) return; // your own attack is visible by construction
      if (e.attackers.length === 0) return; // no attack, nothing to block — no "No legal block: ." (post-S43)
      // S11 playtest: name each attacker's keywords — an un-pausable combat
      // (e.g. menace attackers vs one untapped blocker enumerates no legal
      // block, so ADR-014 auto-takes "done") must SAY why it couldn't be
      // blocked, not just that it happened.
      const names = e.attackers
        .filter((id) => !!state.objects[id])
        .map((id) => {
          const def = pool.get(state.objects[id]!.cardId);
          // Post-S42b (Chris's menace report): the LIVE keywords, not the printed ones — a granted menace or flying
          // (the Observatory's "creatures you control gain vigilance and menace") is what decides the block.
          // Post-S43: keyed by the attacker's id, not its index after the filter (a gone attacker shifted them).
          const live = [...characteristics(game.ctx, id).keywords].filter((k) => ["flying", "menace", "reach", "trample", "first strike", "double strike", "deathtouch", "vigilance", "lifelink"].includes(k));
          const kw = live.length ? ` (${live.join(", ")})` : "";
          return `${def?.name ?? state.objects[id]!.cardId}${kw}`;
        });
      if (names.length > 0) this.showNotice(`Opponent attacks with ${names.join(", ")}`);
      // Post-S42b (Chris's menace report): when the engine will auto-take "done" at declare blockers (ADR-014 — a lone
      // choice is never asked, so enterBlockers never runs) while you have creatures standing, say why NOW.
      if (blockerChoices(game.ctx).length === 1) {
        const why = this.whyNoBlock();
        if (why) this.showNotice(`No legal block: ${why}`);
      }
    });
    on("DAMAGE", (e) => {
      this.throttledSfx("sfx.damage"); // one ring per simultaneous batch (r4)
      if (e.target.kind === "player" && e.target.player === this.humanSeat && e.combat) {
        this.showNotice(`You take ${e.amount} combat damage (${pool.get(e.sourceCardId)?.name ?? e.sourceCardId})`);
      }
    });
    return { game, log, isLive: () => st.live };
  }

  private showNotice(text: string): void {
    this.combatNotice = this.combatNotice && this.noticeTimer ? `${this.combatNotice} · ${text}` : text;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.combatNotice = null;
      this.noticeTimer = null;
      this.emit();
    }, 2500); // S11 playtest: 4s lingered too long
    this.emit();
  }

  // ---------- lifecycle ----------

  start(): Promise<MatchResult> {
    if (this.runPromise) return this.runPromise;
    this.runPromise = new Promise<MatchResult>((resolve, reject) => { this.resolveRun = resolve; this.rejectRun = reject; });
    this.launch(this.game, this.runToken);
    return this.runPromise;
  }
  /** The run that counts (post-S54: a take-back starts another game's run; the one it replaced never finishes). */
  private runToken: object = {};
  private resolveRun: ((r: MatchResult) => void) | null = null;
  private rejectRun: ((e: unknown) => void) | null = null;
  private launch(game: Game, token: object, failedBeforeLive?: () => void): void {
    game.run(this.spec.modifiers).then(
      () => { if (this.runToken === token) this.resolveRun?.(this.finish()); },
      (e) => {
        if (this.runToken !== token) { if (failedBeforeLive && this.rewinding) { console.error("take-back:", e); failedBeforeLive(); } return; }
        // Concede unwinds by resolving pending requests after result is set;
        // anything else is a real bug worth surfacing.
        if (!this.conceding) { this.rejectRun?.(e); return; }
        this.resolveRun?.(this.finish());
      },
    );
  }

  private finish(): MatchResult {
    const state = this.game.state;
    const r = state.result ?? { winner: null, reason: "DRAW" as const };
    this.result = {
      winner: r.winner,
      reason: r.reason,
      turns: state.turn,
      finalLife: [state.players[0].life, state.players[1].life],
      log: this.log.entries,
      facts: deriveFacts(this.pool, this.log.entries),
      finalStateSerialized: stableStringify(state),
    };
    this.phase = { kind: "gameOver", result: this.result };
    this.emit();
    return this.result;
  }

  /** ADR-058 match shell: concession (UI confirms first). Sets the result and
   * drains the current/next requests with first-choice actions so the engine
   * loop reaches its result check and unwinds. */
  concede(): void {
    if (this.result || this.conceding) return;
    this.conceding = true;
    this.game.state.result = { winner: (this.humanSeat === 0 ? 1 : 0) as PlayerId, reason: "CONCEDE" };
    this.stackStopResolve?.();
    const pending = this.human.current();
    if (pending) this.answer(pending.request.actions[0]!, true);
  }

  /** S13 round 2 (Chris): playtest convenience — end the duel as an opponent
   * concession in the human's favour. The UI shows it only in dev builds
   * (`import.meta.env.DEV`); production never exposes it. Same unwind as concede. */
  autoWin(): void {
    if (this.result || this.conceding) return;
    this.conceding = true;
    this.game.state.result = { winner: this.humanSeat, reason: "CONCEDE" };
    this.stackStopResolve?.();
    const pending = this.human.current();
    if (pending) this.answer(pending.request.actions[0]!, true);
  }

  /** Saved-game payload for the viewer route / download (shandalar-log-v1). */
  /** Post-S53 (Chris: AI decisions worth replaying, mid-Convocation): the game SO FAR — its spec and every log entry —
   * in the saved-game shape the replay tools read (blocks-audit, replayToDecision); unlike savedGame, mid-match. */
  logSnapshot(note?: string): string {
    return JSON.stringify({ format: "shandalar-log-v1", spec: this.spec, log: this.log.entries, inProgress: !this.result, turn: this.game.state.turn, step: this.game.state.step, ...(note ? { note } : {}) });
  }

  savedGame(): string {
    if (!this.result) throw new Error("match not finished");
    return JSON.stringify(
      {
        format: "shandalar-log-v1",
        spec: this.spec,
        result: {
          winner: this.result.winner,
          reason: this.result.reason,
          turns: this.result.turns,
          finalLife: this.result.finalLife,
        },
        log: this.result.log,
      },
      null,
      1,
    );
  }

  // ---------- subscription ----------

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  // ---------- request intake ----------

  private onHumanRequest(view: GameView, request: ActionRequest): void {
    if (this.conceding) {
      this.answer(request.actions[0]!, true);
      return;
    }
    // post-S54 (the repeat): every decision is fingerprinted; a repeat in progress answers it, or stops here
    this.loopOffer = null;
    if (REPEAT_ENABLED) {
      const sigs = objectSigs(view, this.game.state, this.idNames);
      this.seen = { view, purpose: request.purpose, sigs, fp: fingerprint(view, request, this.game.state, sigs) };
      if (this.repeat && this.repeatStep(request)) return;
      this.loopOffer = this.loops.offer(view, this.seen.fp, this.humanSeat);
    }
    // Streaming a confirmed combat stage: answer from the queue.
    if (this.declQueue) {
      if (this.declStage && request.purpose === this.declStage.purpose && view.turn === this.declStage.turn) {
        this.streamDeclarations(request);
        return;
      }
      this.declQueue = null; this.declStage = null; // the stage ended without asking again: a leftover never answers another
    }
    // Any non-priority request cancels fast-forward: the game needs YOU
    // (blocks, discard, triggers) — it never skips a decision.
    if (this.ff && request.purpose !== "priority") this.ff = null;
    // r9: a cancelled manual payment takes its taps back one request at a time, then the base phase.
    if (this.untapQueue) {
      if (request.purpose === "priority" && this.drainUntaps(request)) return;
      this.untapQueue = null;
    }
    // S11 manual tapping: after each tapForMana the engine re-asks; stay in
    // the tapping phase as long as the staged cast is still on offer.
    if (this.manualTapPending) {
      if (request.purpose === "priority" && this.resumeManualTap(request)) return;
      this.manualTapPending = null;
    }
    // post-S54: this decision is the player's to answer — the take-back's mark, made when they do. A request that
    // shows hidden cards (a search, a look) seals everything before it.
    if (request.revealed?.length || request.actions.some((a) => { const z = this.game.state.objects[(a as { objectId?: string }).objectId ?? ""]?.zone; return z === "library"; })) this.undoLedger.sealNow();
    this.undoPending = this.log.entries.reduce((n, e) => n + (e.t === "ACTION" ? 1 : 0), 0);
    switch (request.purpose) {
      case "priority":
        this.enterPriority(view, request);
        return;
      case "declareAttacker":
        this.enterAttackers(request);
        return;
      case "declareBlocker":
        this.enterBlockers(request);
        return;
      case "chooseTarget": {
        // S26 r3 (Chris: the Warden's up-to-two listed every combination): a trigger's targets are
        // picked on the BOARD, successively, when every candidate is a battlefield object or a
        // player — the cast path's targeting phase, driven by the request's actions. Graveyard
        // and stack candidates keep the dialog (nothing on the board to click).
        const boardOnly = request.actions.every((a) => {
          const ts = (a as { targets?: ResolvedTarget[] }).targets;
          return Array.isArray(ts) && ts.every((t) => t.kind === "player" || (t.kind === "object" && this.game.state.objects[t.id]?.zone === "battlefield"));
        });
        const aimed = this.autoAimDrains ? autoAimAction(request, (1 - this.humanSeat) as PlayerId) : null;
        if (aimed) {
          this.showNotice(`${this.pool.get(request.source!.cardId)?.name ?? request.source!.cardId} → opponent`);
          this.phase = { kind: "waiting" };
          this.answer(aimed);
          this.emit();
          return;
        }
        if (boardOnly) { this.enterTargeting("", request.actions, true, request.source); return; }
        this.phase = { kind: "dialog", request, view, selected: null };
        this.emit();
        return;
      }
      default:
        this.phase = { kind: "dialog", request, view, selected: null };
        this.emit();
    }
  }

  /**
   * S26 r3 → r9 → post-S43: WHICH variant the picks name. Targets are grouped by the source's SLOTS (a spell's
   * `targets` specs, an ability's — `slots` is each slot's width; a trigger request has no spec and is one slot).
   * Within a slot the order is the player's (the Warden's "up to two" is enumerated in battlefield order only —
   * r9, Chris: "I have to pick targets left to right"); BETWEEN slots the order is the click order (Aetherbolt's
   * bounce-then-damage — Chris, post-S43: the newer creature clicked first took the damage under a flat multiset).
   */
  private exactVariant(variants: Action[], chosen: ResolvedTarget[], slots: number[] | null): Action | undefined {
    const want = MatchController.targetKeys(chosen);
    return variants.find((v) => { const have = MatchController.targetKeys((v as { targets?: ResolvedTarget[] }).targets ?? []); return have.length === want.length && MatchController.slotsContain(have, want, slots, true); });
  }
  private static targetKeys(targets: ResolvedTarget[]): string[] { return targets.map((t) => JSON.stringify(t)); }
  /** Multiset containment: every key of `part` appears in `whole` at least as often. */
  private static containsAll(whole: string[], part: string[]): boolean {
    const left = [...whole];
    for (const k of part) { const i = left.indexOf(k); if (i === -1) return false; left.splice(i, 1); }
    return true;
  }
  /** Slot-wise containment: within each slot's range, the variant's targets contain the picks as a multiset
   * (`exact`: and are no more than the picks, once the picks reach the slot). No slots = one slot = r9's multiset. */
  private static slotsContain(have: string[], want: string[], slots: number[] | null, exact: boolean): boolean {
    if (!slots || slots.length < 2) return exact ? have.length === want.length && MatchController.containsAll(have, want) : MatchController.containsAll(have, want);
    let start = 0;
    for (const width of slots) {
      const h = have.slice(start, start + width), w = want.slice(start, start + width);
      if (!MatchController.containsAll(h, w)) return false;
      if (exact && h.length !== w.length) return false;
      start += width;
      if (start >= want.length && !exact) return true;
    }
    return true;
  }
  /** The variants that could still be completed from `chosen`. */
  private static compatible(variants: Action[], chosen: ResolvedTarget[], slots: number[] | null): Action[] {
    const want = MatchController.targetKeys(chosen);
    return variants.filter((v) => MatchController.slotsContain(MatchController.targetKeys((v as { targets?: ResolvedTarget[] }).targets ?? []), want, slots, false));
  }
  /** The source's target SPECS and the effects that read them: a cast's (the def's `targets` / `spellEffect`), an
   * activation's (the ability's), or a trigger REQUEST's (the request's `source` names the card and the effects; the
   * triggered ability with those effects is the spec). Null when unknown. */
  private targetSpecsFor(sourceObjectId: string, action: Action, source?: RequestSource): { specs: TargetSpecLite[]; effects: EffectLite[] } | null {
    type Ability = { kind?: string; targets?: TargetSpecLite[]; effects?: EffectLite[] };
    if (source) {
      const def = this.pool.get(source.cardId) as { abilities?: Ability[] } | undefined;
      const want = JSON.stringify(source.effects);
      const ab = def?.abilities?.find((a) => a.kind === "triggered" && JSON.stringify(a.effects ?? []) === want) ?? def?.abilities?.find((a) => a.kind === "triggered" && (a.targets ?? []).length > 0);
      return ab?.targets?.length ? { specs: ab.targets, effects: ab.effects ?? [] } : null;
    }
    const def = this.pool.get(this.game.state.objects[sourceObjectId]?.cardId ?? "") as { targets?: TargetSpecLite[]; spellEffect?: EffectLite[]; abilities?: Ability[] } | undefined;
    if (!def) return null;
    // Post-S71a: a modal spell's slots are its chosen mode's
    const mode = (action as { mode?: number }).mode, md = mode !== undefined ? (def as { modes?: { targets?: TargetSpecLite[]; effects?: EffectLite[] }[] }).modes?.[mode] : undefined;
    if (action.type === "castSpell" && md) return md.targets?.length ? { specs: md.targets, effects: md.effects ?? [] } : null;
    if (action.type === "castSpell") return def.targets?.length ? { specs: def.targets, effects: def.spellEffect ?? [] } : null;
    if (action.type === "activateAbility") { const ab = def.abilities?.[(action as { abilityIndex: number }).abilityIndex]; return ab?.targets?.length ? { specs: ab.targets, effects: ab.effects ?? [] } : null; }
    return null;
  }
  /** The source's target slots (each one's width — an "up to N" is N); null = one slot. */
  private slotsFor(sourceObjectId: string, action: Action, source?: RequestSource): number[] | null {
    const found = this.targetSpecsFor(sourceObjectId, action, source);
    return found ? found.specs.map((sp) => Math.max(1, typeof sp.count === "number" ? sp.count : (sp.count?.max ?? 1))) : null;
  }

  /** S26 r3: commit the targets chosen so far (a range spec's "done" / "no targets"). */
  finishTargeting(): void {
    if (this.phase.kind !== "targeting" || !this.phase.canFinish) return;
    const action = this.exactVariant(this.phase.variants, this.phase.chosen, this.phase.slots);
    if (!action) return;
    this.phase = { kind: "confirmCast", sourceObjectId: this.phase.sourceObjectId, action, offerManualTap: this.phase.fromRequest ? false : this.offerManualTapFor(action) };
    this.emit();
  }

  private currentRequest(): ActionRequest {
    const p = this.human.current();
    if (!p) throw new Error("no pending request");
    return p.request;
  }

  /** Every answer to the engine goes through here. Post-S54 (the take-back): an answer the PLAYER gave to a decision
   * they were shown marks that decision as one that can be taken back; an answer the controller gives for them (an
   * auto-pass, a concession's drain) marks nothing. The later answers of one gesture — a staged attack streaming
   * out, a manual payment's taps — arrive with no decision pending, so the whole gesture comes back as one. */
  private answer(action: Action, auto = false): void {
    if (!auto && this.undoPending !== null && UNDO_ENABLED) this.undoLedger.mark(this.undoPending, this.describeAction(action));
    this.undoPending = null;
    if (this.seen && !this.conceding) this.loops.record(this.seen.view, this.seen.fp, this.seen.purpose, describeAction(action, this.seen.sigs));
    this.seen = null; this.loopOffer = null;
    this.human.submit(action);
  }
  private describeAction(a: Action): string {
    const name = (id: string | undefined) => { const c = id ? (this.game.state.objects[id]?.cardId ?? this.idNames.get(id)) : undefined; return c ? (this.pool.get(c)?.name ?? c) : ""; };
    const id = (a as { objectId?: string }).objectId;
    switch (a.type) {
      case "pass": return "passing";
      case "castSpell": return `casting ${name(id)}`;
      case "playLand": return `playing ${name(id)}`;
      case "activateAbility": return `${name(id)}'s ability`;
      case "tapForMana": return `tapping ${name(id)}`;
      case "declareAttacker": case "doneDeclaringAttackers": return "the attack";
      case "declareBlocker": case "doneDeclaringBlockers": return "the blocks";
      default: return "that choice";
    }
  }

  // ---------- post-S54: the repeat (play/repeat.ts has the rule) ----------

  private readonly loops = new LoopRecorder();
  /** The decision on screen, fingerprinted. */
  private seen: { view: GameView; purpose: string; sigs: (id: string) => string | null; fp: string } | null = null;
  /** The loop the decision on screen closes — the same decision came up earlier this turn and something moved since. */
  loopOffer: LoopOffer | null = null;
  private repeat: { cycle: LoopStep[]; k: number; done: number; total: number } | null = null;
  /** "pass 3 of 12" while a repeat runs. */
  get repeating(): { done: number; total: number } | null { return this.repeat ? { done: this.repeat.done, total: this.repeat.total } : null; }
  /** Play the demonstrated loop `cycles` more times. Each step is the engine's own offer, taken only if the game at
   * that step is the game recorded there; the first step that is not stops the repeat and is the player's to answer. */
  repeatLoop(cycles: number): void {
    const cur = this.human.current(), offer = this.loopOffer;
    if (!REPEAT_ENABLED || !cur || !offer || !this.seen || this.result || this.conceding || this.rewinding) return;
    this.repeat = { cycle: offer.cycle, k: 0, done: 0, total: Math.max(1, Math.min(REPEAT_MAX_CYCLES, Math.floor(cycles))) };
    if (!this.repeatStep(cur.request)) this.onHumanRequest(cur.view, cur.request);
    this.emit();
  }
  stopRepeat(why?: string): void {
    if (!this.repeat) return;
    const { done, total } = this.repeat;
    this.repeat = null;
    if (why) this.showNotice(`The loop stopped after ${done} of ${total}: ${why}.`);
  }
  /** One step of the repeat at this decision; false when it stopped (the decision is then shown as any other). */
  private repeatStep(request: ActionRequest): boolean {
    const r = this.repeat!, exp = r.cycle[r.k]!, seen = this.seen;
    if (!seen || seen.fp !== exp.fp) { this.stopRepeat("the game no longer matches it"); return false; }
    const action = request.actions.find((a) => describeAction(a, seen.sigs) === exp.answer);
    if (!action) { this.stopRepeat("its next step is not on offer"); return false; }
    r.k += 1;
    if (r.k === r.cycle.length) { r.k = 0; r.done += 1; if (r.done >= r.total) this.repeat = null; }
    this.phase = { kind: "waiting" };
    this.stopReason = null;
    this.answer(action);
    return true;
  }

  // ---------- post-S54: the take-back ----------

  private rewinding = false;
  /** The first decision after a take-back is always shown (never auto-passed: the player came back to choose). */
  private undoForceStop = false;
  /** What a take-back would undo ("casting Lightning Bolt"), or null when nothing can be taken back: nothing
   * irreversible may have happened since the player's last decision (play/undo.ts has the rule). */
  undoLabel(): string | null {
    if (!UNDO_ENABLED || this.result || this.conceding || this.rewinding || !this.built.isLive() || !(this.human.current() || this.phase.kind === "stackStop")) return null; // a decision of ours, or a pause the game holds for us (blocks declared, an opposing spell): either way it waits
    return this.undoLedger.top()?.label ?? null;
  }
  canUndo(): boolean { return this.undoLabel() !== null; }
  /**
   * Take back the player's last decision: the game is REBUILT from its own log up to that decision (the same seed and
   * the same actions are the same game — nothing is un-done in place), silently, beside the live one; only when the
   * rebuilt game stands at that decision is it swapped in. If the rebuild fails the live game is untouched.
   */
  undo(): void {
    if (!this.canUndo()) return;
    const mark = this.undoLedger.pop()!;
    const prefix = this.log.entries.flatMap((e) => (e.t === "ACTION" ? [{ player: e.player as PlayerId, action: e.action }] : [])).slice(0, mark.actions);
    this.rewinding = true;
    const token = {};
    const swap = (): void => {
      this.human.abandon(); // the old game waits on a request nobody will answer; it is dropped
      this.game = built.game; this.log = built.log; this.built = built; this.runToken = token;
      this.declQueue = null; this.declStage = null; this.manualTapPending = null; this.untapQueue = null; this.ff = null;
      this.stackStopResolve = null; this.stopReason = null; this.undoPending = null; this.undoForceStop = true;
      this.repeat = null; this.seen = null; this.loopOffer = null; this.loops.clear(); // a loop is demonstrated afresh after a take-back
      this.phase = { kind: "waiting" };
      this.rewinding = false;
    };
    const built = this.buildGame(prefix, swap);
    if (prefix.length === 0) swap();
    this.launch(built.game, token, () => { // the rebuild failed before it went live: keep the game on screen
      this.rewinding = false; this.undoLedger.clear();
      this.showNotice("That could not be taken back.");
    });
    this.emit();
  }

  private submit(action: Action): void {
    this.phase = { kind: "waiting" };
    this.stopReason = null;
    if (action.type === "castSpell") this.lastCast = action;
    this.answer(action);
    this.emit();
  }

  // ---------- S11: opponent-spell stop (request path + lone-pass path) ----------

  /** First opponent-controlled spell on the stack not yet paused for. */
  private pendingOpponentSpell(always = false): { id: string; sourceCardId: string } | null {
    if (!this.stopOnOpponentSpells && !always) return null;
    const item = this.game.state.stack.find(
      (s) => s.kind === "spell" && s.controller !== this.humanSeat && !this.seenStackItems.has(s.id),
    );
    return item ? { id: item.id, sourceCardId: item.sourceCardId } : null;
  }

  /** S13: the combat moment worth a look, if we haven't paused for it yet —
   * attackers declared against me (DECLARE_ATTACKERS, I defend) or blocks
   * declared against my attack (DECLARE_BLOCKERS, I attack). */
  private pendingCombatMoment(always = false): { key: string; text: string } | null {
    if (!this.stopOnCombat && !always) return null;
    const st = this.game.state;
    // Post-S65 (Chris's hang: two attacking Goblin tokens sacrificed to Siege-Gang in the declare-attackers step): the
    // engine leaves a creature that left the battlefield in `combat.attackers` (its id stale; a token's object is gone),
    // so everything here reads only the attackers still on the battlefield.
    const attackers = st.combat.attackers.filter((a) => st.objects[a]?.zone === "battlefield");
    if (attackers.length === 0) return null;
    const iAttack = st.activePlayer === this.humanSeat;
    const name = (id: string) => {
      const o = st.objects[id];
      if (!o) return "a creature";
      const base = this.pool.get(o.cardId)?.name ?? o.cardId;
      const eq = st.battlefield.filter((x) => st.objects[x]?.attachedTo === id).map((x) => this.pool.get(st.objects[x]!.cardId)?.name ?? "");
      return eq.length ? `${base} (${eq.join(", ")})` : base;
    };
    if (!iAttack && st.step === "DECLARE_ATTACKERS") {
      const key = `${st.turn}:attack`;
      if (this.combatSeen.has(key)) return null;
      // Post-S42b: the pause names the live keywords and, when no block will be offered, why (the engine's own read).
      const kw = (id: string) => { const live = [...characteristics(this.game.ctx, id).keywords].filter((k) => ["flying", "menace", "reach", "first strike", "double strike", "deathtouch", "trample"].includes(k)); return live.length ? ` (${live.join(", ")})` : ""; };
      const why = blockerChoices(this.game.ctx).length === 1 ? this.whyNoBlock() : null;
      return { key, text: `Opponent attacks with ${attackers.map((a) => name(a) + kw(a)).join(", ")}.${why ? ` No legal block: ${why}` : ""}` };
    }
    if (iAttack && st.step === "DECLARE_BLOCKERS") {
      const key = `${st.turn}:blocks`;
      if (this.combatSeen.has(key)) return null;
      const blocks = st.combat.blocks;
      const text = blocks.length === 0
        ? "No blocks — your attack goes through."
        : `Opponent blocks: ${blocks.map((b) => `${name(b.attacker)} ← ${name(b.blocker)}`).join("; ")}.`;
      return { key, text };
    }
    return null;
  }

  private markStackSeen(): void {
    for (const s of this.game.state.stack) this.seenStackItems.add(s.id);
  }

  /** Engine lone-pass observation (nothing requested, nothing logged): if the
   * opponent's spell is on the stack and this is a fresh sight of it, hold the
   * engine until the player clicks Continue. */
  private async onLonePass(player: PlayerId, view: GameView): Promise<void> {
    if (player !== this.humanSeat || this.conceding) return;
    if (this.ff && this.ffArrived(view)) this.ff = null; // post-S77: a main phase with nothing to do is still the end of the run
    if (this.ff?.mode === "myTurn") return;
    const acts = this.ff !== null; // "until they act" shows their spells and combat whatever the menu says
    const oppSpell = this.pendingOpponentSpell(acts);
    const combatMoment = oppSpell ? null : this.pendingCombatMoment(acts);
    if (!oppSpell && !combatMoment) return;
    if (this.repeat) { if (!oppSpell) return; this.stopRepeat("the opponent responded"); } // post-S54: a repeat pauses for nothing but an answer
    this.ff = null;
    this.markStackSeen();
    if (combatMoment) {
      this.combatSeen.add(combatMoment.key);
      this.stopReason = combatMoment.text;
    } else if (oppSpell) {
      this.stopReason = `Opponent cast ${this.pool.get(oppSpell.sourceCardId)?.name ?? oppSpell.sourceCardId}.`;
    }
    this.phase = { kind: "stackStop", view };
    this.emit();
    await new Promise<void>((resolve) => {
      this.stackStopResolve = resolve;
    });
    this.stackStopResolve = null;
    this.stopReason = null;
    this.phase = { kind: "waiting" };
    this.emit();
  }

  /** Continue past a stack stop (the engine then auto-passes, as it would have). */
  continueFromStop(): void {
    this.stackStopResolve?.();
  }

  // ---------- S11: manual tapping ----------

  /** Surplus-mana rule (Chris): offer manual tapping when the play would NOT
   * use everything available — untapped producers (the enumerated tapForMana
   * actions) plus the floating pool exceed the cost. S22 r3 (Chris, item 8 —
   * Siege-Gang Commander): activations offer it too; the ability's mana cost
   * resolves through the virtual list, so granted abilities price correctly. */
  private offerManualTapFor(action: Action): boolean {
    if (action.type !== "castSpell" && action.type !== "activateAbility") return false;
    const cur = this.human.current();
    if (!cur) return false;
    const producers = cur.request.actions.filter((a) => a.type === "tapForMana").length;
    if (producers === 0) return false;
    const pool = this.game.state.players[this.humanSeat].manaPool;
    const floating = Object.values(pool).reduce((n, v) => n + v, 0);
    let cost: number;
    if (action.type === "castSpell") {
      const obj = this.game.state.objects[action.objectId];
      const def = obj ? this.pool.get(obj.cardId) : undefined;
      if (!def) return false;
      cost = manaValue(parseManaCost(def.manaCost)) + (action.x ?? 0);
    } else {
      const ab = viewAbilityAt(cur.view, this.pool, action.objectId, action.abilityIndex);
      if (!ab || ab.kind !== "activated" || !ab.cost.mana) return false;
      cost = manaValue(parseManaCost(ab.cost.mana)) + (action.x ?? 0);
    }
    return producers + floating > cost;
  }

  private tappableNow(request: ActionRequest): Set<string> {
    return new Set(
      request.actions.filter((a) => a.type === "tapForMana").map((a) => (a as { objectId: string }).objectId),
    );
  }

  beginManualTap(): void {
    if (this.phase.kind !== "confirmCast") return;
    const { sourceObjectId, action } = this.phase;
    this.manualTapPending = { sourceObjectId, action, tapped: [] };
    this.phase = { kind: "manualTap", sourceObjectId, action, tappable: this.tappableNow(this.currentRequest()) };
    this.emit();
  }

  /** A new priority request arrived mid-tapping: re-find the staged cast. */
  private resumeManualTap(request: ActionRequest): boolean {
    const pending = this.manualTapPending!;
    const key = JSON.stringify(pending.action);
    const offered = request.actions.find((a) => JSON.stringify(a) === key);
    if (!offered) return false;
    this.phase = { kind: "manualTap", sourceObjectId: pending.sourceObjectId, action: offered, tappable: this.tappableNow(request) };
    this.emit();
    return true;
  }

  private tapLand(objectId: string): void {
    if (this.phase.kind !== "manualTap") return;
    // S25 r3: clicking an already-tapped producer whose float is intact TAKES THE TAP BACK
    // (untapForMana) — the next request re-enters manual tapping like any tap does.
    if (!this.phase.tappable.has(objectId)) {
      this.tryUntap(objectId);
      return;
    }
    const taps = this.currentRequest().actions.filter((a) => a.type === "tapForMana" && a.objectId === objectId);
    if (taps.length === 0) return;
    // S20: a dual offers one tap per color — a small chooser interrupts (the manual-tap phase resumes after).
    if (taps.length > 1) {
      this.phase = { kind: "chooseTapColor", objectId, options: taps as Extract<Action, { type: "tapForMana" }>[], back: this.phase };
      this.emit();
      return;
    }
    this.manualTapPending?.tapped.push(objectId);
    this.phase = { kind: "waiting" };
    this.answer(taps[0]!); // the next request re-enters manual tapping
    this.emit();
  }

  /** S25 r4: the cast-or-cycle fork (null = cancel back to priority). */
  chooseCastOrActivate(which: "cast" | "activate" | null): void {
    if (this.phase.kind !== "castOrActivate") return;
    const { objectId, casts, activations } = this.phase;
    if (which === null) {
      this.cancel(); // back to the pending request's base phase
      return;
    }
    // S26: a land's "cast" is the play-land special action — a single submit, no cast flow.
    if (which === "cast" && casts.length === 1 && casts[0]!.type === "playLand") {
      this.submit(casts[0]!);
      return;
    }
    this.beginCast(objectId, which === "cast" ? casts : activations);
  }

  /** S20: pick the dual's color (or cancel back to tapping). */
  chooseTapColor(color: "W" | "U" | "B" | "R" | "G" | "C" | null): void {
    if (this.phase.kind !== "chooseTapColor") return;
    if (color === null) {
      this.phase = this.phase.back;
      this.emit();
      return;
    }
    const tap = this.phase.options.find((a) => a.color === color);
    if (!tap) return;
    if (this.phase.back.kind === "manualTap") this.manualTapPending?.tapped.push(tap.objectId);
    this.phase = { kind: "waiting" };
    this.answer(tap);
    this.emit();
  }

  /** r9: submit the next takeback the request offers for a cancelled payment's taps; false when none is left. */
  private drainUntaps(request: ActionRequest): boolean {
    const queue = this.untapQueue!;
    while (queue.length > 0) {
      const id = queue.shift()!;
      const untap = request.actions.find((a) => a.type === "untapForMana" && a.objectId === id);
      if (untap) { this.phase = { kind: "waiting" }; this.answer(untap); return true; }
    }
    return false;
  }

  /** Cast the staged spell now; auto-pay covers whatever the pool lacks. */
  castNow(hold = false): void {
    if (this.phase.kind !== "manualTap") return;
    const paid = (this.manualTapPending?.tapped.length ?? 0) > 0, { action } = this.phase;
    this.manualTapPending = null;
    this.holdArmed = hold;
    if (paid && this.undoPending === null) this.undoLedger.relabel(this.describeAction(action));
    this.submit(action);
  }

  // ---------- priority (ADR-058 auto-pass) ----------

  /** Steps that always pause on the human's own turn (S10 playtest: Chris
   * wants main phases and end step as fixed anchors, not opt-in stops). */
  private static OWN_TURN_STOPS: ReadonlySet<string> = new Set(["MAIN1", "MAIN2", "END"]);

  /** ADR-058/-059 "meaningful action" rule (exposed for tests): a window is
   * meaningful when it offers a land, an activation, or a cast — except a
   * cast whose only enumerated variants are X=0 (Blaze with no spare mana
   * made every window pause; ADR-059 declares it non-meaningful). */
  static isMeaningful(
    castable: Map<string, Action[]>,
    lands: Map<string, Action>,
    activatable: Map<string, Action[]>,
  ): boolean {
    const xZeroOnly = (vs: Action[]) => vs.every((v) => (v as { x?: number }).x === 0);
    return [...castable.values()].some((vs) => !xZeroOnly(vs)) || lands.size > 0 || activatable.size > 0;
  }

  private enterPriority(view: GameView, request: ActionRequest): void {
    // Fast-forward (ADR-059): pass every window until my next turn — unless
    // an opponent stack item aims at me/mine (never skips a Duress).
    let actedAbility: string | null = null;
    let acted = false; // "until they act" ended on something they did: shown whatever the menu says
    if (this.ff) {
      const run = this.ff, acts = run.mode === "acts";
      const menuStop = acts && view.activePlayer !== this.humanSeat && this.stops.has(view.step as Step) && run.armedAt !== `${view.turn}:${view.step}`;
      if (acts) {
        actedAbility = this.pendingOpponentAbility();
        acted = actedAbility !== null || this.pendingOpponentSpell(true) !== null || this.pendingCombatMoment(true) !== null;
      }
      if (this.ffArrived(view) || acted || menuStop || (!acts && this.stackThreatensHuman())) {
        this.ff = null;
      } else {
        const pass = request.actions.find((a) => a.type === "pass");
        if (pass) {
          this.answer(pass, true);
          return;
        }
        this.ff = null; // no pass on offer: fall back to a normal pause
      }
    }
    const castable = new Map<string, Action[]>();
    const lands = new Map<string, Action>();
    const activatable = new Map<string, Action[]>();
    for (const a of request.actions) {
      if (a.type === "castSpell") castable.set(a.objectId, [...(castable.get(a.objectId) ?? []), a]);
      else if (a.type === "playLand") lands.set(a.objectId, a);
      else if (a.type === "activateAbility") activatable.set(a.objectId, [...(activatable.get(a.objectId) ?? []), a]);
    }
    // R-029 dedups hand actions by cardId, so only one copy of a duplicate
    // carries the action. Alias every copy in hand to the enumerated one:
    // all Islands glow, clicking any of them plays the enumerated Island.
    // (S10 playtest: "I'm not able to play some of the Islands.")
    const byCardId = new Map(view.hand.map((c) => [c.objectId, c.cardId]));
    for (const { objectId, cardId } of view.hand) {
      if (!lands.has(objectId)) {
        const twin = [...lands.keys()].find((id) => byCardId.get(id) === cardId);
        if (twin) lands.set(objectId, lands.get(twin)!);
      }
      if (!castable.has(objectId)) {
        const twin = [...castable.keys()].find((id) => byCardId.get(id) === cardId);
        if (twin) castable.set(objectId, castable.get(twin)!);
      }
      // S25 r4: hand-zone ACTIVATIONS (cycling) alias across duplicates too — every copy glows
      // and clicks (the same S10/S22 aliasing, third verse).
      if (!activatable.has(objectId)) {
        const twin = [...activatable.keys()].find((id) => byCardId.get(id) === cardId);
        if (twin && view.hand.some((h) => h.objectId === twin)) activatable.set(objectId, activatable.get(twin)!);
      }
    }
    // S22 r2 (Chris: "nothing happens when I click Mother Bear in the graveyard"): graveyard-zone
    // activations (A5) enumerate on ONE representative per cardId — alias every copy, like hand
    // duplicates above, so any copy in the zone browser glows and clicks.
    const yardByCardId = new Map(view.graveyardObjects[request.player].map((g) => [g.objectId, g.cardId]));
    for (const { objectId, cardId } of view.graveyardObjects[request.player]) {
      if (!activatable.has(objectId)) {
        const twin = [...activatable.keys()].find((id) => yardByCardId.get(id) === cardId);
        if (twin) activatable.set(objectId, activatable.get(twin)!);
      }
    }
    const meaningful = MatchController.isMeaningful(castable, lands, this.worthStopping(activatable, view));
    const anchorKey = `${view.turn}:${view.step}`;
    const ownTurnAnchor =
      view.activePlayer === request.player &&
      MatchController.OWN_TURN_STOPS.has(view.step) &&
      this.anchorSeen !== anchorKey;
    // S11: an opponent spell on the stack we haven't paused for yet stops
    // the flow (fast-forward deliberately skips this; targeting cancels FF).
    const oppSpell = this.ff ? null : this.pendingOpponentSpell(acted);
    const combatMoment = this.ff ? null : this.pendingCombatMoment(acted);
    // r9: mana the player floated on purpose (a response-window tap) keeps the window open — passing would waste it.
    const floating = Object.values(this.game.state.players[this.humanSeat].manaPool).reduce((n, v) => n + v, 0) > 0;
    const stopHere = this.stops.has(view.step as Step) || this.holdArmed || ownTurnAnchor || oppSpell !== null || combatMoment !== null || acted || floating || this.undoForceStop;
    this.undoForceStop = false;
    if (!meaningful && !stopHere) {
      const pass = request.actions.find((a) => a.type === "pass");
      if (pass) {
        this.answer(pass, true);
        return; // no phase change, no flicker
      }
    }
    if (ownTurnAnchor) this.anchorSeen = anchorKey;
    this.holdArmed = false; // consumed by pausing
    this.markStackSeen();
    if (oppSpell) this.stopReason = `Opponent cast ${this.pool.get(oppSpell.sourceCardId)?.name ?? oppSpell.sourceCardId}.`;
    else if (actedAbility) this.stopReason = `Opponent uses ${this.pool.get(actedAbility)?.name ?? actedAbility}'s ability.`;
    if (combatMoment) {
      this.combatSeen.add(combatMoment.key);
      this.stopReason = combatMoment.text;
    }
    this.phase = { kind: "priority", castable, lands, activatable, manaTappable: this.manaTaps(request, view), canPass: request.actions.some((a) => a.type === "pass") };
    this.emit();
  }

  /** Post-S77 (the playtest's item 3: Skirk Prospector paused every window): in a quiet window — nothing on the stack, no
   * attack under way, not the player's own main phase — a mana ability is not a reason to stop when the player has
   * nothing at instant speed for its mana. It stays on offer whenever the window does stop. */
  private worthStopping(activatable: Map<string, Action[]>, view: GameView): Map<string, Action[]> {
    if (activatable.size === 0 || view.stack.length > 0 || this.game.state.combat.attackers.length > 0) return activatable;
    if (view.activePlayer === this.humanSeat && (view.step === "MAIN1" || view.step === "MAIN2")) return activatable;
    const isMana = (a: Action): boolean => {
      const ab = a.type === "activateAbility" ? viewAbilityAt(view, this.pool, a.objectId, a.abilityIndex) : undefined;
      return !!ab && isManaAbility(ab);
    };
    const rest = new Map([...activatable].map(([id, as]) => [id, as.filter((a) => !isMana(a))] as const).filter(([, as]) => as.length > 0));
    return rest.size === activatable.size || this.spendsAtInstantSpeed(view) ? activatable : rest;
  }
  /** Does the player hold or control anything that could use mana now? Generous: a doubt is a stop. */
  private spendsAtInstantSpeed(view: GameView): boolean {
    const ctx = this.game.ctx, st = this.game.state;
    const paid = (id: string) => abilitiesOf(ctx, id).some(({ ability: a }) => a.kind === "activated" && !isManaAbility(a) && !!a.cost.mana && a.timing !== "sorcery" && !a.equip);
    const mine = st.battlefield.filter((id) => st.objects[id]?.controller === this.humanSeat);
    if (mine.some((id) => paid(id) || JSON.stringify(this.pool.get(st.objects[id]!.cardId)?.abilities ?? []).includes('"flash"'))) return true;
    if (view.graveyardObjects[this.humanSeat].some((g) => paid(g.objectId))) return true;
    return view.hand.some((h) => { const d = this.pool.get(h.cardId); return !!d && (d.types.includes("Instant") || !!d.keywords?.includes("flash") || paid(h.objectId)); });
  }

  /** The producers a click taps for mana in this window. r9: in a RESPONSE window (something on the stack) a producer
   * can be tapped on its own — a Birds answered before the spell resolves floats its mana for whatever the player casts
   * in reply. Post-S70: at any priority with the toggle on. */
  private manaTaps(request: ActionRequest, view: GameView): Map<string, Action[]> {
    const taps = new Map<string, Action[]>();
    if (view.stack.length === 0 && !this.tapForManaAnytime) return taps;
    for (const a of request.actions) if (a.type === "tapForMana") taps.set(a.objectId, [...(taps.get(a.objectId) ?? []), a]);
    return taps;
  }

  /** Post-S70: the rail's "tap for mana" toggle; the open window re-reads what a click on a land does. */
  setTapForManaAnytime(on: boolean): void {
    this.tapForManaAnytime = on;
    const cur = this.human.current();
    if (this.phase.kind === "priority" && cur) this.phase = { ...this.phase, manaTappable: this.manaTaps(cur.request, cur.view) };
    this.emit();
  }

  pass(): void {
    if (this.phase.kind !== "priority") return;
    const pass = this.currentRequest().actions.find((a) => a.type === "pass");
    if (pass) this.submit(pass);
  }

  /** ADR-059: arm fast-forward from a paused priority window and pass it. */
  fastForwardToMyTurn(): void {
    if (this.phase.kind !== "priority") return;
    const p = this.human.current();
    if (!p) return;
    this.arm("myTurn", p.view);
  }

  /** Post-S77 (the playtest's item 3): pass until the opponent casts a spell, activates an ability, aims a trigger at the
   * player or their things, attacks or blocks — or until a decision of the player's, a menu stop on the opponent's turn,
   * or the player's next first main phase. */
  passUntilTheyAct(): void {
    if (this.phase.kind !== "priority") return;
    const p = this.human.current();
    if (p) this.arm("acts", p.view);
  }

  private arm(mode: FastForwardMode, view: GameView): void {
    const wasOwnTurn = view.activePlayer === this.humanSeat;
    this.markStackSeen(); // what is on the stack now has been looked at
    this.ff = { mode, sinceTurn: view.turn, wasOwnTurn, mainSeen: wasOwnTurn && !["UNTAP", "UPKEEP", "DRAW"].includes(view.step), armedAt: `${view.turn}:${view.step}` };
    this.pass();
  }

  /** The run has reached the turn it was running to. */
  private ffArrived(view: GameView): boolean {
    const run = this.ff!;
    if (view.activePlayer !== this.humanSeat) return false;
    if (run.mode === "myTurn") return run.wasOwnTurn ? view.turn > run.sinceTurn : true;
    return !["UNTAP", "UPKEEP", "DRAW"].includes(view.step) && (view.turn > run.sinceTurn || !run.mainSeen);
  }

  /** The opponent's activated ability on the stack, or their trigger aimed at the player or their things, not yet seen. */
  private pendingOpponentAbility(): string | null {
    const item = this.game.state.stack.find((s) => s.controller !== this.humanSeat && !this.seenStackItems.has(s.id) && (s.kind === "ability" || (s.kind === "trigger" && this.threatensHuman(s))));
    return item?.sourceCardId ?? null;
  }

  get fastForwarding(): boolean {
    return this.ff !== null;
  }
  get fastForwardMode(): FastForwardMode | null {
    return this.ff?.mode ?? null;
  }

  /** An opponent-controlled stack item targeting the human or a human-controlled
   * permanent (full state is fair game here — ADR-059 hidden-info honesty). */
  private stackThreatensHuman(): boolean {
    return this.game.state.stack.some((item) => this.threatensHuman(item));
  }
  private threatensHuman(item: Game["state"]["stack"][number]): boolean {
    const seat = this.humanSeat;
    const state = this.game.state;
    return (
      item.controller !== seat &&
      item.targets.some(
        (t) =>
          (t.kind === "player" && t.player === seat) ||
          (t.kind === "object" && state.objects[t.id]?.controller === seat) ||
          (t.kind === "stackItem" && state.stack.some((s) => s.id === t.id && s.controller === seat)),
      )
    );
  }

  clickHand(objectId: string): void {
    if (this.phase.kind !== "priority") return;
    const land = this.phase.lands.get(objectId);
    const activations = this.phase.activatable.get(objectId);
    if (land) {
      // S26 (the S25 r4 watch item, verified live): a cycling LAND with the drop still open and
      // the mana up used to play on click with no way to cycle it — the chooser covers lands too.
      if (activations && activations.length > 0) {
        this.phase = { kind: "castOrActivate", objectId, casts: [land], activations };
        this.emit();
        return;
      }
      this.submit(land); // lands are single actions; played on click (documented)
      return;
    }
    const variants = this.phase.castable.get(objectId);
    // S25 r4 (Chris): a hand card can also carry a hand-zone ACTIVATION (cycling). Both → the
    // player picks; activation only (no legal cast) → straight to it. Before this, the card
    // glowed (activatable made the window meaningful) but the click went nowhere.
    if (variants && variants.length > 0 && activations && activations.length > 0) {
      this.phase = { kind: "castOrActivate", objectId, casts: variants, activations };
      this.emit();
      return;
    }
    if (variants && variants.length > 0) {
      this.beginCast(objectId, variants);
      return;
    }
    if (activations && activations.length > 0) this.beginCast(objectId, activations);
  }

  clickBattlefield(objectId: string): void {
    if (this.phase.kind === "attackers") {
      this.toggleAttacker(objectId);
      return;
    }
    if (this.phase.kind === "blockers") {
      this.clickBlockerOrAttacker(objectId);
      return;
    }
    if (this.phase.kind === "targeting") {
      this.clickTarget({ kind: "object", id: objectId });
      return;
    }
    if (this.phase.kind === "manualTap") {
      this.tapLand(objectId);
      return;
    }
    if (this.phase.kind !== "priority") return;
    const variants = this.phase.activatable.get(objectId);
    const taps = this.phase.manaTappable.get(objectId);
    if (variants && variants.length > 0 && !(this.tapForManaAnytime && taps && taps.length > 0)) {
      this.beginCast(objectId, variants);
      return;
    }
    // r9: a response-window tap for mana (the Birds in reply to the spell aimed at it); a many-coloured
    // producer asks which colour, then the tap goes and priority returns with the mana floating.
    if (taps && taps.length > 0) {
      if (taps.length > 1) {
        this.phase = { kind: "chooseTapColor", objectId, options: taps as Extract<Action, { type: "tapForMana" }>[], back: this.phase };
        this.emit();
        return;
      }
      this.phase = { kind: "waiting" };
      this.answer(taps[0]!);
      this.emit();
      return;
    }
    // S25 r3 (Chris: cancel mid-cast stranded the tap): clicking the tapped land takes the tap
    // back whenever the engine offers it (its floated mana still unspent).
    this.tryUntap(objectId);
  }

  /** S25 r3: submit the takeback for this object if the current request offers one. */
  private tryUntap(objectId: string): void {
    const cur = this.human.current();
    if (!cur) return;
    const untaps = cur.request.actions.filter((a) => a.type === "untapForMana" && a.objectId === objectId);
    if (untaps.length === 0) return;
    this.phase = { kind: "waiting" };
    this.answer(untaps[0]!); // duals: the engine returns exactly what that tap floated per symbol; first offer is the click's pick
    this.emit();
  }

  clickPlayer(player: PlayerId): void {
    if (this.phase.kind === "targeting") this.clickTarget({ kind: "player", player });
  }

  /** S22 r2: the zone browser's card click — graveyard-zone activations (Mother Bear) begin here;
   * a targeting phase passes the click through as an object target. */
  clickGraveyardCard(objectId: string): void {
    if (this.phase.kind === "targeting") {
      this.clickTarget({ kind: "object", id: objectId });
      return;
    }
    if (this.phase.kind !== "priority") return;
    const variants = this.phase.activatable.get(objectId);
    if (variants && variants.length > 0) this.beginCast(objectId, variants);
  }

  // ---------- casting: X → targets → confirm ----------

  private beginCast(sourceObjectId: string, variants: Action[]): void {
    // Post-S53 (Chris — The Reeve): two abilities' activations in one targeting step mixed players and graveyard
    // cards (and a click on the opponent's graveyard chose "mill the opponent"). Choose the ability, then its targets.
    const indices = [...new Set(variants.filter((v) => v.type === "activateAbility").map((v) => (v as { abilityIndex: number }).abilityIndex))];
    if (indices.length > 1 && variants.every((v) => v.type === "activateAbility")) {
      this.phase = { kind: "chooseAbility", sourceObjectId, options: this.abilityOptions(sourceObjectId, indices.sort((a, b) => a - b)).map((o) => ({ ...o, variants: variants.filter((v) => (v as { abilityIndex: number }).abilityIndex === o.abilityIndex) })) };
      this.emit();
      return;
    }
    // Post-S71a (Command of the Depths): two or more modes on offer → choose the mode, then its X and targets.
    const modes = [...new Set(variants.map((v) => (v as { mode?: number }).mode).filter((m): m is number => m !== undefined))];
    if (modes.length > 1) {
      this.phase = { kind: "chooseMode", sourceObjectId, options: modes.sort((a, b) => a - b).map((mode) => ({ mode, label: this.modeLabel(sourceObjectId, variants.find((v) => (v as { mode?: number }).mode === mode)!), variants: variants.filter((v) => (v as { mode?: number }).mode === mode) })) };
      this.emit();
      return;
    }
    if (variants.some((v) => (v as { color?: string; colors?: string[] }).color !== undefined || (v as { colors?: string[] }).colors !== undefined)) {
      this.phase = { kind: "chooseColor", sourceObjectId, variants };
      this.emit();
      return;
    }
    const xs = [...new Set(variants.map((v) => (v as { x?: number }).x).filter((x): x is number => x !== undefined))];
    if (xs.length > 1) {
      this.phase = { kind: "chooseX", sourceObjectId, xs: xs.sort((a, b) => a - b), variants };
      this.emit();
      return;
    }
    this.enterTargeting(sourceObjectId, variants);
  }

  /** Post-S71a: the chosen mode's variants go on as a single-mode cast (X, then its targets). */
  chooseMode(mode: number): void {
    if (this.phase.kind !== "chooseMode") return;
    const o = this.phase.options.find((x) => x.mode === mode);
    if (!o) return;
    this.beginCast(this.phase.sourceObjectId, o.variants);
  }
  /** A mode's printed label — a spell's `modes`, or the activated ability's (found in the engine's own list, so an ability
   * another permanent grants has its words too: Frontier Outpost's land). */
  private modeLabel(objectId: string, action: Action): string {
    const mode = (action as { mode?: number }).mode ?? 0;
    const d = this.pool.get(this.game.state.objects[objectId]?.cardId ?? "");
    const ab = action.type === "activateAbility" ? abilitiesOf(this.game.ctx, objectId)[action.abilityIndex]?.ability : undefined;
    const label = action.type === "activateAbility" ? (ab && "modes" in ab ? ab.modes?.[mode]?.label : undefined) : d?.modes?.[mode]?.label;
    return label ?? `Mode ${mode + 1}`;
  }

  /** Post-S53: the chosen ability's activations go on as a single-ability cast (colour, X, then its targets). */
  chooseAbility(abilityIndex: number): void {
    if (this.phase.kind !== "chooseAbility") return;
    const o = this.phase.options.find((x) => x.abilityIndex === abilityIndex);
    if (!o) return;
    this.beginCast(this.phase.sourceObjectId, o.variants);
  }
  /** A real card's rules text (its oracle text), which a def does not carry — the play screen sets it. */
  rulesText: (cardId: string) => string | undefined = () => undefined;
  /** Post-S73a (Chris): each ability on offer with a label that says what it is — its line of rules text, or one written
   * from its data; an ability another permanent grants (Silt Spirit's mill) is found by the engine's own list of the
   * object's abilities and marked with the granting card. See ability-label.ts. */
  private abilityOptions(objectId: string, indices: number[]): { abilityIndex: number; label: string }[] {
    const o = this.game.state.objects[objectId], d = o ? this.pool.get(o.cardId) : undefined;
    const entries = abilitiesOf(this.game.ctx, objectId);
    const textsOf = (cardId: string | undefined) => (cardId ? [this.pool.get(cardId)?.text, this.rulesText(cardId)] : []);
    const known = indices.map((abilityIndex) => ({ abilityIndex, entry: entries[abilityIndex] })).filter((x) => x.entry?.ability.kind === "activated");
    const sources: AbilityLabelSource[] = known.map(({ entry }) => {
      const by = entry!.grantedBy ? this.game.state.objects[entry!.grantedBy]?.cardId : undefined;
      return { ability: entry!.ability as AbilityLabelSource["ability"], texts: textsOf(d?.id), ...(by ? { grantedBy: { name: this.pool.get(by)?.name ?? by, texts: textsOf(by) } } : {}) };
    });
    const labels = abilityLabels(sources), byIndex = new Map(known.map((k, n) => [k.abilityIndex, labels[n]!]));
    return indices.map((abilityIndex) => ({ abilityIndex, label: byIndex.get(abilityIndex) ?? `Ability ${abilityIndex + 1}` }));
  }

  chooseColor(color: "W" | "U" | "B" | "R" | "G"): void {
    if (this.phase.kind !== "chooseColor") return;
    const v = this.phase.variants.find((a) => (a as { color?: string }).color === color);
    if (!v) return;
    this.phase = { kind: "confirmCast", sourceObjectId: this.phase.sourceObjectId, action: v, offerManualTap: false };
    this.emit();
  }
  /** S28 (Orcish Lumberjack): a combination choice — the picked multiset is one of the offered variants. */
  chooseColors(colors: ("W" | "U" | "B" | "R" | "G")[]): void {
    if (this.phase.kind !== "chooseColor") return;
    const key = colors.join("");
    const v = this.phase.variants.find((a) => ((a as { colors?: string[] }).colors ?? []).join("") === key);
    if (!v) return;
    this.phase = { kind: "confirmCast", sourceObjectId: this.phase.sourceObjectId, action: v, offerManualTap: false };
    this.emit();
  }

  chooseX(x: number): void {
    if (this.phase.kind !== "chooseX") return;
    const remaining = this.phase.variants.filter((v) => (v as { x?: number }).x === x);
    this.enterTargeting(this.phase.sourceObjectId, remaining);
  }

  private enterTargeting(sourceObjectId: string, variants: Action[], fromRequest = false, source?: RequestSource): void {
    // S26 r3: "up to N" variants differ in length — the phase runs to the LONGEST and lets the
    // player stop wherever a variant matches what's chosen (canFinish).
    const needed = Math.max(0, ...variants.map((v) => ((v as { targets?: ResolvedTarget[] }).targets ?? []).length));
    if (needed === 0 || variants.length === 1) {
      this.phase = { kind: "confirmCast", sourceObjectId, action: variants[0]!, offerManualTap: fromRequest ? false : this.offerManualTapFor(variants[0]!) };
      this.emit();
      return;
    }
    const slots = this.slotsFor(sourceObjectId, variants[0]!, source);
    this.phase = {
      kind: "targeting",
      sourceObjectId,
      variants,
      chosen: [],
      ...this.nextTargetHighlights(variants, [], slots),
      targetsNeeded: needed,
      slots,
      canFinish: !!this.exactVariant(variants, [], slots),
      ...(fromRequest ? { fromRequest: true as const } : {}),
      ...(source ? { source } : {}),
      ...this.slotLabelFor(sourceObjectId, variants[0]!, 0, source),
    };
    this.emit();
  }

  /** Post-S43 (Chris): the effect the pick at `index` serves, read off the source's target SLOTS (a spell's `targets`,
   * an ability's) and the effects that name each slot — only when there is more than one slot, so a single "any
   * target" stays wordless. */
  private slotLabelFor(sourceObjectId: string, action: Action, index: number, source?: RequestSource): { slotLabel?: string } {
    const found = this.targetSpecsFor(sourceObjectId, action, source);
    if (!found || found.specs.length < 2) return {};
    const specs = found.specs.map((sp) => ({ count: Math.max(1, typeof sp.count === "number" ? sp.count : (sp.count?.max ?? 1)) }));
    const effects = found.effects;
    type Eff = EffectLite;
    let slot = 0, seen = 0;
    for (; slot < specs.length; slot++) { seen += Math.max(1, specs[slot]!.count ?? 1); if (index < seen) break; }
    if (slot >= specs.length) return {};
    const words = (e: Eff): string => {
      switch (e.type) {
        case "bounce": return "return to its owner's hand";
        case "damage": return `${e.amount ?? "?"} damage`;
        case "destroy": return "destroy";
        case "exile": return "exile";
        case "tapTarget": return "tap";
        case "counter": return "counter";
        case "modifyPT": return `${(e.power ?? 0) >= 0 ? "+" : ""}${e.power ?? 0}/${(e.toughness ?? 0) >= 0 ? "+" : ""}${e.toughness ?? 0}`;
        case "grantKeyword": return `gains ${e.keyword ?? "a keyword"}`;
        case "returnFromGraveyard": return "return from the graveyard";
        case "gainLife": return `gain ${e.amount ?? "?"} life`;
        case "loseLife": return `lose ${e.amount ?? "?"} life`;
        case "discard": return "discard";
        case "mill": return "mill";
        case "draw": return "draw";
        default: return e.type;
      }
    };
    const mine = (effects ?? []).filter((e) => e.target === slot || e.targetSpec === slot).map(words); // a range slot is named by `targetSpec`
    return { slotLabel: `${mine.length ? mine.join(", ") : `target ${slot + 1}`} (target ${slot + 1} of ${specs.length})` };
  }

  /** r9: the NEXT legal picks — every target a still-compatible variant carries beyond what is chosen, in any order. */
  private nextTargetHighlights(
    variants: Action[],
    chosen: ResolvedTarget[],
    slots: number[] | null,
  ): { highlightObjects: Set<string>; highlightPlayers: Set<PlayerId> } {
    const objects = new Set<string>();
    const players = new Set<PlayerId>();
    const chosenKeys = MatchController.targetKeys(chosen);
    // Post-S43: with slots, the next pick is in the slot the picks have reached — only that slot's targets glow.
    let slotStart = 0, slotEnd = Infinity;
    if (slots && slots.length >= 2) { let acc = 0; for (const w of slots) { if (chosen.length < acc + w) { slotStart = acc; slotEnd = acc + w; break; } acc += w; } }
    for (const v of MatchController.compatible(variants, chosen, slots)) {
      const left = [...chosenKeys];
      const targets = (v as { targets?: ResolvedTarget[] }).targets ?? [];
      targets.forEach((t, i) => {
        const k = JSON.stringify(t);
        const j = left.indexOf(k);
        if (j !== -1 && i < chosen.length) { left.splice(j, 1); return; } // already chosen: not a next pick
        if (i < slotStart || i >= slotEnd) return;
        if (t.kind === "object") objects.add(t.id);
        else if (t.kind === "player") players.add(t.player as PlayerId);
        else objects.add(t.id); // stack items highlight in the stack panel
      });
    }
    return { highlightObjects: objects, highlightPlayers: players };
  }

  /** Deploy playtest r3 (Chris: Unearth with two eligible creatures offered nowhere to click): a
   * GRAVEYARD target is picked in the zone browser — the same targeting path as a battlefield click. */
  clickZoneTarget(objectId: string): void {
    if (this.phase.kind !== "targeting") return;
    this.clickTarget({ kind: "object", id: objectId });
  }

  /** Post-S57 (Chris): a spell or ability on the stack picked as a target (a counterspell's) — from the stack panel. */
  clickStackTarget(stackItemId: string): void {
    if (this.phase.kind !== "targeting") return;
    this.clickTarget({ kind: "stackItem", id: stackItemId });
  }

  private clickTarget(target: ResolvedTarget): void {
    if (this.phase.kind !== "targeting") return;
    const chosen = [...this.phase.chosen, target];
    // r9: order-insensitive — the variants that still contain everything chosen (as a multiset).
    const matches = MatchController.compatible(this.phase.variants, chosen, this.phase.slots);
    if (matches.length === 0) return; // illegal click: ignore (dimmed in UI)
    const fromRequest = this.phase.fromRequest === true;
    const exact = this.exactVariant(matches, chosen, this.phase.slots);
    // Commit when the picks are complete, or when the only variant left is exactly what was chosen.
    if (chosen.length >= this.phase.targetsNeeded || (matches.length === 1 && exact)) {
      const action = exact ?? matches[0]!;
      this.phase = { kind: "confirmCast", sourceObjectId: this.phase.sourceObjectId, action, offerManualTap: fromRequest ? false : this.offerManualTapFor(action) };
      this.emit();
      return;
    }
    const { slotLabel: _drop, ...rest } = this.phase;
    void _drop;
    this.phase = {
      ...rest,
      variants: matches,
      chosen,
      ...this.nextTargetHighlights(matches, chosen, this.phase.slots),
      canFinish: !!exact,
      ...this.slotLabelFor(this.phase.sourceObjectId, matches[0]!, chosen.length, this.phase.source),
    };
    this.emit();
  }

  /** Confirm the staged cast; `hold` arms hold-priority for the follow-up window (ADR-058). */
  confirmCast(hold = false): void {
    if (this.phase.kind !== "confirmCast") return;
    this.holdArmed = hold;
    this.submit(this.phase.action);
  }

  cancel(): void {
    // Back out of any local staging to the pending request's base phase.
    // r9 (Chris): cancelling a manual payment takes this session's taps BACK (untapForMana, one request at a time)
    // instead of leaving the lands tapped with their mana floating until the step ends.
    const tapped = this.manualTapPending?.tapped ?? [];
    this.manualTapPending = null;
    const p = this.human.current();
    if (!p) return;
    if (tapped.length > 0 && (this.phase.kind === "manualTap" || (this.phase.kind === "chooseTapColor" && this.phase.back.kind === "manualTap"))) {
      this.untapQueue = [...tapped].reverse();
      if (this.drainUntaps(p.request)) return;
      this.untapQueue = null;
    }
    this.onHumanRequest(p.view, p.request);
  }

  /** r9 (Chris: the Clear button on blocks did nothing): drop every staged declaration — attackers or blocks —
   * before Confirm (staging is local until then, ADR-058). */
  clearStaged(): void {
    if (this.phase.kind === "attackers") { this.phase = { ...this.phase, staged: new Set() }; this.emit(); return; }
    if (this.phase.kind === "blockers") { this.phase = { ...this.phase, stagedPairs: [], pendingBlocker: null }; this.emit(); }
  }

  // ---------- combat staging (ADR-058: local until Confirm, then final) ----------

  private enterAttackers(request: ActionRequest): void {
    const eligible = new Set(
      request.actions.filter((a) => a.type === "declareAttacker").map((a) => (a as { objectId: string }).objectId),
    );
    const staged = this.phase.kind === "attackers" ? this.phase.staged : new Set<string>();
    if (eligible.size === 0 && staged.size === 0) {
      // Nothing can attack: auto-done, no pause.
      const done = request.actions.find((a) => a.type === "doneDeclaringAttackers");
      if (done) {
        this.answer(done, true);
        return;
      }
    }
    this.phase = { kind: "attackers", eligible, staged };
    this.emit();
  }

  private toggleAttacker(objectId: string): void {
    if (this.phase.kind !== "attackers") return;
    if (!this.phase.eligible.has(objectId) && !this.phase.staged.has(objectId)) return;
    const staged = new Set(this.phase.staged);
    if (staged.has(objectId)) staged.delete(objectId);
    else staged.add(objectId);
    this.phase = { ...this.phase, staged };
    this.emit();
  }

  confirmAttackers(): void {
    if (this.phase.kind !== "attackers") return;
    const queue: Action[] = [...this.phase.staged].map((objectId) => ({ type: "declareAttacker", objectId }));
    this.declQueue = queue; this.declStage = { purpose: "declareAttacker", turn: this.game.state.turn };
    this.phase = { kind: "waiting" };
    this.streamDeclarations(this.currentRequest());
    this.emit();
  }

  private enterBlockers(request: ActionRequest): void {
    const options = new Map<string, Set<string>>();
    for (const a of request.actions) {
      if (a.type !== "declareBlocker") continue;
      const set = options.get(a.blocker) ?? new Set<string>();
      set.add(a.attacker);
      options.set(a.blocker, set);
    }
    const done = request.actions.some((a) => a.type === "doneDeclaringBlockers");
    const stagedPairs = this.phase.kind === "blockers" ? this.phase.stagedPairs : [];
    if (options.size === 0 && done && stagedPairs.length === 0 && !(this.pauseBlockersWithUntapped && this.humanHasUntappedCreature())) {
      // No legal blocks at all: auto-done, no pause (the ATTACKERS_DECLARED narration has already said why).
      this.answer(request.actions.find((a) => a.type === "doneDeclaringBlockers")!, true);
      return;
    }
    this.phase = { kind: "blockers", options, stagedPairs, pendingBlocker: null, mustAddBlocker: !done };
    this.emit();
  }

  /** The engine's reason no block was offered, per attacker, when the human controls an untapped creature; null otherwise. */
  private whyNoBlock(): string | null {
    const ctx = this.game.ctx;
    const st = ctx.state;
    if (st.activePlayer === this.humanSeat) return null;
    const free = eligibleBlockers(ctx);
    const standing = st.battlefield.filter((id) => { const o = st.objects[id]; return !!o && o.controller === this.humanSeat && !o.tapped && this.pool.get(o.cardId)?.types.includes("Creature"); });
    if (standing.length === 0) return null;
    const name = (id: string) => this.pool.get(st.objects[id]?.cardId ?? "")?.name ?? id;
    const reasons = st.combat.attackers.filter((a) => st.objects[a]?.zone === "battlefield").map((a) => { // post-S65: not a creature that left (a sacrificed token)
      const ch = characteristics(ctx, a);
      const able = free.filter((b) => canBlock(ctx, b, a));
      if (able.length === 0) return `${name(a)} ${ch.keywords.has("flying") ? "has flying and none of your creatures can reach it" : "cannot be blocked by your creatures"}`;
      if (ch.keywords.has("menace") && able.length < 2) return `${name(a)} has menace and only ${name(able[0]!)} could block it (two are needed)`;
      return `${name(a)} — blocks were offered`; // unreachable when the offer was empty; kept for honesty
    });
    const cantBlock = standing.filter((id) => !free.includes(id)).map(name);
    return [...reasons, ...(cantBlock.length ? [`${cantBlock.join(", ")} can't block`] : [])].join("; ") + ".";
  }

  private humanHasUntappedCreature(): boolean {
    const st = this.game.state;
    return st.battlefield.some((id) => {
      const o = st.objects[id];
      return !!o && o.controller === this.humanSeat && !o.tapped && this.pool.get(o.cardId)?.types.includes("Creature");
    });
  }

  private clickBlockerOrAttacker(objectId: string): void {
    if (this.phase.kind !== "blockers") return;
    const { options, stagedPairs, pendingBlocker } = this.phase;
    // Clicking a staged blocker un-stages its pair (local, pre-confirm).
    const stagedIdx = stagedPairs.findIndex((p) => p.blocker === objectId);
    if (stagedIdx !== -1) {
      const next = [...stagedPairs];
      next.splice(stagedIdx, 1);
      this.phase = { ...this.phase, stagedPairs: next, pendingBlocker: null };
      this.emit();
      return;
    }
    if (options.has(objectId)) {
      this.phase = { ...this.phase, pendingBlocker: objectId === pendingBlocker ? null : objectId };
      this.emit();
      return;
    }
    if (pendingBlocker && options.get(pendingBlocker)?.has(objectId)) {
      this.phase = {
        ...this.phase,
        stagedPairs: [...stagedPairs, { blocker: pendingBlocker, attacker: objectId }],
        pendingBlocker: null,
      };
      this.emit();
    }
  }

  confirmBlocks(): void {
    if (this.phase.kind !== "blockers") return;
    const queue: Action[] = this.phase.stagedPairs.map((p) => ({
      type: "declareBlocker",
      blocker: p.blocker,
      attacker: p.attacker,
    }));
    this.declQueue = queue; this.declStage = { purpose: "declareBlocker", turn: this.game.state.turn };
    this.phase = { kind: "waiting" };
    this.streamDeclarations(this.currentRequest());
    this.emit();
  }

  /** Feed staged declarations to the engine one request at a time, then done.
   * If "done" is withheld after the queue drains (menace pair owed), fall
   * back to the blockers phase so the player adds the second blocker. */
  private streamDeclarations(request: ActionRequest): void {
    const queue = this.declQueue!;
    while (queue.length > 0) {
      const next = queue[0]!;
      const offered = request.actions.find((a) => JSON.stringify(a) === JSON.stringify(next));
      if (!offered) break; // shouldn't happen: enumerator re-offers independent declarations
      queue.shift();
      this.answer(offered);
      return; // the next request re-enters streamDeclarations
    }
    const done = request.actions.find(
      (a) => a.type === "doneDeclaringAttackers" || a.type === "doneDeclaringBlockers",
    );
    this.declQueue = null; this.declStage = null;
    if (done) {
      this.answer(done);
      return;
    }
    // Menace: a second blocker is owed. Re-enter staging with what's offered.
    this.onHumanRequest(this.human.current()!.view, request);
  }

  // ---------- dialogs ----------

  selectDialog(index: number): void {
    if (this.phase.kind !== "dialog") return;
    this.phase = { ...this.phase, selected: index };
    this.emit();
  }

  confirmDialog(): void {
    if (this.phase.kind !== "dialog" || this.phase.selected === null) return;
    const action = this.phase.request.actions[this.phase.selected];
    if (action) this.submit(action);
  }
}
