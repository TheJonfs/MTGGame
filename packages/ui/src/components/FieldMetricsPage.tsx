import { useEffect, useMemo, useState } from "react";
import { cardColors, manaValue, parseManaCost, type CardDef } from "@shandalar/cards";
import { FORMAT_FIELD } from "@shandalar/sim/open-decks";
import { SWISS_GRAND, SWISS_SHORT, fieldFormat, fieldMetrics, type CardMetric, type FieldPairs, type SwissMixOptions } from "@shandalar/world";
import { loadOracle, loadPool, type OracleEntry } from "../engine-bridge";
import { CardFrame } from "./CardFrame";

/**
 * /metrics (post-S77, Chris): what a field is made of — prevalence, edge, lift and the winning mix (world/field-metrics),
 * computed here from the format's active lists and its table of record, so the page is always the current table's. One
 * page for every format with a table; the format is in the query (?format=open).
 */

interface Table { when: string; matchesAPairing?: number; byList: Record<string, { matches: number; gameOne: number; later: number }>; byPair: FieldPairs }
const TABLES: Record<string, Table> = Object.fromEntries(
  Object.entries(import.meta.glob("../../../../data/convocation/formats/*/matches.json", { eager: true }) as Record<string, { default: Table }>).map(([path, mod]) => [path.split("/").at(-2)!, mod.default]),
);
const FORMATS = Object.keys(FORMAT_FIELD).filter((f) => TABLES[f]);
/** The mix's settings: the dial (the lists answer each other) or a Swiss event's Top 8 (nobody changes deck). */
const MIXES: { key: string; label: string; dial?: number; swiss?: SwissMixOptions }[] = [
  { key: "0", label: "flat — every list once", dial: 0 },
  { key: "short", label: "short Convocation — its Top 8 (16 seats, 5 rounds)", swiss: SWISS_SHORT },
  { key: "grand", label: "grand Convocation — its Top 8 (128 seats, 16 rounds)", swiss: SWISS_GRAND },
  { key: "10", label: "the field adapts — gentle (dial 10)", dial: 10 },
  { key: "25", label: "the field adapts — sharp (dial 25)", dial: 25 },
];

type Bucket = "W" | "U" | "B" | "R" | "G" | "multi" | "C" | "land";
const BUCKET_NAME: Record<Bucket, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green", multi: "multicolour", C: "colourless", land: "land" };
const BUCKET_FILL: Record<Bucket, string> = { W: "var(--mana-w)", U: "var(--mana-u)", B: "var(--mana-b)", R: "var(--mana-r)", G: "var(--mana-g)", multi: "var(--brass)", C: "var(--mana-c)", land: "var(--wood)" };
function bucket(def: CardDef): Bucket {
  if (def.types.includes("Land")) return "land";
  const c = cardColors(def);
  return c.length === 0 ? "C" : c.length > 1 ? "multi" : (c[0] as Bucket);
}

const TYPES = ["Creature", "Instant", "Sorcery", "Enchantment", "Artifact", "Land"] as const;
const BUCKETS: Bucket[] = ["W", "U", "B", "R", "G", "multi", "C", "land"];
/** A card's mana value for the filter: six and over share a chip; a land is 0. */
const valueOf = (def: CardDef) => Math.min(6, manaValue(parseManaCost(def.manaCost)));
type Origin = "all" | "real" | "custom";
const toggled = <T,>(set: ReadonlySet<T>, v: T): Set<T> => { const next = new Set(set); if (!next.delete(v)) next.add(v); return next; };

const signed = (x: number, d = 1) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d);
type Column = "prevalence" | "shrunk" | "lift" | "shrunkLift" | "mix" | "edge" | "lists" | "copiesWherePlayed";
const VIEWS: { key: string; label: string; column: Column; dir: 1 | -1; say: string; fmt: (c: CardMetric) => string }[] = [
  { key: "prevalence", label: "Most played", column: "prevalence", dir: -1, say: "copies per list across the field", fmt: (c) => c.prevalence.toFixed(2) },
  { key: "edge", label: "Best company", column: "shrunk", dir: -1, say: "how far over fifty the lists that play it are, shrunk for a card in few lists", fmt: (c) => signed(c.shrunk) },
  { key: "lift", label: "Lift", column: "shrunkLift", dir: -1, say: "prevalence × shrunk edge: common, and in winning lists", fmt: (c) => signed(c.shrunkLift, 2) },
  { key: "drag", label: "Drag", column: "shrunkLift", dir: 1, say: "the bottom of the lift: common in losing lists", fmt: (c) => signed(c.shrunkLift, 2) },
  { key: "mix", label: "The winning mix", column: "mix", dir: -1, say: "copies per list once the lists are weighted by their results", fmt: (c) => c.mix.toFixed(2) },
];
const COLUMNS: { column: Column; label: string; title: string; fmt: (c: CardMetric) => string }[] = [
  { column: "lists", label: "lists", title: "lists that play it", fmt: (c) => String(c.lists) },
  { column: "copiesWherePlayed", label: "copies", title: "copies where played", fmt: (c) => c.copiesWherePlayed.toFixed(1) },
  { column: "prevalence", label: "prevalence", title: "copies per list across the field", fmt: (c) => c.prevalence.toFixed(2) },
  { column: "edge", label: "edge", title: "the copy-weighted win rate of its lists, less fifty", fmt: (c) => signed(c.edge) },
  { column: "shrunk", label: "shrunk", title: "the edge × lists / (lists + 2)", fmt: (c) => signed(c.shrunk) },
  { column: "shrunkLift", label: "lift", title: "prevalence × shrunk edge", fmt: (c) => signed(c.shrunkLift, 2) },
  { column: "lift", label: "raw lift", title: "prevalence × edge, unshrunk: where the field's winning points sit", fmt: (c) => signed(c.lift, 2) },
  { column: "mix", label: "mix", title: "prevalence in the winning mix", fmt: (c) => c.mix.toFixed(2) },
];

function niceMax(x: number, step: number): number { return Math.max(step, Math.ceil(x / step) * step); }

export function FieldMetricsPage() {
  const pool = useMemo(() => loadPool(), []);
  const [oracle, setOracle] = useState<Record<string, OracleEntry>>({});
  useEffect(() => { void loadOracle().then(setOracle); }, []);
  const initial = new URLSearchParams(window.location.search).get("format") ?? "open";
  const [format, setFormat] = useState(FORMATS.includes(initial) ? initial : FORMATS[0]!);
  const [mixKey, setMixKey] = useState("10");
  const mix = MIXES.find((x) => x.key === mixKey)!;
  const [view, setView] = useState("prevalence");
  const [sort, setSort] = useState<{ column: Column; dir: 1 | -1 }>({ column: "prevalence", dir: -1 });
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [list, setList] = useState<string | null>(null);
  const [colours, setColours] = useState<ReadonlySet<Bucket>>(new Set());
  const [types, setTypes] = useState<ReadonlySet<string>>(new Set());
  const [values, setValues] = useState<ReadonlySet<number>>(new Set());
  const [origin, setOrigin] = useState<Origin>("all");
  const [explain, setExplain] = useState(false);

  const table = TABLES[format]!;
  const m = useMemo(() => {
    const rates = Object.fromEntries(Object.entries(table.byList).map(([k, v]) => [k, v.matches]));
    return fieldMetrics(Object.values(FORMAT_FIELD[format]!), rates, table.byPair, pool, mix.swiss ? { swiss: mix.swiss } : { dial: mix.dial ?? 10 });
  }, [format, mix, pool, table]);
  const pick = (f: string) => {
    setFormat(f); setList(null); setPinned(null); setHover(null);
    window.history.replaceState(null, "", `/metrics?format=${f}`);
  };

  const inList = (c: CardMetric) => !list || c.by[list] !== undefined;
  // the filters (an empty group is every card): colour, type, mana value, and whose card it is
  const passes = (c: CardMetric) => {
    const def = pool.get(c.id)!;
    return (colours.size === 0 || colours.has(bucket(def))) && (types.size === 0 || def.types.some((t) => types.has(t)))
      && (values.size === 0 || values.has(valueOf(def))) && (origin === "all" || def.source === origin);
  };
  const filtered = colours.size + types.size + values.size > 0 || origin !== "all";
  const clear = () => { setColours(new Set()); setTypes(new Set()); setValues(new Set()); setOrigin("all"); };
  const visible = m.cards.filter(passes);
  const cards = visible.filter(inList);
  const custom = m.cards.filter((c) => pool.get(c.id)!.source === "custom");
  const mixAll = m.cards.reduce((n, c) => n + c.mix, 0), mixCustom = custom.reduce((n, c) => n + c.mix, 0);
  const example = [...m.cards].sort((a, b) => b.shrunkLift - a.shrunkLift)[0];
  const active = VIEWS.find((v) => v.key === view)!;
  const top = [...cards].sort((a, b) => active.dir * (a[active.column] - b[active.column])).slice(0, 8);
  const rows = [...cards].sort((a, b) => sort.dir * (a[sort.column] - b[sort.column]) || a.name.localeCompare(b.name));
  const shown = m.cards.find((c) => c.id === (hover ?? pinned)) ?? top[0];
  const listName = (k: string) => m.lists.find((l) => l.key === k)?.name ?? k;

  // ---- the scatter: prevalence across, shrunk edge up, a dot's size its place in the winning mix ----
  const W = 720, H = 400, L = 46, R = 14, T = 14, B = 38;
  const xMax = niceMax(Math.max(...m.cards.map((c) => c.prevalence), 0.5), 0.5);
  const yMax = niceMax(Math.max(...m.cards.map((c) => Math.abs(c.shrunk)), 5), 5);
  const mixMax = Math.max(...m.cards.map((c) => c.mix), 0.01);
  const x = (v: number) => L + (v / xMax) * (W - L - R);
  const y = (v: number) => T + ((yMax - v) / (2 * yMax)) * (H - T - B);
  const r = (c: CardMetric) => 3.5 + 7.5 * Math.sqrt(c.mix / mixMax);
  // direct labels for the cards furthest from nothing, each kept only where it is clear of the ones before it
  const labelled = new Set<string>();
  const placed: { x: number; y: number }[] = [];
  for (const c of [...visible].sort((a, b) => Math.abs(b.shrunkLift) - Math.abs(a.shrunkLift)).slice(0, 14)) {
    const p = { x: x(c.prevalence), y: y(c.shrunk) };
    if (labelled.size >= 9 || placed.some((q) => Math.abs(q.y - p.y) < 13 && Math.abs(q.x - p.x) < 130)) continue;
    labelled.add(c.id);
    placed.push(p);
  }
  const xTicks = Array.from({ length: Math.round(xMax / 0.5) + 1 }, (_, i) => i * 0.5);
  const yTicks = Array.from({ length: Math.round((2 * yMax) / 5) + 1 }, (_, i) => -yMax + i * 5);
  const buckets = BUCKETS.filter((b) => m.cards.some((c) => bucket(pool.get(c.id)!) === b));
  const typesHere = TYPES.filter((t) => m.cards.some((c) => pool.get(c.id)!.types.includes(t)));
  const valuesHere = [0, 1, 2, 3, 4, 5, 6].filter((v) => m.cards.some((c) => valueOf(pool.get(c.id)!) === v));
  const chip = (on: boolean, any: boolean) => (on ? "fm-chip fm-chip-on" : any ? "fm-chip fm-chip-off" : "fm-chip");

  return (
    <div className="fm">
      <div className="fm-header">
        <a className="linkish" href="/">← menu</a>
        <h1>What the field is made of</h1>
        <label>format{" "}
          <select value={format} onChange={(e) => pick(e.target.value)}>
            {FORMATS.map((f) => <option key={f} value={f}>{fieldFormat(f)?.name ?? f}</option>)}
          </select>
        </label>
        <label title="how the lists are weighted: by a Swiss event's Top 8, or by letting the field adapt to results">the mix{" "}
          <select value={mixKey} onChange={(e) => setMixKey(e.target.value)}>
            {MIXES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
        </label>
        <button className={explain ? "chrome-tab fm-tab-on" : "chrome-tab"} onClick={() => setExplain(!explain)} aria-expanded={explain}>{explain ? "close the guide" : "how to read this"}</button>
        <span className="fm-when">table of record {table.when}{table.matchesAPairing ? ` · ${table.matchesAPairing} matches a pairing` : ""} · match win rates</span>
      </div>

      <div className="fm-tiles">
        <div><b>{m.lists.length}</b><span>lists</span></div>
        <div><b>{m.cards.length}</b><span>cards counted</span></div>
        <div title="cards at prevalence 0.5 or more"><b>{m.staples}</b><span>staples</span></div>
        <div title="cards that one list alone plays"><b>{m.oneList}</b><span>in one list only</span></div>
        <div title="1 / Σ weight²: how many lists the winning mix effectively holds"><b>{m.effectiveLists.toFixed(1)}</b><span>lists in the winning mix</span></div>
        <div title="cards made for this game, and their share of the winning mix's counted copies"><b>{custom.length}</b><span>Cinquefoil's own · {mixAll ? Math.round((100 * mixCustom) / mixAll) : 0}% of the mix</span></div>
      </div>

      {explain && (
        <div className="fm-panel fm-explain">
          <div className="fm-panel-title">How to read this page</div>
          <p>Every number here comes from two things: the field's lists (main decks only) and its table of record (each list's match win rate against the rest of the field). Basic and plain mana lands and the Power are not counted; a land that does something else is.</p>
          <dl>
            <dt>Prevalence</dt>
            <dd><i>Copies in the field ÷ lists in the field.</i> Four copies in every list is 4.00; four copies in a quarter of the lists is 1.00. It says how much of the field a card is, and nothing about whether it is good. A <b>staple</b> here is 0.5 or more.</dd>
            <dt>Edge</dt>
            <dd><i>The win rate of the lists that play it, weighted by copies, less fifty.</i> +8 means its copies sit in lists that win 58% on average. This is the company a card keeps, not what the card does: a weak card in the best list has a fine edge.</dd>
            <dt>Shrunk edge</dt>
            <dd><i>Edge × lists ÷ (lists + 2).</i> A card in one list simply inherits that list's result, so its edge is cut to a third; in two lists to a half; in ten lists it keeps five sixths. This is the scatter's vertical axis, and the one to rank by.</dd>
            <dt>Lift (and drag)</dt>
            <dd><i>Prevalence × shrunk edge.</i> High lift needs both: played a lot, and in winning lists. The <b>raw lift</b> column is prevalence × the unshrunk edge — the sum of copies × (win rate − 50) over every list, per list in the field. It says where the field's winning points sit, and it ranks a four-of in the single best list beside a staple, which is why the tabs do not use it. Strongly negative lift is <b>drag</b>: what the losing lists have in common.</dd>
            <dt>The winning mix</dt>
            <dd>Every list gets a weight, and a card's mix number is its prevalence in that weighted field (flat counts every list once, which is plain prevalence). There are two ways to weigh. <b>A Convocation's Top 8</b> simulates the event from this table's head-to-head results — seats drawn the way the game draws them, Swiss rounds, nobody changes deck — and weighs each list by its share of the Top 8: the short one is 16 seats and 5 rounds, the grand one 128 seats and 16 rounds in this one format. That is what you meet at the top tables. <b>The field adapts</b> instead gives each list a weight that grows with how it does <i>against the mix itself</i>, repeated until it settles; the dial sets how sharply (each ten points of win rate against the mix multiplies a list's weight by 2.7 at dial 10, by 12 at 25). That is where the field goes if players switch to what wins, and a list that only beats the bottom half fades in it. <b>Lists in the winning mix</b> is how many lists that weight is really spread over: near the list count means an open field, near one or two means a solved one.</dd>
          </dl>
          {example && <p className="fm-explain-eg"><b>Worked from this table — {example.name}.</b> {example.lists} of {m.lists.length} lists play it, {example.copiesWherePlayed.toFixed(1)} copies each on average: prevalence {example.prevalence.toFixed(2)}. Those lists run {signed(example.edge)} over fifty by copies (edge), which {example.lists} lists shrink to {signed(example.shrunk)}. Lift is {example.prevalence.toFixed(2)} × {signed(example.shrunk)} = {signed(example.shrunkLift, 2)} (raw, on the unshrunk edge, {signed(example.lift, 2)}). In the winning mix it is {example.mix.toFixed(2)} copies a list{example.mix > example.prevalence ? ", more than its plain prevalence, because the lists that play it carry more of the weight" : ", less than its plain prevalence, because the lists that play it carry less of the weight"}.</p>}
          <dl>
            <dt>Reading the scatter</dt>
            <dd>Right is common, up is good company, a bigger mark is more of the winning mix; a circle is a printed Magic card and a square is one of Cinquefoil's own. <b>Top right</b> are the pillars — the format is about these. <b>Top left</b> belongs to one or two strong lists. <b>Bottom right</b> is what the losing lists share: either weak cards or good cards the pilot plays badly. A mark near the zero line far to the right is furniture — everyone has it, so it separates nobody.</dd>
            <dt>Comparing two fields</dt>
            <dd>Two fields are distinct when their top cards differ, not when their lists have different names. Look at whether the same cards hold the top right, how many staples each has, and how many lists the mix holds. <code>pnpm field:metrics --format a --against b</code> puts a number on it (1.00 is the same cards in the same amounts).</dd>
            <dt>What it cannot say</dt>
            <dd>None of this is cause. The table is the AI pilot's, so a card can drag because the pilot misplays its deck. A field of a dozen lists is a small sample: read the top and bottom few cards, not the order in the middle.</dd>
          </dl>
        </div>
      )}

      <div className="fm-main">
        <div className="fm-left">
          <div className="fm-panel">
            <div className="fm-panel-title">Played how much, and in what company{list ? <> — <b>{listName(list)}</b>'s cards <button className="linkish" onClick={() => setList(null)}>all lists</button></> : null}</div>
            <div className="fm-filters">
              <div><span>colour</span>{buckets.map((b) => <button key={b} className={chip(colours.has(b), colours.size > 0)} aria-pressed={colours.has(b)} onClick={() => setColours(toggled(colours, b))}><i style={{ background: BUCKET_FILL[b] }} />{BUCKET_NAME[b]}</button>)}</div>
              <div><span>type</span>{typesHere.map((t) => <button key={t} className={chip(types.has(t), types.size > 0)} aria-pressed={types.has(t)} onClick={() => setTypes(toggled(types, t))}>{t.toLowerCase()}</button>)}</div>
              <div><span>mana value</span>{valuesHere.map((v) => <button key={v} className={chip(values.has(v), values.size > 0)} aria-pressed={values.has(v)} onClick={() => setValues(toggled(values, v))}>{v === 6 ? "6+" : v}</button>)}</div>
              <div><span>whose</span>
                <button className={chip(origin === "real", origin !== "all")} aria-pressed={origin === "real"} onClick={() => setOrigin(origin === "real" ? "all" : "real")}><i className="fm-mark-round" />printed Magic</button>
                <button className={chip(origin === "custom", origin !== "all")} aria-pressed={origin === "custom"} onClick={() => setOrigin(origin === "custom" ? "all" : "custom")}><i className="fm-mark-square" />Cinquefoil's own</button>
                {filtered && <><em>{visible.length} of {m.cards.length} cards</em><button className="linkish" onClick={clear}>clear</button></>}
              </div>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} className="fm-scatter" role="img" aria-label="Each card by prevalence and shrunk edge">
              {xTicks.map((t) => <g key={`x${t}`}><line x1={x(t)} x2={x(t)} y1={T} y2={H - B} className="fm-grid" /><text x={x(t)} y={H - B + 14} textAnchor="middle" className="fm-tick">{t}</text></g>)}
              {yTicks.map((t) => <g key={`y${t}`}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className={t === 0 ? "fm-zero" : "fm-grid"} /><text x={L - 6} y={y(t) + 3.5} textAnchor="end" className="fm-tick">{t > 0 ? `+${t}` : t}</text></g>)}
              <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" className="fm-axis">prevalence — copies per list</text>
              <text x={12} y={(T + H - B) / 2} textAnchor="middle" transform={`rotate(-90 12 ${(T + H - B) / 2})`} className="fm-axis">edge (shrunk) — its lists over fifty</text>
              <text x={W - R - 4} y={T + 12} textAnchor="end" className="fm-quad">pillars</text>
              <text x={L + 6} y={T + 12} className="fm-quad">a strong list's own</text>
              <text x={W - R - 4} y={H - B - 6} textAnchor="end" className="fm-quad">what the losing lists share</text>
              {visible.map((c) => {
                const on = inList(c);
                const sel = shown?.id === c.id;
                const def = pool.get(c.id)!;
                const side = r(c) * Math.sqrt(Math.PI); // a square of the circle's area, so sizes compare across shapes
                return (
                  <g key={c.id} opacity={on ? 1 : 0.12} onMouseEnter={() => setHover(c.id)} onMouseLeave={() => setHover(null)} onClick={() => setPinned(pinned === c.id ? null : c.id)} style={{ cursor: "pointer" }}>
                    {def.source === "custom"
                      ? <rect x={x(c.prevalence) - side / 2} y={y(c.shrunk) - side / 2} width={side} height={side} rx={1} fill={BUCKET_FILL[bucket(def)]} className={sel ? "fm-dot fm-dot-sel" : "fm-dot"} />
                      : <circle cx={x(c.prevalence)} cy={y(c.shrunk)} r={r(c)} fill={BUCKET_FILL[bucket(def)]} className={sel ? "fm-dot fm-dot-sel" : "fm-dot"} />}
                    <circle cx={x(c.prevalence)} cy={y(c.shrunk)} r={Math.max(r(c), 9)} fill="transparent" />
                    {(labelled.has(c.id) || sel) && on && <text x={x(c.prevalence) + (x(c.prevalence) > W * 0.78 ? -(r(c) + 3) : r(c) + 3)} y={y(c.shrunk) + 3.5} textAnchor={x(c.prevalence) > W * 0.78 ? "end" : "start"} className="fm-label">{c.name}</text>}
                  </g>
                );
              })}
            </svg>
            <div className="fm-legend">
              <span>the chips above are the key, and the filters: they narrow the plot, the top eight and the table</span>
              <span className="fm-legend-size"><i className="fm-small" /><i className="fm-big" />larger: more of the winning mix</span>
            </div>
          </div>

          <div className="fm-panel">
            <div className="fm-tabs">
              {VIEWS.map((v) => <button key={v.key} className={v.key === view ? "chrome-tab fm-tab-on" : "chrome-tab"} onClick={() => { setView(v.key); setSort({ column: v.column, dir: v.dir }); }}>{v.label}</button>)}
              <span className="fm-say">{active.say}</span>
            </div>
            <div className="fm-strip">
              {top.map((c, i) => (
                <div key={c.id} className={shown?.id === c.id ? "fm-strip-cell fm-strip-on" : "fm-strip-cell"} onMouseEnter={() => setHover(c.id)} onMouseLeave={() => setHover(null)} onClick={() => setPinned(pinned === c.id ? null : c.id)}>
                  <CardFrame def={pool.get(c.id)!} oracle={oracle[c.id]} showPrinted />
                  <div className="fm-strip-value"><b>{active.fmt(c)}</b> <span>{i + 1}. {c.name}</span></div>
                </div>
              ))}
            </div>
          </div>

          <div className="fm-panel">
            <div className="fm-panel-title">Every card{list ? <> in <b>{listName(list)}</b></> : null}{filtered ? " that passes the filters" : ""} — {rows.length}</div>
            <div className="fm-table-wrap">
              <table className="fm-table">
                <thead><tr>
                  <th className="fm-name">card</th>
                  {COLUMNS.map((c) => (
                    <th key={c.column} title={c.title} className={sort.column === c.column ? "fm-sorted" : ""} onClick={() => setSort({ column: c.column, dir: sort.column === c.column ? (sort.dir === 1 ? -1 : 1) : -1 })}>
                      {c.label}{sort.column === c.column ? (sort.dir === -1 ? " ▾" : " ▴") : ""}
                    </th>
                  ))}
                </tr></thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id} className={shown?.id === c.id ? "fm-row-on" : ""} onMouseEnter={() => setHover(c.id)} onMouseLeave={() => setHover(null)} onClick={() => setPinned(pinned === c.id ? null : c.id)}>
                      <td className="fm-name"><i className={pool.get(c.id)!.source === "custom" ? "fm-swatch fm-swatch-square" : "fm-swatch"} style={{ background: BUCKET_FILL[bucket(pool.get(c.id)!)] }} />{c.name}</td>
                      {COLUMNS.map((col) => <td key={col.column}>{col.fmt(c)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="fm-right">
          {shown && (
            <div className="fm-panel fm-card">
              <CardFrame def={pool.get(shown.id)!} oracle={oracle[shown.id]} showPrinted />
              <div className="fm-card-name">{shown.name}{pinned === shown.id && !hover ? <button className="linkish" onClick={() => setPinned(null)}>unpin</button> : null}</div>
              <dl className="fm-card-nums">
                <dt>prevalence</dt><dd>{shown.prevalence.toFixed(2)} <span>{shown.lists} of {m.lists.length} lists, {shown.copiesWherePlayed.toFixed(1)} where played</span></dd>
                <dt>edge</dt><dd>{signed(shown.edge)} <span>shrunk {signed(shown.shrunk)}</span></dd>
                <dt>lift</dt><dd>{signed(shown.shrunkLift, 2)} <span>raw {signed(shown.lift, 2)}</span></dd>
                <dt>winning mix</dt><dd>{shown.mix.toFixed(2)}</dd>
              </dl>
              <table className="fm-by">
                <tbody>
                  {Object.entries(shown.by).sort((a, b) => table.byList[b[0]]!.matches - table.byList[a[0]]!.matches).map(([k, n]) => (
                    <tr key={k} onClick={() => setList(list === k ? null : k)}><td>{n}×</td><td>{listName(k)}</td><td>{table.byList[k]!.matches.toFixed(1)}</td><td>{signed(n * (table.byList[k]!.matches - 50), 0)}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="fm-note">copies × (win rate − 50), summed: over its copies is the edge; over the field's lists, the raw lift. The lift is prevalence × the shrunk edge.</div>
            </div>
          )}

          <div className="fm-panel">
            <div className="fm-panel-title">The table of record</div>
            <table className="fm-lists">
              <thead><tr><th className="fm-name">list</th><th title="best-of-three matches won, %">matches</th><th title="game one, %">g1</th><th title="weight in the winning mix">mix</th></tr></thead>
              <tbody>
                {m.lists.map((l) => (
                  <tr key={l.key} className={list === l.key ? "fm-row-on" : ""} onClick={() => setList(list === l.key ? null : l.key)} title="show this list's cards">
                    <td className="fm-name">{l.name}<span>{l.archetype}</span></td>
                    <td><span className="fm-bar"><i style={{ width: `${l.winRate}%` }} className={l.winRate > 65 ? "fm-over" : ""} /><em>{l.winRate.toFixed(1)}</em></span></td>
                    <td>{table.byList[l.key]!.gameOne.toFixed(0)}</td>
                    <td>{(100 * l.weight).toFixed(0)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="fm-note">Click a list to see only its cards. Over 65 is marked. The lists, their fifteens and the head-to-head are in <code>docs/reference/{format}-lists.md</code>.</div>
            <details className="fm-h2h">
              <summary>Head to head (the row's matches won, %)</summary>
              <div className="fm-table-wrap">
                <table className="fm-matrix">
                  <thead><tr><th />{m.lists.map((l, i) => <th key={l.key} title={l.name}>{i + 1}</th>)}</tr></thead>
                  <tbody>
                    {m.lists.map((a, i) => (
                      <tr key={a.key}><th>{i + 1}. {a.name}</th>
                        {m.lists.map((b) => {
                          if (a.key === b.key) return <td key={b.key}>—</td>;
                          const ab = table.byPair[`${a.key}|${b.key}`], ba = table.byPair[`${b.key}|${a.key}`];
                          const v = ab ? (100 * ab.w) / ab.n : ba ? 100 - (100 * ba.w) / ba.n : null;
                          return <td key={b.key} className={v === null ? "" : v >= 60 ? "fm-win" : v <= 40 ? "fm-loss" : ""} title={`${a.name} over ${b.name}`}>{v === null ? "" : v.toFixed(0)}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </div>
      </div>
    </div>
  );
}
