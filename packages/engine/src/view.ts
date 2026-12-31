import type { ResolvedTarget } from "@shandalar/cards";
import { characteristics } from "./characteristics.js";
import type { EngineCtx } from "./ctx.js";
import { getObject, opponentOf, type PlayerId } from "./state.js";

/**
 * The state as one player may see it (engine-design §12): opponent hand and
 * both libraries are counts only. Agents never receive GameState directly.
 * ADR-048: battlefield objects carry live characteristics (effective P/T +
 * keywords as the engine computes them), combat state is visible, and the
 * viewing seat sees its own mulligan count. The redaction invariant is
 * unchanged and pinned by a permanent no-peeking test.
 */
export interface GameView {
  you: PlayerId;
  turn: number;
  step: string;
  activePlayer: PlayerId;
  life: [number, number];
  /** S12: starting life of this game (world life in the overworld) — agents key race heuristics off it. */
  startingLife: number;
  hand: { objectId: string; cardId: string }[];
  opponentHandCount: number;
  librarySizes: [number, number];
  /** London mulligans the viewing seat has taken (ADR-048). */
  mulliganCount: number;
  /** Public combat state (ADR-048): staged/committed declarations included. */
  combat: { attackers: string[]; blocks: { blocker: string; attacker: string }[] };
  battlefield: {
    id: string;
    cardId: string;
    controller: PlayerId;
    tapped: boolean;
    damage: number;
    attachedTo: string | null;
    /** Live characteristics (ADR-048); power/toughness null for non-creatures. */
    power: number | null;
    toughness: number | null;
    keywords: string[];
    /** Post-S43 (Chris: the Lions feared a Pacified Usher): the restrictions a public aura or effect puts on it —
     * "can't block" / "can't attack" — so an agent's opponent model never counts a wall that cannot stand. */
    cantBlock?: boolean;
    cantAttack?: boolean;
    /** S45 follow-up (Chris: "the AI can't see summoning sickness"): a creature under summoning sickness that has no haste —
     * it cannot attack or pay a {T} cost this turn (CR 302.6), but it CAN block. Public (every player sees what entered
     * this turn). The engine's own rule (combat.ts / enumerator.ts / mana.ts), read here so the two cannot drift. */
    summoningSick?: boolean;
    /** Post-S53 (Chris: the field never killed Clio): the counters on it, when any — public (CR 122) — so an agent can
     * read a counter-scaled effect (Clio's depth counters, each −1/−0 to every opposing creature). */
    counters?: Record<string, number>;
    /** Post-S80 (R-144): its once-each-turn abilities already activated this turn, by index. Public. */
    activatedOnce?: number[];
    /** Post-S71a (Correspondence, the Lumen line): its control reverts at cleanup — the latest control effect on it ends
     * this turn (Lumen's borrow). Public: a change of control is visible to both players. */
    controlUntilEndOfTurn?: boolean;
    /** Post-S71a (R-129, Discontinuous Flash — "under its owner's control"): its owner, set only when another player
     * controls it (a stolen permanent); and `token` for a token (CR 111.8: a token that leaves does not come back). Both
     * public. */
    owner?: PlayerId;
    /** Post-S72 (R-130): the cards this permanent holds in exile until it leaves (the Banisher), with their owners — the
     * player each returns to (CR 610.3c). Public: exile is a public zone and the link is printed on the card. */
    holding?: { cardId: string; owner: PlayerId }[];
    /** Post-S72 (R-131): the player it chose as it entered (Nyxathid) — public. */
    chosenPlayer?: PlayerId;
    token?: boolean;
  }[];
  /** S32: `targets` (public — the stack's targets are announced) so a creature under fire is visible
   * to the agents: the Escort's save, the Altar's "doomed" read (which had been blind live since S29). */
  /** Post-S54 (book 98): `sourceId` (public — everyone sees which card an ability came from) so an agent can tell
   * that a graveyard card's own return is already on the stack. */
  stack: { id: string; kind: string; cardId: string; controller: PlayerId; targets?: ResolvedTarget[]; sourceId?: string }[];
  graveyards: [string[], string[]]; // cardIds, public zone
  /** S17: graveyard objects with ids (public) — graveyard-zone abilities (Mother Bear) are actions on object ids. */
  graveyardObjects: [{ objectId: string; cardId: string }[], { objectId: string; cardId: string }[]];
  /** S17: the viewing seat's floating mana (public; the opponent's is visible on the board too but unneeded). */
  manaPool: { W: number; U: number; B: number; R: number; G: number; C: number };
  /** Post-S80 (R-145, Molten Tide): the turn's "whenever you tap a <subtype> for mana, add …", by player. Public. */
  tapManaBonuses?: { player: PlayerId; subtype: string; mana: string }[];
  /** S22 (A10 word 3): battlefield objects awaiting their end-step sacrifice — PUBLIC (both players
   * watched the temporary reanimation). The blink classification prices the launder off this. */
  pendingEndStepSacrifices: string[];
  /** S36: permanents that return to hand at the next cleanup (the Glaciers). */
  pendingCleanupReturns: string[];
}

/** Post-S71a: the object's control comes from a stored control effect that ends this turn (the latest one, as the control layer applies them). */
function borrowedThisTurn(s: { continuousEffects: { kind: string; objectId: string; controller?: number; duration: string; timestamp: number }[] }, id: string, controller: number): boolean {
  const last = s.continuousEffects.filter((ce) => ce.kind === "gainControl" && ce.objectId === id && ce.controller !== undefined).sort((a, b) => b.timestamp - a.timestamp)[0];
  return !!last && last.controller === controller && last.duration === "UNTIL_END_OF_TURN";
}

export function buildView(ctx: EngineCtx, player: PlayerId): GameView {
  const s = ctx.state;
  const opp = opponentOf(player);
  return {
    you: player,
    turn: s.turn,
    step: s.step,
    activePlayer: s.activePlayer,
    life: [s.players[0].life, s.players[1].life],
    startingLife: s.startingLife,
    hand: s.players[player].hand.map((id) => ({ objectId: id, cardId: getObject(s, id).cardId })),
    opponentHandCount: s.players[opp].hand.length,
    librarySizes: [s.players[0].library.length, s.players[1].library.length],
    mulliganCount: s.players[player].mulligans,
    graveyardObjects: [
      s.players[0].graveyard.map((id) => ({ objectId: id, cardId: getObject(s, id).cardId })),
      s.players[1].graveyard.map((id) => ({ objectId: id, cardId: getObject(s, id).cardId })),
    ],
    manaPool: { ...s.players[player].manaPool },
    combat: {
      attackers: [...s.combat.attackers],
      blocks: s.combat.blocks.map((b) => ({ blocker: b.blocker, attacker: b.attacker })),
    },
    battlefield: s.battlefield.map((id) => {
      const o = getObject(s, id);
      const chars = characteristics(ctx, id);
      const isCreature = chars.types.includes("Creature");
      return {
        id,
        cardId: o.cardId,
        controller: o.controller,
        tapped: o.tapped,
        damage: o.damage,
        attachedTo: o.attachedTo,
        power: isCreature ? chars.power : null,
        toughness: isCreature ? chars.toughness : null,
        keywords: [...chars.keywords].sort(),
        ...(chars.cantBlock ? { cantBlock: true } : {}),
        ...(chars.cantAttack ? { cantAttack: true } : {}),
        ...(o.summoningSick && isCreature && !chars.keywords.has("haste") ? { summoningSick: true } : {}),
        ...(Object.values(o.counters).some((n) => n) ? { counters: Object.fromEntries(Object.entries(o.counters).filter(([, n]) => n)) } : {}),
        ...(o.activatedOnce?.turn === s.turn ? { activatedOnce: [...o.activatedOnce.indices] } : {}),
        ...(borrowedThisTurn(s, id, o.controller) ? { controlUntilEndOfTurn: true } : {}),
        ...(o.owner !== o.controller ? { owner: o.owner } : {}),
        ...(o.isToken ? { token: true } : {}),
        ...((s.linkedExiles ?? []).some((l) => l.sourceId === id) ? { holding: s.linkedExiles.filter((l) => l.sourceId === id && s.objects[l.exiledId]?.zone === "exile").map((l) => ({ cardId: s.objects[l.exiledId]!.cardId, owner: s.objects[l.exiledId]!.owner })) } : {}),
        ...(o.chosenPlayer !== undefined ? { chosenPlayer: o.chosenPlayer } : {}),
      };
    }),
    stack: s.stack.map((item) => ({
      id: item.id,
      kind: item.kind,
      cardId: item.sourceCardId,
      controller: item.controller,
      targets: item.targets.map((t) => ({ ...t })),
      ...(item.sourceId ? { sourceId: item.sourceId } : {}),
    })),
    graveyards: [
      s.players[0].graveyard.map((id) => getObject(s, id).cardId),
      s.players[1].graveyard.map((id) => getObject(s, id).cardId),
    ],
    ...(s.tapManaBonuses?.length ? { tapManaBonuses: s.tapManaBonuses.map((b) => ({ ...b })) } : {}),
    pendingEndStepSacrifices: s.endStepSacrifices.map((e) => e.objectId).filter((id) => s.objects[id]?.zone === "battlefield"),
    pendingCleanupReturns: s.cleanupReturns.map((e) => e.objectId).filter((id) => s.objects[id]?.zone === "battlefield"),
  };
}
