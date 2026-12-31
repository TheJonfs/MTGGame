/**
 * pnpm grounds:census [--out docs/reference/phase-three-formats-census.md] [--study file.md]
 *
 * S75 Part 3: the census of the five still-pair High Grounds' DRAFT gates (formats.PHASE_THREE_DRAFTS) — Bodies' and
 * Nothing Dear's pattern. For each: the legal pool by colour, tier and type; which registered lists across the
 * fourteen formats with a field are legal unchanged and each other list's distance from legal (the copies that must
 * change, and which); the watch list; the guardian's own registered list; the Journey's reading in a line; and what the
 * brief asks of that ground alone. The Convocation's reading throughout (the Power banned). It changes nothing: no list
 * is edited and no format is added to a door. `--study` appends a file (the Volmaw deck-size study's tables).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { cardColors, manaValue, parseManaCost, type CardDef } from "@shandalar/cards";
import { FORMAT_DECKS } from "@shandalar/sim/open-decks";
import { FIELD_FORMAT_IDS, HIGH_GROUNDS, NOTHING_SMALL_FORMAT, NOTHING_WEAK_STAR_STUDY, NOTHING_WEAK_FORMAT, OPEN_FORMAT, PHASE_THREE_DRAFTS, POWER_IDS, phaseThreeJourneyRule } from "./formats.js";
import { cardLegal, copyCap } from "./constructed-builder.js";
import { describeDeckRule, isBasic, offShape, starToughness, tierKey, type DeckRule } from "./legality.js";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const pool = loadCardPool(join(ROOT, "data/cards")).cards;
const def = (id: string) => pool.get(id)!;
const POWER = new Set<string>(POWER_IDS);
const mv = (d: CardDef) => manaValue(parseManaCost(d.manaCost));
const isLand = (d: CardDef) => d.types.includes("Land");
const isCreature = (d: CardDef) => d.types.includes("Creature");
const colourKey = (d: CardDef) => { const c = cardColors(d); return c.length === 0 ? "C" : c.length > 1 ? "multi" : c[0]!; };
const COLS = ["W", "U", "B", "R", "G", "multi", "C"] as const;
const NAME: Record<string, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", multi: "Multicolour", C: "Colourless" };
const TIERS = [1, 2, 3, "R"] as const;
const TYPES = ["Creature", "Instant", "Sorcery", "Enchantment", "Artifact", "Land"] as const;
/** Every effect object on a card, wherever it sits (spell, modes, abilities, granted abilities). */
const effects = (d: CardDef): { type: string; [k: string]: unknown }[] => { const out: { type: string }[] = []; const walk = (o: unknown): void => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { const r = o as Record<string, unknown>; if (typeof r.type === "string" && !("kind" in r)) out.push(r as { type: string }); Object.values(r).forEach(walk); } }; walk({ a: d.abilities, s: d.spellEffect, m: (d as { modes?: unknown }).modes }); return out; };
const has = (d: CardDef, ...types: string[]) => effects(d).some((e) => types.includes(e.type));
const events = (d: CardDef) => (d.abilities ?? []).flatMap((a) => (a.kind === "triggered" ? [a.event as string] : []));
const names = (xs: CardDef[]) => xs.map((d) => d.name).sort((a, b) => a.localeCompare(b)).join(", ") || "none";
const cost = (d: CardDef) => (isLand(d) ? "land" : d.manaCost || "{0}");
const n = (xs: { count: number }[]) => xs.reduce((a, e) => a + e.count, 0);

// ---- the cards: the Open's pool (the laws and tokens apart; basics apart) ----
const openCards = [...pool.values()].filter((d) => !d.isTokenDef && !isBasic(d.id) && cardLegal(d, OPEN_FORMAT.rule));

// ---- the lists: every active registered list of the fourteen formats, one row a distinct sixty ----
type List = { key: string; name: string; archetype: string; decklist: { cardId: string; count: number }[]; sideboard?: { cardId: string; count: number }[]; archived?: boolean };
const lists: { f: string; l: List; also: string[] }[] = [];
{ const seen = new Map<string, number>();
  for (const f of FIELD_FORMAT_IDS) for (const l of Object.values(FORMAT_DECKS[f] ?? {}) as List[]) {
    if (l.archived) continue;
    const k = JSON.stringify([...l.decklist].sort((x, y) => x.cardId.localeCompare(y.cardId)));
    const at = seen.get(k);
    if (at !== undefined) { lists[at]!.also.push(f); continue; }
    seen.set(k, lists.length); lists.push({ f, l, also: [] });
  } }
const GUARDIAN_LIST: Record<string, string> = { drakonyx: "temur:drakonyx", whelkin: "bant:silt", hydroilaur: "sultai:hydrorock", corontzasol: "naya:corona", abyssalume: "grixis:abyssalume" };
const WATCH = ["flametongue_kavu", "clio_lady_of_the_depths", "the_jet_witch", "the_usher", "dungrove_elder", "powerstone_minefield", "order_druid"];

/** A list's distance from legal under a rule: the copies that must change, the Power apart from the rule's own. */
function distance(list: { cardId: string; count: number }[], rule: DeckRule) {
  const power: typeof list = [], own: typeof list = [];
  for (const e of list) {
    if (isBasic(e.cardId)) continue;
    const d = def(e.cardId);
    if (POWER.has(e.cardId) && (rule.banned ?? []).includes(e.cardId)) { power.push(e); continue; }
    const keep = cardLegal(d, rule) ? Math.min(e.count, copyCap(d, rule)) : 0;
    if (keep < e.count) own.push({ cardId: e.cardId, count: e.count - keep });
  }
  return { power, own, nPower: n(power), nOwn: n(own) };
}
const show = (xs: { cardId: string; count: number }[], max = 99) => { const s = [...xs].sort((a, b) => b.count - a.count || a.cardId.localeCompare(b.cardId)); return s.slice(0, max).map((e) => `${e.count} ${def(e.cardId).name}`).join(", ") + (s.length > max ? `, and ${s.length - max} more` : ""); };

const L: string[] = [];
L.push("# Phase three's five gates — a census of the draft rules (S75 Part 3)", "",
  `*Generated by \`pnpm grounds:census\`. The five still-pair High Grounds as gates, each with its guardian and a DRAFT rule (\`formats.PHASE_THREE_DRAFTS\`): drafts for this census, not rulings. No list is edited, no format has a field, and none is on a door. **The Convocation's reading throughout**: the Open's pool and restricted list, the Power banned (${POWER_IDS.length} cards, as in Bodies and Nothing Dear), the High Grounds one each, the legends legal. The Journey's reading (the Power legal at the gate) is one line a ground.*`, "",
  `The Open's pool is ${openCards.length} cards (basics, tokens and the laws apart); ${openCards.filter((d) => POWER.has(d.id)).length} are the Power. The lists read are the ${lists.length} distinct active registered sixties of the fourteen formats with a field. A list's **distance** is the number of copies in its sixty that must change: the Power it plays (which every one of the five bans) and, apart, what the ground's own rule takes.`, "");

// ---- the summary ----
L.push("## Summary", "", "| ground | guardian | draft rule | cards legal (of the pool without the Power) | lists the rule itself leaves untouched | median distance by the rule | the guardian's list |", "|---|---|---|---|---|---|---|");
const noPower = openCards.filter((d) => !POWER.has(d.id));
for (const f of PHASE_THREE_DRAFTS) {
  const legal = noPower.filter((d) => cardLegal(d, f.rule));
  const ds = lists.map((x) => distance(x.l.decklist, f.rule).nOwn).sort((a, b) => a - b);
  const g = lists.find((x) => `${x.f}:${x.l.key}` === GUARDIAN_LIST[f.guardian]!)!, gd = distance(g.l.decklist, f.rule);
  L.push(`| ${f.name} | ${def(f.guardian).name} | ${f.note.replace(/^.*\(draft\): /, "")} | ${legal.length} of ${noPower.length} | ${ds.filter((x) => x === 0).length} of ${ds.length} | ${ds[Math.floor(ds.length / 2)]} | ${g.l.name}: ${gd.nPower} Power, ${gd.nOwn} by the rule |`);
}
L.push("");

for (const f of PHASE_THREE_DRAFTS) {
  const rule = f.rule, legal = noPower.filter((d) => cardLegal(d, rule)), gone = noPower.filter((d) => !cardLegal(d, rule));
  L.push(`## ${f.name} — ${def(f.guardian).name}'s gate`, "", `**Draft rule**: ${f.note.replace(/^.*\(draft\): /, "")}. ${legal.length} of ${noPower.length} cards legal; ${gone.length} leave by the rule.`, "");

  // 1. the legal pool by colour, tier and type
  L.push("### The legal pool", "", `| colour | cards | ${TIERS.map((t) => `tier ${t}`).join(" | ")} | ${TYPES.map((t) => (t === "Sorcery" ? "sorceries" : t.toLowerCase() + "s")).join(" | ")} |`, `|---|---|${TIERS.map(() => "---").join("|")}|${TYPES.map(() => "---").join("|")}|`);
  for (const c of COLS) { const xs = legal.filter((d) => colourKey(d) === c); L.push(`| ${NAME[c]} | ${xs.length} | ${TIERS.map((t) => xs.filter((d) => tierKey(d) === t).length).join(" | ")} | ${TYPES.map((t) => xs.filter((d) => d.types.includes(t)).length).join(" | ")} |`); }
  L.push(`| **all** | **${legal.length}** | ${TIERS.map((t) => legal.filter((d) => tierKey(d) === t).length).join(" | ")} | ${TYPES.map((t) => legal.filter((d) => d.types.includes(t)).length).join(" | ")} |`, "");
  if (rule.copiesByTier) L.push(`Copies allowed: ${TIERS.map((t) => `${rule.copiesByTier![t]} at tier ${t}`).join(", ")} (a prize-only card reads as R; basics exempt). The pool's ${noPower.filter((d) => tierKey(d) === "R").length} R cards include the ${noPower.filter((d) => tierKey(d) === "R" && isLand(d) && !(HIGH_GROUNDS as readonly string[]).includes(d.id)).length} R lands that are not High Grounds: ${names(noPower.filter((d) => tierKey(d) === "R" && isLand(d) && !(HIGH_GROUNDS as readonly string[]).includes(d.id)))}.`, "");

  // 2. the lists
  const rows = lists.map((x) => ({ ...x, ...distance(x.l.decklist, rule), side: distance(x.l.sideboard ?? [], rule) })).sort((a, b) => a.nOwn - b.nOwn || a.nPower - b.nPower || a.l.name.localeCompare(b.l.name));
  const clean = rows.filter((r) => r.nOwn === 0);
  L.push("### The registered lists", "", `**Legal unchanged** (no Power, nothing the rule takes): ${rows.filter((r) => r.nOwn === 0 && r.nPower === 0).map((r) => `${r.l.name} (${r.f})`).join(", ") || "none"}.`, "", `**Untouched by the rule itself** (${clean.length} of ${rows.length}; they change only their Power slots): ${clean.map((r) => `${r.l.name} (${r.f}, ${r.nPower})`).join(", ") || "none"}.`, "");
  const rest = rows.filter((r) => r.nOwn > 0);
  if (rest.length) {
    L.push(`**The rest**, nearest first (${rest.length}):`, "", "| list | format | archetype | Power | by the rule | what the rule takes from the sixty | from the fifteen |", "|---|---|---|---|---|---|---|");
    for (const r of rest) L.push(`| ${r.l.name} | ${[r.f, ...r.also].join(", ")} | ${r.l.archetype} | ${r.nPower} | ${r.nOwn} | ${show(r.own, rule.copiesByTier ? 5 : 12)} | ${r.side.nOwn || "—"} |`);
    L.push("");
  }

  // 3. the watch list
  L.push("### The watch list", "", "| card | tier | under this rule |", "|---|---|---|");
  for (const id of WATCH) {
    const d = def(id), ok = cardLegal(d, rule), cap = ok ? copyCap(d, rule) : 0;
    const played = lists.filter((x) => x.l.decklist.some((e) => e.cardId === id)), over = played.filter((x) => (x.l.decklist.find((e) => e.cardId === id)?.count ?? 0) > cap);
    L.push(`| ${d.name}${isCreature(d) ? ` (${d.power}/${d.toughness})` : ""} | ${tierKey(d)} | ${ok ? `legal, ${cap} ${cap === 1 ? "copy" : "copies"}` : "**not legal**"}; in ${played.length} lists, ${over.length} of them over the cap${over.length ? ` (${over.map((x) => x.l.name).slice(0, 6).join(", ")}${over.length > 6 ? ", …" : ""})` : ""} |`);
  }
  L.push("");

  // 4. the guardian's own list
  { const g = lists.find((x) => `${x.f}:${x.l.key}` === GUARDIAN_LIST[f.guardian]!)!, gd = distance(g.l.decklist, rule), gs = distance(g.l.sideboard ?? [], rule);
    L.push("### The guardian's own list", "", `**${g.l.name}** (${g.f}), with the Power out: ${gd.nPower} Power ${gd.nPower === 1 ? "copy" : "copies"} to refill (${show(gd.power) || "none"}); ${gd.nOwn === 0 ? "**legal under the rule as it stands**" : `**${gd.nOwn} more by the rule**: ${show(gd.own)}`}${gs.nOwn + gs.nPower ? `; from its fifteen, ${gs.nPower + gs.nOwn}: ${show([...gs.power, ...gs.own])}` : ""}.`, ""); }

  // 5. the Journey's reading
  { const j = phaseThreeJourneyRule(f), back = [...POWER].filter((id) => cardLegal(def(id), j)), out = [...POWER].filter((id) => !cardLegal(def(id), j));
    L.push("### The Journey's reading", "", `The Power a player may bring to this gate: ${back.map((id) => `${def(id).name}${copyCap(def(id), j) === 1 ? "" : ` ×${copyCap(def(id), j)}`}`).join(", ")} — one copy each${out.length ? `. **Kept out by the gate's own rule**: ${out.map((id) => def(id).name).join(", ")}` : ""}.`, ""); }

  // 6. what the brief asks of this ground alone
  L.push("### This ground's own questions", "");
  if (f.ground === "burnfallow") {
    const landsOut = gone.filter(isLand), typed = landsOut.filter((d) => (d.subtypes ?? []).some((s) => ["Plains", "Island", "Swamp", "Mountain", "Forest"].includes(s)));
    const makers = legal.filter((d) => !isLand(d) && has(d, "addMana")), fetch = legal.filter((d) => effects(d).some((e) => e.type === "searchLibrary" && /land|subtype:(Plains|Island|Swamp|Mountain|Forest)|basic/i.test(String(e.predicate)))), extra = legal.filter((d) => has(d, "extraLandDrops", "untapTarget") && /land/i.test(JSON.stringify(d.abilities ?? d.spellEffect ?? "")));
    const landfall = legal.filter((d) => events(d).some((e) => e === "LAND_ENTERS_UNDER_YOUR_CONTROL" || e === "LAND_PLAYED"));
    const readsType = (d: CardDef) => /(Plains|Island|Swamp|Mountain|Forest)/.test(JSON.stringify({ a: d.abilities, s: d.spellEffect }));
    const counts = legal.filter((d) => readsType(d) && /"ref": ?"count"/.test(JSON.stringify({ a: d.abilities, s: d.spellEffect }))), otherReaders = legal.filter((d) => !isLand(d) && readsType(d) && !counts.includes(d));
    L.push(`- **Lands that leave**: ${landsOut.length} — ${names(landsOut)}. ${typed.length} of them carry a basic land type (${names(typed)}); with them gone, **only basic lands have a land type**.`,
      `- **Lands that stay**: the five basics and the ten High Grounds, one each: ${HIGH_GROUNDS.map((id) => def(id).name).join(", ")}. A High Ground is the only land that makes two colours, and a deck holds at most one of each pair.`,
      `- **Colours by turn four**: on basics alone a deck makes the colours of the basics it draws; a two-colour deck has exactly one dual (its pair's High Ground, one copy in sixty), a three-colour deck three. Beyond that the fixing is the nonland mana below — every Mox and the Lotus are out with the Power.`,
      `- **Nonland mana legal** — creatures, artifacts and rituals (${makers.length}): ${makers.sort((a, b) => mv(a) - mv(b) || a.name.localeCompare(b.name)).map((d) => `${d.name} (${cost(d)}, ${colourKey(d) === "C" ? "colourless" : colourKey(d)})`).join(", ")}.`,
      `- **Land search and ramp legal** (${fetch.length}): ${fetch.sort((a, b) => mv(a) - mv(b) || a.name.localeCompare(b.name)).map((d) => `${d.name} (${cost(d)})`).join(", ")}.${extra.length ? ` Extra land drops and land untaps: ${names(extra)}.` : ""}`,
      `- **Landfall legal** (${landfall.length}): ${names(landfall)}.`,
      `- **Land-count payoffs** (cards that count lands of a basic type; ${counts.length}): ${names(counts)}. In the Open these count the typed duals too (a Bayou is a Forest and a Swamp). Here they count basics only: a one-colour deck loses nothing, and a two-colour deck's count falls by every dual it played. Other cards that read a basic land type (a trigger on it, a search for it, a condition; ${otherReaders.length}): ${names(otherReaders)}.`,
      `- **Valakut, the Molten Pinnacle is not legal** (a nonbasic land that is not a High Ground): ${lists.filter((x) => x.l.decklist.some((e) => e.cardId === "valakut_the_molten_pinnacle")).map((x) => `${x.l.name} (${x.f})`).join(", ") || "no list"} ${lists.filter((x) => x.l.decklist.some((e) => e.cardId === "valakut_the_molten_pinnacle")).length === 1 ? "plays" : "play"} it.`, "");
  }
  if (f.rule.creatureShape === "powerAtMostToughness") { // Ranksmere's first rule (archived, S79)
    const cr = noPower.filter(isCreature), out = cr.filter((d) => offShape(d, "powerAtMostToughness")), stay = cr.filter((d) => !offShape(d, "powerAtMostToughness"));
    const star = cr.filter((d) => (d.abilities ?? []).some((a) => a.kind === "static" && (a.effects as { type: string; scope?: string; power?: unknown; toughness?: unknown }[]).some((e) => e.type === "modifyPT" && e.scope === "self" && (typeof e.power === "object" || typeof e.toughness === "object"))));
    L.push(`- **Creatures that leave**: ${out.length} of ${cr.length} (${stay.length} stay: ${stay.filter((d) => d.power === d.toughness).length} square, ${stay.filter((d) => (d.power ?? 0) < (d.toughness ?? 0)).length} with toughness above power).`, "", `| colour | leave | ${TIERS.map((t) => `tier ${t}`).join(" | ")} | which |`, `|---|---|${TIERS.map(() => "---").join("|")}|---|`);
    for (const c of COLS) { const xs = out.filter((d) => colourKey(d) === c); if (xs.length) L.push(`| ${NAME[c]} | ${xs.length} | ${TIERS.map((t) => xs.filter((d) => tierKey(d) === t).length).join(" | ")} | ${xs.sort((a, b) => a.name.localeCompare(b.name)).map((d) => `${d.name} ${d.power}/${d.toughness}`).join(", ")} |`); }
    const tok = legal.filter((d) => has(d, "createToken", "copyToken"));
    L.push("", `- **A star reads as the def encodes it** — a star is 0 with a static ability of the card's own that sets it. The cards whose size a static of their own sets or changes, and how each reads: ${star.map((d) => `${d.name} (${d.power}/${d.toughness}${d.power === 0 && d.toughness === 0 ? ", a true star" : ", printed numbers"} — ${offShape(d, "powerAtMostToughness") ? "not legal" : "legal"})`).join(", ") || "none"}. No card in the pool is a star over a star plus one.`,
      `- **Token makers legal** (${tok.length}; tokens are not cards and are not checked): ${names(tok)}.`,
      `- **What an aggressive list has left**: the registered aggro lists, by how many creature copies the rule takes —`, "", "| list | format | creature copies | taken | what goes |", "|---|---|---|---|---|");
    for (const x of lists.filter((x) => x.l.archetype === "aggro")) { const crs = x.l.decklist.filter((e) => isCreature(def(e.cardId))), gone2 = crs.filter((e) => offShape(def(e.cardId), "powerAtMostToughness")); L.push(`| ${x.l.name} | ${x.f} | ${n(crs)} | ${n(gone2)} | ${show(gone2) || "—"} |`); }
    const one = legal.filter((d) => isCreature(d) && mv(d) <= 2 && (d.power ?? 0) >= 2);
    L.push("", `The creatures at mana value two or less with power two or more that stay (${one.length}): ${one.sort((a, b) => mv(a) - mv(b) || a.name.localeCompare(b.name)).map((d) => `${d.name} (${cost(d)}, ${d.power}/${d.toughness})`).join(", ")}.`, "");
  }
  if (f.ground === "nightbower") {
    const tutors = legal.filter((d) => effects(d).some((e) => e.type === "searchLibrary" && !/^(landCard|basic|subtype:(Plains|Island|Swamp|Mountain|Forest))/.test(String(e.predicate)))), landTutors = legal.filter((d) => has(d, "searchLibrary") && !tutors.includes(d));
    const rec = legal.filter((d) => has(d, "returnFromGraveyard")), draw = legal.filter((d) => has(d, "draw") && !isLand(d));
    L.push(`- **Tutors legal** (${tutors.length}; Demonic Tutor is out with the Power): ${tutors.map((d) => `${d.name} (${cost(d)})`).sort().join(", ")}. Land search (${landTutors.length}): ${names(landTutors)}.`,
      `- **Recursion legal** (${rec.length}): ${rec.map((d) => `${d.name} (${cost(d)})`).sort().join(", ")}.`,
      `- **Card draw legal** (${draw.length}): ${names(draw)}.`,
      `- **The Time Walk loop**: Time Walk is the pool's only extra-turn card (${names(noPower.concat(openCards.filter((d) => POWER.has(d.id))).filter((d) => has(d, "extraTurn")))}), and it is the Power. **In the Convocation's reading the loop cannot be assembled** — there is nothing for Hydroilaur to return. **In the Journey's reading it can, on one copy of each piece**: the loop never needed a second Time Walk or a second Hydroilaur (Hydroilaur returns the one Time Walk each time it enters or attacks). What singleton takes is the finding: one Order Druid in place of four, one Demonic Tutor, and the tutors above — of which the ones that can fetch a piece are ${names(tutors.filter((d) => effects(d).some((e) => e.type === "searchLibrary" && /creature|card$|any/i.test(String(e.predicate)))))}.`, "");
  }
  if (f.ground === "hearthspire") {
    const far = rows.slice().sort((a, b) => b.nOwn - a.nOwn).slice(0, 12);
    L.push(`- **The lists furthest from legal** by the rule (the Power apart):`, "", "| list | format | by the rule | tier-2 fourth copies | tier-3 third and fourth | R and prize beyond one | the R and prize cards it loses |", "|---|---|---|---|---|---|---|");
    for (const r of far) { const at = (t: (typeof TIERS)[number]) => r.own.filter((e) => tierKey(def(e.cardId)) === t); L.push(`| ${r.l.name} | ${r.f} | ${r.nOwn} | ${n(at(2))} | ${n(at(3))} | ${n(at("R"))} | ${show(at("R"), 10) || "—"} |`); }
    const lost = new Map<string, number>(); for (const r of rows) for (const e of r.own) if (tierKey(def(e.cardId)) === "R") lost.set(e.cardId, (lost.get(e.cardId) ?? 0) + e.count);
    const top = [...lost].sort((a, b) => b[1] - a[1]);
    L.push("", `- **What the rule costs across all ${rows.length} lists**: ${n(rows.flatMap((r) => r.own))} copies — ${n(rows.flatMap((r) => r.own.filter((e) => tierKey(def(e.cardId)) === 2)))} at tier 2, ${n(rows.flatMap((r) => r.own.filter((e) => tierKey(def(e.cardId)) === 3)))} at tier 3, ${n(rows.flatMap((r) => r.own.filter((e) => tierKey(def(e.cardId)) === "R")))} at R. The R copies lost most: ${top.slice(0, 16).map(([id, k]) => `${def(id).name} ${k}`).join(", ")}.`,
      `- **The R lands**: an original dual is tier R and falls to one copy; a shock land is tier 2 and falls to three. ${top.filter(([id]) => isLand(def(id))).reduce((a, [, k]) => a + k, 0)} of the R copies lost are lands.`, "");
  }
  if (f.ground === "volmaw") {
    const mill = legal.filter((d) => has(d, "mill"));
    L.push(`- **The rule takes no card**: every list is legal past its Power. What changes is the deck a mill list faces and the deck it may bring. Mill cards in the pool (${mill.length}): ${names(mill)}.`, `- **The study** (the deck-size tables) follows.`, "");
    const study = arg("study", ""); if (study && existsSync(study)) L.push(readFileSync(study, "utf8").trim(), "");
  }
}

// ---- S77 Part 3: the survey for Ranksmere's second rule ("Nothing Weak") — `--weak file.md` ----
if (arg("weak", "")) {
  const W: string[] = [], A = NOTHING_WEAK_FORMAT.rule, B = NOTHING_WEAK_STAR_STUDY.rule, small = NOTHING_SMALL_FORMAT.rule;
  const cr = noPower.filter(isCreature), pt = (d: CardDef) => `${starToughness(d) ? "*/*" : `${d.power}/${d.toughness}`}`;
  const legalA = noPower.filter((d) => cardLegal(d, A)), legalB = noPower.filter((d) => cardLegal(d, B));
  const crA = legalA.filter(isCreature), crB = legalB.filter(isCreature), stars = cr.filter(starToughness);
  const selfSized = cr.filter((d) => !starToughness(d) && (d.abilities ?? []).some((a) => a.kind === "static" && (a.effects as { type: string; scope?: string; power?: unknown; toughness?: unknown }[]).some((e) => e.type === "modifyPT" && e.scope === "self" && (typeof e.power === "object" || typeof e.toughness === "object"))));
  W.push("# Nothing Weak — the survey for Ranksmere's second rule (S77 Part 3)", "",
    `*Generated by \`pnpm grounds:census --weak\`. A survey, not a ruling: no list is edited and the format is on no door. The Convocation's reading: the Open's pool, the Power banned (${noPower.length} cards, basics apart), the High Grounds one each. The candidate rule: **every creature card's printed toughness is three or more**. Tokens are not cards.*`, "",
    "## Nothing Small's rule, and the overlap", "",
    `Nothing Small (\`formats.ts\`, Zinnia's gate): **${describeDeckRule(small)}** — \`{ ...NO_POWER, minCreaturePower: 2 }\`. It reads power; the candidate reads toughness.`, "");
  { const sm = cr.filter((d) => cardLegal(d, small)), both = sm.filter((d) => cardLegal(d, A)), onlySmall = sm.filter((d) => !cardLegal(d, A)), onlyWeak = crA.filter((d) => !cardLegal(d, small));
    W.push(`Of ${cr.length} creatures: Nothing Small allows ${sm.length}, the candidate ${crA.length}; **${both.length} are legal in both**, ${onlySmall.length} in Nothing Small alone (power two or more on toughness under three — the aggressive bodies), ${onlyWeak.length} in the candidate alone (power under two on toughness three or more — the walls). ${cr.length - sm.length - onlyWeak.length} are legal in neither. The two formats share their large creatures and differ in everything small: one keeps the bears and loses the walls, the other the reverse.`, "",
      `Legal in the candidate alone (${onlyWeak.length}): ${onlyWeak.map((d) => `${d.name} ${pt(d)}`).sort().join(", ")}.`, ""); }
  W.push("## Creatures with a star", "",
    `A star is encoded as 0 with a static ability of the card's own that sets it. **Starred toughness in the pool (${stars.length})**: ${stars.map((d) => `${d.name} (${cost(d)}, tier ${tierKey(d)})`).join(", ") || "none"}. No card in the pool is a star over a star plus one.`, "",
    "| card | (a) a star is not a number | (b) a star is legal |", "|---|---|---|",
    ...stars.map((d) => `| ${d.name} | ${cardLegal(d, A) ? "legal" : "**not legal**"} | ${cardLegal(d, B) ? "legal" : "**not legal**"} |`), "",
    `Cards with printed numbers that a static of their own changes (not stars; both readings read the printed toughness): ${selfSized.map((d) => `${d.name} ${d.power}/${d.toughness} — ${cardLegal(d, A) ? "legal" : "not legal"}`).join("; ") || "none"}.`, "",
    `The two readings differ by exactly ${legalB.length - legalA.length} card${legalB.length - legalA.length === 1 ? "" : "s"}. Lists that play a starred creature: ${lists.filter((x) => x.l.decklist.some((e) => stars.some((d) => d.id === e.cardId))).map((x) => `${x.l.name} (${x.f}, ${x.l.decklist.filter((e) => stars.some((d) => d.id === e.cardId)).reduce((k, e) => k + e.count, 0)})`).join(", ") || "none"}.`, "");
  const MVS = ["0–1", "2", "3", "4", "5", "6+"], mvKey = (d: CardDef) => { const v = mv(d); return v <= 1 ? "0–1" : v >= 6 ? "6+" : String(v); };
  W.push("## The legal creatures (reading (a); reading (b) adds the starred cards above)", "",
    `**${crA.length} of ${cr.length} creatures stay** (${cr.length - crA.length} leave). All cards: ${legalA.length} of ${noPower.length} legal.`, "",
    `| colour | creatures before | legal | ${TIERS.map((t) => `tier ${t}`).join(" | ")} | ${MVS.map((m) => `mv ${m}`).join(" | ")} |`, `|---|---|---|${TIERS.map(() => "---").join("|")}|${MVS.map(() => "---").join("|")}|`);
  for (const c of COLS) { const all = cr.filter((d) => colourKey(d) === c), xs = crA.filter((d) => colourKey(d) === c); W.push(`| ${NAME[c]} | ${all.length} | ${xs.length} | ${TIERS.map((t) => xs.filter((d) => tierKey(d) === t).length).join(" | ")} | ${MVS.map((m) => xs.filter((d) => mvKey(d) === m).length).join(" | ")} |`); }
  W.push(`| **all** | **${cr.length}** | **${crA.length}** | ${TIERS.map((t) => crA.filter((d) => tierKey(d) === t).length).join(" | ")} | ${MVS.map((m) => crA.filter((d) => mvKey(d) === m).length).join(" | ")} |`, "",
    "**The curve — legal creatures at mana value two or less, by colour**:", "");
  for (const c of COLS) { const xs = crA.filter((d) => colourKey(d) === c && mv(d) <= 2).sort((a, b) => mv(a) - mv(b) || a.name.localeCompare(b.name)); W.push(`- ${NAME[c]} (${xs.length}): ${xs.map((d) => `${d.name} (${cost(d)}, ${pt(d)}, tier ${tierKey(d)})`).join(", ") || "none"}.`); }
  W.push("", "**At mana value three**:", "");
  for (const c of COLS) { const xs = crA.filter((d) => colourKey(d) === c && mv(d) === 3).sort((a, b) => a.name.localeCompare(b.name)); W.push(`- ${NAME[c]} (${xs.length}): ${xs.map((d) => `${d.name} (${pt(d)})`).join(", ") || "none"}.`); }
  // keystones
  const playedIn = (id: string) => lists.filter((x) => x.l.decklist.some((e) => e.cardId === id)).length;
  const key = cr.map((d) => ({ d, k: playedIn(d.id) })).filter((x) => x.k >= 4).sort((a, b) => b.k - a.k || a.d.name.localeCompare(b.d.name));
  const guardians = PHASE_THREE_DRAFTS.map((f) => def(f.guardian));
  const subtype = (t: string) => cr.filter((d) => (d.subtypes ?? []).includes(t));
  const line = (xs: CardDef[]) => xs.sort((a, b) => a.name.localeCompare(b.name)).map((d) => `${d.name} ${pt(d)}`).join(", ") || "none";
  W.push("", "## The keystones", "",
    `Creatures played by four registered lists or more (${key.length}) — **leave**: ${key.filter((x) => !cardLegal(x.d, A)).map((x) => `${x.d.name} ${pt(x.d)} (${x.k} lists)`).join(", ")}.`, "",
    `**Stay**: ${key.filter((x) => cardLegal(x.d, A)).map((x) => `${x.d.name} ${pt(x.d)} (${x.k} lists)`).join(", ")}.`, "",
    `- **The Snakes** (${subtype("Snake").length}): stay — ${line(subtype("Snake").filter((d) => cardLegal(d, A)))}; leave — ${line(subtype("Snake").filter((d) => !cardLegal(d, A)))}.`,
    `- **The Goblins** (${subtype("Goblin").length}): stay — ${line(subtype("Goblin").filter((d) => cardLegal(d, A)))}; leave — ${line(subtype("Goblin").filter((d) => !cardLegal(d, A)))}.`,
    `- **The Walls and defenders** (${cr.filter((d) => (d.subtypes ?? []).includes("Wall") || (d.keywords ?? []).includes("defender")).length}): stay — ${line(cr.filter((d) => ((d.subtypes ?? []).includes("Wall") || (d.keywords ?? []).includes("defender")) && cardLegal(d, A)))}; leave — ${line(cr.filter((d) => ((d.subtypes ?? []).includes("Wall") || (d.keywords ?? []).includes("defender")) && !cardLegal(d, A)))}.`,
    `- **The five guardians**: ${guardians.map((d) => `${d.name} ${pt(d)} — ${cardLegal(d, A) ? "legal" : "**not legal**"}`).join("; ")}.`,
    `- **The legends** (${cr.filter((d) => (d.supertypes ?? []).includes("Legendary")).length}): leave — ${line(cr.filter((d) => (d.supertypes ?? []).includes("Legendary") && !cardLegal(d, A)))}.`,
    `- **The watch list**: ${WATCH.map((id) => `${def(id).name}${isCreature(def(id)) ? ` ${pt(def(id))}` : ""} — ${cardLegal(def(id), A) ? "legal" : "**not legal**"}`).join("; ")}.`, "");
  const tok = legalA.filter((d) => has(d, "createToken", "copyToken"));
  const tokOut = noPower.filter((d) => has(d, "createToken", "copyToken") && !cardLegal(d, A));
  W.push("## Token makers", "", `Tokens are not cards and are not checked. **Legal makers (${tok.length})**: ${tok.sort((a, b) => a.name.localeCompare(b.name)).map((d) => `${d.name}${isCreature(d) ? ` (${pt(d)})` : ""}`).join(", ")}.`, "", `Makers that leave, being creatures under three toughness (${tokOut.length}): ${names(tokOut)}.`, "");
  // lists by distance
  const rows = lists.map((x) => ({ ...x, a: distance(x.l.decklist, A), b: distance(x.l.decklist, B) })).sort((p, q) => p.a.nOwn - q.a.nOwn || p.l.name.localeCompare(q.l.name));
  const crN = (l: { cardId: string; count: number }[]) => n(l.filter((e) => isCreature(def(e.cardId))));
  W.push("## The registered lists, by distance", "", `${rows.length} distinct active sixties. Untouched by the rule (they change only their Power): **${rows.filter((r) => r.a.nOwn === 0).length}** — ${rows.filter((r) => r.a.nOwn === 0).map((r) => `${r.l.name} (${r.f})`).join(", ") || "none"}. Within eight copies: ${rows.filter((r) => r.a.nOwn > 0 && r.a.nOwn <= 8).length}. Median distance ${rows[Math.floor(rows.length / 2)]!.a.nOwn}; the furthest ${rows[rows.length - 1]!.a.nOwn}.`, "",
    "| list | format | archetype | creature copies | taken (a) | taken (b) | Power | what the rule takes |", "|---|---|---|---|---|---|---|---|");
  for (const r of rows) W.push(`| ${r.l.name} | ${[r.f, ...r.also].join(", ")} | ${r.l.archetype} | ${crN(r.l.decklist)} | ${r.a.nOwn} | ${r.b.nOwn === r.a.nOwn ? "=" : r.b.nOwn} | ${r.a.nPower} | ${show(r.a.own, 10) || "—"} |`);
  // removal
  type Hit = { d: CardDef; what: string; amount: number; all: boolean };
  const hits: Hit[] = [];
  for (const d of legalA) for (const e of effects(d)) {
    if (e.type === "damage" && typeof e.amount === "number" && e.target !== undefined) hits.push({ d, what: "damage", amount: e.amount, all: false });
    if (e.type === "damageAll" && typeof e.amount === "number") hits.push({ d, what: "damage to each", amount: e.amount, all: true });
    if (e.type === "modifyPT" && typeof e.toughness === "number" && e.toughness < 0 && (e.target !== undefined || e.scope !== "self")) hits.push({ d, what: "−X/−X", amount: -e.toughness, all: e.target === undefined });
  }
  const seen = new Set<string>(), uniq = hits.filter((h) => { const k = `${h.d.id}:${h.what}:${h.amount}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.amount - b.amount || a.d.name.localeCompare(b.d.name));
  const kills = (k: number, pool2: CardDef[]) => pool2.filter((d) => !starToughness(d) && (d.toughness ?? 0) <= k).length;
  const variable = legalA.filter((d) => effects(d).some((e) => (e.type === "damage" || e.type === "damageAll") && typeof e.amount !== "number" && (e.target !== undefined || e.type === "damageAll")));
  W.push("", "## What the removal has left to do", "",
    `Every legal creature has toughness three or more, so damage and −X/−X of two or less kills no creature card by itself (it still kills tokens, finishes a blocked creature, and goes to the face). Toughness of the ${crA.length} legal creatures: ${[3, 4, 5, 6, 7].map((k) => `${k === 7 ? "7+" : k}: ${crA.filter((d) => (k === 7 ? (d.toughness ?? 0) >= 7 : d.toughness === k)).length}`).join(", ")}.`, "",
    "| card | cost | what | amount | creatures it kills in the Open's pool (no Power) | legal creatures it kills here |", "|---|---|---|---|---|---|",
    ...uniq.map((h) => `| ${h.d.name}${isCreature(h.d) ? " (a creature's ability)" : ""} | ${cost(h.d)} | ${h.what} | ${h.amount} | ${kills(h.amount, cr)} of ${cr.length} | ${kills(h.amount, crA) === 0 ? "**none**" : `${kills(h.amount, crA)} of ${crA.length}`} |`), "",
    `Damage by a variable amount (X, or a count) — still sized to the target: ${names(variable)}.`,
    `Removal that does not read toughness (destroy, exile, bounce, sacrifice, steal, counter) is untouched: ${names(legalA.filter((d) => !isCreature(d) && !isLand(d) && has(d, "destroy", "exile", "sacrifice", "destroyAll", "exchangeControl", "gainControl")))}.`, "");
  writeFileSync(join(ROOT, arg("weak", "")), W.join("\n") + "\n");
  console.log(`wrote ${arg("weak", "")}`);
  process.exit(0);
}

const text = L.join("\n") + "\n";
const out = arg("out", "");
if (out) writeFileSync(join(ROOT, out), text);
console.log(text);
