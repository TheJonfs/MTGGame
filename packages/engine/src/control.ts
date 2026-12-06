import type { EngineCtx } from "./ctx.js";
import { getObject } from "./state.js";
import { isCreature } from "./characteristics.js";
import { evaluateValueRef, isStackOnlyRef } from "./effect-context.js";

/**
 * Control layer (ADR-003 slot, ADR-033). Effective control = baseController
 * overridden by control-changing statics ("You control enchanted creature" —
 * Control Magic) and by resolved control effects, in one timestamp order, the latest winning. The result is written
 * back to `obj.controller` so every existing "you control" reader stays a
 * plain field read.
 *
 * Runs at the top of every SBA pass — i.e. before any player would receive
 * priority — so a control change or reversion is never observable stale.
 * A change (either direction) sets summoning sickness for the new controller
 * (CR 302.6).
 */
export function syncControl(ctx: EngineCtx): boolean {
  const state = ctx.state;
  let changed = false;

  for (const id of state.battlefield) {
    const obj = getObject(state, id);
    let effective = obj.baseController;

    // Post-S74 (R-087 made exact; CR 613.7): the control Auras and the resolved control effects (a threaten, an
    // exchange) apply in ONE timestamp order, the latest winning. An Aura stands at the moment it became attached
    // (`attachedAt`; an object from before that field sorts first, as the old code read it). Until Correspondence
    // every resolved effect ended with the turn and "resolved always outranks an Aura" only delayed a Control
    // Magic; an indefinite exchange made it never bite (Chris's report, 2026-12-05).
    const layer: { at: number; apply: () => void }[] = [];
    for (const srcId of state.battlefield) {
      const src = getObject(state, srcId);
      if (src.attachedTo !== id) continue;
      for (const ability of ctx.defs.def(src.cardId).abilities ?? []) {
        if (ability.kind !== "static") continue;
        for (const e of ability.effects) {
          if (e.type !== "gainControl" || e.scope !== "attached") continue;
          layer.push({ at: src.attachedAt ?? 0, apply: () => {
            // S56 (R-105, Protocol — "you control enchanted creature as long as its power would be 0 or less if you didn't control it"): a
            // conditional control static is read with the creature under the control it would have WITHOUT this
            // Aura (the control so far), so the answer does not depend on itself — our own anthem on a creature we
            // took does not hand it back, and no pair of effects can pass it to and fro within one check.
            if (ability.condition) {
              const c = ability.condition, held = obj.controller;
              obj.controller = effective;
              const n = isStackOnlyRef(c.value) ? 0 : evaluateValueRef(ctx, c.value, src.controller, srcId);
              obj.controller = held;
              if (!(c.atMost !== undefined ? n <= c.atMost : n >= (c.atLeast ?? 0))) return;
            }
            effective = src.controller;
          } });
        }
      }
    }
    for (const ce of state.continuousEffects) {
      if (ce.kind === "gainControl" && ce.objectId === id && ce.controller !== undefined) layer.push({ at: ce.timestamp, apply: () => { effective = ce.controller!; } });
    }
    // A stable sort: equal stamps keep the order above (battlefield order for the Auras, then the resolved effects).
    for (const l of layer.map((x, k) => ({ ...x, k })).sort((a, b) => a.at - b.at || a.k - b.k)) l.apply();

    if (effective !== obj.controller) {
      obj.controller = effective;
      if (isCreature(ctx, id)) obj.summoningSick = true; // 302.6, both steal and reversion
      changed = true;
    }
  }
  return changed;
}
