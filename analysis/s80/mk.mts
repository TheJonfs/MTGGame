/** S80: decks for a gate, checked against its rule: npx tsx analysis/s80/mk.mts <gate> <drafts.txt> <outdir>
 *   a line: <tag> | n card, n card, … [|| n card, … (fifteen)] ; the fifteen is the field builder's when none is given. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { loadCardPool } from "../../packages/cards/src/loader.ts";
import { fieldFormat } from "../../packages/world/src/formats.ts";
import { checkDeck, sideboardProblem } from "../../packages/world/src/legality.ts";
import { buildSideboard } from "../../packages/world/src/constructed-builder.ts";
import { answersCreatures, answersRelics } from "../../packages/world/src/sideboard-ai.ts";
const [gate, file, out] = process.argv.slice(2) as [string, string, string], pool = loadCardPool("data/cards").cards, f = fieldFormat(gate)!, rating = JSON.parse(readFileSync("data/convocation/card-rating.json", "utf8")); mkdirSync(out, { recursive: true });
const parse = (s: string) => { const m = new Map<string, number>(); for (const x of s.split(",").map((x) => x.trim()).filter(Boolean)) { const [, n, id] = /^(\d+) (\w+)$/.exec(x) ?? []; if (!id || !pool.has(id)) throw new Error(`no card "${x}"`); m.set(id, (m.get(id) ?? 0) + +n!); } return [...m].map(([cardId, count]) => ({ cardId, count })); };
const size = (d: { count: number }[]) => d.reduce((a, e) => a + e.count, 0); let bad = 0;
for (const line of readFileSync(file, "utf8").split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue; const i = line.indexOf("|"), tag = line.slice(0, i).trim(), [main, side] = line.slice(i + 1).split("||") as [string, string?];
  try {
    const D = parse(main), want = f.rule.maxCards ?? 60; let S = side ? parse(side) : buildSideboard(D as never, f, rating, pool, answersRelics, answersCreatures);
    const p = [...checkDeck(D as never, null, f.rule, pool).problems, ...(size(D) !== want ? [`${size(D)} cards`] : []), ...(size(S) !== 15 ? [`fifteen has ${size(S)}`] : []), ...[sideboardProblem(D as never, S as never, f.rule, pool)].filter(Boolean)]; if (p.length) throw new Error(p.join("; "));
    writeFileSync(`${out}/${tag}.json`, JSON.stringify(D)); writeFileSync(`${out}/${tag}.side.json`, JSON.stringify(S));
    console.log(`ok ${tag} lands ${size(D.filter((e) => pool.get(e.cardId)!.types.includes("Land")))} | side ${S.map((e) => `${e.count} ${e.cardId}`).join(", ")}`);
  } catch (e) { bad++; console.log(`BAD ${tag}: ${(e as Error).message}`); }
}
process.exit(bad ? 1 : 0);
