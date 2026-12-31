import type { CardDef } from "@shandalar/cards";
import type { GameView } from "@shandalar/engine";
import { payableBy, type ManaSource } from "./reserve.js";

/**
 * S79 Part 1 (concern 139): what an opponent's OPEN MANA can do before our next untap — a reading, no behaviour.
 *
 * From three public things: their untapped mana, their list (known to every pilot, ADR-051; in a sideboarded game the
 * sixty they brought) less the cards of it we can see, and the size of their hand. Four kinds of play, each with the
 * mana it needs and the chance they hold it:
 *   counter  a spell or a flash creature that counters, and which spells it can take;
 *   flash    a creature with flash, as a body in combat (a flash counter is listed under both);
 *   trick    any other instant that touches a creature or makes one;
 *   ability  an activated ability already on their table that the mana pays (chance 1: it is there to see).
 * Their hand is never read — the view does not hold it. Where no list is known the colours and the mana speak alone
 * (`known: false`): a playset of each kind the open colours could pay for is assumed.
 */
export type ThreatKind = "counter" | "flash" | "trick" | "ability";
export interface ThreatItem {
  kind: ThreatKind; cardId: string; cost: string;
  /** copies not yet seen (an ability: 1) and the chance that at least one is in hand */
  copies: number; chance: number;
  /** counter: the spells it can take */
  takes?: "spell" | "creatureSpell";
  /** ability: the permanent it is on, and its place among the card's abilities */
  objectId?: string; abilityIndex?: number;
}
export interface OpenThreat {
  known: boolean; mana: number; hand: number; unseen: number; items: ThreatItem[];
  /** the chance this card is countered if we cast it now: they hold a counter that can take it, and use it */
  counter: (spell: CardDef) => number;
  /** the chance they hold something of this kind they can pay for */
  chance: (kind: ThreatKind) => number;
}

type Defs = { get(id: string): CardDef | undefined };
type Eff = { type: string };
const entersOf = (d: CardDef) => (d.abilities ?? []).filter((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && (a.condition as { source?: string; self?: boolean } | undefined)?.source !== "other");
export const isFast = (d: CardDef): boolean => d.types.includes("Instant") || (d.keywords ?? []).includes("flash");
export const isFlashBody = (d: CardDef): boolean => d.types.includes("Creature") && (d.keywords ?? []).includes("flash");
/** The spells a card counters, as a fast play: its own effect, or its enters trigger with flash. Null: it does not. */
export function countersWhat(d: CardDef): "spell" | "creatureSpell" | null {
  if (!isFast(d)) return null;
  const hit = [{ effects: d.spellEffect, targets: d.targets }, ...(d.modes ?? []), ...entersOf(d)].find((x) => ((x as { effects?: Eff[] }).effects ?? []).some((e) => e.type === "counter")) as { targets?: { predicate: string }[] } | undefined;
  return !hit ? null : (hit.targets ?? []).some((t) => t.predicate === "creatureSpell") ? "creatureSpell" : "spell";
}
const TOUCHES = new Set(["destroy", "exile", "damage", "bounce", "modifyPT", "sacrifice", "gainControl", "exchangeControl", "exileThenReturn", "createToken", "grantKeyword", "fight", "tapTarget"]);
const touches = (fx: readonly Eff[] | undefined) => (fx ?? []).some((e) => TOUCHES.has(e.type));

/** The mana a seat could still make: each untapped source with the colours it makes. Public. A creature that is sick
 * makes none; a creature another permanent's ability could tap for mana (the Manaba's Snakes) makes any colour. */
export function openMana(view: GameView, defs: Defs, seat: 0 | 1): ManaSource[] {
  const out: ManaSource[] = [], mine = view.battlefield.filter((o) => o.controller === seat), tapKinds: string[] = [];
  for (const o of mine) for (const ab of defs.get(o.cardId)?.abilities ?? []) if (ab.kind === "activated" && ab.cost.tapCreature && ab.effects.some((e) => e.type === "addMana")) tapKinds.push(/^creature\.subtype:(.+)$/.exec(ab.cost.tapCreature.predicate)?.[1] ?? "*");
  for (const o of mine) {
    if (o.tapped) continue;
    const d = defs.get(o.cardId); if (!d) continue;
    const creature = o.power !== null;
    if (creature && tapKinds.some((k) => k === "*" || (d.subtypes ?? []).includes(k))) { out.push({ id: o.id, colors: ["W", "U", "B", "R", "G"], creature }); continue; }
    if (d.types.includes("Creature") && o.summoningSick) continue;
    const cols = new Set<string>();
    for (const ab of d.abilities ?? []) if (ab.kind === "activated" && ab.cost.tap && !ab.cost.sacrifice && !ab.cost.mana && ab.effects.length > 0 && ab.effects.every((e) => e.type === "addMana")) for (const e of ab.effects) if (e.type === "addMana") { for (const c of (e.mana ?? "").match(/[WUBRGC]/g) ?? []) cols.add(c); if (e.choice) for (const c of "WUBRG") cols.add(c); }
    if (cols.size > 0) out.push({ id: o.id, colors: [...cols], creature });
  }
  return out;
}

/** How much likelier than another card such a card is still to be in the hand. A hand is not a random draw from what is
 * unseen: lands and creatures are played out of it, a counter waits for its spell, and a pilot that holds one leaves the
 * mana open. Read from the S77 probe's 1,490 games (analysis/s79/fit.py); each list's own hands come within seven points
 * of what the other four lists' figure says of a counter. */
export const STICKY: Readonly<Record<ThreatKind, number>> = { counter: 2.3, flash: 1.8, trick: 1.8, ability: 1 };
/** And how often a counter that is held and can be paid for is used on the spell: a creature, another spell. */
export const COUNTER_USED = { creature: 0.85, other: 0.68 } as const;

/** The chance that a hand of `hand` cards out of `unseen` holds at least one of `copies`, each `sticky` times as likely
 * to be there as another card (1: a plain draw). */
export function holdChance(copies: number, hand: number, unseen: number, sticky = 1): number {
  if (copies <= 0 || hand <= 0 || unseen <= 0) return 0;
  let none = 1;
  for (let i = 0; i < Math.min(hand, unseen); i++) { const rest = Math.max(0, unseen - copies - i); none *= rest / (rest + sticky * copies); }
  return 1 - none;
}

/** Where the list is unknown: one playset of each kind, at a typical cost in colours the open mana makes. */
const UNKNOWN: readonly { kind: ThreatKind; cost: string; takes?: "spell" }[] = [{ kind: "counter", cost: "{U}{U}", takes: "spell" }, { kind: "flash", cost: "{2}{G}" }, { kind: "flash", cost: "{3}{W}" }, { kind: "trick", cost: "{R}" }, { kind: "trick", cost: "{1}{B}" }, { kind: "trick", cost: "{W}" }];

export function openThreat(view: GameView, defs: Defs, theirList: readonly { cardId: string; count: number }[]): OpenThreat {
  const opp = (1 - view.you) as 0 | 1, sources = openMana(view, defs, opp);
  const hand = view.opponentHandCount, unseen = hand + view.librarySizes[opp];
  const items: ThreatItem[] = [], known = theirList.length > 0;
  const pays = (cost: string, notId?: string) => payableBy(notId ? sources.filter((s) => s.id !== notId) : sources, cost);
  if (known) {
    const left = new Map<string, number>();
    for (const e of theirList) left.set(e.cardId, (left.get(e.cardId) ?? 0) + e.count);
    const seen = (id: string) => { if (left.has(id)) left.set(id, left.get(id)! - 1); };
    for (const o of view.battlefield) if ((o.owner ?? o.controller) === opp && !o.token) seen(o.cardId);
    for (const id of view.graveyards[opp]) seen(id);
    for (const s of view.stack) if (s.controller === opp && s.kind === "spell") seen(s.cardId);
    for (const o of view.battlefield) for (const h of o.holding ?? []) if (h.owner === opp) seen(h.cardId);
    for (const [cardId, n] of left) {
      const d = defs.get(cardId);
      if (!d || n <= 0 || !isFast(d) || !pays(d.manaCost)) continue;
      const base = { cardId, cost: d.manaCost, copies: n, chance: 0 }, takes = countersWhat(d), at = (k: ThreatKind) => holdChance(n, hand, unseen, STICKY[k]);
      if (takes) items.push({ kind: "counter", ...base, chance: at("counter"), takes });
      if (isFlashBody(d)) items.push({ kind: "flash", ...base, chance: at("flash") });
      if (!takes && !isFlashBody(d) && (touches(d.spellEffect) || (d.modes ?? []).some((m) => touches(m.effects)) || d.subtypes?.includes("Aura"))) items.push({ kind: "trick", ...base, chance: at("trick") });
    }
  } else for (const u of UNKNOWN) if (pays(u.cost)) items.push({ kind: u.kind, cardId: "", cost: u.cost, copies: 4, chance: holdChance(4, hand, unseen, STICKY[u.kind]), ...(u.takes ? { takes: u.takes } : {}) });
  for (const o of view.battlefield) {
    if (o.controller !== opp) continue;
    (defs.get(o.cardId)?.abilities ?? []).forEach((ab, i) => {
      if (ab.kind !== "activated" || !ab.cost.mana || (ab as { timing?: string }).timing === "sorcery" || (ab as { zone?: string }).zone !== undefined || !touches(ab.effects)) return;
      if (ab.cost.tap && (o.tapped || (o.power !== null && o.summoningSick))) return;
      if (ab.cost.discard && hand === 0) return;
      const sac = ab.cost.sacrifice?.predicate, sub = sac && /^creature\.subtype:(.+)$/.exec(sac)?.[1];
      if (sac && sac !== "self" && !view.battlefield.some((b) => b.controller === opp && b.power !== null && (!sub || (defs.get(b.cardId)?.subtypes ?? []).includes(sub)))) return;
      if (pays(ab.cost.mana, ab.cost.tap ? o.id : undefined)) items.push({ kind: "ability", cardId: o.cardId, cost: ab.cost.mana, copies: 1, chance: 1, objectId: o.id, abilityIndex: i });
    });
  }
  const any = (xs: ThreatItem[]) => xs.length === 0 ? 0 : xs[0]!.kind === "ability" ? 1 : holdChance(xs.reduce((n, x) => n + x.copies, 0), hand, unseen, STICKY[xs[0]!.kind]);
  return {
    known, mana: sources.length, hand, unseen, items,
    counter: (spell) => {
      const creature = spell.types.includes("Creature");
      return spell.types.includes("Land") ? 0 : COUNTER_USED[creature ? "creature" : "other"] * any(items.filter((x) => x.kind === "counter" && (x.takes === "spell" || creature)));
    },
    chance: (kind) => any(items.filter((x) => x.kind === kind)),
  };
}
