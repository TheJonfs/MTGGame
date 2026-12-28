import { cardColors, manaValue, parseManaCost, type CardDef, type CardType } from "@shandalar/cards";
import type { Collection, Decklist } from "./state.js";

/**
 * Deck legality (S37 Part 1.3, ADR-123): ONE check for every reader — the editor's live panel, the
 * commit (ADR-065: no illegal deck is ever saved), the switch (a deck that drifted illegal after ante
 * losses), the duel (today's floor and cap) and the DOOR (a template's `deckRule`, phase two's
 * gates — the parley refuses a deck that fails one, naming the rule). Every problem is a sentence.
 */

export const BASIC_LANDS = ["plains", "island", "swamp", "mountain", "forest"] as const;
export const isBasic = (cardId: string) => (BASIC_LANDS as readonly string[]).includes(cardId);
/** The slice's floor and cap (manifest §2; S14). */
export const DECK_FLOOR = 30;
export const COPY_CAP = 4;

export type DeckColor = "W" | "U" | "B" | "R" | "G";

/** S37 Part 2 (ADR-123): a door's deckbuilding rule on an opponent template. Every field optional but
 * the label; the fields are the phase-two design's §5 candidates (the stronghold's colour gate, the
 * courts' shape gates). No existing template carries one. */
export interface DeckRule {
  /** The stronghold gate: every card's colours ⊆ this set (colourless always ok). */
  colorsWithin?: DeckColor[];
  /** S64 (ADR-181, the triads' lands; Chris: mana artifacts follow the land rule): with `colorsWithin`, a land or an
   * artifact may produce only those colours — an off-colour basic, dual or Mox is out; an "any one colour" producer
   * (Black Lotus) stays, as Birds of Paradise does. */
  manaWithin?: boolean;
  minCreatures?: number;
  maxLands?: number;
  maxManaValue?: number;
  /** At most one of each non-basic. */
  singleton?: boolean;
  minCards?: number;
  /** S76 (Volmaw's gate): the largest legal deck. With `minCards` equal, the deck is exactly that size. */
  maxCards?: number;
  /** S40 (ADR-128, the Wrackroot gate — a stat predicate): every creature card's printed power ≥ N. */
  minCreaturePower?: number;
  /** S40 (the Observatory gate — a fraction): land cards ÷ all cards ≥ N (0 < N ≤ 1). */
  minLandFraction?: number;
  /** S40 (the Shevelport gate — a type ban): no card of any of these types. */
  bannedTypes?: CardType[];
  /** S46 (ADR-142, the Open): card ids at most ONE copy each (Black Lotus, the Moxen, …). */
  restricted?: string[];
  /** S46 (ADR-142): card ids not allowed at all (the five laws in every Convocation format). */
  banned?: string[];
  /** S52 (the tier formats — Pauper): no card above this shop tier; a card without a tier (a prize card) or at tier R
   * is above every bound. Basics are always legal. */
  maxTier?: 1 | 2 | 3;
  /** S75 (Part 1): the most copies of one card, by the card's shop tier; a prize-only card (and any card without a
   * tier) reads as R; basic lands are exempt. It stands beside the other caps — the four-copy cap, `restricted`,
   * `singleton` — and the lowest applies. A tier at 0 is a tier the format does not hold. */
  copiesByTier?: CopiesByTier;
  /** S75 (Part 2, Burnfallow's gate): the nonbasic lands a deck may play, by id — every other nonbasic land is out.
   * Basic lands are always legal. */
  landsWithin?: string[];
  /** S75 (Part 2, Ranksmere's gate): `powerAtMostToughness` — no creature CARD whose printed power exceeds its printed
   * toughness. A star reads as the def encodes it (a star is 0 with a static that sets it: a star/star is 0/0, legal). Tokens
   * are not cards. */
  creatureShape?: CreatureShape;
  /** S48 (Limited): the copy cap is the collection itself — the 4-copy cap does not apply (a sealed pool may hold five of a common). */
  poolIsCap?: boolean;
  /** "the Jeskai gate" — shown by the editor and the parley. */
  label: string;
}
export type CopiesByTier = { 1: number; 2: number; 3: number; R: number };
export type CreatureShape = "powerAtMostToughness" | "toughnessAtLeast3" | "toughnessAtLeast3StarLegal";
export const CREATURE_SHAPES: readonly CreatureShape[] = ["powerAtMostToughness", "toughnessAtLeast3", "toughnessAtLeast3StarLegal"];
/** S77: a creature whose toughness is a star — encoded as toughness 0 with a static of its own that sets it. */
export const starToughness = (d: CardDef): boolean => d.types.includes("Creature") && (d.toughness ?? 0) === 0 && (d.abilities ?? []).some((a) => a.kind === "static" && (a.effects as { type: string; scope?: string; toughness?: unknown }[]).some((e) => e.type === "modifyPT" && e.scope === "self" && typeof e.toughness === "object" && e.toughness !== null));
/** A rule with no size bounds (a seventy-five is checked for its cards, not its size). */
export const unsized = (rule: DeckRule): DeckRule => { const { maxCards: _max, ...rest } = rule; return { ...rest, minCards: 0 }; };
export const DECK_RULE_FIELDS = ["copiesByTier", "landsWithin", "creatureShape", "colorsWithin", "manaWithin", "minCreatures", "maxLands", "maxManaValue", "singleton", "maxCards", "minCards", "minCreaturePower", "minLandFraction", "bannedTypes", "restricted", "banned", "maxTier", "poolIsCap", "label"] as const;
const RULE_CARD_TYPES: readonly CardType[] = ["Land", "Creature", "Instant", "Sorcery", "Enchantment", "Artifact"];

/** `failed` (S40): the rule fields that produced a problem, in check order — the door picks its voice by the first. */
export interface DeckCheck { ok: boolean; problems: string[]; failed?: (keyof DeckRule)[] }

/** S75: the tier a card is counted at by `copiesByTier` — its shop tier; a prize-only card or one without a tier is R. */
export const tierKey = (d: CardDef): keyof CopiesByTier => (d.prizeOnly || d.shopTier === undefined ? "R" : d.shopTier);
/** S75: the most copies of a card a rule allows — the lowest of the four-copy cap (lifted when the pool is the cap),
 * the restricted list, singleton and the tier's cap; basics uncapped. One function: the check, the builder, the repair,
 * the sideboard and the deck screen all read it. */
export function copyLimit(d: CardDef, rule?: DeckRule | null): number {
  if (isBasic(d.id)) return Infinity;
  let cap = rule?.poolIsCap ? Infinity : COPY_CAP;
  if (rule?.restricted?.includes(d.id) || rule?.singleton) cap = Math.min(cap, 1);
  if (rule?.copiesByTier) cap = Math.min(cap, rule.copiesByTier[tierKey(d)]);
  return cap;
}
/** S75: does the card break `creatureShape`? */
export const offShape = (d: CardDef, shape: CreatureShape): boolean => {
  if (!d.types.includes("Creature")) return false;
  if (shape === "powerAtMostToughness") return (d.power ?? 0) > (d.toughness ?? 0);
  // S77 (the Nothing Weak survey): printed toughness three or more. Reading (a), `toughnessAtLeast3`: a star is not a
  // number and the card is not legal. Reading (b), `…StarLegal`: a star is legal.
  if (shape === "toughnessAtLeast3StarLegal" && starToughness(d)) return false;
  return (d.toughness ?? 0) < 3;
};
/** S75: does the card break `landsWithin`? */
export const offLands = (d: CardDef, within: readonly string[]): boolean => d.types.includes("Land") && !isBasic(d.id) && !within.includes(d.id);

const deckSize = (deck: Decklist) => deck.reduce((n, e) => n + e.count, 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * `checkDeck(list, collection?, rule?, pool?)` → every problem, as a sentence.
 * - The base rules always: the 30-card floor, the 4-copy cap (basics exempt).
 * - Ownership when a collection is given: every non-basic copy must be owned.
 * - A door rule when given (the pool is required for the rules that read the cards; without one the
 *   check throws rather than admit a deck it could not read).
 */
export function checkDeck(list: Decklist, collection?: Collection | null, rule?: DeckRule | null, pool?: Map<string, CardDef> | null): DeckCheck {
  const name = (id: string) => pool?.get(id)?.name ?? id;
  const problems: string[] = [];
  const failed: (keyof DeckRule)[] = [];
  const n = deckSize(list);
  // S49: the base floor stands down when the rule asks more — one line, the format's.
  if (n < DECK_FLOOR && !(rule?.minCards !== undefined && rule.minCards >= DECK_FLOOR)) problems.push(`deck has ${n} cards; the floor is ${DECK_FLOOR}`);
  if (!rule?.poolIsCap) for (const e of list) if (!isBasic(e.cardId) && e.count > COPY_CAP) problems.push(`${name(e.cardId)} ×${e.count} exceeds the ${COPY_CAP}-copy cap`);
  if (collection) {
    for (const e of list) {
      const owned = collection[e.cardId] ?? 0;
      if (!isBasic(e.cardId) && owned < e.count) problems.push(`${name(e.cardId)}: deck has ${e.count}, you own ${owned}`);
    }
  }
  if (rule) {
    const needsPool = rule.copiesByTier !== undefined || rule.landsWithin !== undefined || rule.creatureShape !== undefined || rule.maxTier !== undefined || rule.colorsWithin || rule.minCreatures !== undefined || rule.maxLands !== undefined || rule.maxManaValue !== undefined || rule.minCreaturePower !== undefined || rule.minLandFraction !== undefined || rule.bannedTypes !== undefined;
    if (needsPool && !pool) throw new Error(`checkDeck: the rule "${rule.label}" reads the cards; pass the pool`);
    const def = (id: string) => pool?.get(id);
    const listOf = (ids: { cardId: string; count: number }[]) => ids.map((e) => (e.count > 1 ? `${name(e.cardId)} ×${e.count}` : name(e.cardId))).join(", ");
    const before = () => problems.length;
    const mark = (field: keyof DeckRule, at: number) => { if (problems.length > at) failed.push(field); };
    let at = before();
    if (rule.minCards !== undefined && n < rule.minCards) problems.push(`${n} cards; ${rule.label} asks ${rule.minCards}`);
    mark("minCards", at); at = before();
    if (rule.maxCards !== undefined && n > rule.maxCards) problems.push(`${n} cards; ${rule.label} allows ${rule.maxCards} at most`);
    mark("maxCards", at); at = before();
    if (rule.colorsWithin) {
      const allowed = new Set(rule.colorsWithin);
      const out = list.filter((e) => { const d = def(e.cardId); return d ? cardColors(d).some((c) => !allowed.has(c)) : false; });
      const k = out.reduce((m, e) => m + e.count, 0);
      if (k > 0) problems.push(`${plural(k, "card is", "cards are")} outside ${rule.label}'s colours (${rule.colorsWithin.join("")}): ${listOf(out)}`);
    }
    if (rule.colorsWithin && rule.manaWithin) {
      const out = list.filter((e) => { const d = def(e.cardId); return d ? offColourMana(d, rule.colorsWithin!).length > 0 : false; });
      const k = out.reduce((m, e) => m + e.count, 0);
      if (k > 0) problems.push(`${plural(k, "card makes", "cards make")} mana outside ${rule.label}'s colours (${rule.colorsWithin.join("")}): ${listOf(out)}`);
    }
    mark("colorsWithin", at); at = before();
    if (rule.minCreatures !== undefined) {
      const k = list.reduce((m, e) => m + (def(e.cardId)?.types.includes("Creature") ? e.count : 0), 0);
      if (k < rule.minCreatures) problems.push(`${plural(k, "creature")}; ${rule.label} asks ${rule.minCreatures}`);
    }
    mark("minCreatures", at); at = before();
    if (rule.maxLands !== undefined) {
      const k = list.reduce((m, e) => m + (def(e.cardId)?.types.includes("Land") ? e.count : 0), 0);
      if (k > rule.maxLands) problems.push(`${plural(k, "land")}; ${rule.label} allows ${rule.maxLands}`);
    }
    mark("maxLands", at); at = before();
    if (rule.maxManaValue !== undefined) {
      const max = rule.maxManaValue;
      const out = list.filter((e) => { const d = def(e.cardId); return d ? !d.types.includes("Land") && manaValue(parseManaCost(d.manaCost)) > max : false; });
      const k = out.reduce((m, e) => m + e.count, 0);
      if (k > 0) problems.push(`${plural(k, "card")} above mana value ${max}; ${rule.label} allows none: ${listOf(out)}`);
    }
    mark("maxManaValue", at); at = before();
    if (rule.singleton) {
      const out = list.filter((e) => !isBasic(e.cardId) && e.count > 1);
      if (out.length > 0) problems.push(`${plural(out.length, "card has", "cards have")} more than one copy; ${rule.label} is singleton: ${listOf(out)}`);
    }
    mark("singleton", at); at = before();
    // S40 (ADR-128): the three new gates — a stat floor, a fraction, a type ban.
    if (rule.minCreaturePower !== undefined) {
      const min = rule.minCreaturePower;
      const out = list.filter((e) => { const d = def(e.cardId); return d ? d.types.includes("Creature") && (d.power ?? 0) < min : false; });
      const k = out.reduce((m, e) => m + e.count, 0);
      if (k > 0) problems.push(`${plural(k, "creature has", "creatures have")} power less than ${min}: ${listOf(out)}`);
    }
    mark("minCreaturePower", at); at = before();
    if (rule.minLandFraction !== undefined) {
      const k = list.reduce((m, e) => m + (def(e.cardId)?.types.includes("Land") ? e.count : 0), 0);
      // Integer arithmetic for the common fractions; the comparison is lands ≥ fraction × cards.
      if (k < rule.minLandFraction * n - 1e-9) problems.push(`lands are ${k} of ${n}; ${rule.label} asks ${rule.minLandFraction === 0.5 ? "half" : `${Math.round(rule.minLandFraction * 100)}%`}`);
    }
    mark("minLandFraction", at); at = before();
    if (rule.bannedTypes) {
      for (const t of rule.bannedTypes) {
        const out = list.filter((e) => def(e.cardId)?.types.includes(t));
        const k = out.reduce((m, e) => m + e.count, 0);
        if (k > 0) problems.push(`${plural(k, t.toLowerCase())}: ${listOf(out)}`);
      }
    }
    mark("bannedTypes", at); at = before();
    // S46 (ADR-142): the Open's lists — restricted (one copy) and banned (none).
    if (rule.restricted) {
      const out = list.filter((e) => rule.restricted!.includes(e.cardId) && e.count > 1);
      if (out.length > 0) problems.push(`restricted to one copy in ${rule.label}: ${listOf(out)}`);
    }
    mark("restricted", at); at = before();
    if (rule.banned) {
      const out = list.filter((e) => rule.banned!.includes(e.cardId));
      if (out.length > 0) problems.push(`banned in ${rule.label}: ${listOf(out)}`);
    }
    mark("banned", at); at = before();
    if (rule.maxTier !== undefined) { // S52: Pauper and Peasant
      const max = rule.maxTier;
      const out = list.filter((e) => { if (isBasic(e.cardId)) return false; const d = def(e.cardId); return d ? !(typeof d.shopTier === "number" && d.shopTier <= max) : false; });
      const k = out.reduce((m, e) => m + e.count, 0);
      if (k > 0) problems.push(`${plural(k, "card is", "cards are")} above tier ${max}; ${rule.label} allows none: ${listOf(out)}`);
    }
    mark("maxTier", at); at = before();
    if (rule.copiesByTier) { // S75
      const caps = rule.copiesByTier;
      const none = list.filter((e) => { const d = def(e.cardId); return d && !isBasic(e.cardId) ? caps[tierKey(d)] === 0 : false; });
      if (none.length > 0) problems.push(`${plural(none.reduce((m, e) => m + e.count, 0), "card is", "cards are")} of a tier ${rule.label} does not hold: ${listOf(none)}`);
      for (const t of [1, 2, 3, "R"] as const) {
        if (caps[t] === 0) continue;
        const out = list.filter((e) => { const d = def(e.cardId); return d && !isBasic(e.cardId) && tierKey(d) === t ? e.count > caps[t] : false; });
        if (out.length > 0) problems.push(`${rule.label} allows ${plural(caps[t], "copy", "copies")} of a ${t === "R" ? "tier-R or prize" : `tier-${t}`} card: ${listOf(out)}`);
      }
    }
    mark("copiesByTier", at); at = before();
    if (rule.landsWithin) {
      const out = list.filter((e) => { const d = def(e.cardId); return d ? offLands(d, rule.landsWithin!) : false; });
      const k = out.reduce((m, e) => m + e.count, 0);
      if (k > 0) problems.push(`${plural(k, "land is", "lands are")} outside ${rule.label}'s lands: ${listOf(out)}`);
    }
    mark("landsWithin", at); at = before();
    if (rule.creatureShape) {
      const out = list.filter((e) => { const d = def(e.cardId); return d ? offShape(d, rule.creatureShape!) : false; });
      const k = out.reduce((m, e) => m + e.count, 0);
      if (k > 0) problems.push(`${rule.creatureShape === "powerAtMostToughness" ? `${plural(k, "creature has", "creatures have")} power greater than toughness` : `${plural(k, "creature has", "creatures have")} toughness under three`}; ${rule.label} allows none: ${listOf(out)}`);
    }
    mark("creatureShape", at);
  }
  return { ok: problems.length === 0, problems, ...(failed.length > 0 ? { failed } : {}) };
}

/** The rule in one line, for the editor's panel and enemies.md: "colours within WUR; ≥ 15 creatures; ≤ 12 lands". */
export function describeDeckRule(rule: DeckRule): string {
  const parts: string[] = [];
  if (rule.colorsWithin) parts.push(`colours within ${rule.colorsWithin.join("")}${rule.manaWithin ? " (lands and mana artifacts too)" : ""}`);
  if (rule.minCreatures !== undefined) parts.push(`≥ ${rule.minCreatures} creatures`);
  if (rule.maxLands !== undefined) parts.push(`≤ ${rule.maxLands} lands`);
  if (rule.maxManaValue !== undefined) parts.push(`mana value ≤ ${rule.maxManaValue}`);
  if (rule.singleton) parts.push("singleton");
  if (rule.minCards !== undefined && rule.minCards === rule.maxCards) parts.push(`exactly ${rule.minCards} cards`);
  else { if (rule.minCards !== undefined) parts.push(`≥ ${rule.minCards} cards`); if (rule.maxCards !== undefined) parts.push(`≤ ${rule.maxCards} cards`); }
  if (rule.minCreaturePower !== undefined) parts.push(`every creature's power ≥ ${rule.minCreaturePower}`);
  if (rule.minLandFraction !== undefined) parts.push(`lands ≥ ${rule.minLandFraction === 0.5 ? "half" : `${Math.round(rule.minLandFraction * 100)}%`} of the deck`);
  if (rule.bannedTypes) parts.push(`no ${rule.bannedTypes.map((t) => `${t.toLowerCase()}s`).join(" or ")}`);
  if (rule.restricted?.length) parts.push(`${rule.restricted.length} cards restricted to one`);
  if (rule.banned?.length) parts.push(`${rule.banned.length} banned`);
  if (rule.maxTier !== undefined) parts.push(`tier ${rule.maxTier} and below`);
  if (rule.copiesByTier) { const c = rule.copiesByTier; parts.push(c[1] === 1 && c[2] === 1 && c[3] === 1 && c.R === 1 ? "one copy of each card" : `copies by tier: ${c[1]} at tier 1, ${c[2]} at tier 2, ${c[3]} at tier 3, ${c.R} at tier R`); }
  if (rule.landsWithin) parts.push(`basic lands and ${rule.landsWithin.length} named lands only`);
  if (rule.creatureShape === "powerAtMostToughness") parts.push("no creature with power greater than toughness");
  if (rule.creatureShape === "toughnessAtLeast3") parts.push("every creature's printed toughness three or more (a star is not a number)");
  if (rule.creatureShape === "toughnessAtLeast3StarLegal") parts.push("every creature's printed toughness three or more (a star is legal)");
  if (rule.poolIsCap) parts.push("the pool is the copy cap");
  return parts.join("; ") || "no constraint";
}

/** Catalog validation of a template's rule (S21 pack lesson: every field named). Returns the errors. */
export function validateDeckRule(rule: unknown, where: string): string[] {
  const errors: string[] = [];
  if (!rule || typeof rule !== "object") return [`${where}: deckRule must be an object`];
  const r = rule as Record<string, unknown>;
  for (const k of Object.keys(r)) if (!(DECK_RULE_FIELDS as readonly string[]).includes(k)) errors.push(`${where}: unknown deckRule field "${k}"`);
  if (typeof r.label !== "string" || !r.label.trim()) errors.push(`${where}: deckRule.label must be a non-empty string`);
  if (r.colorsWithin !== undefined) {
    if (!Array.isArray(r.colorsWithin) || r.colorsWithin.length === 0 || r.colorsWithin.some((c) => !["W", "U", "B", "R", "G"].includes(c as string)) || new Set(r.colorsWithin).size !== r.colorsWithin.length) errors.push(`${where}: deckRule.colorsWithin must be a non-empty array of distinct WUBRG letters`);
  }
  if (r.manaWithin !== undefined && (typeof r.manaWithin !== "boolean" || r.colorsWithin === undefined)) errors.push(`${where}: deckRule.manaWithin must be a boolean, beside colorsWithin`);
  if (typeof r.minCards === "number" && typeof r.maxCards === "number" && r.maxCards < r.minCards) errors.push(`${where}: deckRule.maxCards is below minCards`);
  for (const k of ["minCreatures", "maxLands", "maxManaValue", "minCards", "maxCards", "minCreaturePower"] as const) {
    if (r[k] !== undefined && (!Number.isInteger(r[k]) || (r[k] as number) < 0)) errors.push(`${where}: deckRule.${k} must be a non-negative integer`);
  }
  if (r.copiesByTier !== undefined) {
    const c = r.copiesByTier as Record<string, unknown> | null;
    if (!c || typeof c !== "object" || Object.keys(c).sort().join(",") !== "1,2,3,R" || Object.values(c).some((n) => !Number.isInteger(n) || (n as number) < 0 || (n as number) > COPY_CAP)) errors.push(`${where}: deckRule.copiesByTier must give tiers 1, 2, 3 and R each an integer from 0 to ${COPY_CAP}`);
  }
  if (r.landsWithin !== undefined && (!Array.isArray(r.landsWithin) || r.landsWithin.some((x) => typeof x !== "string"))) errors.push(`${where}: deckRule.landsWithin must be an array of card ids`);
  if (r.creatureShape !== undefined && !(CREATURE_SHAPES as readonly unknown[]).includes(r.creatureShape)) errors.push(`${where}: deckRule.creatureShape must be one of ${CREATURE_SHAPES.join(", ")}`);
  if (r.singleton !== undefined && typeof r.singleton !== "boolean") errors.push(`${where}: deckRule.singleton must be a boolean`);
  if (r.minLandFraction !== undefined && (typeof r.minLandFraction !== "number" || !(r.minLandFraction > 0 && r.minLandFraction <= 1))) errors.push(`${where}: deckRule.minLandFraction must be a number in (0, 1]`);
  for (const k of ["restricted", "banned"] as const) if (r[k] !== undefined && (!Array.isArray(r[k]) || (r[k] as unknown[]).length === 0 || (r[k] as unknown[]).some((x) => typeof x !== "string"))) errors.push(`${where}: deckRule.${k} must be a non-empty array of card ids`);
  if (r.bannedTypes !== undefined && (!Array.isArray(r.bannedTypes) || r.bannedTypes.length === 0 || r.bannedTypes.some((t) => !RULE_CARD_TYPES.includes(t as CardType)) || new Set(r.bannedTypes).size !== r.bannedTypes.length)) errors.push(`${where}: deckRule.bannedTypes must be a non-empty array of distinct card types`);
  return errors;
}

/** S64 (ADR-181): the colours a land or an artifact can make that `allowed` does not hold — fixed mana and "any
 * combination of" choices count; an "any one colour" choice does not (Black Lotus). Other cards: none. */
export function offColourMana(d: CardDef, allowed: readonly DeckColor[]): DeckColor[] {
  if (!d.types.includes("Land") && !d.types.includes("Artifact")) return [];
  const out = new Set<DeckColor>();
  for (const a of d.abilities ?? []) {
    if (a.kind !== "activated") continue;
    for (const e of a.effects) {
      if (e.type !== "addMana") continue;
      for (const c of (e.mana ?? "").match(/[WUBRG]/g) ?? []) if (!allowed.includes(c as DeckColor)) out.add(c as DeckColor);
      if (e.choice && "anyCombinationOf" in e.choice) for (const c of e.choice.anyCombinationOf) if (!allowed.includes(c)) out.add(c);
    }
  }
  return [...out];
}

/** S78: a registered fifteen beside its sixty — fifteen cards at most, and the copy caps and per-card rules over the two
 * halves ADDED TOGETHER. (`checkDeck` reads one entry at a time; the two generators used to lay the halves end to end, so
 * four copies in the sixty and two in the fifteen passed as an entry of four and an entry of two.) Null when it passes. */
export function sideboardProblem(deck: Decklist, side: Decklist, rule: DeckRule, pool: Map<string, CardDef>): string | null {
  const n = deckSize(side); if (n > 15) return `${n} cards`;
  const both = new Map<string, number>();
  for (const e of [...deck, ...side.filter((x) => !isBasic(x.cardId))]) both.set(e.cardId, (both.get(e.cardId) ?? 0) + e.count);
  const c = checkDeck([...both].map(([cardId, count]) => ({ cardId, count })), null, unsized(rule), pool);
  return c.ok ? null : c.problems.join("; ");
}
