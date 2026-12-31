import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { validateCard, type CardDef } from "@shandalar/cards";
import { runMatch, type Action, type ActionRequest, type Agent, type GameView, type MatchSpec, type Modifier } from "@shandalar/engine";

/**
 * Post-S80 — Chris's one-colour five (2026-12-31): Marshal of the Pure (R-142, the colour of an observed attacker or
 * blocker and "each other"), Bribery (R-143, the opponent's library searched), Gaea's Touch (R-144, a land put from hand,
 * once each turn), Molten Tide (R-145, the turn's triggered mana ability), Nightmare (no new word).
 */
const cards: Map<string, CardDef> = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../../data/cards")).cards;
const perm = (player: 0 | 1, cardId: string): Modifier => ({ type: "permanentOnBattlefield", player, cardId });
const many = (n: number, id: string, player: 0 | 1 = 0) => Array.from({ length: n }, () => perm(player, id));
const hand = (cardId: string, player: 0 | 1 = 0): Modifier => ({ type: "signatureToHand", player, cardId });
type Rule = (v: GameView, r: ActionRequest) => Action | undefined;
const pass = (r: ActionRequest) => r.actions.find((a) => a.type === "pass") ?? r.actions[0]!;
/** The first rule that has an answer answers; else pass (or the first option). */
const agent = (...rules: Rule[]): Agent => ({ chooseAction: async (v, r) => { for (const f of rules) { const a = f(v, r); if (a) return a; } return pass(r); } });
const attack: Rule = (_v, r) => r.actions.find((a) => a.type === "declareAttacker");
const attackBut = (stay: string): Rule => (v, r) => r.actions.find((a) => a.type === "declareAttacker" && v.battlefield.find((b) => b.id === a.objectId)!.cardId !== stay);
const block: Rule = (_v, r) => r.actions.find((a) => a.type === "declareBlocker");
const cast = (id: string, when: (v: GameView) => boolean = () => true): Rule => (v, r) => (when(v) ? r.actions.filter((a) => a.type === "castSpell" && v.hand.find((h) => h.objectId === a.objectId)?.cardId === id).at(-1) : undefined);
const cardIs = (v: GameView, id: string, card: string) => v.battlefield.find((b) => b.id === id)?.cardId === card;
type Final = { objects: Record<string, { cardId: string; controller: number; owner: number; tapped: boolean }>; battlefield: string[]; players: { life: number; hand: string[]; graveyard: string[]; library: string[]; landsPlayedThisTurn: number }[]; tapManaBonuses?: unknown };
async function play(mods: Modifier[], agents: [Agent, Agent], decks: [string, string] = ["shock", "shock"], maxTurns = 1) {
  const seen: { v: GameView; r: ActionRequest }[] = [];
  const watch = (a: Agent): Agent => ({ chooseAction: async (v, r) => { seen.push({ v, r }); return a.chooseAction(v, r); } });
  // sixty of one card, with one copy of each card a `hand` modifier asks for among them
  const list = (p: 0 | 1) => { const s = mods.flatMap((m) => (m.type === "signatureToHand" && m.player === p ? [m.cardId] : [])); return [{ cardId: decks[p], count: 60 - s.length }, ...s.map((cardId) => ({ cardId, count: 1 }))]; };
  const res = await runMatch({ seed: 41, players: [{ name: "a", decklist: list(0), agent: "x" }, { name: "b", decklist: list(1), agent: "x" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns, startingPlayer: 0 } as MatchSpec["rules"], modifiers: mods }, cards, [watch(agents[0]), watch(agents[1])]);
  const f = JSON.parse(res.finalStateSerialized) as Final;
  const on = (id: string, who?: number) => f.battlefield.filter((o) => f.objects[o]!.cardId === id && (who === undefined || f.objects[o]!.controller === who)).length;
  return { f, seen, on, life: f.players.map((p) => p.life), yard: f.players.map((p) => p.graveyard.map((o) => f.objects[o]!.cardId)) };
}

describe("post-S80 — the one-colour five", () => {
  it("the five are valid, with their costs and tiers", () => {
    for (const [id, cost, tier] of [["marshal_of_the_pure", "{W}{W}{W}", 3], ["bribery", "{3}{U}{U}", 3], ["nightmare", "{5}{B}", 2], ["molten_tide", "{R}", 1], ["gaeas_touch", "{G}{G}", 1]] as const) {
      const d = cards.get(id)!; expect(validateCard(d).errors).toEqual([]); expect([d.manaCost, d.shopTier]).toEqual([cost, tier]);
    }
    const m = cards.get("marshal_of_the_pure")!;
    expect(validateCard({ ...m, abilities: [{ ...(m.abilities![0] as object), event: "UPKEEP" }] } as unknown as CardDef).errors.join()).toMatch(/condition color lives only/);
  });

  describe("Marshal of the Pure (R-142)", () => {
    const M = "marshal_of_the_pure";
    it("three white attackers get +2/+0 each; the Marshal alone gets nothing", async () => {
      expect((await play([perm(0, M), ...many(2, "savannah_lions")], [agent(attack), agent()])).life[1]).toBe(20 - (2 + 2 + 2 + 3 * 2));
      expect((await play([perm(0, M)], [agent(attack), agent()])).life[1]).toBe(18);
    });
    it("it need not attack; two Marshals each give the bonus", async () => {
      expect((await play([perm(0, M), ...many(2, "savannah_lions")], [agent(attackBut(M)), agent()])).life[1]).toBe(20 - (2 + 2 + 2));
      expect((await play([...many(2, M), ...many(2, "savannah_lions")], [agent(attackBut(M)), agent()])).life[1]).toBe(20 - (2 + 2 + 2 * 2));
    });
    it("a green creature neither gets it nor counts; a card of two colours that is white does both", async () => {
      expect((await play([perm(0, M), perm(0, "savannah_lions"), perm(0, "grizzly_bears")], [agent(attack), agent()])).life[1]).toBe(20 - (6 + 2));
      const gold = [...cards.values()].find((d) => d.types.includes("Creature") && /^\{G\/W\}\{G\/W\}$/.test(d.manaCost))!;
      const g = await play([perm(0, M), perm(0, gold.id), perm(0, "mountain")], [agent(attack), agent()]);
      const up = g.seen.filter((s) => s.v.combat.attackers.length === 2 && s.v.stack.length === 0).at(-1)!.v.battlefield.find((b) => b.cardId === gold.id)!;
      const base = g.seen.find((s) => s.v.step === "MAIN1")!.v.battlefield.find((b) => b.cardId === gold.id)!;
      expect(up.power! - base.power!).toBe(1);
    });
    it("the count is taken as each ability resolves (CR 608.2h): an attacker killed in response is not counted", async () => {
      const bolt: Rule = (v, r) => (v.stack.filter((s) => s.cardId === M).length === 3 ? r.actions.find((a) => a.type === "castSpell" && a.targets[0]?.kind === "object" && cardIs(v, a.targets[0].id, "savannah_lions")) : undefined);
      const g = await play([perm(0, M), ...many(2, "savannah_lions"), perm(1, "mountain")], [agent(attack), agent(bolt)]);
      expect(g.yard[0]).toContain("savannah_lions");
      expect(g.life[1]).toBe(20 - (3 + 3));
    });
    it("blocking: each white blocker gets +0/+1 for each other; the attacker's side gets nothing from it", async () => {
      const g = await play([...many(3, "centaur_courser"), perm(0, "mountain"), perm(1, M), ...many(2, "savannah_lions", 1)], [agent(attack), agent(block)]);
      const v = g.seen.filter((s) => s.v.combat.blocks.length === 3 && s.v.stack.length === 0).at(-1)!.v;
      const by = Object.fromEntries(v.combat.blocks.map((b) => { const o = v.battlefield.find((x) => x.id === b.blocker)!; return [o.id, [o.cardId, o.power, o.toughness]]; }));
      expect(Object.values(by).sort()).toEqual([[M, 2, 4], ["savannah_lions", 2, 3], ["savannah_lions", 2, 3]].sort());
    });
  });

  describe("Nightmare", () => {
    it("is as big as its controller's Swamps, a dual among them; flies; dies with none", async () => {
      const g = await play([perm(0, "nightmare"), ...many(3, "swamp"), perm(0, "underground_sea"), perm(0, "island"), perm(1, "swamp"), perm(1, "centaur_courser")], [agent(attack), agent(block)]);
      expect(g.life[1]).toBe(16);
      expect((await play([perm(0, "nightmare"), perm(0, "island")], [agent(), agent()])).on("nightmare")).toBe(0);
    });
    it("stolen, it counts the thief's Swamps", async () => {
      const g = await play([perm(1, "nightmare"), ...many(5, "swamp", 1), ...many(4, "island"), perm(0, "swamp"), hand("control_magic")], [agent(cast("control_magic")), agent()], ["island", "shock"]);
      const n = g.seen.filter((s) => s.v.battlefield.some((b) => b.cardId === "nightmare" && b.controller === 0)).at(-1)!.v.battlefield.find((b) => b.cardId === "nightmare")!;
      expect([n.power, n.toughness]).toEqual([1, 1]);
    });
  });

  describe("Bribery (R-143)", () => {
    const pick: Rule = (_v, r) => r.actions.find((a) => a.type === "searchPick");
    const base = [...many(5, "island"), hand("bribery")];
    it("a creature from the opponent's library under our control; their library is the one shuffled; it dies to their graveyard", async () => {
      const g = await play(base, [agent(cast("bribery"), pick), agent()], ["island", "centaur_courser"]);
      expect([g.on("centaur_courser", 0), g.on("centaur_courser", 1)]).toEqual([1, 0]);
      const o = g.f.battlefield.map((id) => g.f.objects[id]!).find((x) => x.cardId === "centaur_courser")!;
      expect([o.controller, o.owner]).toEqual([0, 1]);
      expect(g.f.players[1]!.library.length).toBe(52);
      expect(g.f.players[0]!.library.length).toBeGreaterThanOrEqual(52);
      const req = g.seen.find((s) => s.r.purpose === "searchLibrary")!;
      expect(req.v.you).toBe(0);
      expect(req.r.revealed!.map((x) => x.cardId)).toEqual(["centaur_courser"]);
    });
    it("the find may be declined (CR 701.23b), and a library without a creature asks nothing", async () => {
      const no = await play(base, [agent(cast("bribery"), (_v, r) => r.actions.find((a) => a.type === "declineSearch")), agent()], ["island", "centaur_courser"]);
      expect([no.on("centaur_courser"), no.f.players[1]!.library.length]).toEqual([0, 53]);
      const none = await play(base, [agent(cast("bribery"), pick), agent()], ["island", "shock"]);
      expect(none.seen.some((s) => s.r.purpose === "searchLibrary")).toBe(false);
      expect(none.yard[0]).toContain("bribery");
    });
  });

  describe("Gaea's Touch (R-144)", () => {
    const T = "gaeas_touch";
    const touch: Rule = (v, r) => r.actions.find((a) => a.type === "activateAbility" && a.abilityIndex === 0 && cardIs(v, a.objectId, T));
    const put: Rule = (_v, r) => r.actions.find((a) => a.type === "putLand");
    const land: Rule = (_v, r) => r.actions.find((a) => a.type === "playLand");
    it("a Forest beside the turn's land, once each turn, landfall and all; the land drop is not spent", async () => {
      const g = await play([perm(0, T), perm(0, "grazing_gladehart")], [agent(touch, put, land), agent()], ["forest", "shock"]);
      expect([g.on("forest"), g.f.players[0]!.landsPlayedThisTurn]).toEqual([2, 1]);
      expect(g.life[0]).toBe(24); // two landfalls
      expect((await play([perm(0, T)], [agent(touch, put, land), agent()], ["forest", "shock"], 3)).on("forest")).toBe(4); // and again on the next turn
    });
    it("only our main phase with the stack empty; a dual or another basic is not offered; it may put nothing", async () => {
      const g = await play([perm(0, T)], [agent(), agent()], ["forest", "shock"], 2);
      const when = new Set(g.seen.filter((s) => touch(s.v, s.r)).map((s) => `${s.v.activePlayer}:${s.v.step}`));
      expect([...when].sort()).toEqual(["0:MAIN1", "0:MAIN2"]);
      for (const deck of ["taiga", "island"]) { const o = await play([perm(0, T)], [agent(touch, put), agent()], [deck, "shock"]); expect(o.seen.some((s) => s.r.purpose === "putLand")).toBe(false); }
      expect((await play([perm(0, T)], [agent(touch, (_v, r) => r.actions.find((a) => a.type === "declineOptional")), agent()], ["forest", "shock"])).on("forest")).toBe(0);
    });
    it("sacrificed, it adds {G}{G} at once", async () => {
      const g = await play([perm(0, T)], [agent((v, r) => (v.step === "MAIN1" ? r.actions.find((a) => a.type === "activateAbility" && a.abilityIndex === 1) : undefined), cast("grizzly_bears")), agent()], ["grizzly_bears", "shock"]);
      expect([g.on(T), g.on("grizzly_bears")]).toEqual([0, 1]);
    });
  });

  describe("Molten Tide (R-145)", () => {
    const X = (v: GameView, r: ActionRequest, card = "blaze") => Math.max(-1, ...r.actions.flatMap((a) => (a.type === "castSpell" && v.hand.find((h) => h.objectId === a.objectId)?.cardId === card ? [a.x ?? 0] : [])));
    const tide = cast("molten_tide", (v) => v.step === "MAIN1" && !v.tapManaBonuses);
    const biggest = async (mods: Modifier[], ...rules: Rule[]) => { const g = await play([...mods, hand("molten_tide")], [agent(...rules, tide), agent()], ["blaze", "shock"]); return Math.max(...g.seen.filter((s) => s.v.you === 0 && s.v.step === "MAIN1" && s.v.tapManaBonuses && s.v.stack.length === 0).map((s) => X(s.v, s.r))); };
    it("four Mountains: one pays for it, the other three make six — a Blaze for five", async () => {
      expect(await biggest(many(4, "mountain"))).toBe(5);
      const g = await play([...many(4, "mountain"), hand("molten_tide")], [agent(tide, cast("blaze", (v) => v.step === "MAIN1" && !!v.tapManaBonuses)), agent()], ["blaze", "shock"]);
      expect(g.life[1]).toBe(15);
      expect(g.f.tapManaBonuses).toBeUndefined(); // gone at cleanup
    });
    it("a dual with the Mountain type counts, whatever it taps for; a Forest does not", async () => {
      expect(await biggest([perm(0, "mountain"), perm(0, "taiga"), perm(0, "taiga")])).toBe(3);
      expect(await biggest([perm(0, "mountain"), perm(0, "taiga"), perm(0, "forest")])).toBe(2);
    });
    it("two in a turn add up", async () => {
      const both = await play([...many(5, "mountain")], [agent(cast("molten_tide", (v) => v.step === "MAIN1" && v.stack.length === 0 && (v.tapManaBonuses?.length ?? 0) < 2)), agent()], ["molten_tide", "shock"]);
      const v = both.seen.filter((s) => s.v.tapManaBonuses?.length === 2 && s.v.you === 0 && s.v.step === "MAIN1").at(-1)!.v;
      // a Mountain for the first; one Mountain makes {R}{R}, one pays for the second and one floats; three are left
      expect([v.manaPool.R, v.battlefield.filter((b) => !b.tapped).length]).toEqual([1, 3]);
    });
    it("tapping by hand gives both, and taking the tap back returns both", async () => {
      let after = 0, back = -1, done = false;
      const tap: Rule = (v, r) => { if (!v.tapManaBonuses || v.stack.length || v.step !== "MAIN1" || done) return undefined; if (v.manaPool.R === 2) { after = v.manaPool.R; done = true; return r.actions.find((a) => a.type === "untapForMana"); } return r.actions.find((a) => a.type === "tapForMana"); };
      const g = await play([...many(3, "mountain"), hand("molten_tide")], [agent((v, r) => { if (done && back < 0) back = v.manaPool.R; return tap(v, r); }, tide), agent()], ["blaze", "shock"]);
      expect([after, back]).toEqual([2, 0]);
      expect(g.seen.some((s) => s.v.manaPool.R > 2)).toBe(false);
    });
    it("only its caster's Mountains, and only this turn", async () => {
      const g = await play([...many(3, "mountain"), ...many(3, "mountain", 1), hand("molten_tide")], [agent(tide), agent()], ["blaze", "blaze"], 2);
      expect(Math.max(...g.seen.filter((s) => s.v.you === 1 && s.v.step === "MAIN1").map((s) => X(s.v, s.r)))).toBe(2);
      expect(g.seen.filter((s) => s.v.turn === 2).every((s) => !s.v.tapManaBonuses)).toBe(true);
    });
  });
});
