/**
 * pnpm cast-census (ADR-204, S74) — the gate beside the ladder: how often the pilot USES each card it could.
 *   pnpm cast-census --out analysis/s74/census-187.json [--games 40] [--seed 204] [--shard i/n] [--pilot <agents src dir>] [--only fmt:key]
 *   pnpm cast-census --report <previous.json…> --against <current.json…> [--flag 0.333] [--min 30] [--min-uses 10]
 * Each census list (cast-census-lists.ts) plays its four fixed opponents, game ones, seats alternating, both seats the
 * pilot under test at master. For the census list's seat, per card: the games in which the engine OFFERED its cast at
 * least once ("drawn and castable" — Chris, 2026-12-03) and the casts made; the same for land plays and for ability
 * activations (by the permanent activated). A rate is uses per offered game.
 * `--pilot` runs an OLDER pilot: the path of an agents package's `src` (a git worktree of an old commit), loaded beside
 * today's engine, cards and lists — so the pilot is the only thing that differs.
 * The report: every card whose rate fell by `--flag` (a third) or more from the previous pilot, with `--min` offered
 * games in both runs — "a failure to be explained before the book ships".
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { runMatch, type Action, type ActionRequest, type Agent, type GameView, type MatchSpec } from "@shandalar/engine";
import { FORMAT_DECKS } from "./open-decks.js";
import { CENSUS_LISTS } from "./cast-census-lists.js";

const arg = (k: string, d = "") => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? (process.argv[i + 1] ?? d) : d; };
const args = (k: string) => { const i = process.argv.indexOf(`--${k}`); if (i < 0) return []; const out: string[] = []; for (let j = i + 1; j < process.argv.length && !process.argv[j]!.startsWith("--"); j++) out.push(process.argv[j]!); return out; };
type Kind = "cast" | "land" | "ability";
interface Stat { offered: number; uses: number }
interface Census { pilot: string; games: number; seed: number; rows: Record<string, Stat> } // key: list|kind|cardId

class Counter implements Agent {
  readonly offered = new Set<string>(); readonly uses = new Map<string, number>();
  constructor(private inner: Agent) {}
  async chooseAction(view: GameView, req: ActionRequest): Promise<Action> {
    const idOf = (a: Action): [Kind, string] | null => {
      const o = (a as { objectId?: string }).objectId;
      if (a.type === "castSpell") return ["cast", view.hand.find((h) => h.objectId === o)?.cardId ?? view.graveyardObjects.flat().find((g) => g.objectId === o)?.cardId ?? ""];
      if (a.type === "playLand") return ["land", view.hand.find((h) => h.objectId === o)?.cardId ?? ""];
      if (a.type === "activateAbility") return ["ability", view.battlefield.find((b) => b.id === o)?.cardId ?? view.hand.find((h) => h.objectId === o)?.cardId ?? view.graveyardObjects.flat().find((g) => g.objectId === o)?.cardId ?? ""];
      return null;
    };
    for (const a of req.actions) { const k = idOf(a); if (k && k[1]) this.offered.add(`${k[0]}|${k[1]}`); }
    const taken = await this.inner.chooseAction(view, req), k = idOf(taken);
    if (k && k[1]) this.uses.set(`${k[0]}|${k[1]}`, (this.uses.get(`${k[0]}|${k[1]}`) ?? 0) + 1);
    return taken;
  }
}

async function run(): Promise<void> {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  const pool = loadCardPool(join(root, "data/cards")).cards;
  const pilotDir = arg("pilot") ? resolve(arg("pilot")) : join(root, "packages/agents/src");
  const { HeuristicAgent, difficultyProfile } = (await import(join(pilotDir, "index.ts"))) as typeof import("@shandalar/agents");
  const G = Number(arg("games", "40")), seed0 = Number(arg("seed", "204")), [si, sn] = arg("shard", "0/1").split("/").map(Number) as [number, number], only = arg("only");
  const rows: Record<string, Stat> = {};
  let games = 0;
  for (const [li, c] of CENSUS_LISTS.entries()) {
    if (li % sn !== si || (only && only !== `${c.format}:${c.key}`)) continue;
    const A = FORMAT_DECKS[c.format]?.[c.key]; if (!A) throw new Error(`cast-census: no list ${c.format}:${c.key}`);
    for (const [oi, ok] of c.vs.entries()) {
      const B = FORMAT_DECKS[c.format]?.[ok]; if (!B) throw new Error(`cast-census: no opponent ${c.format}:${ok}`);
      for (let g = 0; g < G; g++) {
        const seat = g % 2, seed = seed0 + li * 100_003 + oi * 1009 + g * 37, [d0, d1] = seat === 0 ? [A, B] : [B, A];
        const spec = { seed, players: [{ name: d0.key, decklist: [...d0.decklist], agent: "census" }, { name: d1.key, decklist: [...d1.decklist], agent: "census" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 120 }, modifiers: [] } as unknown as MatchSpec;
        const mk = (s: number, d: typeof A, o: typeof A) => new HeuristicAgent(s, pool, difficultyProfile("master", d.archetype as never, [...o.decklist], [...d.decklist]));
        const h0 = mk(seed * 2 + 1, d0, d1), h1 = mk(seed * 2 + 2, d1, d0), counter = new Counter(seat === 0 ? h0 : h1);
        await runMatch(spec, pool, seat === 0 ? [counter, h1] : [h0, counter]);
        for (const k of counter.offered) { const r = (rows[`${c.format}:${c.key}|${k}`] ??= { offered: 0, uses: 0 }); r.offered += 1; r.uses += counter.uses.get(k) ?? 0; }
        games += 1;
      }
    }
    process.stderr.write(`cast-census: ${c.format}:${c.key} done\n`);
  }
  const out: Census = { pilot: arg("label", pilotDir), games, seed: seed0, rows };
  writeFileSync(arg("out", "cast-census.json"), JSON.stringify(out));
}

function report(): void {
  const merge = (files: string[]): Census => {
    const all = files.map((f) => JSON.parse(readFileSync(f, "utf8")) as Census), rows: Record<string, Stat> = {};
    for (const c of all) for (const [k, r] of Object.entries(c.rows)) { const x = (rows[k] ??= { offered: 0, uses: 0 }); x.offered += r.offered; x.uses += r.uses; }
    return { pilot: all[0]!.pilot, games: all.reduce((n, c) => n + c.games, 0), seed: all[0]!.seed, rows };
  };
  const prev = merge(args("report")), cur = merge(args("against")), flagAt = Number(arg("flag", "0.3334")), min = Number(arg("min", "30")), minUses = Number(arg("min-uses", "10")); // (a card used twice, then once, is not a fall: Tranquil Thicket's cycling in the first run)
  const pool = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../..", "data/cards")).cards;
  const name = (id: string) => pool.get(id)?.name ?? id, rate = (r: Stat) => r.uses / r.offered;
  // by card and kind across lists, and list by list
  const byCard = (c: Census) => { const m: Record<string, Stat> = {}; for (const [k, r] of Object.entries(c.rows)) { const [, kind, id] = k.split("|"); const x = (m[`${kind}|${id}`] ??= { offered: 0, uses: 0 }); x.offered += r.offered; x.uses += r.uses; } return m; };
  const A = byCard(prev), B = byCard(cur), L: string[] = [`# The cast census — ${prev.pilot} (${prev.games} games) against ${cur.pilot} (${cur.games} games)`, "", `A rate is uses per game in which the engine offered the use at least once. Flagged: a rate that fell by ${(100 * flagAt).toFixed(0)}% or more, with ${min} offered games or more in both runs and ${minUses} uses or more before.`, ""];
  const flags = Object.keys(A).filter((k) => B[k] && A[k]!.offered >= min && B[k]!.offered >= min && A[k]!.uses >= minUses && rate(B[k]!) <= rate(A[k]!) * (1 - flagAt)).sort((x, y) => rate(B[x]!) / rate(A[x]!) - rate(B[y]!) / rate(A[y]!));
  L.push(`## Flags: ${flags.length}`, "");
  if (flags.length) {
    L.push("| card | use | before (uses / offered games) | after | change | lists |", "|---|---|---|---|---|---|");
    for (const k of flags) {
      const [kind, id] = k.split("|") as [Kind, string], a = A[k]!, b = B[k]!;
      const lists = Object.keys(prev.rows).filter((x) => x.endsWith(`|${k}`)).map((x) => x.split("|")[0]!).join(", ");
      L.push(`| ${name(id)} | ${kind} | ${rate(a).toFixed(2)} (${a.uses} / ${a.offered}) | ${rate(b).toFixed(2)} (${b.uses} / ${b.offered}) | ${(100 * (rate(b) / rate(a) - 1)).toFixed(0)}% | ${lists} |`);
    }
  } else L.push("None.");
  const rises = Object.keys(A).filter((k) => B[k] && A[k]!.offered >= min && B[k]!.offered >= min && rate(B[k]!) >= rate(A[k]!) * 1.5 && rate(B[k]!) - rate(A[k]!) >= 0.1);
  L.push("", `## Rises of half or more (for reading, not flags): ${rises.length}`, "");
  if (rises.length) { L.push("| card | use | before | after |", "|---|---|---|---|"); for (const k of rises.sort((x, y) => rate(B[y]!) / rate(A[y]!) - rate(B[x]!) / rate(A[x]!))) { const [kind, id] = k.split("|") as [Kind, string]; L.push(`| ${name(id)} | ${kind} | ${rate(A[k]!).toFixed(2)} (${A[k]!.offered}) | ${rate(B[k]!).toFixed(2)} (${B[k]!.offered}) |`); } }
  const text = L.join("\n") + "\n";
  if (arg("out")) writeFileSync(arg("out"), text); else console.log(text);
  if (flags.length) process.exitCode = 2;
}

if (process.argv.includes("--report")) report(); else await run();
