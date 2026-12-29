/** Life changes, blocks offered and power/toughness in one logged game: probe.mts <games.json> <eventSeed> <gameIndex> <fromTurn> <toTurn> */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
const [file, seed, gi, from, to] = process.argv.slice(2); const pool = loadCardPool(process.cwd() + "/data/cards").cards;
const g = JSON.parse(readFileSync(file!, "utf8")).games.filter((x: any) => x.eventSeed === Number(seed))[Number(gi)];
const acts = g.log.filter((e: any) => e.t === "ACTION"), rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
let c = 0, game!: Game, life = "", nm = (id: string) => pool.get(game.state.objects[id]?.cardId ?? "")?.name ?? game.state.objects[id]?.cardId ?? id;
const src: ActionSource = (req) => { const e = acts[c]; if (!e) throw new Error("log exhausted"); c++; const s: any = game.state;
  if (s.turn >= Number(from) && s.turn <= Number(to)) {
    const l = `${s.players[0].life}/${s.players[1].life}`; if (l !== life) { life = l; console.log(`T${s.turn} ${s.step} life ${l}`); }
    if (req.player === 0 && /block/i.test(req.purpose ?? "") ) { const v: any = (req as any).view; console.log(`T${s.turn} ${req.purpose}: chose ${e.action.type}; options ${(req.actions as any[]).map((a) => a.type === "declareBlocker" ? `${nm(a.blocker)}->${nm(a.attacker)}` : a.type).join(", ")}`); if (v) console.log("   ", v.battlefield.filter((o: any) => o.power !== null).map((o: any) => `P${o.controller} ${pool.get(o.cardId)?.name ?? o.cardId} ${o.power}/${o.toughness}${o.tapped ? "T" : ""}`).join(", ")); }
    if (req.player === 0 && ["discard", "declareAttacker", "doneDeclaringAttackers"].includes(e.action.type)) console.log(`T${s.turn} ${e.action.type} ${nm((e.action as any).objectId ?? "")} | hand ${s.players[0].hand.map(nm).join(", ")}${(req as any).view ? " | " + (req as any).view.battlefield.filter((o: any) => o.power !== null).map((o: any) => `P${o.controller} ${pool.get(o.cardId)?.name ?? o.cardId} ${o.power}/${o.toughness}${o.tapped ? "T" : ""}`).join(", ") : ""}`);
  }
  return Promise.resolve(e.action); };
const rl = new ArrayLog<Action>(); game = new Game(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)], new ReplayRng(rngs, rl), rl, src, g.spec.rules);
try { await game.run(g.spec.modifiers ?? []); } catch (e) { if ((e as Error).message !== "log exhausted") throw e; }
console.log("END", game.state.players.map((p: any) => p.life));
