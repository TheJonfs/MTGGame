/** Post-S53 (card-test) / S56 (open:rr --swap): a card under test with fields overridden — never written to data/cards. */
import type { CardDef } from "@shandalar/cards";

/** A variant's card: an existing def with fields overridden, under the spec as its id. */
export function variantDef(spec: string, cards: Map<string, CardDef>): CardDef {
  const [id, ...mods] = spec.split("~");
  const d = cards.get(id!); if (!d) throw new Error(`card-test: no card ${id}`);
  if (!mods.length) return d;
  const out: CardDef = { ...d, id: spec };
  for (const m of mods) {
    if (m === "copy") continue;
    const [k, v = ""] = m.split("=");
    if (k === "cost") out.manaCost = v;
    // Post-S71a (Correspondence: instant or sorcery): `~type=Sorcery` sets the card types
    else if (k === "type") out.types = v.split("+") as typeof out.types;
    // Post-S70 (the Mountain ritual's rider): Mountaincycling at that cost, compiled as the loader compiles typed cycling
    else if (k === "mcycle") out.abilities = [...(out.abilities ?? d.abilities ?? []), { kind: "activated", zone: "hand", cost: { mana: v, discardSelf: true }, effects: [{ type: "searchLibrary", predicate: "subtype:Mountain", to: "hand" }] }];
    // Post-S77 (Chris's Frontier Outpost): the SECOND mode of an ability an Aura gives its host — `omode=life1` / `life2`
    // (you gain that much life), `omode=none` (the first mode alone: the ability is no longer modal)
    else if (k === "omode") out.abilities = (d.abilities ?? []).map((a) => (a.kind !== "static" ? a : { ...a, effects: a.effects.map((e) => {
      if (e.type !== "grantAbility" || !e.ability.modes || e.ability.modes.length < 2) return e;
      const [first] = e.ability.modes as [NonNullable<typeof e.ability.modes>[number], ...unknown[]];
      if (v === "none") { const { modes: _m, ...rest } = e.ability; return { ...e, ability: { ...rest, ...(first.targets ? { targets: first.targets } : {}), effects: first.effects } }; }
      const life = /^life(\d+)$/.exec(v); if (!life) throw new Error(`card-test: omode=${v} (life<N> or none)`);
      return { ...e, ability: { ...e.ability, modes: [first, { label: `You gain ${life[1]} life`, effects: [{ type: "gainLife" as const, amount: Number(life[1]), who: "you" as const }] }] } };
    }) })) as NonNullable<typeof out.abilities>;
    else if (k === "pt") { const [p = 0, t = 0] = v.split("/").map(Number); (out as { power?: number }).power = p; (out as { toughness?: number }).toughness = t; }
    else if (k === "kw") (out as { keywords?: string[] }).keywords = v ? v.split("+") : [];
    // S56 (Protocol's sensitivity): the power an Aura takes from the enchanted creature
    else if (k === "shrink") out.abilities = (d.abilities ?? []).map((a) => (a.kind === "static" ? { ...a, effects: a.effects.map((e) => (e.type === "modifyPT" && e.scope === "attached" ? { ...e, power: -Number(v) } : e)) } : a));
    // Post-S58 (Reaper's Forerunner's matrix): "choose two" — a modal trigger's modes replaced by every pair of them. A
    // mode that reads `who: "target"` (the first target) goes first in its pair; the other's target indices move up.
    else if (k === "modes" && v === "2") out.abilities = (d.abilities ?? []).map((a) => {
      if (a.kind !== "triggered" || !a.modes || a.modes.length < 2) return a;
      const first = (m: (typeof a.modes)[number]) => (m.effects.some((e) => "who" in e && e.who === "target") ? 0 : 1);
      const pairs = a.modes.flatMap((x, i) => a.modes!.slice(i + 1).map((y) => {
        const [p, q] = first(x) <= first(y) ? [x, y] : [y, x], shift = (p.targets ?? []).length;
        return { label: `${p.label}; ${q.label}`, targets: [...(p.targets ?? []), ...(q.targets ?? [])], effects: [...p.effects, ...q.effects.map((e) => ("target" in e && typeof e.target === "number" ? { ...e, target: e.target + shift } : e))] };
      }));
      return { ...a, modes: pairs.map((m) => (m.targets.length ? m : { label: m.label, effects: m.effects })) } as typeof a;
    });
    // S70 (the High Grounds' corners, ADR-182): the STUDY ability — the last activated ability with an effect beyond
    // mana — at another cost (`acost={3}{R}{W}`), or another size (`n=3`: its damage and life gained, its mill, its
    // copies; a search's count is not touched, nor a damage that rides a search — Burnfallow's ping is `ping=2`).
    // S78 (Primal of the Mountains, concern 165): the mana cost of the activated ability a static ability GIVES its own card — `gcost={1}{R}`
    else if (k === "gcost") {
      let met = 0;
      out.abilities = (out.abilities ?? d.abilities ?? []).map((a) => (a.kind !== "static" ? a : { ...a, effects: a.effects.map((e) => {
        if (e.type !== "grantAbility" || e.scope !== "self") return e;
        met++; return { ...e, ability: { ...e.ability, cost: { ...e.ability.cost, mana: v } } };
      }) })) as NonNullable<typeof out.abilities>;
      if (!met) throw new Error(`card-test: ${id} gives itself no ability for gcost`);
    }
    else if (k === "acost" || k === "n" || k === "ping") {
      const abil = [...(out.abilities ?? d.abilities ?? [])];
      const at = abil.map((a, i) => (a.kind === "activated" && a.effects.some((e) => e.type !== "addMana") ? i : -1)).filter((i) => i >= 0).pop();
      if (at === undefined) throw new Error(`card-test: ${id} has no study ability for ${k}`);
      const a = abil[at] as Extract<(typeof abil)[number], { kind: "activated" }>;
      const searches = a.effects.some((e) => e.type === "searchLibrary");
      if (k === "acost") abil[at] = { ...a, cost: { ...a.cost, mana: v } };
      else abil[at] = { ...a, effects: a.effects.map((e) => {
        const n = Number(v);
        if (k === "ping") return e.type === "damage" ? { ...e, amount: n } : e;
        if (e.type === "damage" && !searches) return { ...e, amount: n };
        if (e.type === "gainLife" && typeof e.amount === "number") return { ...e, amount: n };
        if (e.type === "mill" && typeof e.count === "number") return { ...e, count: n };
        if (e.type === "copyToken") return { ...e, count: n };
        return e;
      }) };
      out.abilities = abil;
    }
    // Post-S72 (book 175, the Order Druid's study): the search's find narrowed — `search=mono` (that colour alone), `search=mv5`
    // (mana value 5 or less), `search=any` (any creature card, the colour dropped)
    else if (k === "search") out.abilities = (out.abilities ?? d.abilities ?? []).map((a) => (a.kind !== "activated" ? a : { ...a, effects: a.effects.map((e) => {
      if (e.type !== "searchLibrary") return e;
      if (v === "mono") return { ...e, monocolored: true as const };
      if (v === "any") { const { color: _c, ...rest } = e; return rest; }
      if (/^mv\d+$/.test(v)) return { ...e, manaValueAtMost: Number(v.slice(2)) };
      throw new Error(`card-test: search=${v}?`);
    }) }));
    else throw new Error(`card-test: unknown modifier ${m}`);
  }
  return out;
}
