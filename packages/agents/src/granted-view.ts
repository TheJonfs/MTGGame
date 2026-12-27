import type { ActivatedAbilityDef, AbilityDef, CardDef, Effect, Keyword, ValueRef } from "@shandalar/cards";
import type { GameView } from "@shandalar/engine";

/**
 * S22 (A10 word 8): the VIEW-side mirror of the engine's abilitiesOf — agents receive
 * `activateAbility` actions whose abilityIndex runs over the virtual list (printed abilities
 * followed by granted ones, in battlefield order of the granting permanents). Every agent-side
 * `def.abilities[abilityIndex]` lookup must use this instead, or granted abilities (the Stoker's
 * cycling, the Felidar's tapper) mis-resolve and slip past their pins (pin 13 rides on it).
 *
 * Post-S77 (the basic-land cycle: "as long as you control two or more basic Mountains, this creature has … '{R}: …'"): a
 * conditional grant is read by its condition when it counts permanents; any other condition is taken as holding.
 */
export function viewAbilityAt(view: GameView, defs: Map<string, CardDef>, objectId: string, index: number): AbilityDef | undefined {
  const onBf = view.battlefield.find((o) => o.id === objectId);
  const inHand = view.hand.find((c) => c.objectId === objectId);
  const inGy = view.graveyardObjects.flatMap((g) => g).find((c) => c.objectId === objectId);
  const cardId = onBf?.cardId ?? inHand?.cardId ?? inGy?.cardId;
  const def = cardId ? defs.get(cardId) : undefined;
  if (!def) return undefined;
  const printed = def.abilities ?? [];
  if (index < printed.length) return printed[index];
  if (!onBf && !inHand) return undefined; // grants reach only hand and battlefield

  let k = index - printed.length;
  for (const src of view.battlefield) {
    const sdef = defs.get(src.cardId);
    for (const ab of sdef?.abilities ?? []) {
      if (ab.kind !== "static" || !conditionHolds(view, defs, src, ab.condition)) continue;
      for (const e of ab.effects as Effect[]) {
        if (e.type !== "grantAbility") continue;
        let applies = false;
        if (e.zone === "hand") {
          // The static controller's whole hand; the view only shows OUR hand, and the engine only
          // enumerates our actions — so a hand grant applies when the granter is ours.
          applies = !!inHand && src.controller === view.you && (!e.cardType || def.types.includes(e.cardType));
        } else if (e.zone === "battlefield" && onBf) {
          applies = battlefieldScopeIncludes(view, defs, src, e, onBf);
        }
        if (applies) {
          if (k === 0) return grantedActivated(e.ability, e.zone);
          k -= 1;
        }
      }
    }
  }
  return undefined;
}

/** The engine's staticActive for a COUNT condition, on what the view shows (printed types and subtypes). */
export function conditionHolds(view: GameView, defs: Map<string, CardDef>, src: GameView["battlefield"][number], c: { value: ValueRef; atLeast?: number; atMost?: number } | undefined): boolean {
  if (!c || c.value.ref !== "count" || c.value.predicate.attacking) return true;
  const p = c.value.predicate, who = p.controller ?? "you";
  const n = view.battlefield.filter((o) => {
    const d = defs.get(o.cardId);
    return !!d && (who === "any" || (o.controller === src.controller) === (who === "you")) && !(p.other && o.id === src.id)
      && (!p.cardType || d.types.includes(p.cardType)) && (!p.subtype || !!d.subtypes?.includes(p.subtype)) && (!p.basic || !!d.supertypes?.includes("Basic"));
  }).length;
  return c.atMost !== undefined ? n <= c.atMost : n >= (c.atLeast ?? 0);
}

function battlefieldScopeIncludes(
  view: GameView,
  defs: Map<string, CardDef>,
  src: GameView["battlefield"][number],
  e: { scope?: string; withKeyword?: Keyword; cardType?: string },
  target: GameView["battlefield"][number],
): boolean {
  const tdef = defs.get(target.cardId);
  if (!tdef) return false;
  if (e.cardType && !tdef.types.includes(e.cardType as never)) return false;
  if (e.withKeyword && !target.keywords.includes(e.withKeyword)) return false;
  switch (e.scope) {
    case "creaturesYouControl":
      return target.controller === src.controller && tdef.types.includes("Creature");
    case "creaturesYouDontControl":
      return target.controller !== src.controller && tdef.types.includes("Creature");
    case "laws":
      return tdef.law === true;
    case "allPermanents":
      return true;
    case "permanentsYouControl":
      return target.controller === src.controller;
    case "allCreatures":
      return tdef.types.includes("Creature");
    case "self":
      return target.id === src.id;
    // Book 201 (post-S77, Frontier Outpost): an Aura's grant to what it enchants. Without this the pilot could not read the
    // ability at all — it fired it blind in its own upkeep, a third of the counters at the opponent's creatures.
    case "attached":
      return src.attachedTo === target.id;
    default:
      return false;
  }
}

function grantedActivated(a: ActivatedAbilityDef, zone: "hand" | "battlefield"): ActivatedAbilityDef {
  return a.zone === zone ? a : { ...a, zone };
}
