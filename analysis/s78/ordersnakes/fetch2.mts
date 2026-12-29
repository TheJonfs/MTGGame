/** SET-UP POSITION: a Druid in play from the start, cracked on our third turn (U: that upkeep; E: the end step of the opposing turn after it).
 * The first early Order Druid search forced to each target from the same position: npx tsx fetch.mts <shard> <shards> <games a pairing> <seed> <out> */
import { readFileSync, writeFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts"; import { runMatch } from "../../../packages/engine/src/index.ts"; import { HeuristicAgent, difficultyProfile } from "../../../packages/agents/src/index.ts";
const [si, sn, G, S, out] = [Number(process.argv[2]), Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]), process.argv[6]!];
const pool = loadCardPool("data/cards").cards, J = JSON.parse(readFileSync("data/convocation/formats/hearthspire/lists.json", "utf8"));
const deck = (JSON.parse(readFileSync("analysis/s78/ordersnakes/decks/base.json", "utf8")) as any[]).map((e) => e.cardId === "order_druid" ? { cardId: "order_druid", count: 2 } : e); deck.push({ cardId: "the_manafleur", count: 1 });
const opps = J.lists.filter((l: any) => !(J.archived ?? {})[l.key]), T = ["the_cinquefont", "the_manafleur", "rampaging_baloths", "drakonyx", "the_reaper", "hydroilaur", "pelakka_wurm"];
const rows: any[] = []; let n = -1, skipped = 0;
for (const [oi, o] of opps.entries()) for (let g = 0; g < G; g++) {
  if (++n % sn !== si) continue;
  const seed = S + oi * 1009 + g * 37, me = g % 2;
  const play = async (force: string | null, mode = "U") => { let own = 0, lastT = -1;
    const info: any = {};
    const mk = (seat: number) => { const mine = seat === me, d = mine ? deck : o.decklist, x = mine ? o.decklist : deck;
      const a: any = new HeuristicAgent(seed * 2 + 1 + seat, pool, difficultyProfile("master", mine ? "midrange" : o.archetype, [...x], [...d]));
      if (mine) { const sc = a.searchChoice.bind(a); a.searchChoice = (v: any, r: any) => { const dflt = sc(v, r);
        const bf = (r.source?.effects ?? []).some((e: any) => e.type === "searchLibrary" && e.to === "battlefield" && e.predicate === "creatureCard");
        if (!bf || info.turn !== undefined) return dflt;
        const cards = new Map((r.revealed ?? []).map((q: any) => [q.objectId, q.cardId])), picks = r.actions.filter((q: any) => q.type === "searchPick");
        info.turn = v.turn; info.all = T.every((t) => picks.some((q: any) => cards.get(q.objectId) === t)); info.dflt = cards.get(dflt.objectId); info.life = [v.life[me], v.life[1 - me]];
        info.foe = v.battlefield.filter((b: any) => b.controller !== me && b.power !== null).length;
        return force ? picks.find((q: any) => cards.get(q.objectId) === force) ?? dflt : dflt; }; }
      if (!mine) return a; return { chooseAction: async (v: any, r: any) => {
        if (v.turn !== lastT) { lastT = v.turn; if (v.activePlayer === me && v.turn > 0) own++; }
        const act = await a.chooseAction(v, r); if (info.turn !== undefined || r.purpose !== "priority") return act;
        const isD = (q: any) => q.type === "activateAbility" && v.battlefield.find((b: any) => b.id === q.objectId)?.cardId === "order_druid";
        const now = mode === "U" ? own >= 3 && v.activePlayer === me && (v.step === "UPKEEP" || own > 3) : own >= 3 && v.activePlayer !== me && v.step === "END";
        if (process.env.DBG && mode === "E" && own >= 3 && v.activePlayer !== me && v.step === "END") console.log("E", v.turn, "druid", v.battlefield.filter((b: any) => b.controller === me && b.cardId === "order_druid").map((b: any) => b.tapped), "untapped lands", v.battlefield.filter((b: any) => b.controller === me && !b.tapped && b.power === null).length, r.actions.map((q: any) => q.type).join(","));
        const d = r.actions.find(isD); if (now && d && v.stack.length === 0) return d;
        if (now && !d && v.stack.length === 0 && process.env.DBG) console.log(v.turn, v.step, own, [...new Set(r.actions.map((q: any) => q.type))].join(","));
        return isD(act) ? r.actions.find((q: any) => q.type === "pass") ?? act : act; } }; };
    const ds = me === 0 ? [deck, o.decklist] : [o.decklist, deck];
    const r = await runMatch({ seed, players: ds.map((d: any, i: number) => ({ name: String(i), decklist: [...d], agent: "heuristic:master" })), rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 100 }, modifiers: [{ type: "permanentOnBattlefield", player: me, cardId: "order_druid" }] } as any, pool, [mk(0), mk(1)] as any);
    return { w: r.winner === null ? .5 : r.winner === me ? 1 : 0, t: r.turns, info };
  };
  const b = await play("rampaging_baloths"); if (b.info.turn === undefined || b.info.turn > 6 || !b.info.all) { skipped++; continue; }
  const row: any = { o: o.key, seed, ...b.info, r: {} }; for (const t of T) { const x = t === "rampaging_baloths" ? b : await play(t); row.r[t] = [x.w, x.t]; }
  rows.push(row);
}
writeFileSync(out, JSON.stringify(rows));
console.log("rows", rows.length, "skipped", skipped);
