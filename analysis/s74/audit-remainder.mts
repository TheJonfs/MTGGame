/** S74 Part 7 — the audit's owed remainder (docs/reference/vintage-audit-s73.md, "Owed, by format") against the tables
 *  of record, lowest in matches first.   npx tsx analysis/s74/audit-remainder.mts > analysis/s74/audit-remainder.md */
import { readFileSync } from "node:fs";
import { FORMAT_FIELD } from "../../packages/sim/src/open-decks.ts";
const doc = readFileSync("docs/reference/vintage-audit-s73.md", "utf8"); const at = doc.indexOf("## Owed, by format"); if (at < 0) throw new Error("no Owed section");
const ids: Record<string, string> = { Peasant: "peasant", Naya: "naya", Esper: "esper", Mardu: "mardu", Grixis: "grixis", Jund: "jund", Jeskai: "jeskai", Sultai: "sultai", Abzan: "abzan", Temur: "temur", Bant: "bant", Bodies: "bodies", "Nothing Dear": "nothing-dear", "the Open": "open", Open: "open" };
const rows: { fmt: string; key: string; name: string; m: number; g1: number; was?: number }[] = []; const lost: string[] = []; let named = 0;
for (const m of doc.slice(at).matchAll(/^- \*\*(.+?)\*\* \((\d+)\): (.+)\.$/gm)) {
  const fmt = ids[m[1]!]; if (!fmt) throw new Error(`format ${m[1]}`);
  const names = m[3]!.split(", "); if (names.length !== Number(m[2])) lost.push(`${fmt}: the audit counts ${m[2]} and names ${names.length}`); named += names.length;
  const T = JSON.parse(readFileSync(`data/convocation/formats/${fmt}/matches.json`, "utf8")).byList; const P = JSON.parse(readFileSync(`analysis/s74/record-prev/${fmt}-matches.json`, "utf8")).byList;
  const used = new Set<string>();
  for (const n of names) { const hit = Object.entries(FORMAT_FIELD[fmt]!).find(([k, l]) => l.name === n && !used.has(k)); if (!hit || !T[hit[0]]) { lost.push(`${fmt}: ${n}`); continue; } used.add(hit[0]); rows.push({ fmt, key: hit[0], name: n, m: T[hit[0]].matches, g1: T[hit[0]].gameOne, was: P[hit[0]]?.matches }); }
}
console.log(`${named} lists named in the audit's Owed section; ${rows.length} are in today's fields.\n\n| format | list | matches | game one | was (pilot 177/183) | move |\n|---|---|---|---|---|---|`);
for (const r of rows.sort((a, b) => a.m - b.m)) console.log(`| ${r.fmt} | ${r.name} (${r.key}) | ${r.m.toFixed(1)} | ${r.g1.toFixed(1)} | ${r.was ?? "—"} | ${r.was == null ? "new" : (r.m - r.was >= 0 ? "+" : "") + (r.m - r.was).toFixed(1)} |`);
if (lost.length) console.log(`\nNamed but not in today's field or table: ${lost.join("; ")}`);
