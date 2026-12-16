/**
 * pnpm field:metrics --format <id> [--dial 10 | --swiss short|grand|SEATSxROUNDS] [--shrink 2] [--top 12] [--high-grounds] [--against <id>] [--out file.md]
 *
 * Post-S77 (Chris): what a field is made of — prevalence, edge, lift and the winning mix (field-metrics.ts) — from the
 * format's active lists and its table of record (data/convocation/formats/<id>/matches.json). Prints the report, or
 * writes it with --out. `--against` adds how alike the two fields are. The app shows the same numbers at /metrics.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { FORMAT_FIELD } from "@shandalar/sim/open-decks";
import { fieldFormat } from "./formats.js";
import { SWISS_GRAND, SWISS_SHORT, fieldMetrics, fieldSimilarity, type CardMetric, type FieldMetrics, type FieldPairs } from "./field-metrics.js";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const flag = (k: string) => process.argv.includes(`--${k}`);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const pool = loadCardPool(join(ROOT, "data/cards")).cards;
const swissArg = arg("swiss", "");
const swiss = swissArg === "short" ? SWISS_SHORT : swissArg === "grand" ? SWISS_GRAND : swissArg ? (() => { const [seats, rounds] = swissArg.split("x").map(Number); if (!seats || !rounds) throw new Error(`--swiss: short, grand or SEATSxROUNDS, not ${swissArg}`); return { seats, rounds }; })() : undefined;
const opts = { dial: Number(arg("dial", "10")), shrink: Number(arg("shrink", "2")), highGrounds: flag("high-grounds"), ...(swiss ? { swiss } : {}) };

function read(format: string): { m: FieldMetrics; when: string } {
  const lists = FORMAT_FIELD[format];
  if (!lists) throw new Error(`no field for "${format}" (known: ${Object.keys(FORMAT_FIELD).join(", ")})`);
  const file = join(ROOT, "data/convocation/formats", format, "matches.json");
  if (!existsSync(file)) throw new Error(`"${format}" has no table of record (${file})`);
  const t = JSON.parse(readFileSync(file, "utf8")) as { when: string; byList: Record<string, { matches: number }>; byPair: FieldPairs };
  const rates = Object.fromEntries(Object.entries(t.byList).map(([k, v]) => [k, v.matches]));
  return { m: fieldMetrics(Object.values(lists), rates, t.byPair, pool, opts), when: t.when };
}

const format = arg("format", "open");
const top = Number(arg("top", "12"));
const { m, when } = read(format);
const f = (x: number, d = 2) => x.toFixed(d);
const s = (x: number, d = 1) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d);
const table = (title: string, rows: CardMetric[]) => [
  `### ${title}`, "",
  "| card | lists | copies where played | prevalence | edge | shrunk | lift (shrunk) | raw lift | mix |", "|---|---|---|---|---|---|---|---|---|",
  ...rows.map((c) => `| ${c.name} | ${c.lists} | ${f(c.copiesWherePlayed, 1)} | ${f(c.prevalence)} | ${s(c.edge)} | ${s(c.shrunk)} | ${s(c.shrunkLift, 2)} | ${s(c.lift, 2)} | ${f(c.mix)} |`), "",
];
const by = (k: keyof CardMetric, dir = -1) => [...m.cards].sort((a, b) => dir * ((a[k] as number) - (b[k] as number))).slice(0, top);
const out = [
  `# ${fieldFormat(format)?.name ?? format} — what the field is made of`, "",
  `*\`pnpm field:metrics --format ${format}\`; the table of record of ${when}, match win rates. ${m.swiss ? `The mix is the Top 8 of a simulated Swiss event, ${m.swiss.seats} seats and ${m.swiss.rounds} rounds` : `Dial ${m.dial}`}, shrink ${m.shrink}${opts.highGrounds ? ", the High Grounds counted" : ""}.*`, "",
  `${m.lists.length} lists, ${m.cards.length} cards counted. **Staples** (prevalence 0.5 or more): ${m.staples}. **In one list only**: ${m.oneList}. **The winning mix holds** ${f(m.effectiveLists, 1)} lists' worth.`, "",
  "| list | matches | weight in the mix |", "|---|---|---|",
  ...m.lists.map((l) => `| ${l.name} | ${f(l.winRate, 1)} | ${f(100 * l.weight, 0)}% |`), "",
  ...table("Prevalence — copies per list", by("prevalence")),
  ...table("Edge, shrunk — how good the lists that play it are", by("shrunk")),
  ...table("Lift (prevalence × shrunk edge), top — common and in winning lists", by("shrunkLift")),
  ...table("Lift, bottom", by("shrunkLift", 1)),
  ...table("In the winning mix", by("mix")),
];
const against = arg("against", "");
if (against) {
  const o = read(against).m;
  out.push(`### Against ${fieldFormat(against)?.name ?? against}`, "", `Alike by prevalence: ${f(fieldSimilarity(m, o))}; by the winning mix: ${f(fieldSimilarity(m, o, "mix"))} (1 the same proportions, 0 nothing shared).`, "");
}
const text = out.join("\n");
const file = arg("out", "");
if (file) { writeFileSync(join(ROOT, file), text); console.log(`field:metrics — ${format}: ${m.lists.length} lists, ${m.cards.length} cards → ${file}`); } else console.log(text);
