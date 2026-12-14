/**
 * Post-S76 (Chris's Bant Flash Snakes run, Nothing Sudden): three reads of the recorded games.
 *  A. the pilot's Manaba taps — what each tap's mana went to (a cast, the Cobra's counters, nothing)
 *  B. the Rage Cobra's counters — where each trigger went, and what else stood to take it
 *  C. the main phase each side cast in, on turns it attacked
 * npx tsx analysis/s76/flash/probe.mts <recorded-games.json>... --event <seed>
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "../../../packages/cards/src/loader.ts";
import { expandDecklist, replayThenPlay, type GameView } from "../../../packages/engine/src/index.ts";
import { RandomAgent } from "../../../packages/agents/src/index.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const pool = loadCardPool(join(ROOT, "data/cards")).cards;
const files = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--event");
const ev = Number(process.argv[process.argv.indexOf("--event") + 1] ?? 0);
const nm = (id?: string) => (id ? pool.get(id)?.name ?? id : "?");
const seen = new Set<string>();

type Tap = { tag: string; turn: number; step: string; own: boolean; cobra: boolean; stack: boolean; used: string | null };
const taps: Tap[] = [];
type Trig = { tag: string; turn: number; target: string; big: number; others: string };
const trigs: Trig[] = [];
type Cast = { tag: string; who: 0 | 1; turn: number; step: string; card: string; kind: string; attacked: boolean; handAfter: number; untapped: number };
const casts: Cast[] = [];

const kindOf = (cardId: string): string => {
  const d = pool.get(cardId)!; const abs = d.abilities ?? [];
  const txt = JSON.stringify(abs);
  if (d.types.includes("Land")) return "land";
  if ((d.keywords ?? []).includes("haste") || /"haste"/i.test(txt) && d.types.includes("Creature") && (d.keywords ?? []).map((k) => String(k).toLowerCase()).includes("haste")) return "haste";
  if (abs.some((a) => a.kind === "activated" && a.effects.some((e) => e.type === "addMana"))) return "mana";
  const etb = abs.filter((a) => a.kind === "triggered" && (a.event === "ENTERS" || a.event === "ENTERS_BATTLEFIELD" || /ENTER/.test(String(a.event))));
  const etbTxt = JSON.stringify(etb);
  if (/fight|dealDamage|destroy|exile|bounce|returnToHand|gainControl|putCounters|addCounters/.test(etbTxt)) return "etb-board";
  if (!d.types.includes("Creature")) {
    if (/dealDamage|destroy|fight|gainControl|bounce|modifyPT|pump/.test(txt)) return "spell-board";
    return "spell-other";
  }
  return "body";
};

for (const f of files) {
  const file = JSON.parse(readFileSync(f, "utf8")) as { games: any[] };
  for (const g of file.games) {
    if (ev && g.eventSeed !== ev) continue;
    const tag = `${g.phase}${g.round}.${g.game}:${String(g.list).split(":")[1]}:${g.me ?? ""}:${g.spec.seed}`;
    if (seen.has(tag + g.when)) continue; seen.add(tag + g.when);
    const spec = g.spec, decks: [string[], string[]] = [expandDecklist(spec.players[0].decklist), expandDecklist(spec.players[1].decklist)];
    const rules = { startingLife: spec.rules.startingLife ?? 20, handSize: spec.rules.handSize ?? 7, maxTurns: spec.rules.maxTurns ?? 100, ante: spec.rules.ante ?? 0, ...(spec.rules.startingPlayer !== undefined ? { startingPlayer: spec.rules.startingPlayer } : {}) };
    const n = (g.log as { t: string }[]).filter((e) => e.t === "ACTION").length;
    let open: Tap[] = [], openKey = "";
    const turnCasts: Cast[] = []; let curTurn = -1;
    const attackedBy = new Set<number>();
    const flush = () => { for (const c of turnCasts) c.attacked = attackedBy.has(c.who); casts.push(...turnCasts); turnCasts.length = 0; attackedBy.clear(); };
    await replayThenPlay(pool, decks, g.log, n, null, [new RandomAgent(1), new RandomAgent(2)], 1, rules, spec.modifiers ?? [], undefined, (req: any, v: GameView, a: any) => {
      const key = `${v.turn}:${v.step}`;
      if (key !== openKey) { for (const t of open) taps.push(t); open = []; openKey = key; }
      if (v.turn !== curTurn) { flush(); curTurn = v.turn; }
      const p = req.player as 0 | 1;
      const bfObj = (id: string) => v.battlefield.find((o) => o.id === id);
      if (a.type === "activateAbility") {
        const o = bfObj(a.objectId);
        if (p === 1 && o && o.cardId === "manaba") {
          open.push({ tag, turn: v.turn, step: v.step, own: v.activePlayer === 1, cobra: v.battlefield.some((b) => b.controller === 1 && b.cardId === "rage_cobra"), stack: v.stack.length > 0, used: null });
        } else if (p === 1) { for (const t of open) if (!t.used) t.used = `activate ${nm(o?.cardId)}`; }
      }
      if (a.type === "castSpell" && p === 1) { const c = v.hand.find((h) => h.objectId === a.objectId); for (const t of open) if (!t.used) t.used = `cast ${nm(c?.cardId)}`; }
      if (a.type === "chooseTriggerTargets" && p === 1 && req.source) {
        const src = bfObj(req.source.objectId ?? req.source.id ?? req.source) ;
        const srcCard = src?.cardId ?? (req.source.cardId as string | undefined);
        if (srcCard === "rage_cobra") {
          const t = a.targets?.[0]; const o = t?.id ? bfObj(t.id) : undefined;
          const mine = v.battlefield.filter((b) => b.controller === 1 && b.power !== null);
          trigs.push({ tag, turn: v.turn, target: `${nm(o?.cardId)} ${o?.power}/${o?.toughness}`, big: Math.max(...mine.map((m) => m.power ?? 0)), others: mine.filter((m) => m.id !== o?.id).map((m) => `${nm(m.cardId)} ${m.power}/${m.toughness}`).join(", ") });
        }
      }
      if (a.type === "castSpell" && v.activePlayer === p && (v.step === "MAIN1" || v.step === "MAIN2")) {
        const c = v.hand.find((h) => h.objectId === a.objectId);
        if (c) {
          const lands = v.battlefield.filter((o) => o.controller === p && !o.tapped && pool.get(o.cardId)?.types.includes("Land")).length;
          turnCasts.push({ tag, who: p, turn: v.turn, step: v.step, card: c.cardId, kind: kindOf(c.cardId), attacked: false, handAfter: (p === v.you ? v.hand.length : v.opponentHandCount) - 1, untapped: lands });
        }
      }
      if (a.type === "declareAttacker") attackedBy.add(p);
    });
    for (const t of open) taps.push(t); flush();
  }
}

console.log(`# Bant Flash Snakes run — probes (${seen.size} games)\n`);
console.log(`## A. the pilot's Manaba taps: ${taps.length}`);
const cls = (t: Tap) => t.used ? "spent on a cast or ability" : t.cobra ? (t.own ? "nothing cast — Cobra out, own turn" : "nothing cast — Cobra out, my turn") : "nothing cast — no Cobra";
const by = new Map<string, Tap[]>(); for (const t of taps) by.set(cls(t), [...(by.get(cls(t)) ?? []), t]);
for (const [k, l] of by) console.log(`- ${k}: ${l.length}`);
console.log(`\nTaps with nothing cast and no Cobra:`);
for (const t of taps.filter((x) => !x.used && !x.cobra)) console.log(`- ${t.tag} T${t.turn} ${t.step} (${t.own ? "its turn" : "my turn"})${t.stack ? " with the stack full" : ""}`);
console.log(`\nTaps with nothing cast, Cobra out, by step:`);
const bs = new Map<string, number>(); for (const t of taps.filter((x) => !x.used && x.cobra)) { const k = `${t.own ? "its" : "my"} ${t.step}`; bs.set(k, (bs.get(k) ?? 0) + 1); }
for (const [k, c] of bs) console.log(`- ${k}: ${c}`);

console.log(`\n## B. the Cobra's counters: ${trigs.length} triggers`);
const onBig = trigs.filter((t) => Number(t.target.split(" ").pop()!.split("/")[0]) >= t.big).length;
console.log(`- onto the largest creature it controls: ${onBig}`);
const bt = new Map<string, number>(); for (const t of trigs) { const k = `${t.tag} → ${t.target.replace(/ -?\d+\/-?\d+$/, "")}`; bt.set(k, (bt.get(k) ?? 0) + 1); }
for (const [k, c] of bt) console.log(`- ${k}: ${c}`);

console.log(`\n## C. main-phase casts on the caster's own turn`);
for (const who of [1, 0] as const) {
  const l = casts.filter((c) => c.who === who && c.kind !== "land");
  console.log(`\n### ${who === 1 ? "the pilot" : "Chris"}: ${l.length} casts — first main ${l.filter((c) => c.step === "MAIN1").length}, second main ${l.filter((c) => c.step === "MAIN2").length}`);
  const att = l.filter((c) => c.attacked);
  console.log(`on turns it attacked: ${att.length} — first main ${att.filter((c) => c.step === "MAIN1").length}, second main ${att.filter((c) => c.step === "MAIN2").length}`);
  const k = new Map<string, [number, number]>();
  for (const c of att) { const e = k.get(c.kind) ?? [0, 0]; e[c.step === "MAIN1" ? 0 : 1]++; k.set(c.kind, e); }
  console.log(`| kind | first main | second main |\n|---|---|---|`);
  for (const [kk, [x, y]] of k) console.log(`| ${kk} | ${x} | ${y} |`);
  const cards = new Map<string, number>(); for (const c of att.filter((x) => x.step === "MAIN1" && (x.kind === "body" || x.kind === "spell-other"))) cards.set(nm(c.card), (cards.get(nm(c.card)) ?? 0) + 1);
  console.log(`first-main casts that changed nothing about the attack (bodies and non-board spells), on attack turns: ${[...cards].sort((a, b) => b[1] - a[1]).map(([c, x]) => `${c} ${x}`).join(", ")}`);
  if (who === 1) {
    const turns = new Map<string, Cast[]>(); for (const c of att.filter((x) => x.step === "MAIN1")) turns.set(`${c.tag}:${c.turn}`, [...(turns.get(`${c.tag}:${c.turn}`) ?? []), c]);
    let tappedOut = 0, emptied = 0; for (const cs of turns.values()) { const last = cs[cs.length - 1]!; if (last.handAfter === 0) emptied++; }
    console.log(`attack turns with a first-main cast: ${turns.size}; of those the hand was empty before attackers on ${emptied}`);
  }
}
