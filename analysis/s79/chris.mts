/** S79 Part 5: Chris's own runs, the new pilot in the opponent's seat at each recorded decision (ADR-183: a count, no claim about the result).
 *   npx tsx analysis/s79/chris.mts <event> <games.json …> */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay } from "../../packages/engine/src/index.ts";
import { HeuristicAgent, RandomAgent, difficultyProfile, openThreat } from "../../packages/agents/src/index.ts";
import { FORMAT_DECKS } from "../../packages/sim/src/open-decks.ts";
const [ev, ...files] = process.argv.slice(2), pool = loadCardPool(process.cwd() + "/data/cards").cards, seen = new Set<string>();
const n = { games: 0, casts: 0, countered: 0, order: 0, bait: 0, wait: 0, changedCountered: 0, attacks: 0, held: 0, smaller: 0 }, ex: string[] = [];
const nm = (id?: string) => pool.get(id ?? "")?.name ?? "?";
for (const f of files) for (const g of JSON.parse(readFileSync(f, "utf8")).games as any[]) {
  const key = `${g.phase}|${g.round}|${g.game}|${g.opponent}`; if (g.eventSeed !== Number(ev) || seen.has(key)) continue; seen.add(key); n.games++;
  const [me, foe] = g.spec.players, arch = (FORMAT_DECKS as any)[g.list.split(":")[0]]?.[g.list.split(":")[1]]?.archetype ?? "midrange", N = g.log.filter((e: any) => e.t === "ACTION").length;
  const mk = (trial: string[], off: string[] = []) => new HeuristicAgent(7, pool, { ...difficultyProfile("master", arch, me.decklist, foe.decklist), temperature: 0.01, ...(trial.length ? { trial } : {}), ...(off.length ? { off } : {}) });
  let pend: any = null, atkTurn = -1; const todo: Promise<void>[] = [];
  const cb = (req: any, v: any, a: any) => {
    if (pend) { if (req.player === 0 && a.type === "castSpell" && v.stack.length > 0 && /"type":"counter"/.test(JSON.stringify(pool.get(v.hand.find((c: any) => c.objectId === a.objectId)?.cardId ?? "") ?? {}))) { n.countered++; if (pend.line) n.changedCountered++; pend = null; } else if (v.stack.length === 0) pend = null; }
    if (req.player !== 1 || v.activePlayer !== 1) return;
    if (a.type === "castSpell" && v.stack.length === 0 && (v.step === "MAIN1" || v.step === "MAIN2")) {
      const d = pool.get(v.hand.find((c: any) => c.objectId === a.objectId)?.cardId ?? "")!, t = openThreat(v, pool, me.decklist); if (!t.items.some((x) => x.kind === "counter") || t.counter(d) <= 0) return;
      n.casts++; const p: any = { line: null }; pend = p;
      todo.push((async () => {
        const run = async (off: string[]) => { const ag = mk([], off); let r = await ag.chooseAction(v, req); if (r.type === "tapForMana") r = JSON.parse((ag as any).pendingPay?.then ?? "null") ?? r; return r as any; };
        const o = await run(["openmana"]), w = await run([]); if (o.type !== "castSpell" || (w.type === o.type && w.objectId === o.objectId)) return;
        const c = (x: any) => v.hand.find((h: any) => h.objectId === x.objectId)?.cardId, ln = w.type === "castSpell" ? "lesser" : w.type === "pass" ? "wait" : null; if (!ln) return;
        if (ln === "wait") n.wait++; else { n.order++; }
        p.line = ln; if (ex.length < 14) ex.push(`r${g.round} g${g.game + 1} ${g.list} T${v.turn}: ${nm(c(o))} -> ${ln === "wait" ? "holds" : nm(c(w))} (said ${(100 * t.counter(pool.get(c(o))!)).toFixed(0)}%)`);
      })());
    }
    if (req.purpose === "declareAttacker" && v.turn !== atkTurn && v.combat.attackers.length === 0) {
      atkTurn = v.turn; if (!mk(["openattack"]).flashBlocker(v)) return;
      todo.push((async () => {
        const plan = async (tr: string[]) => { const ag = mk(tr), s: string[] = []; let w = v, r = req; for (let i = 0; i < 20; i++) { const x = await ag.attackChoice(w, r) as any; if (x.type !== "declareAttacker") break; s.push(x.objectId); w = { ...w, combat: { ...w.combat, attackers: [...w.combat.attackers, x.objectId] } }; r = { ...r, actions: r.actions.filter((q: any) => q.objectId !== x.objectId) }; } return s; };
        const o = await plan([]), w = await plan(["openattack"]); if (o.length === 0) return; n.attacks++; if (w.length === 0) n.held++; else if (w.length < o.length) n.smaller++;
      })());
    }
  };
  try { await replayThenPlay(pool, [expandDecklist(me.decklist), expandDecklist(foe.decklist)], g.log, N, null, [new RandomAgent(1), new RandomAgent(2)], 1, { startingLife: 20, handSize: 7, maxTurns: 120, ante: 0, ...g.spec.rules } as never, (g.spec.modifiers ?? []) as never, undefined, cb); } catch (e) { if (n.games < 3) console.error(key, (e as Error).message.slice(0, 120)); }
  await Promise.all(todo);
}
console.log(ev, JSON.stringify(n)); console.log(ex.join("\n"));
