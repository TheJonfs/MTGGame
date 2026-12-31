/**
 * pnpm open:rr [--games N] [--seed S] [--shard i/n] [--only key] [--out file] | --merge file1 file2 … --out file
 *   --only key   run only the pairings that include that list (re-measuring one amended list);
 *   --merge      a LATER file's games replace an earlier file's for the same pairing.
 *   --sideboarded   post-S54: every seat plays the sixty it would bring to games two and three against that opponent
 *                (its built fifteen, the field's three rules) — run beside a plain run on the same seed.
 *   --swap key:from:n:to[;from:n:to…][|key2:…]   post-S55 (S64: several lists, joined by |) (Chris: tuning a list): n copies of a card in list `key` replaced IN
 *                PLACE (the same slot, so the same shuffle — card-test's paired method). `to` may be a card-test variant
 *                (`protocol~cost={1}{U}~shrink=3`: the card with fields overridden, for this run only). Run with --only key on the
 *                seed of a plain run and compare game by game.
 *   --deck key:file.json[:archetype]   S58: a whole new sixty in that list's seat (a build under test); --swap then edits it.
 *   --deck-guide file.json   S59: a sideboard guide ({rows, only?}) for that build's fifteen (needs --deck-side).
 *   --extra-cards dir   post-S59: card defs outside the pool (data/cards-proposed) added to this run — a card under consideration.
 *   --deck-side file.json   S59: that build's own fifteen (for --matches and --sideboarded); without it the field builder's.
 *   --vs k1,k2    with --only: only the pairings against those lists (a matchup study at more games).
 *   --sideboarded-one   S56: in each game ONE seat plays its sideboarded sixty against the other's registered sixty
 *                (the lists take turns, two games each) — beside a plain run on the same seed, a list's own
 *                sideboarding is read from the games where it was the one (each game records `boarded`).
 *   --shapes none|a,b   S56: with --sideboarded, only those of sideboard-ai's rules 5–8 run (sweepers, creatureCounters,
 *                steal, blockers); `none` is the S55 sideboarding and the S55 fifteen. Default: all four.
 *   --no-guide / --guide-drop c1,c2   S58: a guided fifteen sideboarded by the rules instead, or by its guide without the rows that bring those cards in.
 *   --built-fifteen k1,k2   S58: those lists sideboard from the field builder's fifteen instead of their registered one.
 *   --out-rule none|dead,four,rule9   S57 (Part 4): which of the out-rule's parts run (sideboard-ai SideboardOutRule).
 *   --unboarded k1,k2 / --keep-fours k1,k2   S74 (ADR-205): those lists never sideboard / never side out a four-of.
 *   --protect key:card[,card][|key2:…]   S80 (ADR-208): cards those lists never side out, in place of their own entry (`key:` alone: none).
 *   --matches N   S59 (ADR-171): N best-of-three MATCHES a pairing instead of games — game one on the registered sixties,
 *                games two and three sideboarded (each seat's fifteen, the event's own sideboarding), the coin and
 *                the loser's choice of the play as the event plays a series (`MatchSeries`). Each game records its
 *                match and its number. `--matches-report file…` prints the three columns: the match, game one,
 *                games two and three, each with its 95% interval, and the game-one → later delta.
 *   --rating file   S73a: the card rating the sideboards and guide thresholds read (default: the live table).
 *   --trial rule[,rule] [--trial-for k1,k2]   S58 (ADR-167): a candidate rule switched ON for every seat or those lists (profile.trial).
 *   --off rule[,rule] [--off-for k1,k2]   S56: the OLD pilot — those S56 rules ("counter") switched off, for every
 *                seat or only for those lists. Run beside a plain run on the same seed: each game has its twin.
 *   --journeyman k1,k2   S54 (ADR-158's test): those lists are piloted by journeyman (every other seat master) — run
 *                with --only on the same seed as a master run, and every game is paired with its master twin.
 *
 * S46 (Part 4): the Open's round-robin — every pair of the twelve lists (sim/open-decks), N games per pairing, seats
 * alternating, master both, 20 life, no entrances. Per game it records the winner and the reason, and per seat the
 * cards CAST (castSpell) and PLAYED (playLand — the High Grounds and the Library are lands) and, for the Loop, the
 * turn its three pieces (the Usher and an Altar on the battlefield, a Restoration Angel in hand or play) first stand
 * together plus its Altar activations. `--shard` splits the pairings across processes; `--merge` joins the shards and
 * prints the table and the reads. A Lab run holds one pairing across a grid, so this writes its own shape.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { validateCard, type CardDef } from "@shandalar/cards";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { runMatch, type Action, type ActionRequest, type Agent, type GameView, type MatchSpec } from "@shandalar/engine";
import { HeuristicAgent, difficultyProfile } from "@shandalar/agents";
import { FORMAT_DECKS, FORMAT_FIELD } from "@shandalar/sim/open-decks";
import { fieldFormat } from "./formats.js";
// S62 (ADR-176): `--format <id>` (default open) — the lists, the rule a built fifteen obeys, the shapes' scale and the
// recorded matches table are that format's. The names below are the Open's from when it was the only one.
const FORMAT_ID = process.argv.includes("--format") ? process.argv[process.argv.indexOf("--format") + 1]! : "open";
if (!FORMAT_DECKS[FORMAT_ID]) throw new Error(`open:rr --format: no format ${FORMAT_ID} (${Object.keys(FORMAT_DECKS).join(", ")})`);
const OPEN_FORMAT = fieldFormat(FORMAT_ID)!, OPEN_DECKS = FORMAT_DECKS[FORMAT_ID]!, OPEN_FIELD = FORMAT_FIELD[FORMAT_ID]!;
/** S80: the size a deck under trial must have — the format's ceiling where it has one (Volmaw's forty), else sixty. */
const DECK_SIZE = OPEN_FORMAT.rule.maxCards ?? 60;
import { variantDef } from "./card-variants.js";
import { MatchSeries } from "./series.js";
import { mostPlayed, staples } from "./open-reference.js";
import { buildSideboard } from "./constructed-builder.js";
import { SIDEBOARD_SHAPES, sideboardTermsFor, aiSideboard, matchupWorth, guideOfList, answersCreatures, answersRelics, type AiSideboardTerms, type SideboardGuide } from "./sideboard-ai.js";
import { SIDEBOARD_GUIDES } from "./sideboard-guides.generated.js";
import { formatView, type CardRatingTable } from "./rating.js";
import type { Decklist } from "./state.js";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
// S56 (ADR-164): the round-robin is the field's — an archived list is out of it (`--with-archived` brings it back for a look)
const KEYS = Object.keys(process.argv.includes("--with-archived") ? OPEN_DECKS : OPEN_FIELD);

type SeatLog = { cast: Record<string, number>; played: Record<string, number>; /** post-S59: abilities activated, by the source's card */ acts?: Record<string, number>; loopTurn?: number; altarActs?: number; /** S62 (the stalemate probe): the last turn this seat declared an attacker, and on how many turns it did */ lastAttack?: number; attackTurns?: number; /** S71a (book 164's probe): each X spell cast — [card, turn, X, mana sources in play (lands, Moxen, Lotus)] */ xs?: [string, number, number, number][]; /** S61: the loops this seat ran — see Tracker */ loops?: { turn: number; card: string; passes: number; life: [number, number][]; options: number; mine: boolean; last?: [number, number] }[] };
type Game = { a: string; b: string; seatA: 0 | 1; winner: "a" | "b" | "draw"; reason: string; turns: number; logA: SeatLog; logB: SeatLog; /** S61: the final life totals by SEAT (seat 0 is `a` unless seatA is 1) */ life?: [number, number]; /** S62 (the stalemate probe): a game drawn at the turn limit — by SEAT: the creatures standing (card:power/toughness:keywords), cards in hand and in the library */ stall?: { board: [string[], string[]]; hand: [number, number]; library: [number, number] }; boarded?: string ; /** S59 (--matches): the match's index in its pairing and the game's number in the match (0, 1, 2) */ match?: number; gameNo?: number };

/** S71a: a mana source in play (set once the pool is loaded) — for the X record */
let MANA_SOURCE: (cardId: string) => boolean = () => false;
const SAVE_GAMES = process.argv.includes("--save-games") ? process.argv[process.argv.indexOf("--save-games") + 1]! : "";
const saved: unknown[] = [];
const TRACE_AFTER = process.argv.includes("--trace-after") ? Number(process.argv[process.argv.indexOf("--trace-after") + 1]) : 0;
class Tracker implements Agent {
  log: SeatLog = { cast: {}, played: {} };
  private n = 0;
  constructor(private inner: Agent, private loop: boolean) {}
  async chooseAction(view: GameView, req: ActionRequest): Promise<Action> {
    const a = await this.inner.chooseAction(view, req);
    // `--trace-after N`: past N decisions in one game, each is printed (a game that never ends shows its loop)
    if (TRACE_AFTER > 0 && ++this.n > TRACE_AFTER && this.n < TRACE_AFTER + 60) console.error(`  [${this.n}] T${view.turn} ${view.step} p${view.you} life ${view.life} ${req.purpose} of ${req.actions.length} -> ${JSON.stringify(a)} stack ${view.stack.map((x) => x.cardId ?? "?").join("<")}`);
    const cardOf = (id: string) => view.hand.find((c) => c.objectId === id)?.cardId ?? view.battlefield.find((b) => b.id === id)?.cardId;
    if (a.type === "castSpell") { const c = cardOf(a.objectId); if (c) this.log.cast[c] = (this.log.cast[c] ?? 0) + 1; }
    if (a.type === "castSpell" && typeof (a as { x?: number }).x === "number") { const c = cardOf(a.objectId); if (c) (this.log.xs ??= []).push([c, view.turn, (a as { x: number }).x, view.battlefield.filter((o) => o.controller === view.you && MANA_SOURCE(o.cardId)).length]); }
    if (a.type === "playLand") { const c = cardOf(a.objectId); if (c) this.log.played[c] = (this.log.played[c] ?? 0) + 1; }
    if (a.type === "activateAbility") { const c = cardOf(a.objectId); if (c) (this.log.acts ??= {})[c] = (this.log.acts[c] ?? 0) + 1; }
    // S62 (Part 5, the stalemate probe): the turns this seat attacked on — the last one, and how many
    if (a.type === "declareAttacker" && this.log.lastAttack !== view.turn) { this.log.lastAttack = view.turn; this.log.attackTurns = (this.log.attackTurns ?? 0) + 1; }
    // S61 (Part 1, the probe): a LOOP's pass — an enter trigger of card X aimed at a copy of X in a graveyard. Per turn
    // it happens in: the passes, the life totals [ours, theirs] at the first three (the net per pass for each side),
    // and whether the first aim was forced (one legal target).
    if (a.type === "chooseTriggerTargets" && req.source) {
      const t = a.targets[0], src = req.source.cardId, yard = t?.kind === "object" ? [...view.graveyardObjects[0], ...view.graveyardObjects[1]].find((g) => g.objectId === t.id) : undefined;
      if (yard && yard.cardId === src) {
        const loops = (this.log.loops ??= []); let l = loops.find((x) => x.turn === view.turn && x.card === src);
        if (!l) { l = { turn: view.turn, card: src, passes: 0, life: [], options: req.actions.length, mine: view.activePlayer === view.you }; loops.push(l); }
        l.passes += 1; if (l.life.length < 3) l.life.push([view.life[view.you], view.life[1 - view.you]!]);
        l.last = [view.life[view.you], view.life[1 - view.you]!];
      }
    }
    if (this.loop) {
      if (a.type === "activateAbility" && cardOf(a.objectId) === "altar_of_dementia") this.log.altarActs = (this.log.altarActs ?? 0) + 1;
      if (this.log.loopTurn === undefined) {
        const mine = (id: string) => view.battlefield.some((o) => o.controller === view.you && o.cardId === id);
        if (mine("the_usher") && mine("altar_of_dementia") && (mine("restoration_angel") || view.hand.some((c) => c.cardId === "restoration_angel"))) this.log.loopTurn = view.turn;
      }
    }
    return a;
  }
}

/** S62 (Part 5): what a turn-limit draw looked like at the end, read from the final state. */
function stallOf(r: { reason: string; finalStateSerialized: string }): { stall: NonNullable<Game["stall"]> } | Record<string, never> {
  if (r.reason !== "MAX_TURNS") return {};
  const f = JSON.parse(r.finalStateSerialized) as { players: { hand: string[]; library: string[] }[]; battlefield: string[]; objects: Record<string, { cardId: string; controller: number; power?: number; toughness?: number }> };
  const board: [string[], string[]] = [[], []];
  for (const id of f.battlefield) { const o = f.objects[id]!, d = POOL.get(o.cardId); if (d?.types.includes("Creature")) board[o.controller as 0 | 1].push(`${o.cardId}:${d.power}/${d.toughness}:${(d.keywords ?? []).join("+")}`); }
  return { stall: { board, hand: [f.players[0]!.hand.length, f.players[1]!.hand.length], library: [f.players[0]!.library.length, f.players[1]!.library.length] } };
}
const POOL = loadCardPool(join(ROOT, "data/cards")).cards;
// S62 (Part 5): `--max-turns N` — the turn limit (default the engine's — 120 since S62; it was 100: fifty turns a side, a few short of a sixty-card library)
const MAX_TURNS = process.argv.includes("--max-turns") ? Number(process.argv[process.argv.indexOf("--max-turns") + 1]) : 120;
async function run(): Promise<void> {
  const pool = loadCardPool(join(ROOT, "data/cards")).cards;
  MANA_SOURCE = (id) => { const d = pool.get(id); return !!d && (d.types.includes("Land") || (d.types.includes("Artifact") && (d.abilities ?? []).some((ab) => ab.kind === "activated" && ab.effects.some((e) => e.type === "addMana")))); };
  // post-S59 (a card under consideration, not yet in the pool): `--extra-cards dir` adds that directory's defs to this run's pool
  const extra = arg("extra-cards", "");
  if (extra) for (const f of readdirSync(extra).filter((x) => x.endsWith(".json")).sort()) { const d = JSON.parse(readFileSync(join(extra, f), "utf8")) as CardDef; const v = validateCard(d); if (v.errors.length) throw new Error(`open:rr --extra-cards: ${f}: ${v.errors.join("; ")}`); pool.set(d.id, d); }
  const G = Number(arg("games", "100")), seed0 = Number(arg("seed", "46")), [si, sn] = arg("shard", "0/1").split("/").map(Number) as [number, number];
  const one = process.argv.includes("--sideboarded-one");
  const M = Number(arg("matches", "0"));
  const sideboarded = one || M > 0 || process.argv.includes("--sideboarded") || process.argv.includes("--sideboarded-only");
  // S73a (Part 1, attribution): `--rating <file>` — the sideboards and the guide thresholds read another table (the v1.4
  // ratings the tables of record were played under), for a run beside one on the live table.
  const rating = sideboarded ? formatView(JSON.parse(readFileSync(arg("rating", "") || join(ROOT, "data/convocation/card-rating.json"), "utf8")) as CardRatingTable, FORMAT_ID) : null;
  const fifteen = new Map<string, Decklist>();
  const builtFor = new Set(arg("built-fifteen", "").split(",").filter(Boolean)); // S58: those lists use the field builder's fifteen, not their registered one
  const outArg = process.argv.includes("--out-rule") ? arg("out-rule", "none") : null; // S57: none | dead,four,rule9 (any of)
  const FORMAT_TERMS = sideboardTermsFor(FORMAT_ID), shapesArg = arg("shapes", "all"), { shapes: _all, ...s55 } = FORMAT_TERMS;
  const terms: AiSideboardTerms = shapesArg === "all" ? FORMAT_TERMS : shapesArg === "none" ? s55 : { ...s55, shapes: { perShape: SIDEBOARD_SHAPES.perShape, ...Object.fromEntries(shapesArg.split(",").map((k) => { if (!(k in SIDEBOARD_SHAPES) || k === "perShape") throw new Error(`open:rr --shapes: no shape ${k}`); return [k, SIDEBOARD_SHAPES[k as keyof typeof SIDEBOARD_SHAPES]]; })) } };
  // `--sideboarded-only k1,k2`: only those lists sideboard (one side's swaps against the other's registered sixty)
  // S59: `--deck-guide file.json` ({rows, only?}) — a guide for the build under test's fifteen (--deck-side), without registering it
  // (post-S66: it comes FIRST — a registered guide with the same fifteen used to be found before it, and the test rows were ignored)
  const testGuide: SideboardGuide | null = arg("deck-guide", "") && arg("deck-side", "") ? { key: "test", fifteen: JSON.parse(readFileSync(arg("deck-side", ""), "utf8")) as Decklist, ...(JSON.parse(readFileSync(arg("deck-guide", ""), "utf8")) as { rows: SideboardGuide["rows"]; only?: true }) } : null;
  // S61 (Part 2): `--out61 small,graveyard [--out61-for k1,k2]` — the out-rule on trial (for those lists only)
  const out61 = arg("out61", "").split(",").filter(Boolean), out61For = new Set(arg("out61-for", "").split(",").filter(Boolean));
  const boardedOnly = new Set(arg("sideboarded-only", "").split(",").filter(Boolean));
  // S74 (Part 3, ADR-205): `--unboarded k1,k2` — those lists play their registered sixty in every game while the field sideboards
  // as it does (what a list's own sideboarding is worth to it); `--keep-fours k1,k2` — those lists' out-rule never takes a card
  // the list plays four of (sideboard-ai's keepFourOfs, added to whatever out-rule the format runs): the floor on trial.
  const unboarded = new Set(arg("unboarded", "").split(",").filter(Boolean)), keepFours = new Set(arg("keep-fours", "").split(",").filter(Boolean));
  // S67 (ADR-188): a list's guide is its LIST's (by key), so a fifteen varied by --deck-side keeps it; the test guide
  // (--deck-guide) is the --deck list's; a list sideboarding from a built fifteen (--built-fifteen) has none
  const deckKey = arg("deck", "").split(":")[0] ?? "";
  const guideOf = (key: string): SideboardGuide | null => (testGuide && key === deckKey ? testGuide : builtFor.has(key) ? null : guideOfList(`${FORMAT_ID}:${key}`) ?? null);
  if (deckKey && arg("deck-side", "") && !testGuide) {
    const g = guideOfList(`${FORMAT_ID}:${deckKey}`), side = JSON.parse(readFileSync(arg("deck-side", ""), "utf8")) as Decklist;
    const dead = (g?.rows ?? []).filter((r) => !side.some((e) => e.cardId === r.in)).map((r) => r.in);
    if (g) console.error(`open:rr — ${deckKey}'s guide (${g.key}) sideboards the fifteen under test${dead.length ? `; it holds none of ${[...new Set(dead)].join(", ")}, so those rows do nothing (pass --deck-guide to change the rows)` : ""}`);
  }
  const protectFor = new Map(arg("protect", "").split("|").filter(Boolean).map((x) => { const [key, cs] = x.split(":") as [string, string | undefined]; if (!OPEN_DECKS[key]) throw new Error(`open:rr --protect: no list ${key}`); const ids = (cs ?? "").split(",").filter(Boolean); for (const id of ids) if (!pool.has(id)) throw new Error(`open:rr --protect: no card ${id}`); return [key, ids] as const; }));
  const boarded = (me: (typeof OPEN_DECKS)[string], them: (typeof OPEN_DECKS)[string]): Decklist => {
    if (!rating || (boardedOnly.size > 0 && !boardedOnly.has(me.key)) || unboarded.has(me.key)) return me.decklist;
    // (S56: a list's own registered fifteen where it has one — the Pall's, the Kiln's — as the event plays it)
    if (!fifteen.has(me.key)) fifteen.set(me.key, me.sideboard && !builtFor.has(me.key) ? [...me.sideboard] : buildSideboard(me.decklist, OPEN_FORMAT, rating, pool, answersRelics, answersCreatures, !!terms.shapes));
    return aiSideboard(me.decklist, fifteen.get(me.key)!, them.decklist, pool, rating, (() => { const { outRule: keptOut, ...rest0 } = terms;
      const out = keepFours.has(me.key) ? { outRule: { ...(keptOut ?? {}), keepFourOfs: true } } : outArg === null ? (keptOut ? { outRule: keptOut } : {}) : outArg === "none" ? {} : { outRule: { deadFirst: outArg.includes("dead"), keepFourOfs: outArg.includes("four"), deadOut: outArg.includes("rule9") ? 3 : 0 } };
      return { ...rest0, ...out, ...(protectFor.has(me.key) ? { protect: protectFor.get(me.key)! } : {}), ...(process.argv.includes("--counters-stay") ? { countersStay: true } : {}), ...(process.argv.includes("--no-guide") ? { noGuide: true } : {}), ...(process.argv.includes("--no-fair-plans") ? { noFairPlans: true } : {}), ...(process.argv.includes("--no-out-rules") ? { noOutRules: true } : {}), ...(process.argv.includes("--guide-rules-too") ? { guideRulesToo: true } : {}), ...({ guide: guideOf(me.key) }), ...(arg("guide-drop", "") ? { guideDrop: arg("guide-drop", "").split(",") } : {}), ...(out61.length && (out61For.size === 0 || out61For.has(me.key)) ? { out61: { small: out61.includes("small"), spells: out61.includes("spells"), graveyard: out61.includes("graveyard") } } : {}) }; })()).deck;
  };
  const swapArg = arg("swap", "");
  // S58 (a new build tried in a list's seat): `--deck key:file.json[:archetype]` — the file is a decklist ([{cardId, count}], sixty)
  const deckArg = arg("deck", "");
  const BASE: typeof OPEN_DECKS = deckArg ? (() => {
    const [key, file, archetype] = deckArg.split(":") as [string, string, string | undefined];
    const base = OPEN_DECKS[key]; if (!base) throw new Error(`open:rr --deck: no list ${key}`);
    const list = JSON.parse(readFileSync(file, "utf8")) as Decklist;
    for (const e of list) if (!pool.has(e.cardId)) throw new Error(`open:rr --deck: no card ${e.cardId}`);
    if (list.reduce((a, e) => a + e.count, 0) !== DECK_SIZE) throw new Error(`open:rr --deck: ${file} is ${list.reduce((a, e) => a + e.count, 0)} cards`);
    const { sideboard: _s, ...rest } = base;
    // S59 (a build with its own fifteen, for --matches): `--deck-side file.json` — else the field builder's fifteen
    const sideFile = arg("deck-side", ""), side = sideFile ? (JSON.parse(readFileSync(sideFile, "utf8")) as Decklist) : null;
    if (side) for (const e of side) if (!pool.has(e.cardId)) throw new Error(`open:rr --deck-side: no card ${e.cardId}`);
    return { ...OPEN_DECKS, [key]: { ...rest, decklist: list, ...(side ? { sideboard: side } : {}), ...(archetype ? { archetype: archetype as typeof base.archetype } : {}) } };
  })() : OPEN_DECKS;
  // S64: several lists at once — "key:from:n:to[;from:n:to…]|key2:from:n:to…" (Chris: a card flowing into more than one list)
  const DECKS: typeof OPEN_DECKS = swapArg ? (() => {
    const out = { ...BASE };
    for (const one of swapArg.split("|")) {
    const [key, ...rest] = one.split(":"), swaps = rest.join(":").split(";").map((x) => x.split(":") as [string, string, string]);
    const base = out[key!]; if (!base) throw new Error(`open:rr --swap: no list ${key}`);
    let list = base.decklist.map((e) => ({ ...e }));
    for (const [from, n, to] of swaps) {
      if (!pool.has(to)) pool.set(to, variantDef(to, pool)); // S56: a variant spec (card-test's: `protocol~cost={1}{U}~shrink=3`) is a card of this run
      const i = list.findIndex((e) => e.cardId === from); if (i < 0 || list[i]!.count < Number(n)) throw new Error(`open:rr --swap: ${key} does not hold ${n} ${from}`);
      list = [...list.slice(0, i), ...[{ cardId: from, count: list[i]!.count - Number(n) }, { cardId: to, count: Number(n) }].filter((e) => e.count > 0), ...list.slice(i + 1)];
    }
    if (list.reduce((a, e) => a + e.count, 0) !== DECK_SIZE) throw new Error(`open:rr --swap: ${key} is no longer ${DECK_SIZE}`);
    out[key!] = { ...base, decklist: list };
    }
    return out;
  })() : BASE;
  const vs = arg("vs", "").split(",").filter(Boolean);
  const only = arg("only", ""), journeyman = new Set(arg("journeyman", "").split(",").filter(Boolean));
  const trial = arg("trial", "").split(",").filter(Boolean), trialFor = new Set(arg("trial-for", "").split(",").filter(Boolean)); // S58: a rule on trial for those lists
  const off = arg("off", "").split(",").filter(Boolean), offFor = new Set(arg("off-for", "").split(",").filter(Boolean));
  // S76 (measuring ADR-209): `--no-fair-plans` — no agent and no sideboard rule reads a plan `for: "opponents"`
  const noFair = process.argv.includes("--no-fair-plans");
  // Book 199 (S77): each seat knows what its cards are worth in this matchup (the discard reads it) — from the registered
  // sixty and fifteen, so a game-one table and a sideboarded game read the same worth
  const worthRating = formatView(JSON.parse(readFileSync(arg("rating", "") || join(ROOT, "data/convocation/card-rating.json"), "utf8")) as CardRatingTable, FORMAT_ID);
  const worthMemo = new Map<string, Record<string, number>>();
  const worthOf = (d: (typeof OPEN_DECKS)[string], o: (typeof OPEN_DECKS)[string]) => {
    const k = `${d.key}|${o.key}`; let w = worthMemo.get(k);
    if (!w) { const me = OPEN_DECKS[d.key] ?? d, them = OPEN_DECKS[o.key] ?? o; w = matchupWorth(me.decklist, me.sideboard ? [...me.sideboard] : [], them.decklist, pool, worthRating, { ...terms, guide: guideOf(d.key) }); for (const e of d.decklist) if (!(e.cardId in w)) w[e.cardId] = worthRating.cards[e.cardId]?.rating ?? 2; worthMemo.set(k, w); }
    return w;
  };
  const base = (d: (typeof OPEN_DECKS)[string], o: (typeof OPEN_DECKS)[string]) => { const p = difficultyProfile(pilot(d.key), d.archetype, [...o.decklist], [...d.decklist]); if (noFair && p.opponentPlan?.for === "opponents") delete p.opponentPlan; p.cardWorth = worthOf(d, o); return p; };
  const profile = (d: (typeof OPEN_DECKS)[string], o: (typeof OPEN_DECKS)[string]) => ({ ...base(d, o), ...(off.length && (offFor.size === 0 || offFor.has(d.key)) ? { off } : {}), ...(trial.length && (trialFor.size === 0 || trialFor.has(d.key)) ? { trial } : {}) });
  const pilot = (key: string) => (journeyman.has(key) ? "journeyman" : "master");
  const pairs: [string, string][] = [];
  for (let i = 0; i < KEYS.length; i++) for (let j = i + 1; j < KEYS.length; j++) pairs.push([KEYS[i]!, KEYS[j]!]);
  const games: Game[] = [];
  for (let p = 0; p < pairs.length; p++) {
    if (p % sn !== si) continue;
    const [ka, kb] = pairs[p]!;
    if (only && ka !== only && kb !== only) continue;
    if (only && vs.length && !vs.includes(ka === only ? kb : ka)) continue;
    const A = DECKS[ka]!, B = DECKS[kb]!;
    // S59 (ADR-171): matches — the event's own series (the coin, the loser's choice, sideboarded from game two)
    for (let m = 0; m < M; m++) {
      if (process.argv.includes("--match-only") && m !== Number(arg("match-only", "0"))) continue;
      const series = new MatchSeries({ seed: seed0 + p * 1009 + m * 37 });
      const A1 = { ...A, decklist: boarded(A, B) }, B1 = { ...B, decklist: boarded(B, A) };
      while (!series.done) {
        const game = series.nextGame("play"), [d0, d1] = game.index === 0 ? [A, B] : [A1, B1];
        const spec = { seed: game.seed, players: [{ name: d0.key, decklist: [...d0.decklist], agent: "heuristic:master" }, { name: d1.key, decklist: [...d1.decklist], agent: "heuristic:master" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: MAX_TURNS, startingPlayer: game.startingPlayer }, modifiers: [] } as unknown as MatchSpec;
        const t0 = new Tracker(new HeuristicAgent(game.seed * 2 + 1, pool, profile(d0, d1)), false), t1 = new Tracker(new HeuristicAgent(game.seed * 2 + 2, pool, profile(d1, d0)), false);
        if (process.argv.includes("--progress")) console.error(`match ${m} game ${game.index} seed ${game.seed} start ${game.startingPlayer}`); // a game that never ends is the last line printed
        const r = await runMatch(spec, pool, [t0, t1]);
        series.record(game, r);
        // Post-S71a (Chris: the Countersnake–Mardu read): `--save-games file.json` keeps every match game's spec and log, for narrate and replay probes
        if (SAVE_GAMES) saved.push({ list: `${FORMAT_ID}:${d1.key}`, opponent: d1.key, me: d0.key, round: m, game: game.index, eventSeed: 0, phase: "rr", spec, log: r.log, result: { winner: r.winner, reason: r.reason, turns: r.turns } });
        games.push({ a: ka, b: kb, seatA: 0, winner: r.winner === null ? "draw" : r.winner === 0 ? "a" : "b", reason: r.reason, turns: r.turns, life: r.finalLife as [number, number], ...stallOf(r), logA: t0.log, logB: t1.log, match: m, gameNo: game.index });
      }
    }
    for (let g = 0; g < (M > 0 ? 0 : G); g++) {
      const seatA = (g % 2) as 0 | 1;
      const seed = seed0 + p * 1009 + g * 37;
      const turn = one ? ((g >> 1) % 2 === 0 ? ka : kb) : undefined;
      const [d0, d1] = (seatA === 0 ? [A, B] : [B, A]).map((d, i, both) => ({ ...d, decklist: turn && d.key !== turn ? d.decklist : boarded(d, both[1 - i]!) })) as [typeof A, typeof B];
      const spec = { seed, players: [{ name: d0.key, decklist: [...d0.decklist], agent: "heuristic:master" }, { name: d1.key, decklist: [...d1.decklist], agent: "heuristic:master" }], rules: { startingLife: 20, handSize: 7, mulligan: "london", maxTurns: MAX_TURNS }, modifiers: [] } as unknown as MatchSpec;
      const t0 = new Tracker(new HeuristicAgent(seed * 2 + 1, pool, profile(d0, d1)), d0.key === "loop");
      const t1 = new Tracker(new HeuristicAgent(seed * 2 + 2, pool, profile(d1, d0)), d1.key === "loop");
      const r = await runMatch(spec, pool, [t0, t1]);
      const tA = seatA === 0 ? t0 : t1, tB = seatA === 0 ? t1 : t0;
      games.push({ a: ka, b: kb, seatA, winner: r.winner === null ? "draw" : r.winner === seatA ? "a" : "b", reason: r.reason, turns: r.turns, life: r.finalLife as [number, number], ...stallOf(r), logA: tA.log, logB: tB.log, ...(turn ? { boarded: turn } : {}) });
    }
    console.error(`shard ${si}/${sn}: ${ka} vs ${kb} done`);
  }
  const out = arg("out", join(ROOT, `analysis/runs/open_rr_shard${si}.json`));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ games: G, seed: seed0, shard: `${si}/${sn}`, results: games }));
  if (SAVE_GAMES) writeFileSync(SAVE_GAMES, JSON.stringify({ games: saved }));
}

/** S59 (ADR-171): the three columns from `--matches` files — per list, and the pairings whose game-one → later delta is largest. */
function matchesReport(): void {
  const files = process.argv.slice(process.argv.indexOf("--matches-report") + 1).filter((f) => !f.startsWith("--") && f !== arg("out", ""));
  const games = files.flatMap((f) => (JSON.parse(readFileSync(f, "utf8")) as { results: Game[] }).results).filter((g) => g.match !== undefined);
  type T = { mw: number; mn: number; g1w: number; g1n: number; lw: number; ln: number };
  const blank = (): T => ({ mw: 0, mn: 0, g1w: 0, g1n: 0, lw: 0, ln: 0 });
  const byList: Record<string, T> = {}, byPair: Record<string, T> = {};
  const matches = new Map<string, Game[]>();
  for (const g of games) { const k = `${g.a}|${g.b}|${g.match}`; (matches.get(k) ?? matches.set(k, []).get(k)!).push(g); }
  for (const gs of matches.values()) {
    const { a, b } = gs[0]!, wa = gs.filter((g) => g.winner === "a").length, wb = gs.filter((g) => g.winner === "b").length;
    for (const [me, them, side, mine, theirs] of [[a, b, "a", wa, wb], [b, a, "b", wb, wa]] as const) {
      for (const t of [(byList[me] ??= blank()), (byPair[`${me}|${them}`] ??= blank())]) {
        t.mn += 1; t.mw += mine > theirs ? 1 : mine === theirs ? 0.5 : 0;
        for (const g of gs) { const w = g.winner === side ? 1 : g.winner === "draw" ? 0.5 : 0; if (g.gameNo === 0) { t.g1n += 1; t.g1w += w; } else { t.ln += 1; t.lw += w; } }
      }
    }
  }
  const r = (w: number, n: number) => (n ? (100 * w) / n : 0), ci = (w: number, n: number) => (n ? 196 * Math.sqrt(((w / n) * (1 - w / n)) / n) : 0);
  const cell = (w: number, n: number) => `${r(w, n).toFixed(1)} ± ${ci(w, n).toFixed(1)}`;
  const lines = [`# The Open in matches (ADR-171) — ${matches.size} best-of-three matches, ${games.length} games; game one on the registered sixties, games two and three sideboarded\n`,
    "| list | matches | game one | games two and three | delta (later − game one) |", "|---|---|---|---|---|"];
  for (const k of Object.keys(byList).sort((x, y) => r(byList[y]!.mw, byList[y]!.mn) - r(byList[x]!.mw, byList[x]!.mn))) { const t = byList[k]!; lines.push(`| **${k}** | ${cell(t.mw, t.mn)} | ${cell(t.g1w, t.g1n)} | ${cell(t.lw, t.ln)} | ${(r(t.lw, t.ln) - r(t.g1w, t.g1n) >= 0 ? "+" : "") + (r(t.lw, t.ln) - r(t.g1w, t.g1n)).toFixed(1)} |`); }
  const pairs = Object.entries(byPair).map(([k, t]) => ({ k, t, d: r(t.lw, t.ln) - r(t.g1w, t.g1n) })).filter((x) => x.d > 0).sort((x, y) => y.d - x.d).slice(0, 20);
  lines.push("\n## The pairings that move most after sideboarding (the row list's side; each is its opponent's loss)\n", "| pairing | matches | game one | games two and three | delta |", "|---|---|---|---|---|");
  for (const { k, t, d } of pairs) lines.push(`| ${k.replace("|", " over ")} | ${r(t.mw, t.mn).toFixed(0)} (${t.mn}) | ${r(t.g1w, t.g1n).toFixed(0)} | ${r(t.lw, t.ln).toFixed(0)} (${t.ln}) | +${d.toFixed(0)} |`);
  const md = lines.join("\n") + "\n";
  // S59: `--record` writes the table of record's three columns to the tracked data file the reference is generated from
  if (process.argv.includes("--record")) { const one = (x: number) => Math.round(10 * x) / 10; writeFileSync(join(ROOT, `data/convocation/formats/${FORMAT_ID}/matches.json`), JSON.stringify({ _comment: "The Open in matches (ADR-171): the table of record's match, game-one and games-two-and-three columns by list. Written by `pnpm open:rr --matches-report <shards> --record` — do not edit by hand. docs/reference/open-lists.md is generated from it.", when: new Date().toISOString().slice(0, 10), matchesAPairing: Math.round(matches.size / Math.max(1, (Object.keys(byList).length * (Object.keys(byList).length - 1)) / 2)), byList: Object.fromEntries(Object.keys(byList).sort().map((k) => { const t = byList[k]!; return [k, { matches: one(r(t.mw, t.mn)), gameOne: one(r(t.g1w, t.g1n)), later: one(r(t.lw, t.ln)), n: t.mn }]; })), /* S71a: each pairing's match record (the row list's wins, a drawn match a half) — the reference pages' sub-table */ byPair: Object.fromEntries(Object.keys(byPair).sort().map((k) => [k, { w: byPair[k]!.mw, n: byPair[k]!.mn }])) }, null, 1) + "\n"); }
  const out = arg("out", ""); if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, md); writeFileSync(out.replace(/\.md$/, ".json"), JSON.stringify({ byList, byPair })); }
  console.log(md);
}

function merge(): void {
  const files = process.argv.slice(process.argv.indexOf("--merge") + 1).filter((f) => !f.startsWith("--") && f !== arg("out", ""));
  // A later file replaces an earlier one's games for the same pairing (an amended list re-measured with --only).
  const byPair = new Map<string, Game[]>();
  for (const f of files) {
    const fresh = new Map<string, Game[]>();
    for (const g of (JSON.parse(readFileSync(f, "utf8")) as { results: Game[] }).results) { const k = `${g.a}|${g.b}`; (fresh.get(k) ?? fresh.set(k, []).get(k)!).push(g); }
    for (const [k, v] of fresh) byPair.set(k, v);
  }
  const games: Game[] = [...byPair.values()].flat();
  const wins: Record<string, Record<string, [number, number]>> = {};
  const logs: Record<string, SeatLog[]> = {};
  const decked: Record<string, { wins: number; byLibrary: number }> = {};
  for (const g of games) {
    for (const [me, them, won, log] of [[g.a, g.b, g.winner === "a", g.logA], [g.b, g.a, g.winner === "b", g.logB]] as const) {
      const cell = ((wins[me] ??= {})[them] ??= [0, 0]);
      cell[0] += won ? 1 : 0; cell[1] += 1;
      (logs[me] ??= []).push(log);
      const d = (decked[me] ??= { wins: 0, byLibrary: 0 });
      if (won) { d.wins += 1; if (g.reason === "DECKED") d.byLibrary += 1; }
    }
  }
  const pct = (w: number, n: number) => (n ? Math.round((100 * w) / n) : 0);
  const lines: string[] = [];
  lines.push(`# The Open's round-robin (S46) — ${games.length} games, master both, 20 life, no entrances; the ROW's win rate\n`);
  lines.push(`| | ${KEYS.join(" | ")} | **mean** |`, `|---|${KEYS.map(() => "---").join("|")}|---|`);
  const means: Record<string, number> = {};
  for (const r of KEYS) {
    let w = 0, n = 0;
    const cells = KEYS.map((c) => { if (c === r) return "—"; const x = wins[r]?.[c] ?? [0, 0]; w += x[0]; n += x[1]; return `${pct(x[0], x[1])}`; });
    means[r] = pct(w, n);
    lines.push(`| **${r}** | ${cells.join(" | ")} | **${means[r]}** |`);
  }
  lines.push(`\nSolvable (a list over 65% against the field): ${KEYS.filter((k) => means[k]! > 65).join(", ") || "none"}. Under 35%: ${KEYS.filter((k) => means[k]! < 35).join(", ") || "none"}.`);
  const mw = wins.muster?.warband ?? [0, 0];
  lines.push(`Muster vs Warband: the Muster ${pct(mw[0], mw[1])}% (${mw[1]} games).`);
  const u = decked.undertow;
  if (u) lines.push(`The Undertow's wins by library: ${u.byLibrary} of ${u.wins} (${pct(u.byLibrary, u.wins)}%).`);
  // S58 (ADR-170): staples are watched, not capped — a nonland card in more than half the field is named here
  { const cardsAll = loadCardPool(join(ROOT, "data/cards")).cards, field = KEYS.map((k) => OPEN_DECKS[k]!), skip = OPEN_FORMAT.rule.restricted ?? [];
    const st = staples(field, cardsAll, skip), nm = (id: string) => cardsAll.get(id)?.name ?? id;
    lines.push(`\n## Staples (ADR-170)\n`, `In more than half of the ${field.length} lists: ${st.length ? st.map((x) => `${nm(x.cardId)} (${x.lists} lists, ${x.copies} copies)`).join("; ") : "none"}. The most played: ${mostPlayed(field, cardsAll, skip, 8).map((x) => `${nm(x.cardId)} ${x.lists}`).join(" · ")}.`); }
  lines.push(`\n## Restricted cards — % of the list's games in which it was cast (or, a land, played)\n`);
  const restricted = OPEN_FORMAT.rule.restricted ?? [];
  for (const k of KEYS) {
    const has = OPEN_DECKS[k]!.decklist.filter((e) => restricted.includes(e.cardId)).map((e) => e.cardId);
    if (!has.length) continue;
    const L = logs[k] ?? [];
    lines.push(`- **${k}**: ${has.map((c) => `${c} ${pct(L.filter((l) => (l.cast[c] ?? 0) + (l.played[c] ?? 0) > 0).length, L.length)}%`).join(" · ")}`);
  }
  const KEY: Record<string, string[]> = {
    coin: ["the_usher", "blood_artist", "bitterblossom"], undertow: ["hedron_crab", "zinnia_the_undertow", "traumatizer"], larder: ["entomb", "buried_alive", "zombify", "graceful_restoration"],
    muster: ["glorious_anthem", "vitalist", "emeria_angel"], warband: ["siege_gang_commander", "goblin_chieftain", "goblin_grenade"], tally: ["young_pyromancer", "guttersnipe", "ponder"],
    locks: ["the_dredger", "counterspell", "wrath_of_god"], wurmspeaker: ["seedborn_muse", "rampaging_baloths", "gaean_wurm"], ford: ["the_fordkeeper", "vitalist", "spirit_link"],
    enchantress: ["ovna_the_enchantress", "angelic_destiny", "rancor"], levy: ["emeria_angel", "dread_presence", "isaura_the_levy"], loop: ["the_usher", "restoration_angel", "altar_of_dementia"],
  };
  lines.push(`\n## Key pieces — % of the list's games in which each was cast (a weak pilot reads apart from a weak list)\n`);
  for (const k of KEYS) { const L = logs[k] ?? []; lines.push(`- **${k}**: ${(KEY[k] ?? []).map((c) => `${c} ${pct(L.filter((l) => (l.cast[c] ?? 0) > 0).length, L.length)}%`).join(" · ")}`); }
  const loop = logs.loop ?? [];
  const by10 = loop.filter((l) => l.loopTurn !== undefined && l.loopTurn <= 10).length;
  lines.push(`\n## The Loop — the Usher + an Altar on the battlefield with a Restoration Angel in hand or play\n`);
  lines.push(`Assembled by turn ten in ${by10} of ${loop.length} games (${pct(by10, loop.length)}%); ever: ${loop.filter((l) => l.loopTurn !== undefined).length}. Altar activations per game: ${(loop.reduce((n, l) => n + (l.altarActs ?? 0), 0) / Math.max(1, loop.length)).toFixed(2)}.`);
  const text = lines.join("\n");
  console.log(text);
  const out = arg("out", join(ROOT, "analysis/runs/open_rr_1.json"));
  writeFileSync(out, JSON.stringify({ name: "open_rr_1", when: new Date().toISOString(), games: games.length, table: wins, means, report: text }, null, 1));
  writeFileSync(out.replace(/\.json$/, ".md"), text + "\n");
  // S63 (Part 2): `--record` makes this the format's round-robin of record — its game-one means, as the match report's
  // --record does for matches. `pnpm open:gen` reads it into OPEN_MEANS / FORMAT_STRENGTH.
  if (process.argv.includes("--record")) writeFileSync(join(ROOT, `data/convocation/formats/${FORMAT_ID}/means.json`), JSON.stringify({ _comment: "A format's game-one means (S46): each list's win rate against the other active lists on the registered sixties. Written by `pnpm open:rr --format <id> --merge <shards> --record` — do not edit by hand. `pnpm open:gen` reads it with matches.json into the field's strength table (S63 Part 2).", when: new Date().toISOString().slice(0, 10), source: `${games.length} games, ${Math.round(games.length / Math.max(1, (KEYS.length * (KEYS.length - 1)) / 2))} a pairing`, byList: Object.fromEntries(KEYS.slice().sort().map((k) => [k, means[k]!])) }, null, 1) + "\n");
}

if (process.argv.includes("--matches-report")) matchesReport();
else if (process.argv.includes("--merge")) merge();
else await run();
