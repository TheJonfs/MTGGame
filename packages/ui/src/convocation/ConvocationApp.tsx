import { useEffect, useMemo, useState } from "react";
import type { CardDef } from "@shandalar/cards";
import { deckColourWeights, shapeName, BRACKET_ROUND_NAMES, CONSTRUCTED_FORMATS, DRAFT_PLANE, FIELD_FORMAT_IDS, LIMITED_FORMATS, keepAllowance, lastLimitedPool, type ConvocationDifficulty, type Standing } from "@shandalar/world";
import { loadConvocationData, loadOracle, loadPool, loadWorldCatalog, type OracleEntry } from "../engine-bridge";
import { DeckEditor } from "../components/DeckEditor";
import { CardFrame } from "../components/CardFrame";
import { FloatingCardInspector } from "../world/FloatingCardInspector";
import { cardColors } from "@shandalar/cards";
import { PlayMatch } from "../play/PlayMatch";
import { FinalBoard } from "../play/final-board";
import { ConvocationController, finishTitle, stageName } from "./convocation-controller";

/**
 * S48 (Part 4): the Convocation's shell — one Sealed event of eight, four screens over the controller: the pool and
 * the build (the deck editor over the sealed pool), the pairings and standings, the series over the match, the
 * prize. The text is the S48 brief's Part 5 (the planner's; Chris's pen).
 */
const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth"];
const COUNT: Record<number, string> = { 8: "eight", 15: "fifteen", 16: "sixteen", 32: "thirty-two", 128: "a hundred and twenty-eight" };
const DAY = ["", "one", "two", "three", "four", "five", "six"];
const PIP: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };

/** A seat's portrait; a faceless AI seat (S53: 31 faces for 127 seats) gets the default opponent art; "you" only for the player. */
function Face({ slug, size = 56, name }: { slug?: string | undefined; size?: number; /** a faceless AI seat's name, for its initials */ name?: string }) {
  const initials = name ? name.split(/\s+/).filter((w) => /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join("") : "you";
  // Post-GP (Chris): a faceless AI seat shows the battle's default opponent art, so the pre-match card and the match agree.
  const src = slug ? `/portraits/${slug}.png` : name ? "/portrait-opponent.png" : null;
  return src ? <img src={src} alt="" style={{ width: size, height: size, objectFit: "cover", borderRadius: 6, border: "1.5px solid var(--ink)" }} /> : <div style={{ width: size, height: size, borderRadius: 6, border: "1.5px solid var(--ink)", display: "grid", placeItems: "center", fontFamily: "var(--serif)", fontSize: name ? size / 2.6 : undefined }}>{initials}</div>;
}
const colourWords = (cs: string[]) => cs.map((k) => PIP[k] ?? k).join(", ").replace(/, ([^,]*)$/, " and $1");
/** A seat's colours (S78, Chris): the main ones full size, heaviest first; a splash or a hybrid's other colour small and faint after them. */
function Pips({ c, seat }: { c: ConvocationController; seat: number }) {
  const s = c.event!.field[seat]!;
  const { main, light } = useMemo(() => (s.deck.length ? deckColourWeights(s.deck, c.pool) : { main: [...s.colors], light: [] }), [s.deck, s.colors, c.pool]);
  const mark = (k: string, small: boolean) => <img key={k} src={`/icons/mana-${PIP[k] ?? "colorless"}.svg`} alt={small ? `a little ${PIP[k] ?? k}` : PIP[k] ?? k} style={small ? { width: 10, height: 10, opacity: 0.6 } : { width: 13, height: 13 }} />;
  if (!main.length && !light.length) return null;
  return <span title={`${colourWords(main)}${light.length ? `; a little ${colourWords(light)}` : ""}`} style={{ display: "inline-flex", alignItems: "center", gap: 2, verticalAlign: -2 }}>{main.map((k) => mark(k, false))}{light.length > 0 && <span style={{ display: "inline-flex", gap: 1, marginLeft: 2 }}>{light.map((k) => mark(k, true))}</span>}</span>;
}

function Table({ c, rows: all, swiss = false }: { c: ConvocationController; rows: Standing[]; /** S50: the finish's table is ordered by final place; its record columns are the Swiss rounds'. */ swiss?: boolean }) {
  const e = c.event!;
  const [full, setFull] = useState(false);
  // S53: a field of 128 shows the top sixteen and the four rows around the player; the rest on request
  const me = all.findIndex((r) => r.seat === 0), big = all.length > 32 && !full;
  const rows = big ? all.filter((_, i) => i < 16 || Math.abs(i - me) <= 2) : all;
  return (<>
    <table className="convocation-table" style={{ borderCollapse: "collapse", width: "100%", fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
      <thead><tr style={{ textAlign: "left", borderBottom: "1.5px solid var(--ink)" }}><th style={{ padding: "4px 6px" }}></th><th>Seat</th><th>Deck</th><th style={{ textAlign: "right" }}>{swiss ? "Swiss record" : "Record"}</th><th style={{ textAlign: "right" }}>{swiss ? "Swiss points" : "Points"}</th><th style={{ textAlign: "right" }} title="opponents' match-win share — the tiebreak">Opp.</th><th style={{ textAlign: "right" }} title="games won of games played">Games</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.seat} className={big && i > 0 && rows[i - 1]!.place + 1 !== r.place ? "gap-above" : ""} style={{ borderBottom: "1px solid var(--ink-soft)", fontWeight: r.seat === 0 ? 700 : 400 }}>
            <td style={{ padding: "4px 6px" }}>{r.place}</td>
            <td>{r.name}</td>
            <td><Pips c={c} seat={r.seat} /></td>
            <td style={{ textAlign: "right" }}>{r.wins}–{r.losses}{r.draws ? `–${r.draws}` : ""}</td>
            <td style={{ textAlign: "right" }}>{r.points}</td>
            <td style={{ textAlign: "right" }}>{r.wins + r.losses + r.draws ? `${Math.round(r.omw * 100)}%` : "—"}</td>
            <td style={{ textAlign: "right" }}>{r.gameWins}/{r.gamesPlayed}</td>
          </tr>
        ))}
      </tbody>
    </table>
    {all.length > 32 && <button className="linkish" style={{ fontSize: 12, marginTop: 4 }} onClick={() => setFull(!full)}>{full ? "the top sixteen and your place" : `all ${all.length} seats`}</button>}
  </>);
}

function Page({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return <div className="loader" style={{ overflowY: "auto", alignItems: "safe center", padding: "16px 0" }}><div className="box play-setup world-start" style={{ maxWidth: wide ? 760 : 560, textAlign: "left" }}>{children}</div></div>;
}

/** Post-S72 (Chris: a Grand Prix — one format, the whole field, a long Swiss): the Grand Convocation's shape. */
const GP_SEATS = 128, GP_ROUNDS = 16;
const title = (id: string) => { const n = CONSTRUCTED_FORMATS.find((f) => f.id === id)?.name ?? id; return n.replace(/^The /, "the "); };

function Door({ c }: { c: ConvocationController }) {
  const [seed, setSeed] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [size, setSize] = useState<"convocation" | "short" | "draft" | "sixteen" | "eight" | "open" | "gp">("convocation");
  const [day2, setDay2] = useState("open"), [day4, setDay4] = useState("open"); // S53: the two Constructed days
  const [day1, setDay1] = useState(DRAFT_PLANE.id), [day3, setDay3] = useState(DRAFT_PLANE.id); // post-S70 (Chris): the two Limited days — a draft unless chosen
  const [five, setFive] = useState("open"); // S62 (ADR-176): the five-round Constructed event's format — the Open or Peasant
  /** S62: a format's name and its one line, wherever one is chosen. */
  const explain = (id: string) => { const f = CONSTRUCTED_FORMATS.find((x) => x.id === id); return f ? `${f.name} — ${f.note}.` : ""; };
  /** Post-S70: the Limited formats at the door, the draft (the default) first. */
  const limitedFormats = [...LIMITED_FORMATS].sort((a, b) => Number(b.id === DRAFT_PLANE.id) - Number(a.id === DRAFT_PLANE.id));
  const isDraft = (id: string) => LIMITED_FORMATS.find((f) => f.id === id)?.shape === "draft";
  const dayName = (id: string) => (isDraft(id) ? "a draft" : "Sealed");
  const limitedDay = (id: string, again: boolean) => (isDraft(id) ? (again ? "draft again with the seven nearest your record" : "draft three rounds inside your pod") : `play three rounds of Sealed from a fresh pool`);
  const fieldFormats = CONSTRUCTED_FORMATS.filter((f) => (FIELD_FORMAT_IDS as readonly string[]).includes(f.id));
  const [difficulty, setDifficulty] = useState<ConvocationDifficulty>("normal");
  const ledger = c.ledger(), inv = c.invitation();
  const seedOf = () => (seed.trim() && Number.isFinite(Number(seed)) ? Number(seed) : undefined);
  const start = () => size === "convocation" ? c.newConvocation(seedOf(), { difficulty, first: day2, second: day4, limited: [day1, day3] }) : size === "short" ? c.newConvocation(seedOf(), { difficulty, first: day2, limited: [day1, day1], short: true }) : c.newEvent(seed.trim() && Number.isFinite(Number(seed)) ? Number(seed) : undefined, size === "open" ? { constructed: five, seats: 32, rounds: 5, top8: true, difficulty } : size === "gp" ? { constructed: five, seats: GP_SEATS, rounds: GP_ROUNDS, top8: true, difficulty } : size === "draft" ? { draft: true, seats: 32, rounds: 5, top8: true, difficulty } : size === "sixteen" ? { seats: 32, rounds: 5, top8: true, difficulty } : { seats: 8, rounds: 3, difficulty });
  return (
    <Page>
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 4px" }}>The Convocation</h2>
      {/* S59 (ADR-172): the journey's letter — the one route in from a journey; the menu below is the same mode and sends nothing home */}
      {inv && !(c.hasSave() && c.event!.phase !== "over") && (
        <div style={{ border: "1px solid var(--brass)", borderRadius: 4, padding: "8px 12px", margin: "6px 0 12px", background: "rgba(176,141,87,0.08)" }}>
          <p style={{ margin: "0 0 6px", fontFamily: "var(--serif)", fontSize: 15 }}>The Convocation sits. A letter under seal admits you — {shapeName(inv.shape)}. It stands until step {inv.until}.</p>
          <p style={{ margin: "0 0 8px", fontSize: 12.5, color: "var(--ink-soft)" }}>{inv.shape === "single" ? "A draft: thirty-two seats in pods of eight, five rounds, the Umbel." : inv.shape === "short" ? `Two days: a draft and ${title(day2)}; the Umbel of Eight.` : `Four days: a draft, ${title(day2)}, a draft, ${title(day4)}; the Umbel of Eight.`} The purse and the cards you keep go home to your journey. The letter is spent as you enter. (The Constructed days and the difficulty are the menu's choices below.)</p>
          <button className="primary" onClick={() => c.enterByInvitation({ difficulty, first: day2, second: day4, ...(seedOf() !== undefined ? { seed: seedOf()! } : {}) })}>Break the seal and enter</button>
        </div>
      )}
      <p style={{ margin: "0 0 10px" }}>{size === "convocation" ? `The Convocation — four days: ${dayName(day1)}, ${title(day2)}, ${dayName(day3)}, ${title(day4)}; the Umbel of Eight.` : size === "short" ? `A Convocation — two days: ${dayName(day1)} and ${title(day2)}; the Umbel of Eight.` : size === "open" ? `A Convocation — ${title(five)}, thirty-two seats, five rounds, the Umbel.` : size === "gp" ? `A Grand Convocation — ${title(five)}, a hundred and twenty-eight seats, sixteen rounds, the Umbel.` : size === "draft" ? "A Convocation — Draft, thirty-two seats in pods of eight: three packs, five rounds, the Umbel." : size === "sixteen" ? "A Convocation — Sealed, thirty-two seats, five rounds, and the Umbel: a final table of eight." : "A Convocation — Sealed, eight seats, three rounds."}</p>
      <p style={{ fontSize: 13, color: "var(--ink-soft)", margin: "0 0 12px" }}>{size === "short" ? `A hundred and twenty-eight seats and eight Swiss rounds: ${limitedDay(day1, false)}, then five in a Constructed format with the deck you registered — and the eight best meet in the Umbel.` : size === "convocation" ? `A hundred and twenty-eight seats and sixteen Swiss rounds: ${limitedDay(day1, false)}, play five in a Constructed format, ${limitedDay(day3, true)}, five more rounds — and the eight best meet in the Umbel.` : size === "gp" ? `One Constructed format for the whole event: register sixty cards and fifteen — ${CONSTRUCTED_FORMATS.find((f) => f.id === five)?.note ?? ""} — and play sixteen rounds of best-of-three against a field of a hundred and twenty-seven; the eight best meet in the Umbel. A long run: a deck that finishes 15–1 has been tested.` : size === "open" ? (five === "open" ? "Constructed: bring sixty cards — any card the Open allows, the power restricted to one of each — and play rounds of best-of-three against a field of thirty-one." : `Constructed: bring sixty cards — ${CONSTRUCTED_FORMATS.find((f) => f.id === five)?.note ?? ""} — and play rounds of best-of-three against a field of thirty-one.`) : size === "draft" ? "Pick one card from each pack as it comes round, build forty cards from your picks, and play rounds of best-of-three against the whole field — your pod and three others." : "Open six packs, build forty cards from them, and play rounds of best-of-three against the field."}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 14, fontSize: 13 }}>
        <label className={size === "convocation" ? "picked" : ""}><input type="radio" checked={size === "convocation"} onChange={() => setSize("convocation")} /> The Convocation — four days, 128 seats, sixteen rounds, the Umbel</label>
        {(size === "convocation" || size === "short") && (
          <div style={{ display: "flex", gap: 10, paddingLeft: 22, fontSize: 12.5, flexWrap: "wrap" }}>
            <label>Day one <select aria-label="Day one format" value={day1} onChange={(e) => setDay1(e.target.value)}>{limitedFormats.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            <label>Day two <select value={day2} onChange={(e) => setDay2(e.target.value)}>{CONSTRUCTED_FORMATS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            {size === "convocation" && <label>Day three <select aria-label="Day three format" value={day3} onChange={(e) => setDay3(e.target.value)}>{limitedFormats.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
            {size === "convocation" && <label>Day four <select value={day4} onChange={(e) => setDay4(e.target.value)}>{CONSTRUCTED_FORMATS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
          </div>
        )}
        {(size === "convocation" || size === "short") && (
          <div style={{ paddingLeft: 22, fontSize: 12, color: "var(--ink-soft)" }}>{explain(day2)}{size === "convocation" && day4 !== day2 ? ` ${explain(day4)}` : ""}</div>
        )}
        <label className={size === "short" ? "picked" : ""}><input type="radio" checked={size === "short"} onChange={() => setSize("short")} /> A short Convocation — two days, 128 seats, eight rounds, the Umbel</label>
        <label className={size === "draft" ? "picked" : ""}><input type="radio" checked={size === "draft"} onChange={() => setSize("draft")} /> Draft — thirty-two seats in pods of eight, five rounds, the Umbel</label>
        <label className={size === "sixteen" ? "picked" : ""}><input type="radio" checked={size === "sixteen"} onChange={() => setSize("sixteen")} /> Sealed — thirty-two seats, five rounds, the Umbel</label>
        <label className={size === "eight" ? "picked" : ""}><input type="radio" checked={size === "eight"} onChange={() => setSize("eight")} /> Sealed — eight seats, three rounds</label>
        <label className={size === "open" ? "picked" : ""}><input type="radio" checked={size === "open"} onChange={() => setSize("open")} /> Constructed — thirty-two seats, five rounds, the Umbel</label>
        <label className={size === "gp" ? "picked" : ""}><input type="radio" checked={size === "gp"} onChange={() => setSize("gp")} /> A Grand Convocation — one Constructed format, 128 seats, sixteen rounds, the Umbel</label>
        {(size === "open" || size === "gp") && (
          <div style={{ display: "flex", gap: 10, paddingLeft: 22, fontSize: 12.5, alignItems: "baseline", flexWrap: "wrap" }}>
            <label>Format <select aria-label="Constructed format" value={five} onChange={(e) => setFive(e.target.value)}>{fieldFormats.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>{explain(five)}</span>
          </div>
        )}
        <div style={{ display: "flex", gap: 10, alignItems: "baseline", marginTop: 6 }}>
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as ConvocationDifficulty)} style={{ alignSelf: "flex-start" }}>
            <option value="normal">Normal</option><option value="hard">Hard</option>
          </select>
          <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>{difficulty === "hard" ? "Hard — the field grows a little each round." : "Normal — the field plays you straight."}</span>
        </div>
      </div>
      {c.hasSave() && c.event!.phase !== "over" && !confirm && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
          <button className="primary" onClick={() => c.resume()}>Continue the event</button>
          <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>{c.isStaged() ? `${c.stageLabel()} · ` : ""}{c.event!.phase === "interlude" ? "the day has ended" : c.event!.phase === "draft" ? `the draft — pick ${c.event!.draft!.pick}` : c.event!.phase === "build" ? "your pool is open" : c.event!.phase === "bracket" ? "the Umbel" : `round ${c.event!.round} of ${c.event!.rounds}`}</span>
        </div>
      )}
      {c.hasSave() && c.event!.phase === "over" && <div style={{ marginBottom: 12 }}><button onClick={() => c.resume()}>See the finish</button></div>}
      {confirm ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ fontSize: 13 }}>Starting a new event abandons the one in progress.</span>
          <button className="danger" onClick={() => { setConfirm(false); start(); }}>Start anew</button>
          <button onClick={() => setConfirm(false)}>Keep it</button>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button className={c.hasSave() && c.event!.phase !== "over" ? "" : "primary"} onClick={() => (c.hasSave() && c.event!.phase !== "over" ? setConfirm(true) : start())}>Enter a new event</button>
          <input type="text" placeholder="seed (random)" value={seed} onChange={(e) => setSeed(e.target.value)} style={{ width: 110 }} />
          <a className="linkish" href="/" style={{ marginLeft: "auto", fontSize: 12 }}>⟵ the menu</a>
        </div>
      )}
      {(c.recordedGames().length > 0 || c.runExport()) && (
        <div style={{ marginTop: 14, fontSize: 12.5, display: "flex", gap: 14 }}>
          {c.runExport() && <button className="linkish" title="this run as one file — your deck and sideboard, the result, every round's pairings and games, and the ledger: the file a run's read starts from" onClick={() => { const x = c.runExport(); if (!x) return; const b = new Blob([JSON.stringify(x.data, null, 1)], { type: "application/json" }), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = x.name; a.click(); URL.revokeObjectURL(a.href); }}>download this run</button>}
          {c.recordedGames().length > 0 && <button className="linkish" title="your last games in this browser — each one's decks and every move — as one file: what `pnpm play-diff` reads to compare your play with the AI's" onClick={() => { const games = c.recordedGames(), b = new Blob([JSON.stringify({ format: "shandalar-games-v1", games })], { type: "application/json" }), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `convocation-games-${games.length}.json`; a.click(); URL.revokeObjectURL(a.href); }}>download my recorded games ({c.recordedGames().length})</button>}
        </div>
      )}
      {ledger.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div className="flyout-title">The ledger {ledger.some((l) => l.stages) && <button className="linkish" style={{ fontSize: 12, marginLeft: 8 }} onClick={() => c.toTrophies()}>the trophy room</button>}</div>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
            {[...ledger].reverse().slice(0, 8).map((l, i) => <li key={i}>{l.when.slice(0, 10)} — {l.stages ? <><b>{l.title}</b> · {l.stages.length === 2 ? "a short Convocation" : "the Convocation"}{l.difficulty === "hard" ? " (Hard)" : ""}, </> : l.difficulty === "hard" ? "(Hard) " : ""}{ORDINAL[l.place] ?? l.place} of {l.seats}, {l.record} <span style={{ color: "var(--ink-soft)" }}>(seed {l.seed})</span></li>)}
          </ul>
        </div>
      )}
    </Page>
  );
}

/** S51: the draft — the pack in hand (click a card to take it; no take-backs), the picks so far by colour. */
function Draft({ c, pool, oracle }: { c: ConvocationController; pool: Map<string, CardDef>; oracle: Record<string, OracleEntry> }) {
  const [inspect, setInspect] = useState<string | null>(null);
  const [printed, setPrinted] = useState(true);
  const v = c.draftView();
  if (!v) return null;
  const group = (id: string) => { const d = pool.get(id)!; const cs = cardColors(d); return d.types.includes("Land") ? "Land" : cs.length === 0 ? "Colourless" : cs.length > 1 ? "Gold" : cs[0]!; };
  const GROUPS = ["W", "U", "B", "R", "G", "Gold", "Colourless", "Land"];
  const byGroup = new Map<string, string[]>(GROUPS.map((g) => [g, []]));
  for (const id of v.picks) byGroup.get(group(id))!.push(id);
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <div className="convocation-banner" style={{ padding: "6px 12px", background: "var(--ink)", color: "var(--parchment)", fontSize: 13, display: "flex", gap: 14, alignItems: "center" }}>
        {c.isStaged() && <span style={{ opacity: 0.85 }}>{c.stageLabel()}</span>}
        <b style={{ fontFamily: "var(--serif)" }}>Pick {v.pick} of {v.total} — pack {v.packRound}.</b>
        <span>{c.passNote ?? (v.pick === 1 ? "Take one card; the rest goes round the table." : (v.pick - 1) % (v.total / v.packs) === 0 ? `Pack ${v.packRound} is opened.` : "")}</span>
        <span style={{ flex: 1 }} />
        <span style={{ opacity: 0.8 }}>click a card to take it — no take-backs</span>
        <button className="linkish" onClick={() => setPrinted(!printed)}>{printed ? "our frame" : "printed card"}</button>
        <button className="linkish" onClick={() => c.toDoor()}>leave for now</button>
      </div>
      <FloatingCardInspector def={inspect ? pool.get(inspect) ?? null : null} oracle={oracle} printed={printed} onTogglePrinted={() => setPrinted(!printed)} />
      <div className="gallery world-editor" style={{ flex: 1, minHeight: 0 }}>
        <div className="editor-panes draft-panes">
          <div className="editor-pane draft-pack">
            <div className="flyout-title">The pack — {v.pack.length} card{v.pack.length === 1 ? "" : "s"}; it goes {v.direction} next</div>
            <div className="editor-grid">
              {v.pack.map((id, i) => (
                <div key={`${id}-${i}`} className="editor-card" title={`take ${pool.get(id)!.name}`} onClick={() => { setInspect(null); c.pickCard(id); }} onMouseEnter={() => setInspect(id)}>
                  <div className="editor-slot"><CardFrame def={pool.get(id)!} oracle={oracle[id]} showPrinted={printed} /></div>
                </div>
              ))}
            </div>
          </div>
          <div className="editor-pane">
            <div className="flyout-title">Your picks ({v.picks.length})</div>
            {GROUPS.filter((g) => byGroup.get(g)!.length > 0).map((g) => (
              <div key={g} style={{ marginBottom: 8, fontSize: 12.5 }}>
                <div style={{ fontWeight: 700 }}>{PIP[g] ? <img src={`/icons/mana-${PIP[g]}.svg`} alt={g} style={{ width: 13, height: 13, verticalAlign: -2, marginRight: 4 }} /> : null}{PIP[g] ? "" : g} <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>{byGroup.get(g)!.length}</span></div>
                {byGroup.get(g)!.map((id, i) => <div key={i} onMouseEnter={() => setInspect(id)} style={{ paddingLeft: 17, cursor: "default" }}>{pool.get(id)!.name}</div>)}
              </div>
            ))}
            {v.picks.length === 0 && <div style={{ fontSize: 12, color: "var(--ink-soft)" }}>Nothing yet.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

function Pairings({ c }: { c: ConvocationController }) {
  const e = c.event!, opp = c.opponentSeat(), rows = c.standings();
  const them = opp !== null ? e.field[opp]! : null, rec = opp !== null ? rows.find((r) => r.seat === opp)! : null;
  return (
    <Page wide>
      {c.isStaged() && <div style={{ fontSize: 12, color: "var(--ink-soft)", marginBottom: 2 }}>{c.stageLabel()}</div>}
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 10px" }}>{them ? `Round ${e.round}. You are paired with ${them.name}.` : `Round ${e.round}. You have the bye.`}</h2>
      {!them && <div style={{ marginBottom: 14 }}><button className="primary" onClick={() => c.sitOut()}>Sit out the round</button> <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>a bye is a win</span></div>}
      {them && rec && (
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 14 }}>
          <Face slug={them.face} size={72} name={them.name} />
          <div><b>{them.name}</b><div style={{ fontSize: 13 }}><Pips c={c} seat={opp!} /> · {rec.wins}–{rec.losses}{rec.draws ? `–${rec.draws}` : ""}</div></div>
          <span style={{ flex: 1 }} />
          <button className="primary" onClick={() => c.playMatch()}>Play the match</button>
        </div>
      )}
      <div className="flyout-title">The pairings</div>
      <ul style={{ margin: "4px 0 12px", paddingLeft: 18, fontSize: 13 }}>
        {e.pairings.filter((p, i) => e.pairings.length <= 16 || i < 8 || p.a === 0 || p.b === 0).map((p, i) => <li key={i} style={{ fontWeight: p.a === 0 || p.b === 0 ? 700 : 400 }}>{e.field[p.a]!.name} — {p.b === null ? "the bye" : e.field[p.b]!.name}</li>)}
      </ul>
      {e.pairings.length > 16 && <p style={{ fontSize: 12, color: "var(--ink-soft)", margin: "-6px 0 12px" }}>…and {e.pairings.length - 9} more tables{c.isStaged() && e.pods ? " (this round pairs inside the pods)" : ""}.</p>}
      {e.round > 1 && <><div className="flyout-title">The table after round {e.round - 1}.</div><Table c={c} rows={rows} /></>}
      <div style={{ marginTop: 12 }}><button className="linkish" onClick={() => c.toDoor()}>⟵ leave for now (the event is saved)</button></div>
    </Page>
  );
}

function SeriesLine({ c }: { c: ConvocationController }) {
  const s = c.series, e = c.event!, opp = c.opponentSeat();
  if (!s || opp === null) return null;
  const [a, b] = s.wins;
  const stage = e.phase === "bracket" && e.bracket ? ["The quarter-final", "The semi-final", "The final"][e.bracket.rounds.length - 1] : `Round ${e.round}`;
  return <span>{stage} · {e.field[0]!.name} {a} – {b} {e.field[opp]!.name}{s.draws ? ` · ${s.draws} drawn` : ""}</span>;
}

function PlayDraw({ c }: { c: ConvocationController }) {
  const n = (c.series?.games.length ?? 0) + 1;
  return (
    <Page>
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 6px" }}>Game {n} of 3</h2>
      <p style={{ margin: "0 0 12px" }}>{n === 1 ? "You won the coin. " : ""}The choice is yours: take the first turn, or draw first.</p>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="primary" onClick={() => c.choose("play")}>Play first</button>
        <button onClick={() => c.choose("draw")}>Draw first</button>
      </div>
    </Page>
  );
}

function Between({ c }: { c: ConvocationController }) {
  const s = c.series!, last = s.games[s.games.length - 1], e = c.event!, opp = c.opponentSeat()!;
  return (
    <Page>
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 6px" }}>{last ? (last.winner === 0 ? `Game ${last.index + 1} is yours.` : last.winner === 1 ? `Game ${last.index + 1} goes to ${e.field[opp]!.name}.` : `Game ${last.index + 1} is drawn.`) : "The match waits."}</h2>
      <p style={{ margin: "0 0 12px" }}><SeriesLine c={c} /></p>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className="primary" onClick={() => c.nextGame()}>Game {s.games.length + 1} of 3</button>
        {c.canSideboard() && <button onClick={() => c.openSideboard()} title={c.isConstructed() ? "change your deck from your registered seventy-five before the next game" : "change your deck from your pool before the next game"}>Sideboard</button>}
        <button className="linkish" style={{ marginLeft: "auto" }} onClick={() => c.toDoor()}>leave for now</button>
      </div>
    </Page>
  );
}

const stageEnd = (c: ConvocationController) => { const e = c.event!; return (e.stages ?? []).slice(0, (e.stage ?? 0) + 1).reduce((n, s) => n + s.rounds, 0); };

/** S53: the day's end between stages (Part 5's line). */
function Interlude({ c }: { c: ConvocationController }) {
  const e = c.event!, me = c.standings().find((r) => r.seat === 0)!, n = (e.stage ?? 0) + 1;
  return (
    <Page wide>
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 6px" }}>Day {DAY[n] ?? n} ends. The table stands at {me.wins}–{me.losses}{me.draws ? `–${me.draws}` : ""}. Tomorrow: {c.nextStageName()}.</h2>
      <p style={{ margin: "0 0 12px", fontSize: 13 }}>You stand {ORDINAL[me.place] ?? me.place} of {e.field.length} after {e.round} rounds.{e.stages![n]?.kind === "draft" ? " The next draft seats you with the seven nearest your record." : ""}</p>
      <Table c={c} rows={c.standings()} />
      <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
        <button className="primary" onClick={() => c.toNextStage()}>Day {DAY[n + 1] ?? n + 1} — {c.nextStageName()}</button>
        <button className="linkish" style={{ marginLeft: "auto" }} onClick={() => c.toDoor()}>leave for now (the event is saved)</button>
      </div>
    </Page>
  );
}

/** S53 (Part 2): the trophy room — the full Convocations played, their finishes, the kept cards, the champion's decks. */
function Trophies({ c, pool }: { c: ConvocationController; pool: Map<string, CardDef> }) {
  const runs = c.ledger().filter((l) => l.stages).reverse();
  const name = (id: string) => pool.get(id)?.name ?? id;
  return (
    <Page wide>
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 10px" }}>The trophy room</h2>
      {runs.length === 0 && <p style={{ fontSize: 13 }}>No full Convocation played yet.</p>}
      {runs.map((l, i) => (
        <div key={i} style={{ borderBottom: "1px solid var(--ink-soft)", padding: "8px 0", fontSize: 13 }}>
          <div><b style={{ fontFamily: "var(--serif)", fontSize: 15 }}>{l.title}</b>{l.difficulty === "hard" ? " · Hard" : ""} · {l.when.slice(0, 10)} · {l.record} · {l.stages!.map((s) => stageName(s)).join(", ")} <span style={{ color: "var(--ink-soft)" }}>(seed {l.seed})</span></div>
          {l.keptCards?.length ? <div>Kept: {l.keptCards.map(name).join(", ")}</div> : null}
          {l.place === 1 && l.decks && <details style={{ marginTop: 4 }}><summary>The champion's decks</summary>{l.decks.map((d, k) => <div key={k} style={{ margin: "4px 0 0 12px" }}><i>Day {DAY[d.stage + 1]}:</i> {d.deck.filter((e) => !["plains", "island", "swamp", "mountain", "forest"].includes(e.cardId)).map((e) => `${e.count} ${name(e.cardId)}`).join(", ")}</div>)}</details>}
        </div>
      ))}
      <div style={{ marginTop: 12 }}><button onClick={() => c.toDoor()}>⟵ the door</button></div>
    </Page>
  );
}

function Standings({ c }: { c: ConvocationController }) {
  const e = c.event!, mine = e.results.find((r) => r.round === e.round && (r.a === 0 || r.b === 0));
  const dev = import.meta.env.DEV && c.fieldMs !== null;
  return (
    <Page wide>
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 10px" }}>The table after round {e.round}.</h2>
      {mine && <p style={{ margin: "0 0 10px", fontSize: 13 }}>Your match: {mine.series.winner === "draw" ? "drawn" : mine.series.winner === 0 ? "won" : "lost"}, {mine.series.wins[0]}–{mine.series.wins[1]}.</p>}
      <Table c={c} rows={c.standings()} />
      <div className="flyout-title" style={{ marginTop: 12 }}>The round's matches</div>
      <ul style={{ margin: "4px 0 12px", paddingLeft: 18, fontSize: 12.5 }}>
        {e.results.filter((r) => r.round === e.round).filter((r, i, xs) => xs.length <= 16 || i < 8 || r.a === 0 || r.b === 0).map((r, i) => <li key={i}>{e.field[r.a]!.name} {r.series.wins[0]} – {r.series.wins[1]} {e.field[r.b]!.name}{r.series.winner === "draw" ? " (drawn)" : ""}</li>)}
      </ul>
      <button className="primary" onClick={() => c.next()}>{c.isStaged() && e.round < e.rounds && e.round === stageEnd(c) ? "The day ends" : e.round < e.rounds ? `Round ${e.round + 1}` : e.top8 ? "To the Umbel" : "To the finish"}</button>
      {dev && <span style={{ marginLeft: 12, fontSize: 11, color: "var(--ink-soft)" }}>dev: the field's series took {c.fieldMs} ms on {c.fieldOn === "workers" ? "the workers" : "the main thread"}</span>}
    </Page>
  );
}

/** S49: the Top 8 — the bracket as three columns; the human plays their match live, the rest resolves here. */
function Bracket({ c }: { c: ConvocationController }) {
  const e = c.event!, b = e.bracket!, opp = c.opponentSeat(), over = e.phase === "over";
  const seedOf = (s: number) => b.seeds.indexOf(s) + 1, inEight = b.seeds.includes(0);
  const name = (s: number) => `${seedOf(s)}. ${e.field[s]!.name}`;
  const round = b.rounds.length - 1;
  return (
    <Page wide>
      <img src="/convocation-umbel.png" alt="" style={{ float: "right", width: 96, height: 96, objectFit: "cover", borderRadius: 8, border: "1.5px solid var(--ink)", marginLeft: 12 }} onError={(ev) => { (ev.target as HTMLImageElement).style.display = "none"; }} />
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 4px" }}>The Umbel — {over ? "decided" : BRACKET_ROUND_NAMES[round]}</h2>
      {c.isStaged() && round === 0 && !b.rounds[0]!.some((m) => m.series) && <p style={{ margin: "0 0 6px", fontFamily: "var(--serif)", fontSize: 16 }}>Eight remain. The Umbel opens in {c.formatName().replace(/^The /, "the ")}.</p>}
      <p style={{ margin: "0 0 12px", fontSize: 13 }}>{over ? (b.rounds[b.rounds.length - 1]![0]!.winner === 0 ? "The Umbel is yours." : `${e.field[b.rounds[b.rounds.length - 1]![0]!.winner!]!.name} takes the Umbel.`) : inEight ? (opp !== null ? `You are seeded ${ORDINAL[seedOf(0)]}. You meet ${e.field[opp]!.name}.` : "You are out of the eight's running; the bracket plays on.") : "You finished outside the eight. The final table plays without you."}</p>
      {/* Post-S73a (Chris): the matchup as the Swiss shows it — the opponent's face, colours and record */}
      {!over && opp !== null && (() => { const them = e.field[opp]!, rec = c.standings().find((r) => r.seat === opp); return (
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
          <Face slug={them.face} size={72} name={them.name} />
          <div><b>{them.name}</b><div style={{ fontSize: 13 }}><Pips c={c} seat={opp!} />{rec ? ` · ${rec.wins}–${rec.losses}${rec.draws ? `–${rec.draws}` : ""} in the rounds` : ""}</div></div>
        </div>
      ); })()}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14, clear: "both" }}>
        {[0, 1, 2].map((r) => (
          <div key={r}>
            <div className="flyout-title" style={{ textTransform: "capitalize" }}>{BRACKET_ROUND_NAMES[r]}</div>
            {(b.rounds[r] ?? []).map((m, i) => (
              <div key={i} style={{ border: "1.5px solid var(--ink)", borderRadius: 6, padding: "6px 8px", margin: "6px 0", fontSize: 12.5, background: m.a === 0 || m.b === 0 ? "rgba(160,120,40,0.12)" : "transparent" }}>
                {[m.a, m.b].map((s, k) => (
                  <div key={s} style={{ display: "flex", justifyContent: "space-between", fontWeight: m.winner === s ? 700 : 400, opacity: m.winner !== undefined && m.winner !== s ? 0.55 : 1 }}>
                    <span>{name(s)} <Pips c={c} seat={s} /></span><span>{m.series ? m.series.wins[k] : ""}</span>
                  </div>
                ))}
              </div>
            ))}
            {!b.rounds[r] && <div style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 6 }}>—</div>}
          </div>
        ))}
      </div>
      <div style={{ marginTop: 14, display: "flex", gap: 8, alignItems: "center" }}>
        {over ? <button className="primary" onClick={() => c.toPrize()}>To the finish</button>
          : opp !== null ? <button className="primary" onClick={() => c.playMatch()}>Play {["the quarter-final", "the semi-final", "the final"][round]}</button>
          : <button className="primary" onClick={() => void c.resolveBracket()}>Watch the bracket resolve</button>}
        {!over && <button className="linkish" style={{ marginLeft: "auto" }} onClick={() => c.toDoor()}>leave for now</button>}
      </div>
    </Page>
  );
}

function Prize({ c, pool, oracle }: { c: ConvocationController; pool: Map<string, CardDef>; oracle: Record<string, OracleEntry> }) {
  const e = c.event!, places = c.places(), place = places.find((p) => p.seat === 0)!.place;
  const rows = [...c.standings()].sort((x, y) => places.find((p) => p.seat === x.seat)!.place - places.find((p) => p.seat === y.seat)!.place).map((r) => ({ ...r, place: places.find((p) => p.seat === r.seat)!.place }));
  const me = rows.find((r) => r.seat === 0)!;
  const staged = !!e.stages, allowance = staged ? keepAllowance(e) : 1, kept = staged ? e.keptCards ?? [] : e.kept ? [e.kept] : [];
  const prize = c.prize();
  const ground = c.groundPrize();
  // Post-S77: a prize is picked, then confirmed — one click used to claim it.
  const [pick, setPick] = useState<{ kind: "keep" | "ground"; id: string } | null>(null);
  const card = (kind: "keep" | "ground", id: string) => (
    <div key={id} className={`editor-card${pick?.kind === kind && pick.id === id ? " picked" : ""}`} title={pool.get(id)!.name} onClick={() => setPick({ kind, id })}><div className="editor-slot"><CardFrame def={pool.get(id)!} oracle={oracle[id]} showPrinted /></div></div>
  );
  const confirmPick = (kind: "keep" | "ground") => (
    <button className="primary" style={{ marginTop: 8 }} disabled={pick?.kind !== kind} onClick={() => { if (pick?.kind !== kind) return; if (kind === "keep") c.keep(pick.id); else c.chooseGround(pick.id); setPick(null); }}>
      {pick?.kind === kind ? `${kind === "keep" ? "Keep" : "Choose"} ${pool.get(pick.id)!.name}` : "Choose a card"}
    </button>
  );
  const ids = [...new Set(staged ? lastLimitedPool(e) : e.field[0]!.pool)].filter((id) => c.keepable(id)).sort((a, b) => pool.get(a)!.name.localeCompare(pool.get(b)!.name));
  return (
    <Page wide>
      <h2 style={{ fontFamily: "var(--serif)", margin: "0 0 4px" }}>You finish {ORDINAL[place] ?? place} of {COUNT[e.field.length] ?? e.field.length}.</h2>
      {place === 1 && <p style={{ margin: "0 0 8px", fontFamily: "var(--serif)", fontSize: 17 }}>{staged ? "Champion of the Umbel." : "The Umbel is yours."}</p>}
      {staged && place > 1 && <p style={{ margin: "0 0 8px", fontFamily: "var(--serif)", fontSize: 15 }}>{finishTitle(place, e.field.length).replace(/^./, (x) => x.toUpperCase())}.</p>}
      <p style={{ margin: "0 0 10px", fontSize: 13 }}>{me.wins}–{me.losses}{me.draws ? `–${me.draws}` : ""} · {me.points} points · entered in the ledger (seed {e.seed}).</p>
      <Table c={c} rows={rows} swiss={!!e.bracket} />
      {prize && <p style={{ margin: "12px 0 0", fontFamily: "var(--serif)", fontSize: 15 }}>The purse and the cards go home with you. <span style={{ fontFamily: "inherit", fontSize: 13, color: "var(--ink-soft)" }}>{prize.gold} gold{prize.cards ? ` and the card${prize.cards > 1 ? "s" : ""} you keep` : ""} — waiting when you return to your journey.</span></p>}
      {ground && (ground.chosen.length > 0 || ground.choices.length > 0) && (
        <>
          <div className="flyout-title" style={{ marginTop: 14 }}>{ground.chosen.length >= ground.count ? `The High Ground${ground.chosen.length > 1 ? "s" : ""} ${ground.chosen.map((g) => pool.get(g)?.name ?? g).join(" and ")} go${ground.chosen.length > 1 ? "" : "es"} home with you.` : `The champion's prize: choose ${ground.count - ground.chosen.length === 1 ? (ground.count > 1 ? "a second" : "a") : "two"} High Ground${ground.count - ground.chosen.length > 1 ? "s" : ""}.${ground.chosen.length ? ` You have chosen ${ground.chosen.map((g) => pool.get(g)?.name ?? g).join(" and ")}.` : ""}`}</div>
          {ground.chosen.length < ground.count && (
            <>
              <div className="editor-grid" style={{ marginTop: 6 }}>{ground.choices.map((id) => card("ground", id))}</div>
              {confirmPick("ground")}
            </>
          )}
        </>
      )}
      <div className="flyout-title" style={{ marginTop: 14 }}>{allowance === 0 ? "The eight keep a card from their last Limited pool; you finished outside them." : kept.length ? `You keep ${kept.map((k) => pool.get(k)?.name ?? k).join(" and ")}.${kept.length < allowance ? " Choose one more." : ""}` : allowance === 2 ? "Keep two cards from your last draft" : staged ? "Keep one card from your last draft" : "Keep one card from your pool"}</div>
      {kept.length < allowance && (
        <>
          <div className="editor-grid" style={{ maxHeight: 300, overflowY: "auto", marginTop: 6 }}>{ids.map((id) => card("keep", id))}</div>
          {confirmPick("keep")}
        </>
      )}
      <div style={{ marginTop: 14, display: "flex", gap: 8 }}>
        <button className="primary" onClick={() => c.leave()}>Leave the hall</button>
      </div>
    </Page>
  );
}

export function ConvocationApp() {
  const pool = useMemo(loadPool, []);
  const [oracle, setOracle] = useState<Record<string, OracleEntry>>({});
  useEffect(() => { void loadOracle().then(setOracle); }, []);
  const c = useMemo(() => { const d = loadConvocationData(); return new ConvocationController(pool, d.packs, d.rating, loadWorldCatalog()); }, [pool]);
  const [, force] = useState(0);
  useEffect(() => c.subscribe(() => force((n) => n + 1)), [c]);
  (globalThis as { __cc?: ConvocationController }).__cc = c;

  const board = useMemo(() => new FinalBoard(), []); // post-S77: the finished game's board, until the player moves on
  c.boardCleared = () => board.clear();
  const finished = board.track(c.screen.kind === "match" ? c.match : null);
  const leaveBoard = () => { board.release(); force((n) => n + 1); };
  if (finished) {
    return (
      <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
        <div className="convocation-banner" style={{ padding: "5px 12px", background: "var(--ink)", color: "var(--parchment)", fontSize: 13, display: "flex", gap: 14 }}>
          <b style={{ fontFamily: "var(--serif)" }}>The final board</b>
          <span>against {finished.names[1]}</span>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}><PlayMatch key={finished.seed} c={finished} pool={pool} oracle={oracle} onGameOver={() => { /* the controller's series takes over */ }} onContinue={leaveBoard} /></div>
      </div>
    );
  }

  const k = c.screen.kind;
  if (k === "trophies") return <Trophies c={c} pool={pool} />;
  if (k === "door" || !c.event) return <Door c={c} />;
  if (k === "interlude") return <Interlude c={c} />;
  if (k === "draft") return <Draft c={c} pool={pool} oracle={oracle} />;
  if (k === "build") {
    const host = c.editorHost();
    if (!host) return null;
    return (
      <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
        <div className="convocation-banner" style={{ padding: "6px 12px", background: "var(--ink)", color: "var(--parchment)", fontSize: 13, display: "flex", gap: 12, alignItems: "center" }}>
          {c.isStaged() && !c.screen.sideboarding && !c.registration() && <span style={{ opacity: 0.85 }}>{c.stageLabel()}</span>}
          {c.registration() && <span style={{ opacity: 0.85 }}>Decklists{c.registration()!.left > 1 ? ` (${c.registration()!.left} to register)` : ""}</span>}
          <b style={{ fontFamily: "var(--serif)" }}>{c.registration() ? `Register your deck for ${c.registration()!.formatName.replace(/^The /, "the ")} — it plays Day ${c.registration()!.days.join(" and Day ")}${c.registration()!.days.includes(c.event.stages!.length) ? ", and the Umbel" : ""}.` : c.screen.sideboarding ? "Between games" : c.isConstructed() ? `A Convocation — ${c.formatName()}.` : c.isDraft() ? "Forty-five picks. Build from them." : `A Convocation — Sealed, ${COUNT[c.event.field.length] ?? c.event.field.length} seats.`}</b>
          <span>{c.registration() ? "As at the Pro Tour, the deck is registered before the first day and cannot change." : c.screen.sideboarding ? (c.isConstructed() ? "Change your deck from your registered seventy-five; sixty cards or more. Your next match starts from the registered sixty again." : "Change your deck from your pool; forty cards or more. Your next match starts from the registered deck again.") : c.buildingSide() ? "Up to fifteen cards beside the sixty — registered with it, and locked with it. Between games you may swap within the seventy-five." : c.isConstructed() ? "Every card the format allows is yours. Build sixty or more, take a suggestion, or bring a saved deck — then its sideboard." : c.isDraft() ? "Build at least forty cards from your picks; basic lands are free." : "Six packs are open. Build at least forty cards; basic lands are free."}</span>
          <span style={{ flex: 1 }} />
          {!c.screen.sideboarding && c.isConstructed() && (
            <button onClick={() => (c.buildingSide() ? c.toMainDeck() : c.toSideboard())} title="the two pages of a Constructed registration: the sixty, and the sideboard of up to fifteen">{c.buildingSide() ? "← the sixty" : `the sideboard (${c.sideboardCount()}/15) →`}</button>
          )}
          {!c.screen.sideboarding && c.isConstructed() && !c.buildingSide() && (
            <select value="" onChange={(e) => { if (e.target.value) c.startFromList(e.target.value); }} title="start from one of the lists the field is drawn from — repaired to this format, as written">
              <option value="">start from a list…</option>
              {c.startingLists().map((l) => <option key={l.key} value={l.key}>{l.label} — {l.archetype}</option>)}
            </select>
          )}
          {!c.screen.sideboarding && c.isConstructed() && !c.buildingSide() && c.savedDecks().length > 0 && (
            <select value="" onChange={(e) => { if (e.target.value) c.useSavedDeck(e.target.value); }} title="your saved decks from the journey — the format checks the one you bring">
              <option value="">bring a saved deck…</option>
              {c.savedDecks().map((d) => <option key={d.name} value={d.name}>{d.name}{d.ok ? "" : " (not legal here)"}</option>)}
            </select>
          )}
          {!c.screen.sideboarding && <button onClick={() => c.suggestDeck()} title={c.buildingSide() ? "the fifteen the field's own builder would register beside this sixty — answers to artifacts and enchantments, answers to creatures, the best of the rest" : "a deck built from this pool by the rating — a starting point you can change"}>{c.buildingSide() ? "Suggest a sideboard" : "Suggest a deck"}</button>}
          {!c.screen.sideboarding && <button className="linkish" onClick={() => c.toDoor()}>leave for now</button>}
        </div>
        <div style={{ flex: 1, minHeight: 0 }}><DeckEditor host={host} pool={pool} oracle={oracle} /></div>
      </div>
    );
  }
  if (k === "pairings") return <Pairings c={c} />;
  if (k === "playDraw") return <PlayDraw c={c} />;
  if (k === "match" && c.match) {
    const s = c.series!;
    return (
      <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
        <div className="convocation-banner" style={{ padding: "5px 12px", background: "var(--ink)", color: "var(--parchment)", fontSize: 13, display: "flex", gap: 14 }}>
          <b style={{ fontFamily: "var(--serif)" }}>Game {s.games.length + 1} of 3</b>
          <SeriesLine c={c} />
          <span>{c.match.spec.rules.startingPlayer === 0 ? "you are on the play" : "you are on the draw"}</span>
          <span style={{ flex: 1 }} />
          <button className="linkish" title="download this game so far — the spec and every move — for a bug report or an AI decision to replay" onClick={() => { const e = c.event!, b = new Blob([c.match!.logSnapshot(`Convocation seed ${e.seed}, round ${e.round}${e.stages ? `, day ${(e.stage ?? 0) + 1}` : ""}`)], { type: "application/json" }), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `convocation-game-r${e.round}-t${c.match!.game.state.turn}.json`; a.click(); }}>save this game's log</button>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}><PlayMatch key={c.match.seed} c={c.match} pool={pool} oracle={oracle} onGameOver={() => { /* the controller's series takes over */ }} onContinue={leaveBoard} /></div>
      </div>
    );
  }
  if (k === "between") return <Between c={c} />;
  if (k === "field") return <Page><h2 style={{ fontFamily: "var(--serif)", margin: 0 }}>{c.fieldProgress?.pods ? "The other pods draft…" : "The other tables finish their matches…"}</h2>{c.fieldProgress && <p style={{ fontSize: 13, margin: "8px 0 0" }}>{c.fieldProgress.done} of {c.fieldProgress.of} {c.fieldProgress.pods ? "pods drafted" : "matches played"}.</p>}{c.fieldNote && <p style={{ fontSize: 12, margin: "6px 0 0", color: "var(--ink-soft)" }}>{c.fieldNote}</p>}</Page>;
  if (k === "standings") return <Standings c={c} />;
  if (k === "bracket") return <Bracket c={c} />;
  if (k === "prize") return <Prize c={c} pool={pool} oracle={oracle} />;
  return null;
}
