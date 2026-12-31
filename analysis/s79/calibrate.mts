/** S79 Part 1: openThreat against the S77 probe's games. For every cast the field made on its own turn, on an empty stack,
 * into mana that paid for a counter: the chance the reading gave, whether the holder HELD such a counter, whether one CAME.
 *   npx tsx analysis/s79/calibrate.mts <games.json> <holderKey> <out.json> */
import { readFileSync, writeFileSync } from "node:fs";
import { loadCardPool } from "../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay } from "../../packages/engine/src/index.ts";
import { RandomAgent, openThreat, openMana, countersWhat, isFlashBody, payableBy } from "../../packages/agents/src/index.ts";
const [file, holder, out] = process.argv.slice(2) as [string, string, string];
const pool = loadCardPool(process.cwd() + "/data/cards").cards, rows: any[] = []; let own = 0, bad = 0;
for (const g of JSON.parse(readFileSync(file, "utf8")).games as any[]) {
  const H = g.spec.players.findIndex((p: any) => p.name === holder) as 0 | 1, C = (1 - H) as 0 | 1, list = g.spec.players[H].decklist;
  const n = g.log.filter((e: any) => e.t === "ACTION").length; let hHand: string[] = [], pend: any = null;
  try { await replayThenPlay(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)], g.log, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, { startingLife: 20, handSize: 7, maxTurns: 120, ante: 0, ...g.spec.rules } as never, (g.spec.modifiers ?? []) as never, undefined, (req: any, v: any, a: any) => {
    if (req.player === H) hHand = v.hand.map((c: any) => c.cardId);
    if (pend) {
      if (req.player === H && a.type === "castSpell" && v.stack.length > 0) { const d = pool.get(v.hand.find((c: any) => c.objectId === a.objectId)?.cardId ?? ""); if (d && countersWhat(d)) pend.came = true; }
      if (v.stack.length === 0 && !(req.player === C && a.objectId === pend.id)) { rows.push(pend); pend = null; }
    }
    if (req.player !== C || a.type !== "castSpell" || v.activePlayer !== C || v.stack.length !== 0) return;
    const d = pool.get(v.hand.find((c: any) => c.objectId === a.objectId)?.cardId ?? ""); if (!d) return; own++;
    const t = openThreat(v, pool, list), p = t.counter(d); if (!t.items.some((x) => x.kind === "counter")) return;
    const src = openMana(v, pool, H), held = hHand.some((id) => { const h = pool.get(id)!, w = countersWhat(h); return !!w && (w === "spell" || d.types.includes("Creature")) && payableBy(src, h.manaCost); });
    const flash = hHand.some((id) => { const h = pool.get(id)!; return isFlashBody(h) && payableBy(src, h.manaCost); });
    if (hHand.length !== v.opponentHandCount) bad++;
    pend = { id: a.objectId, caster: g.spec.players[C].name, turn: v.turn, hand: v.opponentHandCount, mana: t.mana, kt: t.items.filter((x) => x.kind === "trick").reduce((s, x) => s + x.copies, 0), trick: t.items.some((x) => x.kind === "trick" && hHand.includes(x.cardId)), card: d.id, creature: d.types.includes("Creature"), p, pf: t.chance("flash"), k: t.items.filter((x) => x.kind === "counter" && (x.takes === "spell" || d.types.includes("Creature"))).reduce((s, x) => s + x.copies, 0), kf: t.items.filter((x) => x.kind === "flash").reduce((s, x) => s + x.copies, 0), u: t.unseen, held, flash, came: false, match: g.round, game: g.game };
  }); } catch (e) { console.error(holder, (e as Error).message); }
  if (pend) rows.push(pend);
}
writeFileSync(out, JSON.stringify({ holder, own, bad, rows })); console.log(holder, "own-turn casts", own, "into counter mana", rows.length, "hand-count mismatches", bad);
