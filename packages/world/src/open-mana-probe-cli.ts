/**
 * pnpm open-mana-probe <format>-<holder>.json [more.json …] [--holders a,b,…] [--out report.md]
 *
 * S77 Part 1 (concern 139 — Chris's Bant Flash Snakes run: spells cast one a turn into untapped Mystic Snake mana, small
 * creatures sent into the Sower's Sphinx): what the pilot does into an opponent's OPEN MANA. Read from `open:rr --only
 * <holder> --save-games <format>-<holder>.json` logs: the holder is the file's list (one of --holders), the caster is
 * whoever sits opposite. Each game is replayed from its log.
 *
 *   · CASTS — every spell the caster cast on its own turn, on an empty stack, while the holder's untapped mana could
 *     pay for a counter or a flash creature THE HOLDER'S LIST (as it played that game) HOLDS: what was cast, what else
 *     was castable at that moment (a cheaper spell; both; nothing), what the holder did, and the game after.
 *   · ATTACKS — every attack declared while the holder's untapped mana could pay for a flash creature of its list or a
 *     token-making ability on its table: whether the holder took it, and the attackers lost in that combat.
 *   · THE COUNTS THAT DECIDE A BOOK — a countered cast, against the line that would not have lost the card: the lesser
 *     spell first (both castable together), bait (a cheaper one castable, not both), wait (the holder could not pay
 *     for a counter at the start of one of the caster's next two turns), or nothing.
 *   · BOOK 198, WIDENED — the caster's first-main casts on turns it attacked, by kind, and what a flash body that
 *     answered one then did in that combat.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "@shandalar/cards/loader";
import { manaValue, parseManaCost, type CardDef } from "@shandalar/cards";
import { expandDecklist, replayThenPlay, type Action, type GameView, type ActionRequest } from "@shandalar/engine";
import { RandomAgent } from "@shandalar/agents";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const pool = loadCardPool(join(ROOT, "data/cards")).cards;
const OUT = arg("out", "");
const HOLDERS = new Set(arg("holders", "flashsnakes,bantsnake,writ,countersnake,reeve").split(","));
const files = process.argv.slice(2).filter((f, i, all) => f.endsWith(".json") && !(all[i - 1] ?? "").startsWith("--"));
const nm = (id?: string) => (id ? pool.get(id)?.name ?? id : "?");
const mvOf = (d: CardDef) => manaValue(parseManaCost(d.manaCost));
const fx = (d: CardDef) => JSON.stringify([d.spellEffect ?? [], (d.abilities ?? []).filter((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD")]);
const isCounter = (d: CardDef) => (d.types.includes("Instant") || (d.keywords ?? []).includes("flash" as never)) && /"type":"counter"/.test(fx(d));
const isFlashBody = (d: CardDef) => d.types.includes("Creature") && (d.keywords ?? []).includes("flash" as never);
type Bf = GameView["battlefield"][number];

/** A seat's untapped mana, each source with the colours it makes: lands and mana permanents (a sick creature makes
 * none), the floating pool is not read (it is the caster's view), and each untapped creature a tap-a-creature mana
 * ability of that seat could tap (the Manaba's Snakes) as a source of any colour. */
function openSources(v: GameView, seat: number): string[][] {
  const out: string[][] = [], mine = v.battlefield.filter((o) => o.controller === seat);
  const tapKinds: string[] = [];
  for (const o of mine) for (const ab of pool.get(o.cardId)?.abilities ?? []) if (ab.kind === "activated" && ab.cost.tapCreature && ab.effects.some((e) => e.type === "addMana")) tapKinds.push(/^creature\.subtype:(.+)$/.exec(ab.cost.tapCreature.predicate)?.[1] ?? "*");
  for (const o of mine) {
    if (o.tapped) continue;
    const d = pool.get(o.cardId); if (!d) continue;
    if (o.power !== null && tapKinds.some((k) => k === "*" || (d.subtypes ?? []).includes(k))) { out.push(["W", "U", "B", "R", "G"]); continue; }
    if (d.types.includes("Creature") && o.summoningSick) continue;
    const cols = new Set<string>();
    for (const ab of d.abilities ?? []) if (ab.kind === "activated" && ab.cost.tap && !ab.cost.sacrifice && !ab.cost.mana && ab.effects.length > 0 && ab.effects.every((e) => e.type === "addMana")) for (const e of ab.effects) if (e.type === "addMana") { for (const c of (e.mana ?? "").match(/[WUBRGC]/g) ?? []) cols.add(c); if (e.choice) for (const c of "WUBRG") cols.add(c); }
    if (cols.size > 0) out.push([...cols]);
  }
  return out;
}
/** Can `costText` be paid from `sources` (each once, in a colour it makes)? A hybrid pip takes either half; X is zero. */
function pays(sources: string[][], costText: string): boolean {
  const symbols = (costText.match(/\{[^}]+\}/g) ?? []).map((x) => x.slice(1, -1));
  const need = symbols.filter((x) => /^[WUBRG](\/[WUBRG])?$/.test(x)).map((x) => x.split("/"));
  const generic = symbols.filter((x) => /^\d+$/.test(x)).reduce((n, x) => n + Number(x), 0);
  const used = new Array(sources.length).fill(false);
  const match = (k: number): boolean => {
    if (k === need.length) return true;
    for (let i = 0; i < sources.length; i++) { if (used[i] || !need[k]!.some((c) => sources[i]!.includes(c))) continue; used[i] = true; if (match(k + 1)) return true; used[i] = false; }
    return false;
  };
  return match(0) && used.filter((u) => !u).length >= generic;
}

interface Saved { list: string; me: string; opponent: string; spec: { seed: number; players: { name: string; decklist: { cardId: string; count: number }[] }[]; rules: Record<string, unknown>; modifiers?: unknown[] }; log: { t: string }[]; result: { winner: 0 | 1 | null; turns: number } }
interface CastEv { holder: string; caster: string; won: boolean; turn: number; step: string; card: string; mv: number; creature: boolean; counterOpen: boolean; flashOpen: boolean; held: boolean; cheaper: boolean; both: boolean; dearest: boolean; others: number; result: "countered" | "flashed" | "nothing"; waitTurn: boolean; later: number }
interface AtkEv { holder: string; caster: string; won: boolean; turn: number; attackers: number; via: string; took: boolean; lost: number; lostToNew: number; held: boolean }
interface MainEv { holder: string; caster: string; kind: string; card: string; attacked: boolean; step: string; counterOpen: boolean; answeredByBody: boolean; bodyBlocked: boolean; bodyKilled: number }
const casts: CastEv[] = [], attacks: AtkEv[] = [], mains: MainEv[] = [];
const totals = new Map<string, { games: number; won: number; ownTurnCasts: number }>();
const kindOf = (d: CardDef): string => {
  if (d.types.includes("Creature")) return "creature";
  const s = JSON.stringify([d.spellEffect ?? [], d.modes ?? [], d.targets ?? []]);
  if (d.types.includes("Sorcery")) return /"type":"(damage|damageAll|destroy|destroyAll|exile|fight|gainControl|bounce|returnToHand|modifyPT|tapTarget|sacrifice|createToken|returnFromGraveyard)"/.test(s) ? "sorcery (board)" : "sorcery (no board)";
  if (d.types.includes("Instant")) return "instant";
  return "other permanent";
};

let nGames = 0;
for (const file of files) {
  const saved = (JSON.parse(readFileSync(file, "utf8")) as { games: Saved[] }).games;
  for (const g of saved) {
    // the holder: the list the file was saved for (`--only`), named by --holders — `list` names either seat
    const names = g.spec.players.map((p) => p.name), fileKey = /-([a-z0-9]+)\.json$/.exec(file)?.[1] ?? "";
    const holderKey = names.includes(fileKey) && HOLDERS.has(fileKey) ? fileKey : names.find((x) => HOLDERS.has(x)) ?? "";
    const H = names.indexOf(holderKey) as 0 | 1 | -1;
    if (H < 0) continue;
    const C = (1 - H) as 0 | 1, casterKey = g.spec.players[C]!.name, format = g.list.split(":")[0]!;
    const tag = `${format}:${holderKey}`;
    nGames++;
    const tot = totals.get(`${tag}|${casterKey}`) ?? { games: 0, won: 0, ownTurnCasts: 0 }; totals.set(`${tag}|${casterKey}`, tot);
    const won = g.result.winner === C; tot.games++; if (won) tot.won++;
    const hDefs = [...new Set(g.spec.players[H]!.decklist.map((c) => c.cardId))].map((id) => pool.get(id)!).filter(Boolean);
    const counters = hDefs.filter(isCounter), flashes = hDefs.filter((d) => isFlashBody(d));
    const decks: [string[], string[]] = [expandDecklist(g.spec.players[0]!.decklist), expandDecklist(g.spec.players[1]!.decklist)];
    const rules = { startingLife: 20, handSize: 7, maxTurns: 120, ante: 0, ...g.spec.rules } as never;
    const n = g.log.filter((e) => e.t === "ACTION").length;
    let hHand: string[] = [];
    let pending: { ev: CastEv; id: string; main: MainEv | null } | null = null;
    const counterOpenAt = new Map<number, boolean>(); // the caster's turn → could the holder pay for a counter as that turn's first main phase opened
    const gameCasts: CastEv[] = [];
    let combat: { ev: AtkEv; ids: string[]; before: Set<string>; turn: number; newIds: Set<string>; blockedByNew: Set<string> } | null = null;
    let turnMains: MainEv[] = [], mainTurn = -1, attackedThisTurn = false, answerBody: { main: MainEv; before: Set<string> } | null = null;
    const closeCombat = (v: GameView) => {
      if (!combat) return;
      const alive = new Set(v.battlefield.map((o) => o.id));
      combat.ev.lost = combat.ids.filter((id) => !alive.has(id)).length;
      combat.ev.lostToNew = combat.ids.filter((id) => !alive.has(id) && combat!.blockedByNew.has(id)).length;
      attacks.push(combat.ev); combat = null;
    };
    await replayThenPlay(pool, decks, g.log as never, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, rules, (g.spec.modifiers ?? []) as never, undefined, (req: ActionRequest, v: GameView, a: Action) => {
      if (req.player === H) hHand = v.hand.map((c) => c.cardId);
      if (v.turn !== mainTurn) { for (const m of turnMains) m.attacked = attackedThisTurn; mains.push(...turnMains); turnMains = []; mainTurn = v.turn; attackedThisTurn = false; answerBody = null; }
      const hOpen = openSources(v, H);
      const counterOpen = counters.some((d) => pays(hOpen, d.manaCost)), flashOpen = flashes.some((d) => pays(hOpen, d.manaCost));
      if (v.activePlayer === C && v.step === "MAIN1" && !counterOpenAt.has(v.turn)) counterOpenAt.set(v.turn, counterOpen);
      // a pending cast: what the holder did while it was on the stack
      if (pending) {
        if (req.player === H && a.type === "castSpell" && v.stack.length > 0) {
          const d = pool.get(v.hand.find((c) => c.objectId === a.objectId)?.cardId ?? "");
          if (d && isCounter(d)) { pending.ev.result = "countered"; if (pending.main && isFlashBody(d)) { pending.main.answeredByBody = true; answerBody = { main: pending.main, before: new Set(v.battlefield.map((o) => o.id)) }; } }
          else if (d && pending.ev.result === "nothing") pending.ev.result = "flashed";
        }
        if (v.stack.length === 0 && !(req.player === C && a.type === "castSpell" && (a as { objectId: string }).objectId === pending.id)) pending = null;
      }
      // combat under way: the holder's plays and the blocks
      if (combat) {
        if (v.turn !== combat.turn || v.step === "MAIN2" || v.step === "END" || v.step === "CLEANUP") closeCombat(v);
        else {
          for (const o of v.battlefield) if (o.controller === H && o.power !== null && !combat.before.has(o.id)) combat.newIds.add(o.id);
          for (const b of v.combat.blocks) if (combat.newIds.has(b.blocker)) combat.blockedByNew.add(b.attacker);
          if (req.player === H && (a.type === "castSpell" || a.type === "activateAbility")) {
            const d = a.type === "castSpell" ? pool.get(v.hand.find((c) => c.objectId === a.objectId)?.cardId ?? "") : pool.get(v.battlefield.find((o) => o.id === a.objectId)?.cardId ?? "");
            const makes = a.type === "castSpell" ? !!d && isFlashBody(d) : !!d && (d.abilities?.[(a as { abilityIndex: number }).abilityIndex] as { effects?: { type: string }[] } | undefined)?.effects?.some((e) => e.type === "createToken");
            if (makes) combat.ev.took = true;
          }
        }
      }
      if (answerBody && v.turn === mainTurn) for (const b of v.combat.blocks) { const o = v.battlefield.find((x) => x.id === b.blocker); if (o && o.controller === H && !answerBody.before.has(o.id)) answerBody.main.bodyBlocked = true; }
      if (req.player !== C) return;
      if (a.type === "declareAttacker") attackedThisTurn = true;
      if (req.purpose === "declareAttacker" && a.type !== "declareAttacker" && v.combat.attackers.length > 0 && !combat) {
        const tableAbility = v.battlefield.some((o) => o.controller === H && (pool.get(o.cardId)?.abilities ?? []).some((ab) => ab.kind === "activated" && !!ab.cost.mana && (ab as { timing?: string }).timing !== "sorcery" && ab.effects.some((e) => e.type === "createToken") && (ab as { zone?: string }).zone === undefined && pays(hOpen, ab.cost.mana!)));
        if (flashOpen || tableAbility) {
          const heldFlash = hHand.some((id) => { const d = pool.get(id); return !!d && isFlashBody(d) && pays(hOpen, d.manaCost); });
          combat = { ev: { holder: tag, caster: casterKey, won, turn: v.turn, attackers: v.combat.attackers.length, via: flashOpen && tableAbility ? "both" : flashOpen ? "flash body" : "table ability", took: false, lost: 0, lostToNew: 0, held: heldFlash || tableAbility }, ids: [...v.combat.attackers], before: new Set(v.battlefield.map((o) => o.id)), turn: v.turn, newIds: new Set(), blockedByNew: new Set() };
        }
      }
      if (a.type !== "castSpell" || v.activePlayer !== C || v.stack.length !== 0) return;
      const card = v.hand.find((c) => c.objectId === a.objectId), d = card ? pool.get(card.cardId) : undefined;
      if (!card || !d) return;
      tot.ownTurnCasts++;
      const main: MainEv | null = v.step === "MAIN1" || v.step === "MAIN2" ? { holder: tag, caster: casterKey, kind: kindOf(d), card: d.name, attacked: false, step: v.step, counterOpen, answeredByBody: false, bodyBlocked: false, bodyKilled: 0 } : null;
      if (main) turnMains.push(main);
      if (!counterOpen && !flashOpen) return;
      const cMana = openSources(v, C).length + Object.values(v.manaPool).reduce((x, y) => x + y, 0);
      const mv = mvOf(d);
      const alts = [...new Map(req.actions.filter((x): x is Extract<Action, { type: "castSpell" }> => x.type === "castSpell" && x.objectId !== a.objectId).map((x) => [x.objectId, pool.get(v.hand.find((c) => c.objectId === x.objectId)?.cardId ?? "")] as const)).values()].filter((x): x is CardDef => !!x && !x.types.includes("Land"));
      const cheaper = alts.filter((x) => mvOf(x) < mv);
      const ev: CastEv = { holder: tag, caster: casterKey, won, turn: v.turn, step: v.step, card: d.name, mv, creature: d.types.includes("Creature"), counterOpen, flashOpen, held: hHand.some((id) => { const hd = pool.get(id); return !!hd && isCounter(hd) && pays(hOpen, hd.manaCost); }), cheaper: cheaper.length > 0, both: cheaper.some((x) => mvOf(x) + mv <= cMana), dearest: alts.every((x) => mvOf(x) <= mv), others: alts.length, result: "nothing", waitTurn: false, later: 0 };
      for (const e of gameCasts) if (e.turn === v.turn) e.later++;
      casts.push(ev); gameCasts.push(ev); pending = { ev, id: a.objectId, main };
    });
    for (const m of turnMains) m.attacked = attackedThisTurn;
    mains.push(...turnMains);
    if (combat) { attacks.push((combat as { ev: AtkEv }).ev); }
    for (const e of gameCasts) e.waitTurn = [e.turn + 2, e.turn + 4].some((t) => counterOpenAt.get(t) === false);
  }
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(0)}%` : "—");
const L: string[] = [];
L.push(`# The opponent's open mana — ${nGames} saved games (S77 Part 1, concern 139)`, "");
L.push("The holder is the list holding mana up; the caster is the field list opposite. A cast is *into open mana* when it is made on the caster's own turn, on an empty stack, while the holder's untapped mana pays for a counter or a flash creature its list holds. *Held*: the holder had such a counter in hand and the mana for it.", "");
const holders = [...new Set(casts.map((c) => c.holder).concat(attacks.map((x) => x.holder)))].sort();

L.push("## Casts into open counter mana, by holder", "", "| holder | games | caster's own-turn casts | into open counter mana | holder held a counter | countered | of those: the dearest castable | caster wins: countered game / other |", "|---|---|---|---|---|---|---|---|");
const row = (name: string, cs: CastEv[], games: number, own: number, gamesWon: (set: Set<string>) => string) => {
  const into = cs.filter((c) => c.counterOpen), ctr = into.filter((c) => c.result === "countered");
  L.push(`| ${name} | ${games} | ${own} | ${into.length} (${pct(into.length, own)}) | ${into.filter((c) => c.held).length} (${pct(into.filter((c) => c.held).length, into.length)}) | ${ctr.length} (${pct(ctr.length, into.length)}) | ${ctr.filter((c) => c.dearest).length} | ${gamesWon(new Set())} |`);
};
for (const h of holders) {
  const keys = [...totals.keys()].filter((k) => k.startsWith(h + "|"));
  const games = keys.reduce((n, k) => n + totals.get(k)!.games, 0), own = keys.reduce((n, k) => n + totals.get(k)!.ownTurnCasts, 0);
  row(h, casts.filter((c) => c.holder === h), games, own, () => "");
}
{ const games = [...totals.values()].reduce((n, t) => n + t.games, 0), own = [...totals.values()].reduce((n, t) => n + t.ownTurnCasts, 0); row("**all**", casts, games, own, () => ""); }
L.push("", "(The last column is left to the matchup table below: a countered cast and a lost game travel together in a losing matchup whatever the line.)", "");

L.push("## The countered casts, against the line that keeps the card", "", "Each countered cast is put in the first class it fits: **lesser first** — a cheaper spell was castable at that moment and both could be paid for together; **bait** — a cheaper spell was castable, not both; **wait** — nothing cheaper, and the holder could not pay for a counter as one of the caster's next two turns began; **none** — no line the log shows.", "", "| holder | into open counter mana | countered | lesser first | bait | wait | none | lesser first, share of casts into open mana |", "|---|---|---|---|---|---|---|---|");
const lines = (cs: CastEv[]) => { const ctr = cs.filter((c) => c.counterOpen && c.result === "countered"); const lf = ctr.filter((c) => c.both), bait = ctr.filter((c) => !c.both && c.cheaper), wait = ctr.filter((c) => !c.cheaper && c.waitTurn); return { into: cs.filter((c) => c.counterOpen).length, ctr: ctr.length, lf: lf.length, bait: bait.length, wait: wait.length, none: ctr.length - lf.length - bait.length - wait.length }; };
for (const h of [...holders, "**all**"]) { const x = lines(h === "**all**" ? casts : casts.filter((c) => c.holder === h)); L.push(`| ${h} | ${x.into} | ${x.ctr} | ${x.lf} | ${x.bait} | ${x.wait} | ${x.none} | ${pct(x.lf, x.into)} |`); }
L.push("");
{ const into = casts.filter((c) => c.counterOpen), solo = into.filter((c) => c.others === 0 && c.later === 0), multi = into.filter((c) => c.others > 0 || c.later > 0);
  L.push("### Split by a second play that turn", "", "| | casts into open counter mana | countered | the dearest castable was the one cast |", "|---|---|---|---|", `| a second play (another spell castable then, or cast later that turn) | ${multi.length} | ${multi.filter((c) => c.result === "countered").length} (${pct(multi.filter((c) => c.result === "countered").length, multi.length)}) | ${multi.filter((c) => c.dearest).length} (${pct(multi.filter((c) => c.dearest).length, multi.length)}) |`, `| the only play | ${solo.length} | ${solo.filter((c) => c.result === "countered").length} (${pct(solo.filter((c) => c.result === "countered").length, solo.length)}) | — |`, "");
  const withCheaper = into.filter((c) => c.cheaper);
  L.push(`With a cheaper spell also castable (${withCheaper.length} casts): the pilot led with the dearer one every time by construction of this row; ${withCheaper.filter((c) => c.result === "countered").length} were countered (${pct(withCheaper.filter((c) => c.result === "countered").length, withCheaper.length)}), ${withCheaper.filter((c) => c.both).length} had both in reach.`, "");
  const led = into.filter((c) => c.others > 0);
  L.push(`With any other spell castable (${led.length}): the dearest was led with ${led.filter((c) => c.dearest).length} times (${pct(led.filter((c) => c.dearest).length, led.length)}); the cheaper-first order was taken ${led.filter((c) => !c.dearest).length} times.`, "");
}
L.push("### What was countered", "");
{ const m = new Map<string, [number, number]>(); for (const c of casts.filter((x) => x.counterOpen)) { const e = m.get(c.card) ?? [0, 0]; e[0]++; if (c.result === "countered") e[1]++; m.set(c.card, e); }
  L.push([...m].filter(([, e]) => e[1] > 0).sort((a, b) => b[1][1] - a[1][1]).slice(0, 25).map(([k, e]) => `${k} ${e[1]}/${e[0]}`).join(" · "), ""); }

L.push("## By matchup", "", "| holder | caster | games | caster won | into open counter mana | countered | lesser first | bait | wait | attacks into open flash mana | holder took it | attackers lost in those |", "|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const k of [...totals.keys()].sort()) {
  const [h, c] = k.split("|") as [string, string], t = totals.get(k)!;
  const x = lines(casts.filter((e) => e.holder === h && e.caster === c)), at = attacks.filter((e) => e.holder === h && e.caster === c);
  L.push(`| ${h} | ${c} | ${t.games} | ${pct(t.won, t.games)} | ${x.into} | ${x.ctr} | ${x.lf} | ${x.bait} | ${x.wait} | ${at.length} | ${at.filter((e) => e.took).length} | ${at.filter((e) => e.took).reduce((n, e) => n + e.lost, 0)} |`);
}
L.push("");

L.push("## Attacks into open flash mana or a token ability on the table", "", "| holder | attacks | holder had the play (a flash body in hand with the mana, or the ability) | holder took it | attackers in those | attackers lost in those | lost to the new blocker itself | attackers lost per attack when not taken |", "|---|---|---|---|---|---|---|---|");
for (const h of [...holders, "**all**"]) {
  const at = h === "**all**" ? attacks : attacks.filter((e) => e.holder === h), took = at.filter((e) => e.took), not = at.filter((e) => !e.took);
  L.push(`| ${h} | ${at.length} | ${at.filter((e) => e.held).length} (${pct(at.filter((e) => e.held).length, at.length)}) | ${took.length} (${pct(took.length, at.length)}) | ${took.reduce((n, e) => n + e.attackers, 0)} | ${took.reduce((n, e) => n + e.lost, 0)} | ${took.reduce((n, e) => n + e.lostToNew, 0)} | ${not.length ? (not.reduce((n, e) => n + e.lost, 0) / not.length).toFixed(2) : "—"} |`);
}
L.push("");
{ const took = attacks.filter((e) => e.took); const one = took.filter((e) => e.attackers === 1);
  L.push(`Of the ${took.length} attacks the holder answered at instant speed, ${one.length} were a single attacker (${one.reduce((n, e) => n + e.lost, 0)} lost); ${took.filter((e) => e.lost > 0).length} lost at least one attacker.`, ""); }

L.push("## Book 198, widened — the caster's main-phase casts on turns it attacked", "", "| kind | first main | second main | first main into open counter mana | answered by a flash body before combat | that body then blocked |", "|---|---|---|---|---|---|");
{ const att = mains.filter((m) => m.attacked);
  for (const k of [...new Set(mains.map((m) => m.kind))].sort()) {
    const first = mains.filter((m) => m.kind === k && m.step === "MAIN1" && m.attacked), second = att.filter((m) => m.kind === k && m.step === "MAIN2");
    L.push(`| ${k} | ${first.length} | ${second.length} | ${first.filter((m) => m.counterOpen).length} | ${first.filter((m) => m.answeredByBody).length} | ${first.filter((m) => m.bodyBlocked).length} |`);
  }
  const nb = mains.filter((m) => m.kind === "sorcery (no board)" && m.step === "MAIN1" && m.attacked);
  const cards = new Map<string, number>(); for (const m of nb) cards.set(m.card, (cards.get(m.card) ?? 0) + 1);
  L.push("", `The sorceries that touch no board, cast first on attack turns: ${[...cards].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(", ") || "none"}.`, "");
}
const text = L.join("\n");
if (OUT) writeFileSync(OUT, text + "\n"); else console.log(text);
console.error(`open-mana-probe: ${nGames} games, ${casts.length} casts into open mana, ${attacks.length} attacks into open flash mana`);
