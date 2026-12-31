import {
  COLORS,
  MANA_SYMBOLS,
  isManaAbility,
  parseManaCost,
  parseManaProduction,
  type Color,
  type ManaCost,
  type ManaSymbol,
  isChoiceManaAbility,
} from "@shandalar/cards";
import type { EngineCtx } from "./ctx.js";
import { characteristics } from "./characteristics.js";
import { getObject, type PlayerId } from "./state.js";

/**
 * Mana + auto-pay (ADR-004, amended). A cast is enumerated as legal when
 * floating mana plus untapped producers can cover the cost; executing the
 * cast taps producers deterministically (battlefield order) and pays
 * automatically. Explicit tapForMana actions also exist; both paths meet here.
 *
 * Colorless {C} (S3, Mind Stone): a distinct pool slot that pays generic
 * costs but never colored ones. Auto-pay spends {C} on generic first —
 * deterministic and never worse than spending a color.
 *
 * Known simplification (R-006): feasibility assumes each producer makes
 * exactly one symbol per activation (true for all current pool cards).
 *
 * S20 (ADR-004 second amendment — the payment solver): multi-color producers
 * (duals: two plain tap abilities on one land) are handled by PIP-TO-PRODUCER
 * ASSIGNMENT — colored pips are matched to producers by Kuhn's augmenting-path
 * matching (instances ≤ ~7 pips × ~15 producers), generic fills from what's
 * left. The old per-color counting admitted Hall violations the moment one
 * producer counted in two buckets ({W}{U} against Tundra + Swamp "passed").
 * Determinism: pips in WUBRG order, producers tried mono-first then
 * battlefield order — same state, same assignment, replay-stable.
 */

/** Symbols a permanent's mana abilities can produce right now (untapped only;
 * a summoning-sick creature without haste can't pay {T} — CR 302.6 / 602.5g,
 * ADR-070: Llanowar Elves). Lands never needed the gate. */
export function producibleSymbols(ctx: EngineCtx, objectId: string): ManaSymbol[] {
  const obj = getObject(ctx.state, objectId);
  if (obj.zone !== "battlefield" || obj.tapped) return [];
  const def = ctx.defs.def(obj.cardId);
  const sickCreature = obj.summoningSick && def.types.includes("Creature") && !characteristics(ctx, objectId).keywords.has("haste");
  const out: ManaSymbol[] = [];
  for (const ability of def.abilities ?? []) {
    if (!isManaAbility(ability) || ability.kind !== "activated") continue;
    if (ability.cost.tap && sickCreature) continue;
    // ADR-068 Amendment 2: choice-bearing / sacrifice-cost mana abilities
    // (Lotus) are never auto-paid or bare-tapped — activated deliberately.
    if (isChoiceManaAbility(ability)) continue;
    for (const e of ability.effects) {
      if (e.type !== "addMana" || !e.mana) continue;
      for (const sym of parseManaProduction(e.mana)) out.push(sym.symbol);
    }
  }
  return out;
}

/** Post-S80 (R-145, Molten Tide): the additional mana `player` gets for tapping this permanent for mana this turn — a
 * triggered mana ability, so it is there at once (CR 605.4a). Each resolution adds its own. The subtype is the printed
 * one: a Taiga is a Mountain, whichever colour it is tapped for. */
export function tapBonusSymbols(ctx: EngineCtx, cardId: string, player: PlayerId): ManaSymbol[] {
  const bonuses = ctx.state.tapManaBonuses;
  if (!bonuses?.length) return [];
  const subtypes = ctx.defs.def(cardId).subtypes ?? [];
  return bonuses.filter((b) => b.player === player && subtypes.includes(b.subtype)).flatMap((b) => parseManaProduction(b.mana).map((s) => s.symbol));
}

/** Untapped producers in auto-pay order: lands and other non-creatures first
 * (battlefield order within each group), creature producers LAST — auto-pay
 * spends a Llanowar Elves only when nothing else can pay, so the body stays
 * untapped to attack/block; manual tapping can still choose it (S16, Chris). */
function untappedProducers(ctx: EngineCtx, player: PlayerId): { id: string; symbols: ManaSymbol[]; creature: boolean }[] {
  const all = ctx.state.battlefield
    .filter((id) => getObject(ctx.state, id).controller === player)
    .map((id) => ({ id, symbols: producibleSymbols(ctx, id), creature: ctx.defs.def(getObject(ctx.state, id).cardId).types.includes("Creature") }))
    .filter((p) => p.symbols.length > 0);
  return [...all.filter((p) => !p.creature), ...all.filter((p) => p.creature)];
}

export function totalCost(cost: ManaCost, x: number): { colored: Record<Color, number>; generic: number; hybrid: Color[][] } {
  return { colored: { ...cost.colored }, generic: cost.generic + cost.xCount * x, hybrid: cost.hybrid.map((h) => [...h]) };
}

/** S20 solver: a payment plan — which producers tap for which symbol, and what the pool covers. */
export interface PaymentPlan {
  /** Producer taps in execution order, each with its assigned symbol. */
  taps: { id: string; symbol: ManaSymbol }[];
  /** R-125: the colour each hybrid pip is paid with, in the cost's pip order. */
  hybrid: Color[];
}

/**
 * Pip-to-producer assignment (ADR-004 second amendment). Returns a deterministic
 * plan or null when infeasible. Pool mana pays colored pips first (exact color),
 * then generic; producers cover the rest via matching (colored) + any-symbol taps
 * (generic, non-creature and mono-color preferred).
 */
export function solvePayment(
  ctx: EngineCtx,
  player: PlayerId,
  cost: ManaCost,
  x = 0,
  excludeProducers: readonly string[] = [],
): PaymentPlan | null {
  if (ctx.state.tapManaBonuses?.some((b) => b.player === player)) return solveWithBonus(ctx, player, cost, x, excludeProducers); // R-145
  const pool = ctx.state.players[player].manaPool;
  const producers = untappedProducers(ctx, player).filter((p) => !excludeProducers.includes(p.id));
  const { colored, generic, hybrid } = totalCost(cost, x);

  // Colored pips not covered by floating mana, expanded to instances in WUBRG order — each pip is the colours it
  // accepts (one for a coloured pip). R-125: then the hybrid pips, each accepting either of its colours.
  const pips: Color[][] = [];
  for (const c of COLORS) {
    const need = Math.max(0, colored[c] - pool[c]);
    for (let i = 0; i < need; i++) pips.push([c]);
  }
  const firstHybrid = pips.length;
  for (const h of hybrid) pips.push(h);
  // R-125: floating mana left after the coloured pips joins the matching as one-mana sources, tried before any
  // producer — so a floating U is not spent on a {U/R} that a Mountain could pay while a {W/U} goes short.
  const poolAfterColored = { ...pool };
  for (const c of COLORS) poolAfterColored[c] -= Math.min(poolAfterColored[c], colored[c]);
  const poolUnits: { id: string; symbols: ManaSymbol[]; creature: boolean; pool: true }[] = [];
  if (hybrid.length) for (const c of COLORS) for (let i = 0; i < poolAfterColored[c]; i++) poolUnits.push({ id: `pool:${c}:${i}`, symbols: [c], creature: false, pool: true });
  const sources: { id: string; symbols: ManaSymbol[]; creature: boolean; pool?: true }[] = [...poolUnits, ...producers];

  // Kuhn's matching: pip index → producer index. For each pip, producers are tried
  // NON-CREATURES first (S20 playtest, Chris: never tap a body when a land can pay —
  // a dual land is spent before a Llanowar Elves), then mono-color first (save the
  // flexible ones), then battlefield order.
  const order = (cs: Color[]) =>
    sources
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => cs.some((c) => p.symbols.includes(c)))
      .sort((a, b) => Number(!a.p.pool) - Number(!b.p.pool) || Number(a.p.creature) - Number(b.p.creature) || new Set(a.p.symbols).size - new Set(b.p.symbols).size || a.i - b.i)
      .map(({ i }) => i);
  const matchOf: number[] = new Array(sources.length).fill(-1); // source → pip
  const tryAssign = (pip: number, seen: Set<number>): boolean => {
    for (const pi of order(pips[pip]!)) {
      if (seen.has(pi)) continue;
      seen.add(pi);
      if (matchOf[pi] === -1 || tryAssign(matchOf[pi]!, seen)) {
        matchOf[pi] = pip;
        return true;
      }
    }
    return false;
  };
  for (let pip = 0; pip < pips.length; pip++) {
    if (!tryAssign(pip, new Set())) return null;
  }

  // Generic: pool leftovers first, then untapped remaining producers — {C} producers, then
  // non-creatures (S20 playtest, Chris: keep-duals-free never outranks keep-bodies-untapped;
  // manual tapping remains the override), then fewest-symbols (keep duals free), then order.
  const matchedSources = new Set(matchOf.map((m, i) => (m !== -1 ? i : -1)).filter((i) => i >= 0));
  // the colour each pip is paid with: a source's first symbol the pip accepts
  const paidAs = (pip: number, si: number): Color => pips[pip]!.find((c) => sources[si]!.symbols.includes(c))!;
  const hybridColors: Color[] = hybrid.map(() => "W" as Color);
  matchOf.forEach((pip, si) => { if (pip >= firstHybrid) hybridColors[pip - firstHybrid] = paidAs(pip, si); });
  const poolLeft = { ...poolAfterColored };
  matchOf.forEach((pip, si) => { if (pip !== -1 && sources[si]!.pool) poolLeft[sources[si]!.symbols[0] as Color] -= 1; });
  const poolLeftTotal = MANA_SYMBOLS.reduce((n, s) => n + poolLeft[s], 0);
  let genericFromProducers = Math.max(0, generic - poolLeftTotal);
  const genericTaps: { i: number; symbol: ManaSymbol }[] = [];
  const free = sources
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => !p.pool && !matchedSources.has(i))
    .sort((a, b) => Number(b.p.symbols.includes("C")) - Number(a.p.symbols.includes("C")) || Number(a.p.creature) - Number(b.p.creature) || new Set(a.p.symbols).size - new Set(b.p.symbols).size || a.i - b.i);
  for (const { p, i } of free) {
    if (genericFromProducers <= 0) break;
    genericTaps.push({ i, symbol: p.symbols.includes("C") ? "C" : p.symbols[0]! });
    genericFromProducers -= 1;
  }
  if (genericFromProducers > 0) return null;

  // Execution order: colored taps in pip order, then generic taps.
  const taps: { id: string; symbol: ManaSymbol }[] = [];
  const byPip: { pip: number; producer: number }[] = [];
  matchOf.forEach((pip, producer) => { if (pip !== -1 && !sources[producer]!.pool) byPip.push({ pip, producer }); });
  byPip.sort((a, b) => a.pip - b.pip);
  for (const { pip, producer } of byPip) taps.push({ id: sources[producer]!.id, symbol: paidAs(pip, producer) });
  for (const t of genericTaps) taps.push({ id: sources[t.i]!.id, symbol: t.symbol });
  return { taps, hybrid: hybridColors };
}

/**
 * R-145: the same assignment when a tap can make more than one mana. Each producer is a MAIN unit (one of its symbols) and
 * one BONUS unit per additional symbol; using any of them taps the producer, and what is not used floats. Feasibility is
 * the matching over every unit plus the count for generic, so no payable cost is refused. To leave less mana floating it
 * prefers, in order, units of a producer already tapped, then (while two or more mana are wanted) producers with a bonus,
 * then the plain solver's own order. Separate from `solvePayment` so every board without such an effect pays as it
 * always did (saved games replay).
 */
function solveWithBonus(ctx: EngineCtx, player: PlayerId, cost: ManaCost, x: number, excludeProducers: readonly string[]): PaymentPlan | null {
  const pool = ctx.state.players[player].manaPool;
  const { colored, generic, hybrid } = totalCost(cost, x);
  type Unit = { id: string; symbols: ManaSymbol[]; kind: "pool" | "main" | "bonus"; creature: boolean; bonus: number; i: number };
  const units: Unit[] = [];
  const poolLeft = { ...pool };
  const pips: Color[][] = [];
  for (const c of COLORS) {
    const fromPool = Math.min(poolLeft[c], colored[c]);
    poolLeft[c] -= fromPool;
    for (let i = fromPool; i < colored[c]; i++) pips.push([c]);
  }
  const firstHybrid = pips.length;
  for (const h of hybrid) pips.push(h);
  for (const s of MANA_SYMBOLS) for (let i = 0; i < poolLeft[s]; i++) units.push({ id: `pool:${s}:${i}`, symbols: [s], kind: "pool", creature: false, bonus: 0, i: units.length });
  for (const p of untappedProducers(ctx, player)) {
    if (excludeProducers.includes(p.id)) continue;
    const extra = tapBonusSymbols(ctx, getObject(ctx.state, p.id).cardId, player);
    units.push({ id: p.id, symbols: p.symbols, kind: "main", creature: p.creature, bonus: extra.length, i: units.length });
    for (const s of extra) units.push({ id: p.id, symbols: [s], kind: "bonus", creature: p.creature, bonus: extra.length, i: units.length });
  }
  const matchOf: number[] = units.map(() => -1); // unit → pip
  const tapped = () => new Set(units.filter((u, i) => u.kind !== "pool" && matchOf[i] !== -1).map((u) => u.id));
  const wanted = pips.length + generic;
  const better = (used: ReadonlySet<string>, many: boolean) => (a: Unit, b: Unit) =>
    Number(a.kind !== "pool") - Number(b.kind !== "pool") || Number(!used.has(a.id)) - Number(!used.has(b.id)) || Number(a.creature) - Number(b.creature)
    || (many ? b.bonus - a.bonus : a.bonus - b.bonus) || new Set(a.symbols).size - new Set(b.symbols).size || a.i - b.i;
  const assign = (pip: number, seen: Set<number>): boolean => {
    const used = tapped();
    for (const u of units.filter((v) => pips[pip]!.some((c) => v.symbols.includes(c))).sort(better(used, wanted - pip >= 2))) {
      if (seen.has(u.i)) continue;
      seen.add(u.i);
      if (matchOf[u.i] === -1 || assign(matchOf[u.i]!, seen)) { matchOf[u.i] = pip; return true; }
    }
    return false;
  };
  for (let pip = 0; pip < pips.length; pip++) if (!assign(pip, new Set())) return null;

  const paidAs = (u: Unit): Color => pips[matchOf[u.i]!]!.find((c) => u.symbols.includes(c))!;
  const hybridColors: Color[] = hybrid.map(() => "W" as Color);
  for (const u of units) if (matchOf[u.i]! >= firstHybrid) hybridColors[matchOf[u.i]! - firstHybrid] = paidAs(u);

  // Generic: what floats or will float from the producers already tapped, then further producers.
  const chosen = new Map<string, ManaSymbol | null>(); // producer → its main unit's symbol, null while free
  for (const u of [...units].sort((a, b) => matchOf[a.i]! - matchOf[b.i]!)) if (u.kind !== "pool" && matchOf[u.i] !== -1) {
    if (u.kind === "main") chosen.set(u.id, paidAs(u));
    else if (!chosen.has(u.id)) chosen.set(u.id, null);
  }
  let owed = generic - units.filter((u) => matchOf[u.i] === -1 && (u.kind === "pool" || chosen.has(u.id))).length;
  while (owed > 0) {
    const next = units.filter((u) => u.kind === "main" && !chosen.has(u.id)).sort(better(new Set(), owed >= 2))[0];
    if (!next) return null;
    chosen.set(next.id, null);
    owed -= 1 + next.bonus;
  }
  const mainOf = (id: string) => units.find((u) => u.id === id && u.kind === "main")!;
  return { taps: [...chosen].map(([id, symbol]) => ({ id, symbol: symbol ?? (mainOf(id).symbols.includes("C") ? "C" : mainOf(id).symbols[0]!) })), hybrid: hybridColors };
}

/**
 * Can `player` pay `cost` using floating mana plus untapped producers?
 * `excludeProducers`: objects whose mana can't help — e.g. the ability's own
 * source when {T} is part of the cost being paid (it can't tap twice).
 */
export function canPay(
  ctx: EngineCtx,
  player: PlayerId,
  cost: ManaCost,
  x = 0,
  excludeProducers: readonly string[] = [],
): boolean {
  return solvePayment(ctx, player, cost, x, excludeProducers) !== null;
}

/** S25 r3 (Chris: cancel mid-cast left the land tapped): the manual-tap TAKEBACK — reverse a
 * tapForMana while its produced mana still floats. NOT a game event: no UNTAPPED emission (the
 * Warden's law must not collect a takeback) and no trigger contact; it is the UI un-doing a
 * non-stack convenience action, logged and replay-clean like any action. Legality: a tapped
 * mana producer of yours, not a declared attacker, whose chosen ability's whole production is
 * still in your pool. */
export function untapForMana(ctx: EngineCtx, objectId: string, symbol?: ManaSymbol): void {
  const obj = getObject(ctx.state, objectId);
  if (!obj.tapped) throw new Error(`${obj.cardId} is not tapped`);
  if (ctx.state.combat.attackers.includes(objectId)) throw new Error("a declared attacker cannot take back a tap");
  const abilities = (ctx.defs.def(obj.cardId).abilities ?? []).filter((a) => isManaAbility(a) && !isChoiceManaAbility(a));
  const ability = symbol === undefined
    ? abilities[0]
    : abilities.find((a) => a.kind === "activated" && a.effects.some((e) => e.type === "addMana" && !!e.mana && parseManaProduction(e.mana).some((m) => m.symbol === symbol))) ?? abilities[0];
  if (!ability || ability.kind !== "activated" || !ability.cost.tap) throw new Error(`${obj.cardId} has no tap-cost mana ability to take back`);
  const pool = ctx.state.players[obj.controller].manaPool;
  const produced: ManaSymbol[] = [];
  for (const e of ability.effects) if (e.type === "addMana" && e.mana) for (const sym of parseManaProduction(e.mana)) produced.push(sym.symbol);
  produced.push(...tapBonusSymbols(ctx, obj.cardId, obj.controller)); // R-145
  const need: Partial<Record<ManaSymbol, number>> = {};
  for (const sym of produced) need[sym] = (need[sym] ?? 0) + 1;
  for (const [sym, n] of Object.entries(need)) {
    if (pool[sym as ManaSymbol] < (n as number)) throw new Error(`the ${sym} this tap floated is already spent`);
  }
  for (const [sym, n] of Object.entries(need)) pool[sym as ManaSymbol] -= n as number;
  obj.tapped = false;
}

/** Execute one mana ability of a permanent (non-stack action, CR 605).
 * S20: `symbol` picks WHICH plain mana ability on a multi-ability producer (duals carry two);
 * omitted = the first (every pre-S20 log replays unchanged). */
export function tapForMana(ctx: EngineCtx, objectId: string, symbol?: ManaSymbol): void {
  const obj = getObject(ctx.state, objectId);
  const abilities = (ctx.defs.def(obj.cardId).abilities ?? []).filter((a) => isManaAbility(a) && !isChoiceManaAbility(a));
  const ability = symbol === undefined
    ? abilities[0]
    : abilities.find((a) => a.kind === "activated" && a.effects.some((e) => e.type === "addMana" && !!e.mana && parseManaProduction(e.mana).some((m) => m.symbol === symbol))) ?? abilities[0];
  if (!ability || ability.kind !== "activated") throw new Error(`${obj.cardId} has no mana ability`);
  if (ability.cost.tap) {
    if (obj.tapped) throw new Error(`${obj.cardId} is already tapped`);
    if (obj.summoningSick && ctx.defs.def(obj.cardId).types.includes("Creature") && !characteristics(ctx, objectId).keywords.has("haste")) {
      throw new Error(`${obj.cardId} is summoning sick (CR 302.6)`);
    }
    obj.tapped = true;
    ctx.bus.emit("TAPPED", { objectId });
  }
  const pool = ctx.state.players[obj.controller].manaPool;
  for (const e of ability.effects) {
    if (e.type !== "addMana" || !e.mana) continue;
    for (const sym of parseManaProduction(e.mana)) pool[sym.symbol] += 1;
  }
  if (ability.cost.tap) for (const s of tapBonusSymbols(ctx, obj.cardId, obj.controller)) pool[s] += 1; // R-145
}

/**
 * Pay a cost: tap producers as needed (deterministic battlefield order,
 * colored shortfalls first), then deduct from the pool — colored exactly,
 * generic from {C} first, then WUBRG order. Throws if infeasible — callers
 * must have checked canPay (the enumerator guarantees it).
 */
export function autoPay(ctx: EngineCtx, player: PlayerId, cost: ManaCost, x = 0): void {
  const pool = ctx.state.players[player].manaPool;
  const { colored, generic } = totalCost(cost, x);

  // S20: the solver picks the taps (and each tap's symbol — a dual taps for its ASSIGNED color).
  const plan = solvePayment(ctx, player, cost, x);
  if (!plan) throw new Error("autoPay: infeasible (caller must check canPay)");
  for (const t of plan.taps) tapForMana(ctx, t.id, t.symbol);
  // 3. Deduct colored.
  for (const c of COLORS) {
    if (pool[c] < colored[c]) throw new Error(`autoPay: pool underflow on ${c}`);
    pool[c] -= colored[c];
  }
  // 3b. R-125: deduct each hybrid pip in the colour the solver paid it with.
  for (const c of plan.hybrid) {
    if (pool[c] < 1) throw new Error(`autoPay: pool underflow on hybrid ${c}`);
    pool[c] -= 1;
  }
  // 4. Deduct generic: {C} first (it can pay nothing else), then WUBRG order.
  let remaining = generic;
  for (const s of ["C", ...COLORS] as ManaSymbol[]) {
    const take = Math.min(remaining, pool[s]);
    pool[s] -= take;
    remaining -= take;
  }
  if (remaining > 0) throw new Error(`autoPay: pool underflow on generic`);
}

export function emptyManaPools(ctx: EngineCtx): void {
  for (const p of ctx.state.players) {
    for (const s of MANA_SYMBOLS) p.manaPool[s] = 0;
  }
}

export function costOf(ctx: EngineCtx, cardId: string): ManaCost {
  return parseManaCost(ctx.defs.def(cardId).manaCost);
}
