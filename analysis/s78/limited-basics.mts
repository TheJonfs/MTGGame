// S78 Part 2: the basic-land five in Sealed — 6,000 pools built by the Limited builder on v1.8; for each deck that plays one,
// its basics of the type, and the chance of two and of four among the cards seen by turns 4 to 10 (on the draw/play averaged).
import { readFileSync } from "node:fs"; import { join } from "node:path";
import { loadCardPool } from "../../packages/cards/src/loader.js";
import { rollSealedPool } from "../../packages/world/src/packs.js"; import { buildLimitedDeck } from "../../packages/world/src/limited-builder.js"; import { limitedView } from "../../packages/world/src/rating.js";
const R = process.cwd(), cards = loadCardPool(join(R, "data/cards")).cards, rd = (f: string) => JSON.parse(readFileSync(join(R, "data/convocation", f), "utf8"));
const sets = rd("sets.json"), set = sets.sets.find((s: any) => s.id === "plane"), recipe = rd("recipes.json").recipes.find((r: any) => r.id === "classic"), rating = limitedView(rd("card-rating.json"));
const five: Record<string, string> = { king_of_the_plains: "plains", master_of_the_islands: "island", lord_of_the_swamps: "swamp", primal_of_the_mountains: "mountain", alpha_of_the_forests: "forest" };
const lc = (n: number, k: number) => { let s = 0; for (let i = 0; i < k; i++) s += Math.log(n - i) - Math.log(i + 1); return s; };
const atLeast = (N: number, K: number, n: number, m: number) => { let p = 0; for (let k = m; k <= Math.min(K, n); k++) if (n - k <= N - K) p += Math.exp(lc(K, k) + lc(N - K, n - k) - lc(N, n)); return p; };
const st: Record<string, { inPool: number; n: number; copies: number; basics: number[]; lands: number }> = {}; for (const k in five) st[k] = { inPool: 0, n: 0, copies: 0, basics: [], lands: 0 };
const N = 6000; let first = true;
for (let i = 0; i < N; i++) { const pool = rollSealedPool(set, recipe, cards, sets.power, 78 * 100003 + i, 6).flat() as string[], b: any = buildLimitedDeck(pool, rating, cards, {}), deck = b.deck ?? b.decklist;
  if (first) { console.log(Object.keys(b)); first = false; }
  const c = (id: string) => deck.filter((e: any) => (e.cardId ?? e) === id).reduce((a: number, e: any) => a + (e.count ?? 1), 0);
  for (const k in five) { if (pool.includes(k)) st[k]!.inPool++; const m = c(k); if (m) { st[k]!.n++; st[k]!.copies += m; st[k]!.basics.push(c(five[k]!)); } } }
const T = rating.cards as any, two = Object.entries(T).filter(([, r]: any) => r.prior === 1.5).map(([, r]: any) => r.rating as number), mean = two.reduce((a, b) => a + b, 0) / two.length;
console.log(`tier-2 mean Limited ${mean.toFixed(2)}, ${two.length} cards`);
console.log("| card | pools with it | decks playing it | basics: mean (min–max) | ≥8 basics | two by T4 | four by T6 | four by T8 | four by T10 | Limited |\n|---|---|---|---|---|---|---|---|---|---|");
for (const k in five) { const s = st[k]!, av = (seen: number, m: number) => (100 * s.basics.reduce((a, K) => a + (atLeast(40, K, seen, m) + atLeast(40, K, seen - 1, m)) / 2, 0) / s.n).toFixed(0);
  console.log(`| ${cards.get(k)!.name} | ${s.inPool} | ${s.n} | ${(s.basics.reduce((a, b) => a + b, 0) / s.n).toFixed(1)} (${Math.min(...s.basics)}–${Math.max(...s.basics)}) | ${(100 * s.basics.filter((b) => b >= 8).length / s.n).toFixed(0)}% | ${av(11, 2)}% | ${av(13, 4)}% | ${av(15, 4)}% | ${av(17, 4)}% | ${T[k].rating.toFixed(2)} |`); }
console.log(two.map((x) => x).sort((a, b) => b - a).slice(0, 12).map((x) => x.toFixed(2)).join(" "), Object.entries(T).filter(([, r]: any) => r.prior === 1.5).sort((a: any, b: any) => b[1].rating - a[1].rating).slice(0, 12).map(([k]) => k).join(", "));
