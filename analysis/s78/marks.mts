// Which colours of a deck are its main ones? Resolved pips by list, for the standings' marks (S78, Chris).
import { readFileSync, readdirSync } from "node:fs";
import { loadCardPool } from "../../packages/cards/src/loader.ts";
import { parseManaCost, cardColors } from "../../packages/cards/src/index.ts";
const pool = loadCardPool("data/cards").cards;
const seen = new Set<string>();
function read(label: string, deck: any[]) {
  const pips: any = {}, any_: any = {}; const hy: string[][] = [];
  for (const e of deck) { const d = pool.get(e.cardId)!; if (d.types.includes("Land")) continue; const c = parseManaCost(d.manaCost);
    for (const k of cardColors(d)) any_[k] = (any_[k] ?? 0) + e.count;
    for (const [k, n] of Object.entries(c.colored)) if (n) pips[k] = (pips[k] ?? 0) + n * e.count;
    for (const h of c.hybrid) for (let i = 0; i < e.count; i++) hy.push(h as any); }
  const firm = { ...pips };
  for (const h of hy) { const w = h.map((k) => firm[k] ?? 0), t = w[0]! + w[1]!; h.forEach((k, i) => { pips[k] = (pips[k] ?? 0) + (t ? w[i]! / t : 0.5); }); }
  const tot = Object.values(pips).reduce((a: any, b: any) => a + b, 0) as number;
  const top = Math.max(...Object.values(pips) as number[]);
  const r = Object.keys(any_).map((k) => [k, (pips[k] ?? 0)] as const).sort((a, b) => b[1] - a[1]);
  console.log(label.padEnd(34), r.map(([k, n]) => `${k} ${n.toFixed(1)} (${Math.round(100 * n / tot)}% ${Math.round(100 * n / top)}t)`).join("  "));
}
for (const f of readdirSync("docs/debug_logs")) if (f.includes("AltCorona")) read("ALT", JSON.parse(readFileSync("docs/debug_logs/" + f, "utf8")).deck);
for (const f of ["nothing-weak", "naya", "peasant", "grixis", "sultai"]) for (const l of JSON.parse(readFileSync(`data/convocation/formats/${f}/lists.json`, "utf8")).lists) read(`${f}:${l.key}`, l.decklist);
