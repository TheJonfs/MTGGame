/** Post-S74: the opponent's hand at the keep and at the end of one recorded game (the finals' game two: a mulligan to five that never played a card). */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { Game, expandDecklist, type Action, type ActionSource } from "../../../packages/engine/src/index.ts";
import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const [file, idx] = process.argv.slice(2);
const pool = loadCardPool(ROOT + "data/cards").cards;
const g = JSON.parse(readFileSync(file!, "utf8")).games[Number(idx)];
const acts = g.log.filter((e: any) => e.t === "ACTION"), rngs = g.log.filter((e: any) => e.t === "RNG").map((e: any) => ({ purpose: e.purpose, value: e.value }));
let cursor = 0; let game!: Game;
const nm = (id: string) => pool.get(game.state.objects[id]!.cardId)?.name ?? id;
const source: ActionSource = (req) => { const e = acts[cursor++]; if (!e) throw new Error("log exhausted");
  if (e.player === 1 && (e.action.type === "mulligan" || e.action.type === "keepHand")) console.log(`P1 ${e.action.type} holding: ${game.state.players[1].hand.map(nm).join(", ")}`);
  return Promise.resolve(e.action as Action); };
const rl = new ArrayLog<Action>();
game = new Game(pool, [expandDecklist(g.spec.players[0].decklist), expandDecklist(g.spec.players[1].decklist)], new ReplayRng(rngs, rl), rl, source, g.spec.rules);
try { await game.run(g.spec.modifiers ?? []); } catch (e) { if ((e as Error).message !== "log exhausted") throw e; }
console.log(`P1 at the end holds: ${game.state.players[1].hand.map(nm).join(", ")}`);
console.log(`P1 graveyard: ${game.state.players[1].graveyard.map(nm).join(", ")}`);
const lands = expandDecklist(g.spec.players[1].decklist).filter((c: string) => pool.get(c)!.types.includes("Land")).length;
console.log(`P1's sixty holds ${lands} lands; next five of its library: ${game.state.players[1].library.slice(0, 5).map(nm).join(", ")} | last five: ${game.state.players[1].library.slice(-5).map(nm).join(", ")}`);
