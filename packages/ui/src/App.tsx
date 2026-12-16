import { useEffect, useMemo, useRef, useState } from "react";
import { LayoutPicker } from "./components/LayoutPicker";
import { OfflinePanel } from "./components/OfflinePanel";
import type { DecisionPoint } from "@shandalar/engine";
import { loadOracle, loadPool, viewCtx, ReplaySession, type OracleEntry, type SavedGame } from "./engine-bridge";
import { Board } from "./components/Board";
import { Rail } from "./components/Rail";
import { Transport } from "./components/Transport";
import { LogPanel, buildLogLines } from "./components/LogPanel";
import { Gallery } from "./components/Gallery";
import { FieldMetricsPage } from "./components/FieldMetricsPage";
import { PlayApp } from "./play/PlayApp";
import { LabApp } from "./lab/LabApp";
import { devMenuEnabled } from "./dev";
import { WorldApp } from "./world/WorldApp";
import { ConvocationApp } from "./convocation/ConvocationApp";
import { SoundBoard } from "./audio/SoundBoard";

const VIEWER_VERSION = "s6-0.1";
/** Log placement is an open art-direction decision (§7): rail tab by default,
 *  bottom row behind ?log=bottom for Chris to compare. */
const LOG_BOTTOM = new URLSearchParams(window.location.search).get("log") === "bottom";

function Loader({ onLoad }: { onLoad: (g: SavedGame) => void }) {
  const [error, setError] = useState<string | null>(null);
  const pick = (file: File) => {
    file.text().then((text) => {
      try {
        const parsed = JSON.parse(text) as SavedGame;
        if (parsed.format !== "shandalar-log-v1") throw new Error("not a shandalar-log-v1 file");
        onLoad(parsed);
      } catch (e) {
        setError(String(e));
      }
    });
  };
  return (
    <div className="loader">
      <div className="box">
        <h2 style={{ fontFamily: "var(--serif)", marginTop: 0 }}>Replay Viewer</h2>
        <p>Open a saved game log (from <code>pnpm fuzz --save</code> or <code>pnpm play-random</code>).</p>
        <input type="file" accept=".json" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        <p>
          <button
            onClick={() =>
              fetch("/sample-game.json")
                .then((r) => r.json())
                .then(onLoad)
                .catch((e) => setError(String(e)))
            }
          >
            Load the bundled sample game
          </button>{" "}
          <button
            onClick={() =>
              fetch("/sample-game-sane.json")
                .then((r) => r.json())
                .then(onLoad)
                .catch((e) => setError(String(e)))
            }
          >
            Load the sane-agents sample (S7)
          </button>
        </p>
        <p>
          <a className="linkish" href="/">⟵ main menu</a>
        </p>
        {error && <p style={{ color: "var(--danger)" }}>{error}</p>}
      </div>
    </div>
  );
}

function Viewer({ game, onBack }: { game: SavedGame; onBack?: () => void }) {
  const pool = useMemo(loadPool, []);
  const session = useMemo(() => new ReplaySession(game, pool), [game, pool]);
  const [oracle, setOracle] = useState<Record<string, OracleEntry>>({});
  const [index, setIndex] = useState(0);
  const [point, setPoint] = useState<DecisionPoint | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [printed, setPrinted] = useState(true); // S10 playtest: default to the printed card
  const [reveal, setReveal] = useState(false);
  const [replayMs, setReplayMs] = useState(0);
  const [flagNote, setFlagNote] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    loadOracle().then(setOracle);
  }, []);

  useEffect(() => {
    const mySeq = ++seq.current;
    session.at(index).then((p) => {
      if (seq.current === mySeq) {
        setPoint(p);
        setReplayMs(session.lastReplayMs);
      }
    });
  }, [index, session]);

  const logLines = useMemo(() => buildLogLines(game, pool), [game, pool]);

  if (!point) return <div className="loader">reconstructing…</div>;
  const ctx = viewCtx(point.state, pool);
  const inspected = pinned ?? hovered;

  const flag = async () => {
    const note = window.prompt("What looks wrong or interesting here?", "");
    if (note === null) return;
    const info = session.decisions[Math.min(index, session.total - 1)];
    const entry = {
      matchSpec: game.spec,
      actionIndex: index,
      turn: info?.turn ?? 0,
      step: info?.step ?? "",
      note,
      flaggedAt: new Date().toISOString(),
      viewerVersion: VIEWER_VERSION,
      // Post-S43 (Chris's menace flag, seed 864778789): a spec alone replays an AI-vs-AI duel but not a
      // human's — the flag carries the whole duel log (the Download-log file) so it replays on its own.
      game,
    };
    try {
      const resp = await fetch("/__flag", { method: "POST", body: JSON.stringify(entry) });
      const j = (await resp.json()) as { ok: boolean; file?: string };
      setFlagNote(j.ok ? `Flagged → ${j.file}` : "Flag failed");
    } catch {
      // Static build: no dev endpoint — download instead (brief Part 3).
      const blob = new Blob([JSON.stringify(entry, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${game.spec.seed}-t${entry.turn}-a${index}.json`;
      a.click();
      setFlagNote("Flag downloaded (no dev server)");
    }
    setTimeout(() => setFlagNote(null), 4000);
  };

  // Deploy playtest r1 (Chris): a duel's log could only be watched, never kept — the file is the
  // evidence a bug report needs (and the fixtures inbox's raw material).
  const download = () => {
    const blob = new Blob([JSON.stringify(game)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `duel-${game.spec.seed}-${game.result.turns}t.json`;
    a.click();
  };

  const logPanel = <LogPanel lines={logLines} current={index} onSeek={setIndex} />;
  return (
    <div className="app">
      <Board
        ctx={ctx}
        oracle={oracle}
        revealOpponent={reveal}
        onHover={setHovered}
        onClick={(id) => setPinned((p) => (p === id ? null : id))}
        selected={pinned}
      />
      <Rail
        ctx={ctx}
        point={point}
        poolMap={pool}
        oracle={oracle}
        inspected={inspected}
        printed={printed}
        onTogglePrinted={() => setPrinted((p) => !p)}
        logTab={
          <>
            <div className="panel toggle-row">
              <label>
                <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Reveal opponent hand
              </label>
              {flagNote && <span style={{ color: "var(--brass)" }}>{flagNote}</span>}
            </div>
            {!LOG_BOTTOM && logPanel}
          </>
        }
      />
      {LOG_BOTTOM && <div className="log-bottom">{logPanel}</div>}
      <Transport
        session={session}
        index={index}
        setIndex={setIndex}
        playing={playing}
        setPlaying={setPlaying}
        speed={speed}
        setSpeed={setSpeed}
        onFlag={flag}
        replayMs={replayMs}
        {...(onBack ? { onBack } : {})}
        onDownload={download}
      />
    </div>
  );
}

/** S21 playtest r2 item 6 (Chris): the Cinquefoil menu is the app's TOP LEVEL — the root
 * path greets with the title plate and four vignette doors; the replay viewer moved to /viewer. */
function MainMenu() {
  return (
    <div className="loader">
      <div className="box play-setup world-start" style={{ maxWidth: 560 }}>
        <div className="title-plate">
          <div className="title-rose" aria-hidden="true"><img src="/card-back.png" alt="" /></div>
          <h1 className="title-name">Cinquefoil</h1>
          <div className="title-sub">five petals · three rings · one journey</div>
        </div>
        {/* Post-S48 (Chris): the two modes first; the single match and the gallery next; the viewer (and the dev lab) as minor links. */}
        <div className="main-menu">
          <a href="/world"><img src="/menu-journey.png" alt="" /><b>The journey</b><span>walk the world — new game or continue</span></a>
          <a href="/convocation"><img src="/menu-convocation.png" alt="" /><b>The Convocation</b><span>Draft, Sealed or the Open — thirty-two seats, the Umbel</span></a>
          <a href="/play"><img src="/menu-duel.png" alt="" /><b>A single match</b><span>one duel, any decks, no world attached</span></a>
          <a href="/gallery"><img src="/menu-gallery.png" alt="" /><b>The card gallery</b><span>every card in the pool, both frames</span></a>
        </div>
        <div className="main-menu-minor">
          <a className="linkish" href="/viewer" title="watch any saved game, decision by decision">The replay viewer</a>
          <a className="linkish" href="/metrics" title="each format's cards by how much they are played and by whom">The field's cards</a>
          {devMenuEnabled() && <a className="linkish" href="/lab" title="dev: any pairing under any conditions, simulated live">The matchup lab</a>}
        </div>
        <div className="main-menu-layout"><LayoutPicker className="layout-picker" /></div>
        <OfflinePanel />
      </div>
    </div>
  );
}

export default function App() {
  const [game, setGame] = useState<SavedGame | null>(null);
  const [replayFromPlay, setReplayFromPlay] = useState<SavedGame | null>(null);
  if (window.location.pathname === "/gallery") return <Gallery />;
  if (window.location.pathname === "/metrics") return <FieldMetricsPage />; // post-S77: what a field is made of
  if (window.location.pathname === "/world") {
    // S13: the overworld; duel replays hand off to the viewer like /play does. Deploy playtest r1:
    // the journey stays MOUNTED (hidden) under the replay so ⟵ Back returns to the very screen
    // that launched it — the duel's result panel, the town, the rail — nothing reloaded.
    return (
      <>
        {replayFromPlay && <Viewer game={replayFromPlay} onBack={() => setReplayFromPlay(null)} />}
        {/* display:contents — the wrapper generates NO box, so the journey's `.app` (height: 100%)
            still resolves against #root; a plain div here broke the height chain and the grid grew
            with the play-by-play log, sliding the duel's bottom rail off the screen (Chris, r4). */}
        <div style={{ display: replayFromPlay ? "none" : "contents" }}>
          <WorldApp onWatchReplay={setReplayFromPlay} paused={!!replayFromPlay} />
        </div>
      </>
    );
  }
  if (window.location.pathname === "/play") {
    // "Watch replay" hands the finished game straight to the viewer (⟵ Back returns to the result).
    if (replayFromPlay) return <Viewer game={replayFromPlay} onBack={() => setReplayFromPlay(null)} />;
    return <PlayApp onWatchReplay={setReplayFromPlay} />;
  }
  if (window.location.pathname === "/viewer") {
    return game ? <Viewer game={game} /> : <Loader onLoad={setGame} />;
  }
  if (window.location.pathname === "/convocation") return <ConvocationApp />; // S48: a Sealed Convocation of eight
  if (window.location.pathname === "/sound") return <SoundBoard />; // S24 r2: the SFX tuning board (dev surface)
  if (window.location.pathname === "/lab" && devMenuEnabled()) return <LabApp />; // S33 director round: the matchup lab (dev surface)
  return <MainMenu />;
}
