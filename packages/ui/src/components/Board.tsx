import { useLayoutEffect, useRef, type ReactElement } from "react";
import { getObject, type EngineCtx, type PlayerId } from "@shandalar/engine";
import { CardTile } from "./CardTile";
import { CardFrame } from "./CardFrame";
import type { OracleEntry } from "../engine-bridge";

interface BoardProps {
  ctx: EngineCtx;
  oracle: Record<string, OracleEntry>;
  revealOpponent: boolean;
  onHover: (id: string) => void;
  onClick: (id: string) => void;
  selected: string | null;
  /** Play mode: which seat sits at the bottom of the screen (default 0). */
  bottomSeat?: PlayerId;
  /** Play mode: interaction class per object id ("castable", "target", "staged", "dim"…). */
  classFor?: (id: string) => string;
  /** S11 (Chris's note 4): don't draw the opponent's face-down hand row — the
   * count lives in the player panel; the freed row goes to the combat zone. */
  hideOpponentHand?: boolean;
  /** S16 (Chris): locally STAGED declarations (clicked, not yet confirmed) move into the combat
   * lane at once — the engine only learns them on Confirm. Attackers by id; blocks as pairs. */
  stagedAttackers?: string[];
  stagedBlocks?: { blocker: string; attacker: string }[];
}

/** Engine combat + local staging, merged (attackers in declaration order, staged after). */
function combatView(props: BoardProps): { attackers: string[]; blockersOf: (attackerId: string) => string[] } {
  const state = props.ctx.state;
  const attackers = state.combat.attackers.filter((id) => state.objects[id]?.zone === "battlefield"); // post-S65: not one that left (a sacrificed token's object is gone)
  for (const id of props.stagedAttackers ?? []) if (!attackers.includes(id) && state.objects[id]) attackers.push(id);
  const blockersOf = (attackerId: string) => {
    const ordered = state.combat.blockOrder[attackerId];
    const engine = state.combat.blocks.filter((b) => b.attacker === attackerId).map((b) => b.blocker);
    const local = (props.stagedBlocks ?? []).filter((b) => b.attacker === attackerId).map((b) => b.blocker);
    const all = ordered ? [...ordered] : engine;
    for (const b of local) if (!all.includes(b)) all.push(b);
    return all.filter((b) => state.objects[b]);
  };
  return { attackers, blockersOf };
}

/** S18: attachments beside a host as a STACK — the first sits on top, each later one steps down so
 * its name strip shows beneath the previous (z-order descending); hovering a stack lifts it apart.
 * Mixed controllers are common here (their Pacifism + your Curiosity on one creature) — each small
 * tile carries its controller stripe. */
function AttachStack({ ids, tile }: { ids: string[]; tile: (id: string, small?: boolean) => ReactElement }) {
  return (
    <div className={`attach-stack n${Math.min(ids.length, 4)}`}>
      {ids.map((a, i) => (
        <div className="attach-slot" key={a} style={{ zIndex: ids.length - i }}>
          {tile(a, true)}
        </div>
      ))}
    </div>
  );
}

/** Permanents of one controller, split lands / other, attachments grouped beside hosts. */
function PermanentsRow(props: BoardProps & { player: PlayerId; mirrored?: boolean }) {
  const { ctx, player, onHover, onClick, selected, classFor, mirrored } = props;
  const state = ctx.state;
  const cv = combatView(props);
  const inCombat = new Set([...cv.attackers, ...cv.attackers.flatMap((a) => cv.blockersOf(a))]);
  // S18 director round (Chris's notes 1–2): attachments belong with their HOST, whoever controls
  // them — an opponent's Pacifism on your creature, or your Curiosity on a creature Control Magic
  // stole, renders beside the host in the host's row (they used to vanish: the old grouping only
  // looked at auras the row's player controlled). Hosts are the row's player's unattached permanents.
  const attachments = new Map<string, string[]>();
  for (const id of state.battlefield) {
    const o = getObject(state, id);
    if (o.attachedTo && state.objects[o.attachedTo]) attachments.set(o.attachedTo, [...(attachments.get(o.attachedTo) ?? []), id]);
  }
  // Post-S77 (the playtest's item 12): a creature staged but not confirmed keeps its place in the row, empty, so the
  // others do not slide under the pointer. The engine's own combatants leave the row as before.
  const local = new Set([...(props.stagedAttackers ?? []), ...(props.stagedBlocks ?? []).map((b) => b.blocker)]);
  const engine = new Set([...state.combat.attackers, ...state.combat.blocks.map((b) => b.blocker)]);
  const held = (id: string) => local.has(id) && !engine.has(id);
  const standalone = state.battlefield.filter((id) => {
    const o = getObject(state, id);
    return o.controller === player && (!inCombat.has(id) || held(id)) && !(o.attachedTo && state.objects[o.attachedTo]);
  });
  const lands = standalone.filter((id) => ctx.defs.def(getObject(state, id).cardId).types.includes("Land"));
  const rest = standalone.filter((id) => !lands.includes(id));
  const bottom = props.bottomSeat ?? 0;
  const ctl = (id: string) => (getObject(state, id).controller === bottom ? "you" : "them");

  const tile = (id: string, small = false) => (
    <CardTile key={id} ctx={ctx} obj={getObject(state, id)} small={small} onHover={onHover} onClick={onClick} selected={selected === id} extraClass={classFor?.(id)} controller={ctl(id)} />
  );

  /** A permanent of the row with whatever is attached to it beside it — a land (Frontier Outpost) like any other. */
  const hosted = (id: string, small = false) =>
    held(id) || attachments.has(id) ? (
      <div className={`host-group${held(id) ? " staged-away" : ""}`} key={id} aria-hidden={held(id) || undefined}>
        {tile(id, small)}
        {attachments.has(id) && <AttachStack ids={attachments.get(id)!} tile={tile} />}
      </div>
    ) : (
      tile(id, small)
    );

  const creaturesRow = (
    <div className="zone-row">
      {rest.map((id) => hosted(id))}
    </div>
  );
  const landsRow = <div className="zone-row lands">{lands.map((id) => hosted(id, true))}</div>;
  // S10 playtest: the opponent's lands sit nearest their hand (mirrored),
  // their creatures nearest the center — like sitting across a real table.
  return mirrored ? (
    <>
      {landsRow}
      {creaturesRow}
    </>
  ) : (
    <>
      {creaturesRow}
      {landsRow}
    </>
  );
}

/** S11 (note 4): a persistent red zone between the battlefields — creatures
 * move INTO it for combat and back out, so the rows never cross over into the
 * other player's permanents. Two aligned rows, column per attacker
 * (art-direction §2); the attacking side's row is nearest the attacker. */
function CombatLane(props: BoardProps) {
  const { ctx, onHover, onClick, selected, classFor, bottomSeat } = props;
  const state = ctx.state;
  const bottom = bottomSeat ?? 0;
  const attackerOnTop = state.activePlayer !== bottom; // opponent attacks from the top
  const cv = combatView(props);
  if (cv.attackers.length === 0) {
    return (
      <div className="combat-lane empty">
        <div className="lane-title">Combat zone</div>
      </div>
    );
  }
  // S10 playtest: combatants keep their attachments visible beside them —
  // a Curiosity must not vanish when its host attacks.
  const attachedTo = (hostId: string) =>
    state.battlefield.filter((id) => getObject(state, id).attachedTo === hostId);
  const ctl = (id: string) => (getObject(state, id).controller === bottom ? "you" : "them");
  const withAttachments = (id: string) => (
    <div className="host-group" key={id}>
      <CardTile ctx={ctx} obj={getObject(state, id)} onHover={onHover} onClick={onClick} selected={selected === id} extraClass={classFor?.(id)} controller={ctl(id)} />
      {attachedTo(id).length > 0 && (
        <AttachStack ids={attachedTo(id)} tile={(a) => <CardTile key={a} ctx={ctx} obj={getObject(state, a)} small onHover={onHover} onClick={onClick} selected={selected === a} extraClass={classFor?.(a)} controller={ctl(a)} />} />
      )}
    </div>
  );
  return (
    <div className="combat-lane active">
      <div className="lane-title">
        Combat — {attackerOnTop ? "attackers above, blockers below" : "attackers below, blockers above"}, paired by column
      </div>
      <div className="lane-grid">
        {cv.attackers.map((attackerId) => {
          const attacker = state.objects[attackerId];
          const blockers = cv.blockersOf(attackerId);
          const attackerSlot = <div className="attacker-slot">{attacker && withAttachments(attackerId)}</div>;
          const blockerSlot = <div className={`blocker-slot${attackerOnTop ? " yours" : ""}`}>{blockers.map((b) => withAttachments(b))}</div>;
          return (
            <div className="combat-col" key={attackerId}>
              {attackerOnTop ? attackerSlot : blockerSlot}
              {attackerOnTop ? blockerSlot : attackerSlot}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function HandRow({ ctx, player, faceDown, oracle, onHover, onClick, classFor }: BoardProps & { player: PlayerId; faceDown: boolean }) {
  const hand = ctx.state.players[player].hand;
  if (faceDown) {
    return (
      <div className="hand-row">
        {hand.map((id) => (
          <div key={id} className="facedown" style={{ backgroundImage: "url(/card-back.png)" }} />
        ))}
      </div>
    );
  }
  const row = useHandFit(hand.length);
  return (
    <div className="hand-row" ref={row}>
      {hand.map((id) => {
        const obj = getObject(ctx.state, id);
        return (
          <div key={id} className={`hand-card ${classFor?.(id) ?? ""}`} onMouseEnter={() => onHover(id)} onClick={() => onClick(id)} style={{ cursor: "pointer" }}>
            <CardFrame def={ctx.defs.def(obj.cardId)} oracle={oracle[obj.cardId]} mini hand />
          </div>
        );
      })}
    </div>
  );
}

export function Board(props: BoardProps) {
  const { ctx, revealOpponent } = props;
  // Seat convention: bottomSeat ("you") at the bottom, the other across the table.
  const bottom = props.bottomSeat ?? 0;
  const top = (bottom === 0 ? 1 : 0) as PlayerId;
  // Post-S77 (item 12): the bottom seat's side stays where it is when the combat zone grows. Spare height is the zone's
  // (theme.css); on a board already taller than its window the scroll takes up the difference instead.
  const board = useRef<HTMLDivElement>(null), mine = useRef<HTMLDivElement>(null), was = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!board.current || !mine.current) return;
    const at = mine.current.offsetTop;
    if (was.current !== null && at !== was.current) board.current.scrollTop += at - was.current;
    was.current = at;
  });
  return (
    <div className="board" ref={board}>
      {!props.hideOpponentHand && (
        <>
          <div className="row-label">Opponent hand ({ctx.state.players[top].hand.length})</div>
          <HandRow {...props} player={top} faceDown={!revealOpponent} />
        </>
      )}
      <div className="row-label">Opponent battlefield</div>
      <PermanentsRow {...props} player={top} mirrored />
      <CombatLane {...props} />
      <div className="row-label" ref={mine}>Your battlefield</div>
      <PermanentsRow {...props} player={bottom} />
      <div className="row-label">Your hand ({ctx.state.players[bottom].hand.length})</div>
      <HandRow {...props} player={bottom} faceDown={false} />
    </div>
  );
}

/** Post-S71 (Chris, the Duo: the mulligan showed six of seven cards). Sets --hand-zoom on the hand row so
 * the whole hand fits its width — 0.85 at most, 0.6 at least (below that the row scrolls). Only the compact
 * layout reads the variable (theme.css); the full layout wraps the hand as before. */
const HAND_CARD_W = 124, HAND_GAP = 8, HAND_PAD = 8;
function useHandFit(n: number) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const w = el.clientWidth - HAND_PAD - HAND_GAP * Math.max(0, n - 1);
      const z = n ? Math.max(0.6, Math.min(0.85, w / (n * HAND_CARD_W))) : 0.85;
      el.style.setProperty("--hand-zoom", z.toFixed(3));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [n]);
  return ref;
}
