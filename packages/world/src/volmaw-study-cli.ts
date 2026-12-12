/**
 * pnpm volmaw:study --shard i/n --out file.json [--games 100] [--seed 91]
 * pnpm volmaw:study --report file1.json file2.json … --out study.md
 *
 * S75 Part 3 (Volmaw's draft gate, `minCards: 40`): a study, not a count. The Convocation's reading — every list with
 * the Power out (the builder's own repair refills it, stock). Two tables:
 *  A. each mill list at sixty against a pilot holding a 30-, 40-, 50- and 60-card cut of three field lists: the mill
 *     list's win rate, the share of its wins that are deckings and the turn the pilot is decked;
 *  B. the same field lists against one another, forty against sixty, beside sixty against sixty: what a smaller deck
 *     alone is worth.
 * THE CUT (Chris, 2026-12-11): the lowest-rated nonland copies leave first; the lands are scaled to keep the list's
 * land share. Game one, master both seats, seats alternating. It changes nothing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { runMatch, type MatchSpec } from "@shandalar/engine";
import { HeuristicAgent, difficultyProfile } from "@shandalar/agents";
import { FORMAT_DECKS } from "@shandalar/sim/open-decks";
import { PHASE_THREE_DRAFTS } from "./formats.js";
import { authoredLists } from "./authored-lists.js";
import { buildConstructedDeck } from "./constructed-builder.js";
import { cardRating, type CardRatingTable } from "./rating.js";
import { isBasic } from "./legality.js";
import type { Decklist } from "./state.js";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const pool = loadCardPool(join(ROOT, "data/cards")).cards;
const rating = JSON.parse(readFileSync(join(ROOT, "data/convocation/card-rating.json"), "utf8")) as CardRatingTable;
const library = authoredLists(ROOT);
const volmaw = PHASE_THREE_DRAFTS.find((f) => f.ground === "volmaw")!;
/** The base every cut starts from is a SIXTY: Volmaw's rule with the floor back at sixty, so the repair refills the Power's slots. */
const sixtyRule = { ...volmaw, rule: { ...volmaw.rule, minCards: 60 } };
const def = (id: string) => pool.get(id)!;
const size = (l: Decklist) => l.reduce((n, e) => n + e.count, 0);
const isLand = (id: string) => def(id).types.includes("Land");
const CUT = arg("cut", "rating"), ONLY_TABLE = arg("table", "");

export const MILL = ["sultai:mill", "esper:undertow", "grixis:undertow", "bant:silt"];
export const FIELD = ["grixis:rabble", "sultai:tempo", "sultai:writ"];
export const SIZES = [30, 40, 50, 60];

/** The list with the Power out, at sixty: the builder's repair, stock (no tinkering). */
function sixtyOf(key: string): { key: string; name: string; archetype: "aggro" | "midrange" | "control" | "combo"; deck: Decklist } {
  const l = library.find((x) => x.key === key); if (!l) throw new Error(`volmaw:study — no list ${key}`);
  const b = buildConstructedDeck(sixtyRule, rating, 1, [l], pool, { from: key, tinker: "stock" });
  if (size(b.deck) !== 60) throw new Error(`volmaw:study — ${key}: the base is ${size(b.deck)} cards`);
  if (!b.check.ok) throw new Error(`volmaw:study — ${key}: ${b.check.problems.join("; ")}`);
  const [f, k] = key.split(":") as [string, string];
  return { key, name: FORMAT_DECKS[f]?.[k]?.name ?? key, archetype: l.archetype, deck: b.deck };
}
/** The cut to n cards: lands scaled to the list's land share; the lowest-rated nonland copies leave first. */
export function cutTo(deck: Decklist, n: number): Decklist {
  if (CUT === "scaled") return scaledTo(deck, n);
  const d = new Map(deck.map((e) => [e.cardId, e.count]));
  const total = size(deck), lands = deck.reduce((k, e) => k + (isLand(e.cardId) ? e.count : 0), 0);
  const landsN = Math.round((n * lands) / total), nonN = n - landsN;
  const drop = (id: string) => { const k = d.get(id)! - 1; if (k <= 0) d.delete(id); else d.set(id, k); };
  const count = (land: boolean) => [...d].reduce((k, [id, c]) => k + (isLand(id) === land ? c : 0), 0);
  while (count(false) > nonN) drop([...d.keys()].filter((id) => !isLand(id)).sort((a, b) => cardRating(def(a), rating) - cardRating(def(b), rating) || a.localeCompare(b))[0]!);
  // a land leaves from the entry with the most copies (a basic before a nonbasic at equal counts): the colours keep their shares
  while (count(true) > landsN) drop([...d.keys()].filter(isLand).sort((a, b) => d.get(b)! - d.get(a)! || Number(isBasic(b)) - Number(isBasic(a)) || a.localeCompare(b))[0]!);
  return [...d].map(([cardId, c]) => ({ cardId, count: c }));
}

/** `--cut scaled` (the control beside the rating cut): every card keeps its share — count × n ÷ 60, the largest
 * remainders rounded up, lands and nonland apart. No card is chosen; only the size changes. */
export function scaledTo(deck: Decklist, n: number): Decklist {
  const total = size(deck), lands = deck.reduce((k, e) => k + (isLand(e.cardId) ? e.count : 0), 0), landsN = Math.round((n * lands) / total);
  const part = (land: boolean, target: number): Decklist => {
    const es = deck.filter((e) => isLand(e.cardId) === land), sum = size(es);
    const raw = es.map((e) => ({ id: e.cardId, x: (e.count * target) / sum })), out = raw.map((r) => ({ cardId: r.id, count: Math.floor(r.x) }));
    let left = target - size(out);
    for (const r of [...raw].sort((a, b) => (b.x - Math.floor(b.x)) - (a.x - Math.floor(a.x)) || a.id.localeCompare(b.id))) { if (left <= 0) break; out.find((o) => o.cardId === r.id)!.count += 1; left -= 1; }
    return out.filter((o) => o.count > 0);
  };
  return [...part(true, landsN), ...part(false, n - landsN)];
}

type Cell = { table: "A" | "B"; a: string; b: string; sizeA: number; sizeB: number };
type Game = Cell & { seatA: 0 | 1; winner: "a" | "b" | "draw"; reason: string; turns: number };
function cells(): Cell[] {
  const out: Cell[] = [];
  for (const m of MILL) for (const f of FIELD) for (const s of SIZES) out.push({ table: "A", a: m, b: f, sizeA: 60, sizeB: s });
  for (const x of FIELD) for (const y of FIELD) { out.push({ table: "B", a: x, b: y, sizeA: 40, sizeB: 60 }); if (x !== y) out.push({ table: "B", a: x, b: y, sizeA: 60, sizeB: 60 }); }
  return out;
}

if (process.argv.includes("--report")) {
  const files = process.argv.slice(process.argv.indexOf("--report") + 1).filter((f) => f.endsWith(".json"));
  const games = files.flatMap((f) => (JSON.parse(readFileSync(f, "utf8")) as { results: Game[] }).results);
  const base = Object.fromEntries([...MILL, ...FIELD].map((k) => [k, sixtyOf(k)]));
  const nm = (k: string) => base[k]!.name.replace(/ \(working name\)/, "");
  const pct = (w: number, n: number) => (n ? (100 * w / n).toFixed(1) : "—");
  const err = (n: number) => (n ? Math.round(98 / Math.sqrt(n)) : 0);
  const of = (c: Cell) => games.filter((g) => g.table === c.table && g.a === c.a && g.b === c.b && g.sizeA === c.sizeA && g.sizeB === c.sizeB);
  const L: string[] = [];
  const same = JSON.stringify([...base["esper:undertow"]!.deck].sort((x, y) => x.cardId.localeCompare(y.cardId))) === JSON.stringify([...base["grixis:undertow"]!.deck].sort((x, y) => x.cardId.localeCompare(y.cardId)));
  const perCell = of(cells()[0]!).length;
  L.push("#### The Volmaw study — what a forty-card deck is worth", "", `*\`pnpm volmaw:study\`, pilot ${arg("pilot", "193")}, game one, master both seats, ${perCell} games a cell in table A (± ${err(perCell)}) and ${of(cells().find((c) => c.table === "B")!).length} in table B, seed ${arg("seed", "91")}. Every list has the Power out and is refilled to sixty by the builder's own repair. The cut: the lowest-rated nonland copies leave first, the lands scaled to the list's land share.*`, "");
  L.push("**The cuts** (what each field list holds at each size):", "", "| list | archetype | size | lands | nonland | what left from the size above |", "|---|---|---|---|---|---|");
  for (const k of FIELD) { let prev = base[k]!.deck; for (const s of [60, 50, 40, 30]) { const c = cutTo(base[k]!.deck, s); const gone = prev.flatMap((e) => { const now = c.find((x) => x.cardId === e.cardId)?.count ?? 0; return e.count > now ? [`${e.count - now} ${def(e.cardId).name}`] : []; }); L.push(`| ${nm(k)} | ${base[k]!.archetype} | ${s} | ${c.reduce((n, e) => n + (isLand(e.cardId) ? e.count : 0), 0)} | ${c.reduce((n, e) => n + (isLand(e.cardId) ? 0 : e.count), 0)} | ${s === 60 ? "—" : gone.join(", ")} |`); prev = c; } }
  L.push("", `**Table A — a mill list at sixty against a pilot's deck of each size** (the mill list's win rate; of its wins, the share by decking; the mean turn of those deckings).${same ? " The Esper and Grixis Undertow are the same sixty once the Power is out; both rows are shown, on different seeds." : ""}`, "", `| mill list | against | ${SIZES.map((s) => `${s} cards`).join(" | ")} | 40 − 60 |`, `|---|---|${SIZES.map(() => "---").join("|")}|---|`);
  for (const m of MILL) for (const f of FIELD) {
    const row = SIZES.map((s) => { const gs = of({ table: "A", a: m, b: f, sizeA: 60, sizeB: s }), w = gs.filter((g) => g.winner === "a"), dk = w.filter((g) => g.reason === "DECKED"); return { n: gs.length, w: w.length, text: `${pct(w.length, gs.length)} (${pct(dk.length, w.length)}% decked${dk.length ? `, turn ${(dk.reduce((a, g) => a + g.turns, 0) / dk.length).toFixed(1)}` : ""})` }; });
    L.push(`| ${nm(m)} (${m.split(":")[0]}) | ${nm(f)} | ${row.map((r) => r.text).join(" | ")} | ${row[1]!.n && row[3]!.n ? ((100 * row[1]!.w / row[1]!.n) - (100 * row[3]!.w / row[3]!.n)).toFixed(1) : "—"} |`);
  }
  L.push("", "| mill list | all three field lists | " + SIZES.map((s) => `${s} cards`).join(" | ") + " |", `|---|---|${SIZES.map(() => "---").join("|")}|`);
  for (const m of MILL) L.push(`| ${nm(m)} (${m.split(":")[0]}) | win rate | ${SIZES.map((s) => { const gs = games.filter((g) => g.table === "A" && g.a === m && g.sizeB === s); return `${pct(gs.filter((g) => g.winner === "a").length, gs.length)} ± ${err(gs.length)}`; }).join(" | ")} |`);
  { const all = (s: number) => games.filter((g) => g.table === "A" && g.sizeB === s); L.push(`| **all four** | win rate | ${SIZES.map((s) => `**${pct(all(s).filter((g) => g.winner === "a").length, all(s).length)}** ± ${err(all(s).length)}`).join(" | ")} |`, `| **all four** | mean turn the pilot is decked | ${SIZES.map((s) => { const dk = all(s).filter((g) => g.winner === "a" && g.reason === "DECKED"); return dk.length ? `${(dk.reduce((a, g) => a + g.turns, 0) / dk.length).toFixed(1)} (${dk.length} games)` : "—"; }).join(" | ")} |`, `| **all four** | the pilot's own wins by decking the mill list | ${SIZES.map((s) => `${all(s).filter((g) => g.winner === "b" && g.reason === "DECKED").length}`).join(" | ")} |`); }
  L.push("", "**Table B — the field lists against one another: forty cards against sixty, beside sixty against sixty** (the row list's win rate; the last column is what the smaller deck alone is worth to it).", "", "| the row list | against (at 60) | row at 60 | row at 40 | 40 − 60 |", "|---|---|---|---|---|");
  let sum = 0, k = 0;
  for (const x of FIELD) for (const y of FIELD) {
    const g40 = of({ table: "B", a: x, b: y, sizeA: 40, sizeB: 60 }), g60 = x === y ? [] : of({ table: "B", a: x, b: y, sizeA: 60, sizeB: 60 });
    const r40 = 100 * g40.filter((g) => g.winner === "a").length / (g40.length || 1), r60 = x === y ? 50 : 100 * g60.filter((g) => g.winner === "a").length / (g60.length || 1);
    sum += r40 - r60; k += 1;
    L.push(`| ${nm(x)} | ${nm(y)} | ${x === y ? "50 (mirror)" : `${r60.toFixed(1)} ± ${err(g60.length)}`} | ${r40.toFixed(1)} ± ${err(g40.length)} | ${(r40 - r60 >= 0 ? "+" : "") + (r40 - r60).toFixed(1)} |`);
  }
  L.push(`| **mean of the nine** | | | | **${(sum / k >= 0 ? "+" : "") + (sum / k).toFixed(1)}** |`, "");
  const text = L.join("\n") + "\n";
  if (arg("out", "")) { mkdirSync(dirname(arg("out", "")), { recursive: true }); writeFileSync(arg("out", ""), text); }
  console.log(text);
} else {
  const [si, sn] = arg("shard", "0/1").split("/").map(Number) as [number, number];
  const G = Number(arg("games", "100")), GB = Number(arg("games-b", String(2 * G))), seed0 = Number(arg("seed", "91"));
  const base = Object.fromEntries([...MILL, ...FIELD].map((k) => [k, sixtyOf(k)]));
  const results: Game[] = [];
  const all = cells();
  for (let p = 0; p < all.length; p++) {
    if (p % sn !== si) continue;
    const c = all[p]!;
    if (ONLY_TABLE && c.table !== ONLY_TABLE) continue;
    const A = { ...base[c.a]!, deck: c.sizeA === 60 ? base[c.a]!.deck : cutTo(base[c.a]!.deck, c.sizeA) }, B = { ...base[c.b]!, deck: c.sizeB === 60 ? base[c.b]!.deck : cutTo(base[c.b]!.deck, c.sizeB) };
    for (let g = 0; g < (c.table === "A" ? G : GB); g++) {
      const seatA = (g % 2) as 0 | 1, seed = seed0 + p * 1009 + g * 37;
      const [d0, d1] = seatA === 0 ? [A, B] : [B, A];
      const spec = { seed, players: [{ name: d0.key, decklist: [...d0.deck], agent: "heuristic:master" }, { name: d1.key, decklist: [...d1.deck], agent: "heuristic:master" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: 120 }, modifiers: [] } as unknown as MatchSpec;
      const r = await runMatch(spec, pool, [new HeuristicAgent(seed * 2 + 1, pool, difficultyProfile("master", d0.archetype, [...d1.deck], [...d0.deck])), new HeuristicAgent(seed * 2 + 2, pool, difficultyProfile("master", d1.archetype, [...d0.deck], [...d1.deck]))]);
      results.push({ ...c, seatA, winner: r.winner === null ? "draw" : r.winner === seatA ? "a" : "b", reason: r.reason, turns: r.turns });
    }
    console.error(`shard ${si}/${sn}: ${c.table} ${c.a}@${c.sizeA} vs ${c.b}@${c.sizeB} done`);
  }
  const out = arg("out", join(ROOT, `analysis/s75/volmaw/rr/shard${si}.json`));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ games: G, seed: seed0, shard: `${si}/${sn}`, results }));
}
