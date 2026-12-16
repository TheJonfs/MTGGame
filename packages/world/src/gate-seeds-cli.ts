/**
 * pnpm gate:seeds --format <id> --lists fmt:key[=newkey],… [--cut 40] [--write] [--report file.md]
 *
 * S76 Part 4: a gate's seed lists, each the builder's repair of one registered list under the gate's rule
 * (`buildConstructedDeck`, stock — no tinkering): what the rule or the ban takes is refilled from the legal pool in
 * the list's colours and roles. `--cut 40` (Volmaw): the repair is made at sixty and the sixty is then scaled to
 * forty — every card keeps its share, lands and nonland apart (S75's second cut: no card is chosen, only the size).
 * The registered fifteen is carried when every card of it is legal beside the new deck; otherwise the illegal cards
 * leave and the builder's fifteen for the new deck fills the gaps. A guide is carried when every card its rows bring in
 * is still in the fifteen and every card they name to leave is still in the deck.
 *
 * Prints, per list: the swaps, the lands before and after (by card), and whether the result is legal. With `--write`
 * the lists go to data/convocation/formats/<id>/lists.json (unrecorded: no matches.json is written here).
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { FORMAT_DECKS } from "@shandalar/sim/open-decks";
import { fieldFormat, type ConstructedFormat } from "./formats.js";
import { buildConstructedDeck, buildSideboard, scaledTo } from "./constructed-builder.js";
import { checkDeck, isBasic, unsized } from "./legality.js";
import { answersCreatures, answersRelics } from "./sideboard-ai.js";
import type { CardRatingTable } from "./rating.js";
import type { Decklist } from "./state.js";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const pool = loadCardPool(join(ROOT, "data/cards")).cards;
const rating = JSON.parse(readFileSync(join(ROOT, "data/convocation/card-rating.json"), "utf8")) as CardRatingTable;
const ID = arg("format", ""), CUT = Number(arg("cut", "0")), WRITE = process.argv.includes("--write");
const format = fieldFormat(ID);
if (!format) throw new Error(`gate:seeds — no format ${ID}`);
const name = (id: string) => pool.get(id)?.name ?? id;
const isLand = (id: string) => !!pool.get(id)?.types.includes("Land");
const size = (l: Decklist) => l.reduce((n, e) => n + e.count, 0);
const asMap = (l: Decklist) => new Map(l.map((e) => [e.cardId, e.count]));
/** The repair is made at sixty with no ceiling (a forty-card format's lists are cut afterwards). */
const sixty: ConstructedFormat = { ...format, rule: { ...unsized(format.rule), minCards: 60 } };

/** A registered fifteen beside its deck: fifteen cards at most, and the seventy-five within the copy caps and the
 * per-card rules (open-gen-cli's check, which is not exported). True when it has a problem. */
function checkSideboardList(deck: Decklist, side: Decklist, rule: ConstructedFormat["rule"], cards: typeof pool): string | null {
  const n = size(side); if (n > 15) return `${n} cards`;
  const both = [...deck, ...side.filter((e) => !isBasic(e.cardId))];
  const c = checkDeck(both, null, unsized(rule), cards);
  return c.ok ? null : c.problems.join("; ");
}
const diff = (a: Decklist, b: Decklist) => {
  const A = asMap(a), B = asMap(b), out: string[] = [], inn: string[] = [];
  for (const id of new Set([...A.keys(), ...B.keys()])) { const d = (B.get(id) ?? 0) - (A.get(id) ?? 0); if (d < 0) out.push(`${-d} ${name(id)}`); if (d > 0) inn.push(`${d} ${name(id)}`); }
  return { out: out.sort(), in: inn.sort() };
};
const landLine = (l: Decklist) => l.filter((e) => isLand(e.cardId)).sort((x, y) => y.count - x.count || x.cardId.localeCompare(y.cardId)).map((e) => `${e.count} ${name(e.cardId)}`).join(", ");

type Guide = { in: string; n: number; out?: string[]; when: string[]; unless?: string[] }[];
type Plan = { for?: "opponents"; piece: string; pieces?: string[]; setup: { card: string; bury: { card: string; count: number }[] }[]; start: { card: string; on: string }[]; dig: string[]; fuel: string[]; answers: { counter: string[]; graveyardExile: boolean; discardBeforeTurn: number } } & Record<string, unknown>;
type Out = { key: string; name: string; title: string; archetype: string; source: string; /** ADR-199 */ poolAt: number; portOf: string; decklist: Decklist; sideboard?: Decklist; plan?: Plan };
const lists: Out[] = [], guides: Record<string, Guide> = {}, guidesOnly: string[] = [], report: string[] = [], failed: string[] = [];
const fileOf = (f: string) => JSON.parse(readFileSync(join(ROOT, `data/convocation/formats/${f}/${f === "open" ? "contributed" : "lists"}.json`), "utf8")) as { guides?: Record<string, Guide>; guidesOnly?: string[]; plans?: Record<string, Plan>; lists: { key: string; plan?: Plan }[] };

const SPECS = arg("lists", "").split(",").filter(Boolean), THIRD = Math.max(1, Math.floor(SPECS.length / 3));
/** By repair alone: card → the number of seeds it entered that did not play it. */
const entered = new Map<string, number>(), fired: string[] = [];
for (const spec of SPECS) {
  const [src, as] = spec.split("=") as [string, string | undefined], [f, k] = src.split(":") as [string, string];
  const l = FORMAT_DECKS[f]?.[k]; if (!l) throw new Error(`gate:seeds — no list ${src}`);
  const key = as ?? k; if (lists.some((x) => x.key === key)) throw new Error(`gate:seeds — the key ${key} twice (name one with =newkey)`);
  // S77 (Part 4): the fill is spread — a card the repair has already brought into a third of the format's seeds is
  // passed over for the next card in the slot, unless nothing else is legal there (`b.forced`, reported)
  const avoid = new Set([...entered].filter(([, k]) => k >= THIRD).map(([id]) => id));
  const b = buildConstructedDeck(sixty, rating, 1, [{ key: src, archetype: l.archetype, decklist: [...l.decklist] }], pool, { from: src, tinker: "stock", avoid });
  for (const e of b.added) if (!l.decklist.some((x) => x.cardId === e.cardId) && !isBasic(e.cardId)) entered.set(e.cardId, (entered.get(e.cardId) ?? 0) + 1);
  for (const id of b.forced) fired.push(`${name(id)} into ${l.name} (nothing else legal in the slot)`);
  const repaired = b.deck, deck = CUT ? scaledTo(repaired, CUT, pool) : repaired;
  const check = checkDeck(deck, null, format.rule, pool);
  const d = diff([...l.decklist], repaired);
  const swapLine = d.out.length ? `−${d.out.join(", ")}; +${d.in.join(", ")}` : "nothing";
  let side: Decklist | undefined = l.sideboard ? [...l.sideboard] : undefined, sideNote = "none registered (the field builds one)", whole = false;
  if (side) {
    if (!checkSideboardList(deck, side, format.rule as never, pool)) { whole = true; sideNote = "carried whole"; }
    else {
      // drop what the rule takes one copy at a time, then fill from the builder's fifteen for the new deck
      const kept: Decklist = [];
      for (const e of side) for (let i = 0; i < e.count; i++) { const trial = [...kept]; const at = trial.find((x) => x.cardId === e.cardId); if (at) trial[trial.indexOf(at)] = { cardId: e.cardId, count: at.count + 1 }; else trial.push({ cardId: e.cardId, count: 1 }); if (!partialProblem(deck, trial)) { kept.length = 0; kept.push(...trial); } }
      const built = buildSideboard(deck, format, rating, pool, answersRelics, answersCreatures);
      for (const e of built) for (let i = 0; i < e.count && size(kept) < 15; i++) { const trial = [...kept]; const at = trial.find((x) => x.cardId === e.cardId); if (at) trial[trial.indexOf(at)] = { cardId: e.cardId, count: at.count + 1 }; else trial.push({ cardId: e.cardId, count: 1 }); if (!partialProblem(deck, trial)) { kept.length = 0; kept.push(...trial); } }
      const sd = diff(side, kept);
      side = kept; sideNote = `−${sd.out.join(", ") || "nothing"}; +${sd.in.join(", ") || "nothing"}`;
      if (size(side) !== 15 || checkSideboardList(deck, side, format.rule as never, pool)) { sideNote += ` — NOT a legal fifteen (${size(side)} cards): dropped`; side = undefined; }
    }
  }
  const g = fileOf(f).guides?.[k];
  let guideNote = "no guide";
  if (g && side && g.every((r) => (side!.find((e) => e.cardId === r.in)?.count ?? 0) >= 1 && (r.out ?? []).every((o) => deck.some((e) => e.cardId === o)))) { guides[key] = g; if (fileOf(f).guidesOnly?.includes(k)) guidesOnly.push(key); guideNote = "guide carried"; }
  else if (g) guideNote = "guide not carried (its cards moved)";
  // the plan: carried when the deck still holds its piece, a setup and a start; the cards it names that left are dropped from it
  const srcPlan = fileOf(f).lists.find((x) => x.key === k)?.plan ?? fileOf(f).plans?.[k];
  const has = (id: string) => deck.some((e) => e.cardId === id);
  let plan: Plan | undefined, archetype: string = l.archetype, planNote = "";
  if (srcPlan) {
    const pieces = (srcPlan.pieces ?? [srcPlan.piece]).filter(has), copies = (id: string) => deck.find((e) => e.cardId === id)?.count ?? 0, setup = srcPlan.setup.filter((x) => has(x.card) && x.bury.every((b) => copies(b.card) >= b.count) /* S77, concern 135: a setup that buries more copies than the deck holds is not this deck's */), start = srcPlan.start.filter((x) => has(x.card) && has(x.on));
    if (pieces.length && setup.length && start.length) { plan = { ...srcPlan, piece: pieces[0]!, ...(srcPlan.pieces ? { pieces } : {}), setup, start, dig: srcPlan.dig.filter(has), fuel: srcPlan.fuel.filter(has), answers: { ...srcPlan.answers, counter: srcPlan.answers.counter.filter(has) } }; planNote = " Its plan is carried, less the cards that left."; }
    else { if (archetype === "combo") archetype = "midrange"; planNote = " Its plan is not carried (a piece, the setup or the start left, or the setup asks more copies than the deck holds)."; }
  }
  const source = `S77 seed: ${f}'s ${l.name}, the builder's repair under ${format.name}'s rule${CUT ? `, then scaled to ${CUT} (lands in proportion)` : ""}. The sixty: ${swapLine}. The fifteen: ${sideNote}.${planNote}`;
  if (!check.ok) failed.push(`${l.name} (${src}): ${check.problems.join("; ")}`);
  else lists.push({ key, name: l.name, title: l.title, archetype, source, poolAt: pool.size, portOf: src, decklist: deck, ...(side ? { sideboard: side } : {}), ...(plan ? { plan } : {}) });
  report.push(`| ${l.name} | ${f} | ${l.archetype} | ${d.out.length ? d.out.join(", ") : "—"} | ${d.in.length ? d.in.join(", ") : "—"} | ${landLine([...l.decklist])} | ${landLine(deck)} | ${check.ok ? `legal, ${size(deck)}` : `**not legal**: ${check.problems.join("; ")}`} | ${sideNote}; ${guideNote} |`);
}
/** A partial fifteen's problem other than its size: the copy caps and the per-card rules beside the deck. */
function partialProblem(deck: Decklist, side: Decklist): boolean {
  const filler = 15 - size(side);
  // pad with a basic the deck may always add, so only the cards themselves are judged
  const basic = ["swamp", "island", "forest", "mountain", "plains"].find((b) => pool.has(b) && isBasic(b))!;
  const padded = filler > 0 ? [...side.filter((e) => e.cardId !== basic), { cardId: basic, count: filler + (side.find((e) => e.cardId === basic)?.count ?? 0) }] : side;
  return !!checkSideboardList(deck, padded, format!.rule as never, pool);
}

const head = [`### ${format.name} — ${lists.length} seeds${failed.length ? `, ${failed.length} the repair could not make legal` : ""}`, "", "| list | from | archetype | leaves the sixty | comes in | lands before | lands after | result | the fifteen |", "|---|---|---|---|---|---|---|---|---|", ...report];
if (failed.length) head.push("", "Not made legal: " + failed.join(" · "));
head.push("", `The spread (no card into more than a third of the seeds — ${THIRD} of ${SPECS.length} — by repair alone): ${[...entered].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1]).map(([id, k]) => `${name(id)} ${k}`).join(", ") || "no card entered two seeds"}. ${fired.length ? `**Past the third, nothing else being legal**: ${fired.join("; ")}.` : "The limit forced nothing."}`);
const text = head.join("\n") + "\n";
console.log(text);
if (arg("report", "")) writeFileSync(arg("report", ""), text);
if (WRITE) {
  const dir = join(ROOT, `data/convocation/formats/${format.id}`);
  mkdirSync(dir, { recursive: true });
  // ADR-186: a field of eight lists or more freezes its shape thresholds — the counts at the ranks open:gen derives, never below 2
  const creatures = (l: Out) => l.decklist.flatMap((e) => Array.from({ length: e.count }, () => pool.get(e.cardId)!)).filter((d) => d.types.includes("Creature"));
  const at = (counts: number[], share: number) => [...counts].sort((a, b) => b - a)[Math.max(0, Math.min(counts.length - 1, Math.round(share * counts.length) - 1))] ?? 0;
  const shapeScale = { small: Math.max(2, at(lists.map((l) => creatures(l).filter((d) => (d.toughness ?? 0) <= 2).length), 0.36)), large: Math.max(2, at(lists.map((l) => creatures(l).filter((d) => (d.toughness ?? 0) >= 3).length), 0.79)) };
  const body = { _comment: `${format.name}'s field (S77 Part 4, re-seeded): seeds by the builder's repair of registered lists (pnpm gate:seeds); each list's source line says what the repair did.`, _shapeScale_note: "Frozen at seeding (ADR-186): the counts at the 36th and 79th percentile ranks of this field, never below 2.", shapeScale, archived: {}, guides, guidesOnly, outRules: {}, lists };
  writeFileSync(join(dir, "lists.json"), JSON.stringify(body, null, 1) + "\n");
  console.log(`wrote ${join(dir, "lists.json")} — ${lists.length} lists`);
}
