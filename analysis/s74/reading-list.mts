/**
 * S74 Part 7 — the ADR-191 reading list from Chris's logs: his game record in every run log under docs/debug_logs,
 * the registered list his sixty is nearest to (cards shared of sixty, every format's active field), and that list's
 * game-one mean in the table of record.   npx tsx analysis/s74/reading-list.mts > analysis/s74/reading-list.md
 */
import { readFileSync, readdirSync } from "node:fs";
import { FORMAT_FIELD } from "../../packages/sim/src/open-decks.ts";
type Deck = { cardId: string; count: number }[];
const bag = (d: Deck) => { const m = new Map<string, number>(); for (const c of d) m.set(c.cardId, (m.get(c.cardId) ?? 0) + c.count); return m; };
const shared = (a: Map<string, number>, b: Map<string, number>) => { let n = 0; for (const [k, v] of a) n += Math.min(v, b.get(k) ?? 0); return n; };
const means = (f: string) => JSON.parse(readFileSync(`data/convocation/formats/${f}/means.json`, "utf8")).byList as Record<string, number>;
const rows = new Map<string, { fmt: string; key: string; name: string; w: number; l: number; logs: string[]; overlap: number }>();
const skipped: string[] = [];
for (const file of readdirSync("docs/debug_logs").filter((f) => f.endsWith(".json")).sort()) {
  const log = JSON.parse(readFileSync(`docs/debug_logs/${file}`, "utf8"));
  const ev = log.event; const me = ev?.field?.findIndex((s: { human?: boolean }) => s.human);
  const deck: Deck | undefined = [log.deck, ev?.decklists?.[ev.formatId], log.decklists?.[ev?.formatId], ev?.field?.[me]?.deck].find((d) => Array.isArray(d) && d.length > 0);
  if (!ev || me == null || me < 0 || !deck) { skipped.push(`${file} (no event or deck)`); continue; }
  let w = 0, l = 0;
  const series = [...(ev.results ?? []), ...((ev.bracket?.rounds ?? []) as unknown[][]).flat()] as { a: number; b: number; series?: { games: { winner: number | null }[] } }[];
  for (const r of series) { if (r.a !== me && r.b !== me) continue; const side = r.a === me ? 0 : 1; for (const g of r.series?.games ?? []) { if (g.winner === side) w++; else if (g.winner === 1 - side) l++; } }
  if (w + l === 0) { skipped.push(`${file} (no games of his)`); continue; }
  const mine = bag(deck); const size = [...mine.values()].reduce((a, b) => a + b, 0);
  let best = { fmt: "", key: "", name: "", n: -1 };
  const fmts = Object.keys(FORMAT_FIELD).sort((a, b) => (a === ev.formatId ? -1 : b === ev.formatId ? 1 : 0)); // the run's own format wins a tie
  for (const f of fmts) for (const [k, list] of Object.entries(FORMAT_FIELD[f]!)) { const n = shared(mine, bag(list.decklist)); if (n > best.n) best = { fmt: f, key: k, name: list.name, n }; }
  { let own = { fmt: "", key: "", name: "", n: -1 }; for (const [k, list] of Object.entries(FORMAT_FIELD[ev.formatId] ?? {})) { const n = shared(mine, bag(list.decklist)); if (n > own.n) own = { fmt: ev.formatId, key: k, name: list.name, n }; } if (own.n >= 0.9 * size) best = own; } // a list registered in the run's own format is read there
  if (best.n < 0.75 * size) { skipped.push(`${file} (${w}–${l}; nearest ${best.fmt}:${best.key} shares ${best.n} of ${size}; run in ${ev.formatId})`); continue; }
  const id = `${best.fmt}:${best.key}`; const r = rows.get(id) ?? { fmt: best.fmt, key: best.key, name: best.name, w: 0, l: 0, logs: [], overlap: 60 };
  r.w += w; r.l += l; r.logs.push(`${ev.formatId} ${w}–${l}, ${best.n}/${size}`); r.overlap = Math.min(r.overlap, best.n); rows.set(id, r);
}
const out = [...rows.values()].map((r) => { const rate = means(r.fmt)[r.key]; const his = (100 * r.w) / (r.w + r.l); return { ...r, rate, his, gap: rate == null ? NaN : his - rate }; }).sort((a, b) => b.gap - a.gap);
console.log("| list | format | his games | the pilot's game one | gap | his runs (format, games, cards shared with the registered sixty) |\n|---|---|---|---|---|---|");
for (const r of out) console.log(`| ${r.name} | ${r.fmt} | ${r.w}–${r.l} (${r.his.toFixed(0)}%) | ${r.rate ?? "—"} | **${Number.isNaN(r.gap) ? "—" : r.gap.toFixed(0)}** | ${r.logs.join("; ")} |`);
console.log("\nLogs not on the list:"); for (const s of skipped) console.log(`- ${s}`);
