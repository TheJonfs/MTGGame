import { parseManaCost, parseManaProduction } from "./mana.js";
import { IMPLEMENTED_EFFECT_TYPES } from "./resolvers.js";
import {
  DISCARD_FILTERS,
  EFFECT_TYPES,
  KEYWORDS,
  SCOPES,
  TARGET_PREDICATES,
  TRIGGER_EVENTS,
  type ActivatedAbilityDef,
  type CardDef,
  type CardType,
  type Effect,
  type TargetSpec,
} from "./types.js";

const CARD_TYPES: readonly CardType[] = ["Land", "Creature", "Instant", "Sorcery", "Enchantment", "Artifact"];
const DURATIONS = ["WHILE_SOURCE_ON_BATTLEFIELD", "UNTIL_END_OF_TURN", "UNTIL_SOURCE_LEAVES"];
const WHOS = ["you", "opponent", "eachPlayer", "target", "controllerOfTarget", "eventPlayer"];
const ZONES = ["battlefield", "stack", "any", "graveyard"];
const ABILITY_ZONES = ["battlefield", "hand", "graveyard"];
const SEARCH_PREDICATE = /^(basicLand|anyCard|subtype:[A-Za-z]+)$/;

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Validates one raw card JSON object. Returns errors (reject the card) and
 * warnings (card loads, but uses vocabulary with no resolver yet — brief Part 2).
 */
export function validateCard(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isRecord(raw)) return { errors: ["card is not an object"], warnings };
  const id = typeof raw.id === "string" ? raw.id : "<no id>";
  const err = (msg: string) => errors.push(`${id}: ${msg}`);

  for (const field of ["id", "name", "manaCost"]) {
    if (typeof raw[field] !== "string") err(`missing or non-string "${field}"`);
  }
  if (raw.source !== "real" && raw.source !== "custom") err(`"source" must be "real" | "custom"`);

  // ADR-053: custom cards carry their rules text (real cards use oracle.json).
  if (raw.source === "custom") {
    if (typeof raw.text !== "string") err(`custom card missing string "text" (ADR-053)`);
  } else if (raw.text !== undefined) {
    err(`real card has a "text" field — real rules text comes from oracle.json (ADR-053)`);
  }

  if (typeof raw.manaCost === "string") {
    try {
      parseManaCost(raw.manaCost);
    } catch (e) {
      err((e as Error).message);
    }
  }

  const types = Array.isArray(raw.types) ? raw.types : [];
  if (!Array.isArray(raw.types) || types.length === 0) err(`"types" must be a non-empty array`);
  for (const t of types) if (!CARD_TYPES.includes(t as CardType)) err(`unknown card type "${t}"`);

  // ADR-078 (S19): every shoppable pool card carries its shop tier; the exempt classes are tokens,
  // basics, and prizeOnly treasure. A vocabulary-level guard like the resolver assertion — a card
  // without a tier is a structural error, not a latent shop surprise.
  const isBasic = Array.isArray(raw.supertypes) && (raw.supertypes as string[]).includes("Basic");
  // A9 (S20): entersChoice only on lands, with the shock shape.
  if (raw.entersChoice !== undefined) {
    const ec = raw.entersChoice as { pay?: { life?: unknown }; else?: unknown };
    if (!types.includes("Land")) err(`"entersChoice" is a land clause (A9)`);
    if (!ec || typeof ec !== "object" || !Number.isInteger(ec.pay?.life) || (ec.pay!.life as number) <= 0 || ec.else !== "tapped") {
      err(`"entersChoice" must be { pay: { life: n>0 }, else: "tapped" } (A9)`);
    }
  }
  // Post-S72 (R-131): entersChoose is a permanent's clause, and a "chosen" hand count needs it.
  if (raw.entersChoose !== undefined && raw.entersChoose !== "opponent") err(`"entersChoose" must be "opponent" (R-131)`);
  if (JSON.stringify(raw).includes('"who":"chosen"') && raw.entersChoose === undefined) err(`a "chosen" hand count needs "entersChoose" (R-131)`);
  // Post-S72 (R-130): "until this leaves the battlefield" belongs to a permanent's ETB trigger — never a spell.
  {
    const all = JSON.stringify(raw.spellEffect ?? []) + JSON.stringify(raw.modes ?? []);
    if (all.includes('"untilSourceLeaves"')) err(`exile.untilSourceLeaves is an ETB-trigger clause, not a spell's (R-130)`);
    for (const a of (Array.isArray(raw.abilities) ? raw.abilities : []) as { kind?: string; event?: string }[]) {
      if (JSON.stringify(a).includes('"untilSourceLeaves"') && !(a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD")) err(`exile.untilSourceLeaves is an ETB-trigger clause (R-130)`);
    }
  }
  // A8 (S20): range counts — {min≥0, max≥min≥…}; a range spec must be the LAST spec of its list.
  // A10 word 4 (S22): count "any" (the request-loop) is a SPELL-level SOLE spec — Purge's shape.
  const checkSpecs = (specs: unknown, where: string) => {
    if (!Array.isArray(specs)) return;
    specs.forEach((sp, i) => {
      const c = (sp as { count?: unknown }).count;
      if (c === "any") {
        if (where !== "targets" || specs.length !== 1) err(`${where}: an "any"-count spec must be a spell's sole target spec (A10)`);
        return;
      }
      if (typeof c === "object" && c !== null) {
        const r = c as { min?: unknown; max?: unknown };
        if (!Number.isInteger(r.min) || !Number.isInteger(r.max) || (r.min as number) < 0 || (r.max as number) < Math.max(1, r.min as number)) {
          err(`${where}: range count must be {min≥0, max≥max(1,min)} (A8)`);
        }
        if (i !== specs.length - 1) err(`${where}: a range-count spec must be the last spec (A8)`);
      }
    });
  };
  checkSpecs(raw.targets, "targets");
  for (const ab of Array.isArray(raw.abilities) ? raw.abilities : []) checkSpecs((ab as { targets?: unknown }).targets, "ability targets");
  for (const m of Array.isArray(raw.modes) ? raw.modes : []) checkSpecs((m as { targets?: unknown }).targets, "mode targets");
  // A10 (S22): the self-exile rider (Overload).
  if (raw.selfExileOnResolve !== undefined && (raw.selfExileOnResolve !== true || (!types.includes("Instant") && !types.includes("Sorcery")))) {
    err(`"selfExileOnResolve" is a true-only Instant/Sorcery rider (A10)`);
  }
  if (raw.entersTapped !== undefined && (raw.entersTapped !== true || !types.includes("Land"))) err(`"entersTapped" is a land-only true flag (S20)`);
  if (raw.priceOverride !== undefined && (!Number.isInteger(raw.priceOverride) || (raw.priceOverride as number) <= 0)) {
    err(`"priceOverride" must be a positive integer (gold)`);
  }
  const isTestCard = typeof raw.id === "string" && raw.id.startsWith("test_"); // registry: test-only cards, not pool members
  if (raw.isTokenDef !== true && !isBasic && raw.prizeOnly !== true && !isTestCard) {
    if (raw.shopTier !== 1 && raw.shopTier !== 2 && raw.shopTier !== 3 && raw.shopTier !== "R") err(`missing "shopTier" (1|2|3|"R", ADR-078; tokens/basics/prizeOnly exempt)`);
  } else if (raw.shopTier !== undefined) {
    err(`"shopTier" on a ${raw.isTokenDef ? "token" : isBasic ? "basic land" : "prizeOnly card"} — exempt classes carry none`);
  }

  const isCreature = types.includes("Creature");
  if (isCreature) {
    if (!Number.isInteger(raw.power)) err(`creature missing integer "power"`);
    if (!Number.isInteger(raw.toughness)) err(`creature missing integer "toughness"`);
  } else if (raw.power !== undefined || raw.toughness !== undefined) {
    err(`non-creature has power/toughness`);
  }

  if (raw.keywords !== undefined) {
    if (!Array.isArray(raw.keywords)) err(`"keywords" must be an array`);
    else for (const k of raw.keywords) if (!(KEYWORDS as readonly string[]).includes(k as string)) err(`unknown keyword "${k}"`);
  }

  // ADR-019: colors optional on cards, required on token defs.
  if (raw.colors !== undefined) {
    if (!Array.isArray(raw.colors) || raw.colors.some((c) => !["W", "U", "B", "R", "G"].includes(c as string))) {
      err(`"colors" must be an array of W|U|B|R|G`);
    }
  } else if (raw.isTokenDef === true) {
    err(`token definitions require an explicit "colors" field (ADR-019)`);
  }
  // ADR-068: prizeOnly (Black Lotus) — boolean when present; the pool registry column mirrors it.
  if (raw.prizeOnly !== undefined && typeof raw.prizeOnly !== "boolean") err(`"prizeOnly" must be boolean (ADR-068)`);
  // ADR-082 (S22): printedAsset — the card's own as-printed face. Post-S43 (Chris's art round, 2026-09-26): a REAL
  // card may carry one too (our render of it replaces the Scryfall scan on printed-default surfaces).
  if (raw.printedAsset !== undefined && typeof raw.printedAsset !== "string") {
    err(`"printedAsset" must be a string (ADR-082)`);
  }
  // S22b: uncastable — the stronghold laws (custom, true-only).
  if (raw.uncastable !== undefined && (raw.uncastable !== true || raw.source !== "custom")) {
    err(`"uncastable" is a true-only flag on custom cards (S22b — the stronghold laws)`);
  }  // S27: a LAW is uncastable by definition (the Manafleur's cycle and the `laws` scope read the flag).
  if (raw.law !== undefined && (raw.law !== true || raw.uncastable !== true)) err(`law must be true and requires uncastable: true (S27)`);


  const declaredTargets = Array.isArray(raw.targets) ? (raw.targets as unknown[]) : [];
  if (raw.targets !== undefined) {
    for (const t of declaredTargets) validateTargetSpec(t, err);
  }

  if (raw.spellEffect !== undefined) {
    if (!types.includes("Instant") && !types.includes("Sorcery")) {
      err(`spellEffect on a non-Instant/Sorcery`);
    }
    if (raw.modes !== undefined) err(`a modal spell carries "modes", not "spellEffect" (A6)`);
    validateEffects(raw.spellEffect, declaredTargets.length, err, warnings, id, { spell: true });
  } else if (raw.modes !== undefined) {
    // A6: modal spell — each mode carries its own targets + effects.
    if (!types.includes("Instant") && !types.includes("Sorcery")) err(`"modes" on a non-Instant/Sorcery`);
    if (raw.targets !== undefined) err(`a modal spell declares targets per mode, not at card level (A6)`);
    validateModes(raw.modes, err, warnings, id);
  } else if (types.includes("Instant") || types.includes("Sorcery")) {
    err(`Instant/Sorcery missing spellEffect`);
  }
  // A7: additional spell cost (Goblin Grenade). A10 (S22): the life form (Purge) joins it.
  if (raw.additionalCost !== undefined) {
    if (!types.includes("Instant") && !types.includes("Sorcery")) err(`additionalCost is only for Instant/Sorcery (A7)`);
    const ac = isRecord(raw.additionalCost) ? raw.additionalCost : {};
    if (ac.sacrifice === undefined && ac.life === undefined) err(`additionalCost needs "sacrifice" and/or "life" (A7/A10)`);
    if (ac.sacrifice !== undefined) {
      const pred = isRecord(ac.sacrifice) ? ac.sacrifice.predicate : undefined;
      if (typeof pred !== "string" || !/^(creature(\.subtype:[A-Za-z]+)?)$/.test(pred)) err(`additionalCost.sacrifice.predicate must be "creature" or "creature.subtype:<Subtype>" (A7)`);
    }
    if (ac.life !== undefined && (!Number.isInteger(ac.life) || (ac.life as number) <= 0)) err(`additionalCost.life must be a positive integer (A10)`);
    if (ac.perTarget !== undefined && (ac.perTarget !== true || ac.life === undefined)) err(`additionalCost.perTarget must be true and requires "life" (A10)`);
  }
  // A5: cycling {cost} — compiled into a hand-zone ability by the loader.
  if (raw.cycling !== undefined) {
    if (typeof raw.cycling !== "string") err(`"cycling" must be a mana cost string (A5)`);
    else {
      try {
        parseManaCost(raw.cycling);
      } catch (e) {
        err((e as Error).message);
      }
    }
  }
  // S36 (R-096): typed cycling — plainscycling and kin — needs a cycling cost and a restricted search predicate.
  if (raw.cyclingSearch !== undefined) {
    if (raw.cycling === undefined) err(`"cyclingSearch" needs "cycling" (S36)`);
    if (typeof raw.cyclingSearch !== "string" || !/^(basicLand|subtype:[A-Za-z]+)$/.test(raw.cyclingSearch)) err(`"cyclingSearch" must be "basicLand" or "subtype:<Subtype>" (S36)`);
  }

  if (raw.abilities !== undefined) {
    if (!Array.isArray(raw.abilities)) err(`"abilities" must be an array`);
    else {
      // S25: the card's own X-symbol count gates xPaid refs (validateAbility threads it to effects).
      const xCount = typeof raw.manaCost === "string" ? (raw.manaCost.match(/\{X\}/g)?.length ?? 0) : 0;
      for (const a of raw.abilities) validateAbility(a, err, warnings, id, xCount);
    }
  }

  const subtypes = Array.isArray(raw.subtypes) ? raw.subtypes : [];
  if (subtypes.includes("Aura")) {
    if (declaredTargets.length !== 1) err(`Aura must declare exactly one target (enchant)`);
    if (!types.includes("Enchantment")) err(`Aura subtype on non-Enchantment`);
  }

  return { errors, warnings };
}

/** Post-S70 (R-121): Balance's per-player count. */
function isFewestCount(c: unknown): boolean {
  return isRecord(c) && c.ref === "overFewest" && (c.what === "land" || c.what === "hand" || c.what === "creature");
}

function validateTargetSpec(t: unknown, err: (m: string) => void): void {
  if (!isRecord(t)) return err(`target spec is not an object`);
  const cnt = t.count as unknown;
  const rangeOk = isRecord(cnt) && Number.isInteger((cnt as { min?: unknown }).min) && Number.isInteger((cnt as { max?: unknown }).max);
  if (cnt !== "any" && !rangeOk && (!Number.isInteger(cnt) || (cnt as number) < 1)) err(`target spec count must be >= 1, an A8 range {min,max}, or "any" (A10)`);
  // A10/ADR-038: whose graveyard; A10: the power ceiling (Graceful Restoration).
  if (t.who !== undefined && t.who !== "you" && t.who !== "any") err(`target who must be "you" | "any" (ADR-038 amendment)`);
  if (t.powerAtMost !== undefined && (!Number.isInteger(t.powerAtMost) || (t.powerAtMost as number) < 0)) err(`target powerAtMost must be a non-negative integer (A10)`);
  if (t.greatestPower !== undefined && t.greatestPower !== "opponents") err(`target greatestPower must be "opponents" (R-124)`);
  if (t.manaValueAtMostX !== undefined && t.manaValueAtMostX !== true) err(`target manaValueAtMostX must be true (S70)`);
  if (t.manaValueAtMost !== undefined && (!Number.isInteger(t.manaValueAtMost) || (t.manaValueAtMost as number) < 0)) err(`target manaValueAtMost must be a non-negative integer (S28)`);
  if (!(TARGET_PREDICATES as readonly string[]).includes(t.predicate as string)) {
    err(`unknown target predicate "${t.predicate}"`);
  }
  if (!ZONES.includes(t.zone as string)) err(`unknown target zone "${t.zone}"`);
  // ADR-076 filters.
  for (const k of ["withKeyword", "withoutKeyword"]) {
    if (t[k] !== undefined && !(KEYWORDS as readonly string[]).includes(t[k] as string)) err(`target ${k}: unknown keyword "${t[k]}"`);
  }
  if (t.notSubtype !== undefined && typeof t.notSubtype !== "string") err(`target notSubtype must be a string`);
  if (t.subtype !== undefined && (typeof t.subtype !== "string" || !t.subtype)) err(`target subtype must be a non-empty string (R-136)`);
  if (t.nonbasic !== undefined && t.nonbasic !== true) err(`target nonbasic must be true when present (R-127)`);
  if (t.other !== undefined && typeof t.other !== "boolean") err(`target other must be boolean`);
  if (t.anyOf !== undefined) {
    if (!Array.isArray(t.anyOf) || t.anyOf.length < 2) err(`target anyOf must list at least two alternative specs`);
    else for (const alt of t.anyOf) validateTargetSpec(alt, err);
  }
}

/** A6: modes — each a {label, targets?, effects[]}. */
function validateModes(modes: unknown, err: (m: string) => void, warnings: string[], cardId: string): void {
  if (!Array.isArray(modes) || modes.length < 2) return err(`"modes" must list at least two modes (A6)`);
  for (const m of modes) {
    if (!isRecord(m)) { err(`mode is not an object`); continue; }
    if (typeof m.label !== "string" || !m.label) err(`mode missing label`);
    const targets = Array.isArray(m.targets) ? (m.targets as unknown[]) : [];
    for (const t of targets) validateTargetSpec(t, err);
    validateEffects(m.effects, targets.length, err, warnings, cardId);
  }
}

const COUNT_PRED_KEYS = ["cardType", "subtype", "controller", "other", "attacking", "basic", "color", "blocking", "otherThanEvent"];
function validCountPredicate(p: unknown): boolean {
  if (!isRecord(p)) return false;
  for (const k of Object.keys(p)) if (!COUNT_PRED_KEYS.includes(k)) return false;
  if (p.cardType !== undefined && !CARD_TYPES.includes(p.cardType as CardType)) return false;
  if (p.controller !== undefined && !["you", "opponent", "any"].includes(p.controller as string)) return false;
  if (p.color !== undefined && !["W", "U", "B", "R", "G"].includes(p.color as string)) return false; // R-142
  if ((p.blocking !== undefined && p.blocking !== true) || (p.otherThanEvent !== undefined && p.otherThanEvent !== true)) return false; // R-142
  return true;
}
/** S26: +1/+1, −1/−1, or a NAMED kind — one lowercase word (the accumulator class; Clio's "depth"). */
function validCounterKind(k: unknown): boolean {
  return k === "+1/+1" || k === "-1/-1" || (typeof k === "string" && /^[a-z]+$/.test(k));
}
/** ADR-028 + A4 value refs. */
function isAnyValueRef(v: unknown): boolean {
  if (!isRecord(v)) return false;
  if (v.ref === "targetPower" || v.ref === "targetToughness") return Number.isInteger(v.target); // R-124: toughness beside power
  if (v.ref === "count" || v.ref === "maxPower") return validCountPredicate(v.predicate);
  if (v.ref === "graveyardCount") {
    if (v.who !== "you" && v.who !== "opponent") return false;
    // A10 (S22): typed counts (Overload's instants-and-sorceries).
    if (v.types !== undefined && (!Array.isArray(v.types) || v.types.length === 0 || (v.types as unknown[]).some((t) => !CARD_TYPES.includes(t as CardType)))) return false;
    return true;
  }
  // A10 (S22): the target's LKI mana value (Aether Mutation).
  if (v.ref === "targetManaValue") return Number.isInteger(v.target);
  if (v.ref === "attachedPower") return true; // S56 (R-105): confined to a control static's condition, below
  // S23 (ADR-084, member six): the event's damage × a bounded literal multiplier (the Traumatizer).
  if (v.ref === "eventDamage") return v.times === undefined || (Number.isInteger(v.times) && (v.times as number) >= 1);
  // S25 (ADR-088, member seven): the announced X persisted on the permanent (the Emerald Keeper).
  if (v.ref === "xPaid") return v.times === undefined || v.times === -1; // post-S68 (R-117): −1 only

  // S29 (R-092): the power of the creature sacrificed to pay the ability's cost (Altar of Dementia).
  if (v.ref === "sacrificedPower") return true;
  // S40 (R-097): the spell's mana spent (Sacred Helix), the source's power (Odile), the leaving creature's LKI power (Zinnia, Meliyan).
  if (v.ref === "manaSpent" || v.ref === "sourcePower" || v.ref === "eventPower") return true;
  if (v.ref === "sourceToughness") return true; // post-S72 (R-133)
  // S46 (R-100): the life gained in the LIFE_GAINED event (Vitalist).
  if (v.ref === "eventLife") return true;
  // S50 (R-102): the nonland cards this resolution has discarded (Seasoned Pyromancer).
  if (v.ref === "discardedNonland") return true;
  // S26 (member eight): counters of a kind on the source, times a bounded nonzero literal (Clio).
  // Post-S72 (R-131, Nyxathid): cards in a hand, times −1 at most.
  if (v.ref === "handCount") return ["you", "opponent", "chosen"].includes(v.who as string) && (v.times === undefined || v.times === -1);
  if (v.ref === "countersOnSelf") return validCounterKind(v.kind) && (v.times === undefined || (Number.isInteger(v.times) && v.times !== 0));
  return false;
}

function validateAbility(a: unknown, err: (m: string) => void, warnings: string[], cardId: string, xCount = 0): void {
  if (!isRecord(a)) return err(`ability is not an object`);
  const targets = Array.isArray(a.targets) ? (a.targets as unknown[]) : [];
  for (const t of targets) validateTargetSpec(t, err);
  const nTargets = targets.length;

  switch (a.kind) {
    case "triggered": {
      if (!TRIGGER_EVENTS.includes(a.event as never)) err(`unknown trigger event "${a.event}"`);
      if (a.condition !== undefined) {
        if (!isRecord(a.condition)) err(`trigger condition must be an object`);
        else {
          const c = a.condition;
          if (c.source !== undefined && !["self", "attached", "other", "any"].includes(c.source as string)) {
            err(`unknown condition source "${c.source}"`);
          }
          if (c.player !== undefined && !["opponentOfController", "controller", "any"].includes(c.player as string)) {
            err(`unknown condition player "${c.player}"`);
          }
          for (const k of ["type", "notType", "subtype"]) {
            if (c[k] !== undefined && (!Array.isArray(c[k]) || (c[k] as unknown[]).some((x) => typeof x !== "string"))) err(`condition ${k} must be a string array`);
          }
        }
      }
      if (a.modes !== undefined) {
        // A6: modal trigger — modes carry the effects; the ability's own effects must be empty.
        if (Array.isArray(a.effects) && a.effects.length > 0) err(`a modal trigger carries effects in its modes, not in "effects" (A6)`);
        if (nTargets > 0) err(`a modal trigger declares targets per mode (A6)`);
        validateModes(a.modes, err, warnings, cardId);
      } else {
        // S23: eventDamage refs live only on damage-event triggers (the collectors carry the payload).
        const damageTrigger = a.event === "DEALS_DAMAGE_TO_PLAYER" || a.event === "DEALS_COMBAT_DAMAGE_TO_PLAYER" || a.event === "DEALS_DAMAGE" || a.event === "DEALT_DAMAGE";
        // S25: xPaid refs live only on the ETB trigger of a permanent whose own cost announces an X.
        const xTrigger = a.event === "ENTERS_BATTLEFIELD" && xCount >= 1;
        const lawTrigger = a.event === "END_STEP";
        // S40 (R-097): eventPower reads the leaving creature's LKI power — observed DIES / LEAVES_BATTLEFIELD only.
        const leaveTrigger = (a.event === "DIES" || a.event === "LEAVES_BATTLEFIELD") && isRecord(a.condition) && (a.condition.source === "other" || a.condition.source === "any");
        if (isRecord(a.condition) && a.condition.powerAtMost !== undefined) {
          if (a.event !== "ENTERS_BATTLEFIELD") err(`condition powerAtMost lives only on ENTERS_BATTLEFIELD triggers (S64, R-110)`);
          if (!Number.isInteger(a.condition.powerAtMost) || (a.condition.powerAtMost as number) < 0) err(`condition powerAtMost must be a whole number (S64)`);
        }
        if (isRecord(a.condition) && a.condition.color !== undefined) { // R-142
          if ((a.event !== "ATTACKS" && a.event !== "BLOCKS") || (a.condition.source !== "any" && a.condition.source !== "other")) err(`condition color lives only on observed ATTACKS / BLOCKS triggers (R-142)`);
          if (!["W", "U", "B", "R", "G"].includes(a.condition.color as string)) err(`condition color must be W|U|B|R|G (R-142)`);
        }
        if (isRecord(a.condition) && (a.condition.combat !== undefined || a.condition.recipient !== undefined)) {
          if (a.event !== "DEALS_DAMAGE") err(`condition combat/recipient live only on DEALS_DAMAGE triggers (S40)`);
          if (a.condition.combat !== undefined && a.condition.combat !== true) err(`condition combat must be true when present (S40)`);
          if (a.condition.recipient !== undefined && a.condition.recipient !== "creature") err(`condition recipient must be "creature" (S40)`);
        }
        const lifeTrigger = a.event === "LIFE_GAINED"; // S46 (R-100): eventLife lives only here
        validateEffects(a.effects, nTargets, err, warnings, cardId, { damageTrigger, xTrigger, lawTrigger, leaveTrigger, lifeTrigger });
      }
      // A10 word 9 (S22): zone-scoped triggers — first zone graveyard, first event UPKEEP (the
      // collection only exists there; widening means a new collector, not a validator relax).
      if (a.zone !== undefined) {
        if (a.zone !== "battlefield" && a.zone !== "graveyard" && a.zone !== "stack") err(`trigger zone must be battlefield|graveyard|stack (A10/S31)`);
        if (a.zone === "graveyard" && a.event !== "UPKEEP") err(`graveyard-zone triggers support only UPKEEP today (A10 — Tainted Phoenix's shape)`);
        // S31 (R-094): a stack-zone trigger is "when you cast this spell" — SPELL_CAST, source self.
        if (a.zone === "stack" && (a.event !== "SPELL_CAST" || (isRecord(a.condition) && a.condition.source !== undefined && a.condition.source !== "self"))) err(`stack-zone triggers are SPELL_CAST with source self — "when you cast this spell" (S31)`);
      }
      // Post-S70 (R-120): the intervening if — a count and a floor.
      if (a.onlyWhile !== undefined) {
        const c = a.onlyWhile;
        if (!isRecord(c) || !isAnyValueRef(c.value) || Number.isInteger(c.atLeast) === Number.isInteger(c.atMost)) err(`onlyWhile must be {value: <ref>, atLeast: n} or {value: <ref>, atMost: n} (R-141)`);
        if (!["ATTACKS", "BLOCKS", "DEALT_DAMAGE"].includes(a.event as string) || (isRecord(a.condition) && a.condition.source !== undefined && a.condition.source !== "self")) err(`onlyWhile lives only on a permanent's own ATTACKS, BLOCKS or DEALT_DAMAGE trigger (R-141)`);
      }
      if (a.interveningIf !== undefined) {
        const iff = a.interveningIf as { count?: unknown; atLeast?: unknown; otherThanEvent?: unknown };
        if (!isRecord(iff.count)) err(`interveningIf needs a "count" predicate (R-120)`);
        if (!Number.isInteger(iff.atLeast) || (iff.atLeast as number) < 1) err(`interveningIf atLeast must be a positive integer (R-120)`);
        if (iff.otherThanEvent !== undefined && iff.otherThanEvent !== true) err(`interveningIf otherThanEvent must be true (R-120)`);
      }
      // A10 word 9 rider: optionalCost — a "you may pay" whose yes pays; requires optional.
      if (a.optionalCost !== undefined) {
        if (a.optional !== true) err(`optionalCost requires optional: true (ADR-027 + A10)`);
        const oc = isRecord(a.optionalCost) ? a.optionalCost : {};
        if (typeof oc.mana !== "string") err(`optionalCost.mana must be a mana cost string (A10)`);
        else {
          try {
            parseManaCost(oc.mana);
          } catch (e) {
            err((e as Error).message);
          }
        }
      }
      // A10 word 7: the punisher package.
      if (a.unlessPay !== undefined) {
        const up = isRecord(a.unlessPay) ? a.unlessPay : {};
        if (!Number.isInteger(up.life) || (up.life as number) <= 0) err(`unlessPay.life must be a positive integer (A10)`);
        if (a.optional === true) err(`unlessPay and optional don't combine (the fork IS the choice, A10)`);
      }
      break;
    }
    case "activated": {
      if (!isRecord(a.cost)) err(`activated ability missing cost`);
      else {
        if (a.oncePerTurn !== undefined && a.oncePerTurn !== true) err(`oncePerTurn must be true when present (R-144)`);
        if (a.cost.mana !== undefined && typeof a.cost.mana === "string") {
          try {
            parseManaCost(a.cost.mana);
          } catch (e) {
            err((e as Error).message);
          }
        }
        if (a.cost.sacrifice !== undefined) {
          const pred = isRecord(a.cost.sacrifice) ? a.cost.sacrifice.predicate : undefined;
          // S28 (ADR-098, Orcish Lumberjack): "land.subtype:<Subtype>" — sacrifice a typed land. S70: "otherLand" (Burnfallow b).
          if (typeof pred !== "string" || !/^(self|otherLand|creature(\.subtype:[A-Za-z]+)?|land(\.subtype:[A-Za-z]+)?)$/.test(pred)) {
            err(`sacrifice predicate must be "self", "creature", "creature.subtype:<Subtype>", "land", "land.subtype:<Subtype>", or "otherLand"`);
          }
        }
        // ADR-076 / A5 cost words.
        if (a.cost.discard !== undefined && (!Number.isInteger(a.cost.discard) || (a.cost.discard as number) < 1)) err(`cost.discard must be a positive integer`);
        // S25 words 3–4 (ADR-088): pay-life and exile-top activation costs (the Witch, the Cleric).
        if (a.cost.life !== undefined && (!Number.isInteger(a.cost.life) || (a.cost.life as number) < 1)) err(`cost.life must be a positive integer (S25)`);
        if (a.cost.exileTop !== undefined && (!Number.isInteger(a.cost.exileTop) || (a.cost.exileTop as number) < 1)) err(`cost.exileTop must be a positive integer (S25)`);
        // S26 (Clio): remove-counters-as-cost — a known kind and a positive count.
        if (a.cost.removeCounters !== undefined) {
          const rc = isRecord(a.cost.removeCounters) ? a.cost.removeCounters : {};
          if (!validCounterKind(rc.kind)) err(`cost.removeCounters.kind must be +1/+1, -1/-1, or a lowercase named kind (S26)`);
          if (!Number.isInteger(rc.count) || (rc.count as number) < 1) err(`cost.removeCounters.count must be a positive integer (S26)`);
        }
        if (a.cost.discardSelf !== undefined && a.cost.discardSelf !== true) err(`cost.discardSelf must be true when present`);
        if (a.cost.exileSelf !== undefined && a.cost.exileSelf !== true) err(`cost.exileSelf must be true when present`);
        if (a.cost.reduceBy !== undefined && !isAnyValueRef(a.cost.reduceBy)) err(`cost.reduceBy must be a value ref (A4/ADR-076)`);
        // S36 (R-096 word 2, Library of Alexandria): "Activate only if you have exactly N cards in hand".
        if (a.activateOnlyIf !== undefined) {
          const c = isRecord(a.activateOnlyIf) ? a.activateOnlyIf : {};
          if (!Number.isInteger(c.handSize) || (c.handSize as number) < 0) err(`activateOnlyIf.handSize must be a non-negative integer (S36)`);
        }
        if (a.cost.reduceBy !== undefined && typeof a.cost.mana !== "string") err(`cost.reduceBy needs a mana cost to reduce`);
        // A10 word 2 (S22): the bounce cost (the Unwinder).
        if (a.cost.returnToHand !== undefined) {
          const pred = isRecord(a.cost.returnToHand) ? a.cost.returnToHand.predicate : undefined;
          if (typeof pred !== "string" || !/^(self|land|permanent|creature(\.subtype:[A-Za-z]+)?)$/.test(pred)) {
            err(`returnToHand predicate must be "self", "land", "permanent", "creature", or "creature.subtype:<Subtype>" (A10)`);
          }
        }
        // A10 word 6 (S22): the tap cost (Glare).
        if (a.cost.tapCreature !== undefined) {
          const tc = isRecord(a.cost.tapCreature) ? a.cost.tapCreature : {};
          if (typeof tc.predicate !== "string" || !/^creature(\.subtype:[A-Za-z]+)?$/.test(tc.predicate as string)) err(`tapCreature.predicate must be "creature" or "creature.subtype:<Subtype>" (A10)`);
          if (!Number.isInteger(tc.count) || (tc.count as number) < 1) err(`tapCreature.count must be a positive integer (A10)`);
        }
      }
      if (a.zone !== undefined && !ABILITY_ZONES.includes(a.zone as string)) err(`unknown ability zone "${a.zone}" (A5)`);
      if (a.zone === "hand" && !(isRecord(a.cost) && a.cost.discardSelf === true)) err(`a hand-zone ability must discard itself as a cost (A5: cycling shape)`);
      // A5: a graveyard-zone ability exiles itself as a cost (Mother Bear) — or, S30 (R-093, Reassembling
      // Skeleton), RETURNS ITSELF to the battlefield as its whole effect (the card stays in the yard until it resolves).
      const returnsSelf = Array.isArray(a.effects) && a.effects.length === 1 && isRecord(a.effects[0]) && a.effects[0].type === "returnFromGraveyard" && a.effects[0].scope === "self" && a.effects[0].to === "battlefield";
      if (a.zone === "graveyard" && !(isRecord(a.cost) && a.cost.exileSelf === true) && !returnsSelf) err(`a graveyard-zone ability must exile itself as a cost (A5: Mother Bear shape) or return itself to the battlefield (S30: the Skeleton shape)`);
      if (a.zone !== undefined && a.zone !== "battlefield" && isRecord(a.cost) && a.cost.tap === true) err(`a ${a.zone}-zone ability cannot have a {T} cost`);
      const sacrificeCost = isRecord(a.cost) && a.cost.sacrifice !== undefined;
      if (a.equip === true) {
        // Equip (CR 702.6): attach-only, exactly one own-creature target, no effects.
        if (Array.isArray(a.effects) && a.effects.length > 0) err(`equip ability must have no effects`);
        if (nTargets !== 1 || !isRecord(targets[0]) || (targets[0] as Record<string, unknown>).predicate !== "creatureYouControl") {
          err(`equip ability must target exactly one creatureYouControl`);
        }
      } else if (a.modes !== undefined) {
        // S29 (R-092, Arc Mage): a modal ACTIVATED ability — the modes carry targets and effects; the
        // ability's own effects and targets must be empty (the A6 trigger shape).
        if (Array.isArray(a.effects) && a.effects.length > 0) err(`a modal activated ability carries effects in its modes, not in "effects" (S29)`);
        if (nTargets > 0) err(`a modal activated ability declares targets per mode (S29)`);
        validateModes(a.modes, err, warnings, cardId);
      } else {
        validateEffects(a.effects, nTargets, err, warnings, cardId, { sacrificeCost });
      }
      break;
    }
    case "static": {
      // Statics are interpreted live by characteristics(), never resolved —
      // no resolver warning, but only the continuous-effect words make sense.
      validateEffects(a.effects, nTargets, err, warnings, cardId, { isStatic: true });
      if (Array.isArray(a.effects)) {
        for (const e of a.effects) {
          if (isRecord(e) && e.type === "gainControl" && e.scope === undefined) err(`a static gainControl needs scope "attached" (ADR-033); the targeted form is a resolved effect (S26)`);
          if (isRecord(e) && !["modifyPT", "grantKeyword", "restrict", "gainControl", "grantAbility", "extraLandDrops", "untapDuringOthersUntap", "grantSubtype", "imposeEntersTapped", "exileOpponentsDying"].includes(e.type as string)) {
            err(`static ability cannot carry effect "${e.type}" (only modifyPT/grantKeyword/restrict/gainControl/grantAbility/extraLandDrops/untapDuringOthersUntap/grantSubtype/imposeEntersTapped/exileOpponentsDying)`);
          }
          // A10 word 8 (S22): the granted ability is itself validated as an activated ability of
          // the target zone (a hand grant must be cycling-shaped; a battlefield grant needs a scope).
          if (isRecord(e) && e.type === "grantAbility") {
            if (e.zone === "hand") {
              if (e.scope !== undefined) err(`grantAbility zone "hand" grants to the controller's whole hand — no scope (A10)`);
            } else if (e.zone === "battlefield") {
              if (!(SCOPES as readonly string[]).includes(e.scope as string)) err(`grantAbility zone "battlefield" needs a known scope (A10)`);
            } else {
              err(`grantAbility zone must be "hand" | "battlefield" (A10)`);
            }
            if (e.withKeyword !== undefined && !(KEYWORDS as readonly string[]).includes(e.withKeyword as string)) err(`grantAbility withKeyword: unknown keyword "${e.withKeyword}"`);
            if (e.cardType !== undefined && !CARD_TYPES.includes(e.cardType as CardType)) err(`grantAbility cardType: unknown type "${e.cardType}"`);
            if (!isRecord(e.ability) || e.ability.kind !== "activated") err(`grantAbility.ability must be an activated ability (A10)`);
            else validateAbility({ ...e.ability, zone: e.zone }, err, warnings, cardId);
          }
          // Statics are interpreted live and have no X: literal deltas or count refs (A4).
          if (isRecord(e) && e.type === "modifyPT" && (e.power === "X" || e.power === "-X" || e.toughness === "X" || e.toughness === "-X")) {
            err(`static modifyPT cannot reference X`);
          }
          if (isRecord(e) && e.type === "modifyPT") {
            for (const k of ["power", "toughness"]) {
              if (isRecord(e[k]) && (e[k] as Record<string, unknown>).ref === "targetPower") err(`static modifyPT cannot reference a target (no targets on statics)`);
            }
          }
        }
      }
      if (a.condition !== undefined) {
        const c = a.condition;
        if (!isRecord(c) || !isAnyValueRef(c.value) || Number.isInteger(c.atLeast) === Number.isInteger(c.atMost)) err(`static condition must be {value: <ref>, atLeast: n} or {value: <ref>, atMost: n} (A4; S56)`);
        // S56 (R-105, Protocol): the attached creature's power is read by the control layer alone
        else if (isRecord(c.value) && c.value.ref === "attachedPower" && !(Array.isArray(a.effects) && a.effects.length > 0 && a.effects.every((e: unknown) => isRecord(e) && e.type === "gainControl" && e.scope === "attached"))) err(`a static conditioned on attachedPower may only gain control of the attached creature (S56)`);
      }
      break;
    }
    default:
      err(`unknown ability kind "${a.kind}"`);
  }
}

/** The cards whose end-step trigger may create laws (validator-confined: S27 the Manafleur, S42a the Cinquefont). */
const LAW_MAKERS = ["the_manafleur", "the_cinquefont"];

/** Per-effect-type required params. Kept as data so growing the vocabulary means one row. */
const EFFECT_SHAPE: Record<Effect["type"], (e: Record<string, unknown>, err: (m: string) => void) => void> = {
  damage: (e, err) => {
    needAmount(e, err);
    // A8 (S20): damage addresses a target index OR a range-spec index (targetSpec fans out).
    // A10 (S22): OR the triggering event's player (the Warden's law).
    // S25: to:"you" — the controller's own recoil (the Ruby Tyrant); no event context needed.
    if (e.to !== undefined && e.to !== "eventPlayer" && e.to !== "you" && e.to !== "eventObject" && e.to !== "opponent" && e.to !== "controllerOfTarget") err(`damage "to" must be "eventPlayer", "you", "eventObject", "opponent" or "controllerOfTarget" (A10/S25/S40/S45/R-123)`);
    if (e.from !== undefined && e.from !== "eventObject") err(`damage "from" must be "eventObject" (A10)`);
    if (!Number.isInteger(e.target) && !Number.isInteger(e.targetSpec) && e.to === undefined) err(`"damage" needs "target", "targetSpec", or a "to" address`);
  },
  damageAll: (e, err) => {
    if (e.amount !== "ownPower") needAmount(e, err) /* S62 (R-108): "ownPower" — each object by its own power */;
    needScope(e, err);
    if (e.tapped !== undefined && e.tapped !== true) err(`damageAll.tapped must be true when present (S40)`);
  },
  destroy: (e, err) => {
    // A10 (S22): destroy addresses a target index OR a spec index (Purge's fan-out).
    if (!Number.isInteger(e.target) && !Number.isInteger(e.targetSpec) && e.eventObject !== true) err(`"destroy" needs "target", "targetSpec" or eventObject (S40)`);
  },
  destroyAll: (e, err) => { needScope(e, err); const n = (e as { powerAtLeast?: unknown }).powerAtLeast; if (n !== undefined && !(Number.isInteger(n) && (n as number) > 0)) err(`destroyAll.powerAtLeast must be a positive integer (R-109)`); },
  exile: (e, err) => {
    // S27: target OR scope (the Manafleur's "exile all laws"); S36: OR a range spec's index (the Angel of the Ruins' "up to two").
    if (e.untilSourceLeaves !== undefined && (e.untilSourceLeaves !== true || !Number.isInteger(e.target))) err(`exile.untilSourceLeaves must be true and need a single "target" (R-130)`);
    if (Number.isInteger(e.targetSpec)) return;
    needTargetOrScope(e, err);
  },
  putOnBottom: (e, err) => { // S66 (R-115)
    if (!Number.isInteger(e.target) && !Number.isInteger(e.targetSpec)) err(`"putOnBottom" needs "target" or "targetSpec"`);
  },
  bounce: (e, err) => {
    needTargetOrScope(e, err); // S20: Arcanis returns itself via scope "self"
    if (e.to !== undefined && e.to !== "hand" && e.to !== "libraryTop") err(`bounce "to" must be hand|libraryTop (A10 — Temporal Spring)`);
    if (e.chosenColor !== undefined && (e.chosenColor !== true || e.scope === undefined || e.target !== undefined)) err(`bounce chosenColor must be true, on a scope (R-137 — Wash Out)`);
  },
  counter: needTargetIndex,
  draw: (e, err) => {
    if (isRecord(e.count)) { if (!isAnyValueRef(e.count)) err(`draw count: a number or a value ref (R-124)`); } else needCount(e, err);
    needWho(e, err);
  },
  putOnTop: (e, err) => {
    needCount(e, err); // S28: Brainstorm's put-back
  },
  discard: (e, err) => {
    if (e.count !== "all" && !isFewestCount(e.count)) needCount(e, err); // S45 (R-099): "all" — the whole hand; post-S70 (R-121): a per-player count
    needWho(e, err);
    if (e.mode !== "ownerChooses" && e.mode !== "random" && e.mode !== "casterChooses") {
      err(`discard mode must be ownerChooses|random|casterChooses (ADR-029)`);
    }
    if (e.filter !== undefined && !(DISCARD_FILTERS as readonly string[]).includes(e.filter as string)) err(`unknown discard filter "${e.filter}"`);
  },
  mill: (e, err) => {
    // S23: count widened to value refs (the Traumatizer's eventDamage ×2).
    if (!isAnyValueRef(e.count)) needCount(e, err);
    needWho(e, err);
  },
  sacrifice: (e, err) => {
    // S31 (R-094 word 1): the edict form — who/count/predicate — beside the S23 self form.
    if (e.scope !== undefined) {
      if (e.scope !== "self") err(`sacrifice scope must be "self" (S23 v1 — widen via a session brief, not ad hoc)`);
      if (e.who !== undefined || e.count !== undefined || e.predicate !== undefined) err(`sacrifice: the self form carries no who/count/predicate`);
      return;
    }
    needWho(e, err);
    if (!isFewestCount(e.count)) needCount(e, err);
    if (e.predicate !== "permanent" && e.predicate !== "creature" && e.predicate !== "land") err(`sacrifice predicate must be "permanent", "creature" or "land" (S31 — the edict word; post-S70 land, Balance)`);
  },
  gainLife: (e, err) => {
    needAmount(e, err);
    needWho(e, err);
  },
  loseLife: (e, err) => {
    needAmount(e, err);
    needWho(e, err);
  },
  modifyPT: (e, err) => {
    needPT(e, "power", err);
    needPT(e, "toughness", err);
    if (e.eventObject !== undefined) { // R-142
      if (e.eventObject !== true || e.target !== undefined || e.scope !== undefined) err(`modifyPT eventObject must be true and stands instead of target/scope (R-142)`);
      if (e.duration !== "UNTIL_END_OF_TURN") err(`modifyPT eventObject lasts until end of turn (R-142)`);
    } else needTargetOrScope(e, err);
    needDuration(e, err);
  },
  grantKeyword: (e, err) => {
    if (!(KEYWORDS as readonly string[]).includes(e.keyword as string)) err(`unknown keyword "${e.keyword}"`);
    needTargetOrScope(e, err);
    needDuration(e, err);
  },
  restrict: (e, err) => {
    if (e.what !== "attack" && e.what !== "block" && e.what !== "both") err(`restrict "what" must be attack|block|both`);
    needTargetOrScope(e, err);
    needDuration(e, err);
  },
  copyToken: (e, err) => {
    if (!Number.isInteger(e.target)) err(`copyToken needs "target" (S70)`);
    if (e.count !== undefined && (!Number.isInteger(e.count) || (e.count as number) < 1)) err(`copyToken count must be a positive integer (S70)`);
  },
  createToken: (e, err) => {
    if (typeof e.tokenId !== "string") err(`createToken missing tokenId`);
    // A10 (S22): count may be a value ref (Aether Mutation); pt locks base P/T (Overload's Weird).
    if (!isAnyValueRef(e.count)) needCount(e, err);
    if (e.pt !== undefined && !isAnyValueRef(e.pt)) err(`createToken "pt" must be a value ref (A10)`);
    needWho(e, err);
  },
  addCounters: (e, err) => {
    // S26: named kinds join the P/T pair (the accumulator class — Clio's depth counters).
    if (!validCounterKind(e.kind)) err(`addCounters kind must be +1/+1, -1/-1, or a lowercase named kind`);
    // S25: count may be a value ref (the Emerald Keeper's xPaid).
    if (!isAnyValueRef(e.count)) needCount(e, err);
    needTargetOrScope(e, err); // ADR-076: scope form ("each Vampire you control")
  },
  removeCounters: (e, err) => { // R-138
    if (!validCounterKind(e.kind)) err(`removeCounters kind must be +1/+1, -1/-1, or a lowercase named kind`);
    needScope(e, err);
  },
  returnSelfAtCleanup: () => { /* self-only by construction: no fields */ },
  revealRandomIfNamed: (e, err) => {
    if (!Array.isArray(e.onHit) || e.onHit.length === 0) err(`"revealRandomIfNamed" needs a non-empty "onHit" effects array (S36)`);
    else validateEffects(e.onHit, 0, err, [], "revealRandomIfNamed.onHit");
  },
  exileThenReturn: (e, err) => {
    needTargetIndex(e, err);
    if (e.under !== "yourControl" && e.under !== "owner") err(`exileThenReturn.under must be "yourControl" or "owner" (A8, R-129)`);
  },
  tapTarget: (e, err) => {
    // A10 (S22): tapTarget addresses a target index OR a spec index (the Warden's up-to-two).
    if (e.scope !== undefined) {
      // S40 (R-097, Static Sphere): the mass form.
      needScope(e, err);
      if (e.withCounter !== undefined && !validCounterKind(e.withCounter)) err(`tapTarget.withCounter must be a counter kind (S40)`);
      return;
    }
    if (!Number.isInteger(e.target) && !Number.isInteger(e.targetSpec)) err(`"tapTarget" needs "target", "targetSpec" or "scope"`);
  },
  untapLands: (e, err) => { if (!Number.isInteger(e.count) || (e.count as number) < 1) err(`"untapLands" needs a positive integer count (R-139)`); },
  untapTarget: (e, err) => {
    if (e.scope !== undefined) { needScope(e, err); return; } // S73a (R-134): the mass form
    needTargetIndex(e, err);
  },
  returnFromGraveyard: (e, err) => {
    // A10 (S22): the targetSpec form fans out over a range spec's picks (Graceful Restoration mode 2).
    if (!Number.isInteger(e.targetSpec)) needTargetOrScope(e, err);
    if (e.to !== "battlefield" && e.to !== "hand") err(`returnFromGraveyard "to" must be battlefield|hand`);
    // A10 (S22): the temporary package (the Usher) and the counter rider (Graceful Restoration).
    if (e.temporary !== undefined && (e.temporary !== true || e.to !== "battlefield")) err(`returnFromGraveyard "temporary" is a true-only battlefield rider (A10)`);
    if (e.withCounters !== undefined) {
      const wc = e.withCounters as { kind?: unknown; count?: unknown };
      if (e.to !== "battlefield" || !isRecord(wc) || wc.kind !== "+1/+1" || !Number.isInteger(wc.count) || (wc.count as number) < 1) {
        err(`returnFromGraveyard "withCounters" must be {kind:"+1/+1", count≥1} on a battlefield return (A10)`);
      }
    }
  },
  fight: (e, err) => {
    const pair = Array.isArray(e.targets) && e.targets.length === 2, self = e.self === true && Number.isInteger(e.target);
    if (pair === self) err(`fight requires targets: [i, j], or self: true with target: i (S58)`);
  },
  exchangeControl: (e, err) => {
    // Post-S71a (R-126): two target indices, distinct
    const ts = e.targets;
    if (!Array.isArray(ts) || ts.length !== 2 || ts.some((x) => typeof x !== "number") || ts[0] === ts[1]) err(`exchangeControl needs targets: [i, j], two distinct target indices`);
  },
  gainControl: (e, err) => {
    // ADR-033: the static form is scope "attached". S26 (Lumen): the resolved form is a target index
    // with duration UNTIL_END_OF_TURN — the threaten class; no other duration is admitted.
    if (e.scope !== undefined) {
      if (e.scope !== "attached") err(`gainControl static form must use scope "attached" (ADR-033)`);
      if (e.target !== undefined || e.duration !== undefined) err(`gainControl static form takes no target/duration (ADR-033)`);
      return;
    }
    needTargetIndex(e, err);
    if (e.duration !== "UNTIL_END_OF_TURN") err(`gainControl resolved form must be UNTIL_END_OF_TURN (S26 — the threaten class)`);
  },
  exileGraveyard: (e, err) => {
    if (e.who !== "you" && e.who !== "opponent" && e.who !== "target" && e.who !== "eachPlayer") err(`exileGraveyard.who must be you|opponent|target|eachPlayer (S55)`);
  },
  extraTurn: (e, err) => {
    if (e.who !== "you" && e.who !== "opponent" && e.who !== "target") err(`extraTurn.who must be you|opponent|target (S42a)`);
  },
  createLaw: (e, err) => {
    if (e.sequence !== "next") err(`createLaw sequence must be "next" (S27)`);
    if (e.order !== undefined && (!Array.isArray(e.order) || e.order.length === 0 || (e.order as unknown[]).some((x) => typeof x !== "string"))) err(`createLaw.order must be a non-empty array of law card ids (S42a)`);
  },
  putLandFromHand: (e, err) => { // R-144
    if (e.subtype !== undefined && typeof e.subtype !== "string") err(`putLandFromHand subtype must be a string`);
    if (e.basic !== undefined && e.basic !== true) err(`putLandFromHand basic must be true when present`);
  },
  tapManaBonus: (e, err) => { // R-145
    if (typeof e.subtype !== "string") err(`tapManaBonus needs a land subtype`);
    if (typeof e.mana !== "string" || !/^(\{[WUBRGC]\})+$/.test(e.mana)) err(`tapManaBonus mana must be plain symbols such as {R}`);
    if (e.duration !== "UNTIL_END_OF_TURN") err(`tapManaBonus lasts until end of turn`);
  },
  searchLibrary: (e, err) => {
    if (e.whose !== undefined && e.whose !== "target") err(`searchLibrary whose must be "target" when present (R-143)`);
    if (typeof e.predicate !== "string" || !(SEARCH_PREDICATE.test(e.predicate) || e.predicate === "creatureCard" || e.predicate === "landCard")) err(`searchLibrary predicate must be basicLand|landCard|anyCard|creatureCard|subtype:<Subtype> (ADR-068/076; S30; post-S70 landCard)`);
    if (e.to !== "hand" && e.to !== "battlefield" && e.to !== "graveyard") err(`searchLibrary "to" must be hand|battlefield|graveyard (S30)`);
    if (e.entersTapped !== undefined && e.to !== "battlefield") err(`searchLibrary entersTapped only applies to battlefield destination`);
    if (e.count !== undefined && (!Number.isInteger(e.count) || (e.count as number) < 1)) err(`searchLibrary count must be a positive integer (S30: "up to N")`);
    if (e.color !== undefined && !["W", "U", "B", "R", "G"].includes(e.color as string)) err(`searchLibrary color must be W|U|B|R|G (R-132)`);
    if (e.monocolored !== undefined && (e.monocolored !== true || e.color === undefined)) err(`searchLibrary monocolored must be true and needs a color (R-132)`);
    if (e.manaValueAtMost !== undefined && (!Number.isInteger(e.manaValueAtMost) || (e.manaValueAtMost as number) < 0)) err(`searchLibrary manaValueAtMost must be a non-negative integer (R-132)`);
  },
  grantAbility: () => {
    // A10 word 8 (S22): static-only — the deep shape (zone/scope/ability) is validated in the
    // static branch; validateEffects rejects it outside statics.
  },
  extraLandDrops: (e, err) => {
    // S22b law-word: static-only (rejected outside statics below).
    if (!Number.isInteger(e.count) || (e.count as number) < 1) err(`extraLandDrops.count must be a positive integer (A10/S22b)`);
  },
  untapDuringOthersUntap: () => {
    // S45 (R-099, Seedborn Muse): static-only, no params.
  },
  exileOpponentsDying: () => {
    // S66 (R-116): static-only, no params.
  },
  grantSubtype: (e, err) => {
    // S46 (R-100, Angelic Destiny): static-only; a non-empty subtype list and a scope.
    if (!Array.isArray(e.subtypes) || e.subtypes.length === 0 || (e.subtypes as unknown[]).some((x) => typeof x !== "string")) err(`grantSubtype.subtypes must be a non-empty string array (S46)`);
    if (e.scope === undefined) err(`grantSubtype needs a scope (S46)`);
  },
  reorderTop: (e, err) => {
    // S46 (R-100, Ponder): look at the top N and put them back in any order; optionally shuffle.
    if (!Number.isInteger(e.count) || (e.count as number) < 1) err(`reorderTop.count must be a positive integer (S46)`);
    if (e.mayShuffle !== undefined && typeof e.mayShuffle !== "boolean") err(`reorderTop.mayShuffle must be boolean (S46)`);
  },
  imposeEntersTapped: (e, err) => {
    // S22b law-word: static-only.
    if (e.who !== "you" && e.who !== "opponent" && e.who !== "eachPlayer") err(`imposeEntersTapped.who must be you|opponent|eachPlayer (A10/S22b)`);
    if (e.cardType !== undefined && !CARD_TYPES.includes(e.cardType as CardType)) err(`imposeEntersTapped: unknown cardType "${e.cardType}"`);
  },
  addMana: (e, err) => {
    if (e.choice) {
      const ch = e.choice as { count?: unknown; anyOneColor?: unknown; anyCombinationOf?: unknown };
      if (e.mana !== undefined) return err(`addMana: give mana OR choice, not both`);
      if (!Number.isInteger(ch.count) || (ch.count as number) < 1) return err(`addMana choice.count must be a positive integer`);
      // S28 (ADR-098, Orcish Lumberjack): "any combination of {R} and/or {G}" — a colour SET; the
      // enumerator offers every multiset of `count` symbols over it as logged variants.
      if (Array.isArray(ch.anyCombinationOf)) {
        const cols = ch.anyCombinationOf as unknown[];
        if (cols.length < 2 || cols.length > 5 || cols.some((c) => !["W", "U", "B", "R", "G"].includes(c as string)) || new Set(cols).size !== cols.length) return err(`addMana choice.anyCombinationOf must list 2–5 distinct colours (S28)`);
        if (ch.anyOneColor !== undefined) return err(`addMana choice: anyOneColor OR anyCombinationOf, not both`);
        return;
      }
      if (ch.anyOneColor !== true) return err(`addMana choice.anyOneColor must be true, or anyCombinationOf a colour set (ADR-068 / S28)`);
      return;
    }
    if (typeof e.mana !== "string") return err(`addMana missing mana`);
    if (e.times !== undefined && !isAnyValueRef(e.times)) return err(`addMana times must be a value ref`);
    try {
      parseManaProduction(e.mana);
    } catch (ex) {
      err((ex as Error).message);
    }
  },
};

function needAmount(e: Record<string, unknown>, err: (m: string) => void) {
  if (e.amount !== "X" && !Number.isInteger(e.amount) && !isAnyValueRef(e.amount)) {
    err(`amount must be integer, "X", or a value ref (ADR-028 / A4: targetPower, count, graveyardCount, maxPower)`);
  }
}
function needNumber(e: Record<string, unknown>, key: string, err: (m: string) => void) {
  if (!Number.isInteger(e[key])) err(`"${key}" must be an integer`);
}
function needPT(e: Record<string, unknown>, key: string, err: (m: string) => void) {
  const v = e[key];
  if (!Number.isInteger(v) && v !== "X" && v !== "-X" && !isAnyValueRef(v)) err(`"${key}" must be an integer, "X", "-X", or a value ref (A4)`);
}
function needCount(e: Record<string, unknown>, err: (m: string) => void) {
  if (!Number.isInteger(e.count) || (e.count as number) < 1) err(`count must be a positive integer`);
}
function needWho(e: Record<string, unknown>, err: (m: string) => void) {
  if (!WHOS.includes(e.who as string)) err(`"who" must be you|opponent|eachPlayer`);
}
function needScope(e: Record<string, unknown>, err: (m: string) => void) {
  if (!(SCOPES as readonly string[]).includes(e.scope as string)) err(`unknown scope "${e.scope}"`);
}
function needDuration(e: Record<string, unknown>, err: (m: string) => void) {
  if (!DURATIONS.includes(e.duration as string)) err(`unknown duration "${e.duration}"`);
}
function needTargetIndex(e: Record<string, unknown>, err: (m: string) => void) {
  if (!Number.isInteger(e.target)) err(`"target" must be an index into targets[]`);
}
function needTargetOrScope(e: Record<string, unknown>, err: (m: string) => void) {
  const hasTarget = Number.isInteger(e.target);
  const hasScope = (SCOPES as readonly string[]).includes(e.scope as string);
  if (!hasTarget && !hasScope) err(`needs either "target" or a known "scope"`);
}

function validateEffects(
  effects: unknown,
  nTargets: number,
  err: (m: string) => void,
  warnings: string[],
  cardId: string,
  opts: { isStatic?: boolean; damageTrigger?: boolean; xTrigger?: boolean; lawTrigger?: boolean; sacrificeCost?: boolean; leaveTrigger?: boolean; spell?: boolean; lifeTrigger?: boolean } = {},
): void {
  if (!Array.isArray(effects) || effects.length === 0) return err(`effects must be a non-empty array`);
  for (const e of effects) {
    if (!isRecord(e)) {
      err(`effect is not an object`);
      continue;
    }
    const type = e.type as Effect["type"];
    if (!EFFECT_TYPES.includes(type)) {
      err(`unknown effect type "${e.type}"`);
      continue;
    }
    // S26: the static gainControl (scope attached) is interpreted live, never resolved (ADR-033).
    if (type === "gainControl" && !opts.isStatic && e.scope !== undefined) err(`gainControl with a scope is static-only (ADR-033); use target + duration for the resolved form (S26)`);
    // S27: createLaw belongs to the Manafleur's own END_STEP trigger and nowhere else.
    if (type === "createLaw" && !(opts.lawTrigger && LAW_MAKERS.includes(cardId))) err(`createLaw is confined to the law-makers' end-step triggers — the Manafleur, the Cinquefont (S27/S42a)`);
    if ((type === "grantAbility" || type === "extraLandDrops" || type === "untapDuringOthersUntap" || type === "grantSubtype" || type === "imposeEntersTapped" || type === "exileOpponentsDying") && !opts.isStatic) {
      err(`${type} is static-only (A10 — interpreted live, never resolved)`);
      continue;
    }
    // S29 (R-092): sacrificedPower reads the cost's sacrificed creature — only an activated ability with a sacrifice cost pays one.
    if (!opts.sacrificeCost && JSON.stringify(e).includes('"ref":"sacrificedPower"')) err(`sacrificedPower is confined to activated abilities with a sacrifice cost (S29)`);
    // S40 (R-097): the two new confined refs.
    if (!opts.leaveTrigger && JSON.stringify(e).includes('"ref":"eventPower"')) err(`eventPower refs live only on observed DIES / LEAVES_BATTLEFIELD triggers (S40)`);
    if (!opts.lifeTrigger && JSON.stringify(e).includes('"ref":"eventLife"')) err(`eventLife refs live only on LIFE_GAINED triggers (S46)`);
    if (!opts.spell && JSON.stringify(e).includes('"ref":"manaSpent"')) err(`manaSpent refs live only on a spell's own effects (S40)`);
    // S23 (ADR-084): the eventDamage ref reads a damage event's payload — meaningless anywhere else.
    if (!opts.damageTrigger && JSON.stringify(e).includes('"ref":"eventDamage"')) {
      err(`eventDamage refs live only on DEALS_[COMBAT_]DAMAGE_TO_PLAYER triggers (S23)`);
    }
    // S31 (R-094): who:"eventPlayer" reads the same payload — the damaged player ("that player mills").
    if (!opts.damageTrigger && e.who === "eventPlayer") err(`who:"eventPlayer" lives only on damage triggers (S31)`);
    // S25 (ADR-088): the xPaid ref reads the announced X off the entering permanent — meaningless
    // anywhere but that permanent's own ETB trigger.
    if (!opts.xTrigger && JSON.stringify(e).includes('"ref":"xPaid"')) {
      err(`xPaid refs live only on the ENTERS_BATTLEFIELD trigger of a permanent with {X} in its cost (S25)`);
    }
    EFFECT_SHAPE[type](e, err);
    if (Number.isInteger(e.target) && ((e.target as number) < 0 || (e.target as number) >= nTargets)) {
      err(`effect target index ${e.target} out of bounds (targets: ${nTargets})`);
    }
    // ADR-076: `if` clause — a condition on a target's current characteristics.
    if (e.if !== undefined) {
      const c = e.if;
      if (!isRecord(c) || !Number.isInteger(c.target) || (c.target as number) < 0 || (c.target as number) >= nTargets) err(`effect "if" needs a valid target index`);
      else if (c.subtype === undefined && c.cardType === undefined && c.powerAtLeast === undefined && c.nonbasic === undefined) err(`effect "if" needs subtype, cardType, powerAtLeast or nonbasic`);
      else if (c.nonbasic !== undefined && c.nonbasic !== true) err(`effect "if": nonbasic must be true when present (R-123)`);
      else if (c.powerAtLeast !== undefined && !Number.isInteger(c.powerAtLeast)) err(`effect "if": powerAtLeast must be an integer`); // R-112
      else if (c.cardType !== undefined && !CARD_TYPES.includes(c.cardType as CardType)) err(`effect "if": unknown cardType ${c.cardType}`);
    }
    if (!opts.isStatic && !IMPLEMENTED_EFFECT_TYPES.has(type)) {
      warnings.push(`${cardId}: uses effect "${type}" which has no resolver yet (will throw NotImplemented if resolved)`);
    }
  }
}

/** Narrowing cast after validation; call only when validateCard returned no errors. */
/** Normalise a validated raw card into a CardDef. A5: `cycling` compiles into a hand-zone
 * ability {cost, discardSelf; draw 1} appended to `abilities` — the engine never sees the keyword. */
export function asCardDef(raw: unknown): CardDef {
  const def = raw as CardDef;
  if (def.cycling) {
    // S36 (R-096): typed cycling searches for the named card type to hand (revealed, CR 701.19.4) instead of drawing.
    const cycling: ActivatedAbilityDef = {
      kind: "activated",
      zone: "hand",
      cost: { mana: def.cycling, discardSelf: true },
      effects: def.cyclingSearch ? [{ type: "searchLibrary", predicate: def.cyclingSearch, to: "hand" }] : [{ type: "draw", count: 1, who: "you" }],
    };
    return { ...def, abilities: [...(def.abilities ?? []), cycling] };
  }
  return def;
}

export type { TargetSpec };
