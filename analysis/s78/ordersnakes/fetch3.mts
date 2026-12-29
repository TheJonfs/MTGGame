/** Forced first fetches at the pilot's own timing (the opposing end step), any format's list: npx tsx fetch3.mts <shard> <shards> <games a pairing> <seed> <out> <format> <list|file.json> <targets,>
 * A Druid is in play from the start (it neither attacks nor blocks); each target is played from the same position. */
import { readFileSync, writeFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts"; import { runMatch } from "../../../packages/engine/src/index.ts"; import { HeuristicAgent, difficultyProfile } from "../../../packages/agents/src/index.ts";
const [a2, a3, a4, a5, out, fmt, key, tg] = process.argv.slice(2) as string[]; const [si, sn, G, S] = [a2, a3, a4, a5].map(Number) as [number, number, number, number];
const pool = loadCardPool("data/cards").cards, J = JSON.parse(readFileSync(`data/convocation/formats/${fmt}/lists.json`, "utf8")), T = tg!.split(",");
const live = J.lists.filter((l: any) => !(J.archived ?? {})[l.key]), mineL = live.find((l: any) => l.key === key), deck = mineL ? mineL.decklist : JSON.parse(readFileSync(key!, "utf8")), arch = mineL?.archetype ?? "midrange";
const opps = live.filter((l: any) => l.key !== key), rows: any[] = []; let n = -1, skipped = 0;
for (const [oi, o] of opps.entries()) for (let g = 0; g < G; g++) {
  if (++n % sn !== si) continue;
  const seed = S + oi * 1009 + g * 37, me = g % 2;
  const play = async (force: string | null) => {
    const info: any = {};
    const mk = (seat: number) => { const mine = seat === me, d = mine ? deck : o.decklist, x = mine ? o.decklist : deck;
      const a: any = new HeuristicAgent(seed * 2 + 1 + seat, pool, difficultyProfile("master", mine ? arch : o.archetype, [...x], [...d]));
      if (!mine) return a;
      const sc = a.searchChoice.bind(a); a.searchChoice = (v: any, r: any) => { const dflt = sc(v, r);
        if (info.turn !== undefined || !(r.source?.effects ?? []).some((e: any) => e.type === "searchLibrary" && e.to === "battlefield" && e.predicate === "creatureCard")) return dflt;
        const cards = new Map((r.revealed ?? []).map((q: any) => [q.objectId, q.cardId])), picks = r.actions.filter((q: any) => q.type === "searchPick"), find = (t: string) => picks.find((q: any) => cards.get(q.objectId) === t);
        Object.assign(info, { turn: v.turn, all: T.every((t) => find(t)), dflt: cards.get(dflt.objectId), life: v.life[me], own: v.activePlayer === me, foe: v.battlefield.filter((b: any) => b.controller !== me && b.power !== null).length, lands: v.hand.filter((c: any) => pool.get(c.cardId)!.types.includes("Land")).length });
        return force ? find(force) ?? dflt : dflt; };
      return { chooseAction: async (v: any, r: any) => { const act = await a.chooseAction(v, r); if (info.turn !== undefined) return act;
        const id = v.battlefield.find((b: any) => b.controller === me && b.cardId === "order_druid")?.id;
        if (act.type === "declareAttacker" && act.objectId === id) return r.actions.find((q: any) => q.type.startsWith("done")) ?? act;
        if (act.type === "declareBlocker" && act.blocker === id) return r.actions.find((q: any) => q.type.startsWith("done")) ?? act;
        const d = r.purpose === "priority" && v.activePlayer !== me && v.step === "END" && v.turn >= 4 && !v.stack.length && r.actions.find((q: any) => q.type === "activateAbility" && v.battlefield.find((b: any) => b.id === q.objectId)?.cardId === "order_druid");
        return d || act; } }; };
    const ds = me === 0 ? [deck, o.decklist] : [o.decklist, deck];
    const r = await runMatch({ seed, players: ds.map((d: any, i: number) => ({ name: String(i), decklist: [...d], agent: "heuristic:master" })), rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 100 }, modifiers: [{ type: "permanentOnBattlefield", player: me, cardId: "order_druid" }] } as any, pool, [mk(0), mk(1)] as any);
    return { w: r.winner === null ? .5 : r.winner === me ? 1 : 0, t: r.turns, info };
  };
  const b = await play(null); if (b.info.turn === undefined || !b.info.all) { skipped++; continue; }
  const row: any = { o: o.key, seed, ...b.info, r: {} }; for (const t of T) { const x = t === b.info.dflt ? b : await play(t); row.r[t] = [x.w, x.t]; } rows.push(row);
}
writeFileSync(out!, JSON.stringify(rows)); console.log(key, "rows", rows.length, "skipped", skipped);
