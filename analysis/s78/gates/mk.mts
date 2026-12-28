// S78 Part 3 — makes the deck files for a gate trial: tsx mk.mts <rows.txt> <outdir>
// a row: <gate> <list> <tag> <from:n:to[;…]>  (base = the registered list, or <outdir>/../built/<gate>-<list>.json when one exists)
// The seventy-five stays legal: a card the sixty takes past its cap leaves the fifteen, and a card the sixty gave up takes the place.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs"; import { join } from "node:path";
import { loadCardPool } from "../../../packages/cards/src/loader.js"; import { fieldFormat } from "../../../packages/world/src/formats.js";
import { checkDeck, copyLimit, isBasic, sideboardProblem } from "../../../packages/world/src/legality.js";
const [rows, out] = process.argv.slice(2) as [string, string], R = process.cwd(), pool = loadCardPool(join(R, "data/cards")).cards; mkdirSync(out, { recursive: true });
type D = { cardId: string; count: number }[]; let bad = 0; const size = (d: D) => d.reduce((a, e) => a + e.count, 0);
for (const line of readFileSync(rows, "utf8").split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  const [g, k, tag, sw] = line.trim().split(/\s+/) as [string, string, string, string], f = fieldFormat(g)!;
  const l = JSON.parse(readFileSync(`data/convocation/formats/${g}/lists.json`, "utf8")).lists.find((x: any) => x.key === k);
  const m = new Map<string, number>(l.decklist.map((e: any) => [e.cardId, e.count])), s = new Map<string, number>((l.sideboard ?? []).map((e: any) => [e.cardId, e.count])), gone: string[] = [];
  try {
    for (const one of sw.split(";")) { const [a, n, b] = one.split(":") as [string, string, string]; if (!pool.has(b)) throw new Error(`no card ${b}`); if ((m.get(a) ?? 0) < +n) throw new Error(`holds ${m.get(a) ?? 0} ${a}, not ${n}`); m.set(a, m.get(a)! - +n); m.set(b, (m.get(b) ?? 0) + +n); if (!isBasic(a) && !pool.get(a)!.types.includes("Land")) for (let i = 0; i < +n; i++) gone.push(a); }
    const room = (c: string) => copyLimit(pool.get(c)!, f.rule) - (m.get(c) ?? 0) - (s.get(c) ?? 0); let left = 0; const moved: string[] = [];
    for (const c of [...s.keys()]) while (!isBasic(c) && room(c) < 0 && s.get(c)! > 0) { s.set(c, s.get(c)! - 1); left++; moved.push(c); }
    for (const c of gone) if (left > 0 && room(c) > 0) { s.set(c, (s.get(c) ?? 0) + 1); left--; moved.push("+" + c); }
    const D = [...m].filter(([, n]) => n > 0).map(([cardId, count]) => ({ cardId, count })), S = [...s].filter(([, n]) => n > 0).map(([cardId, count]) => ({ cardId, count }));
    const p = [...checkDeck(D, null, f.rule, pool).problems, ...(size(D) !== 60 ? [`${size(D)} cards`] : []), ...(S.length ? [sideboardProblem(D, S, f.rule, pool)].filter(Boolean) : [])]; if (p.length) throw new Error(p.join("; "));
    writeFileSync(`${out}/${g}-${k}-${tag}.json`, JSON.stringify(D)); if (S.length) writeFileSync(`${out}/${g}-${k}-${tag}.side.json`, JSON.stringify(S));
    console.log(`ok ${g}:${k} ${tag} lands ${D.filter((e) => pool.get(e.cardId)!.types.includes("Land")).reduce((a, e) => a + e.count, 0)}${moved.length ? ` side ${moved.join(" ")}` : ""}${left ? ` (fifteen short by ${left})` : ""}`);
  } catch (e) { bad++; console.log(`BAD ${g}:${k} ${tag}: ${(e as Error).message}`); }
}
process.exit(bad ? 1 : 0);
