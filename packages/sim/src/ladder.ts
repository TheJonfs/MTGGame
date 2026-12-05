import { loadCardPool } from "@shandalar/cards/loader";
import { PAIRINGS, type DeckKey } from "./slice-decks.js";
import { makeAgent, runPairingMatch, type AgentKind } from "./fuzz.js";
import { runMatch, type MatchSpec } from "@shandalar/engine";
import { HeuristicAgent, difficultyProfile } from "@shandalar/agents";
import { FORMAT_DECKS } from "./open-decks.js";

/**
 * M4 measurement ladder (ADR-049): per-pairing Monte Carlo win rates for a
 * challenger agent vs a baseline, BOTH seatings reported separately (seat
 * advantage is real). The ship gate reads the per-deck aggregation: the
 * challenger must win the majority of games in every deck's hands.
 */

export interface LadderCell {
  pairing: string;
  /** Seat the challenger occupied (0 = on the play first pairing order). */
  challengerSeat: 0 | 1;
  challengerDeck: DeckKey;
  games: number;
  challengerWins: number;
  draws: number;
  meanTurns: number;
}

export interface LadderReport {
  challenger: AgentKind;
  baseline: AgentKind;
  cells: LadderCell[];
  /** Mirror cells (same deck both sides): deck-neutral skill measurement. */
  mirrors: LadderCell[];
  /** Aggregated challenger record with each deck in its hands (pairing cells). */
  perDeck: Record<DeckKey, { wins: number; games: number }>;
  /** Majority in every deck's hands over its pairing cells — INFO, not a gate
   * (ADR-061): deck imbalance dominates pairing cells (S8), so this can't pass
   * for any agent; it cost two sessions of re-investigation as "gate/aggregate". */
  perDeckMajority: boolean;
  /** Majority in every deck's MIRROR, both seatings — the deck-neutral gate. */
  gateMirror: boolean;
}

export interface LadderOptions {
  /** Restrict to one pairing (tuning loops; S9 rider). */
  cell?: [DeckKey, DeckKey];
  /** Skip pairing cells, run mirrors only (cheap tuning deltas). */
  mirrorsOnly?: boolean;
  /** S12: starting life for every game (world-life duels; default 20). */
  startingLife?: number;
}

export async function runLadder(
  cardsDir: string,
  challenger: AgentKind,
  baseline: AgentKind,
  gamesPerCell: number,
  startSeed: number,
  onProgress?: (cell: string, i: number) => void,
  options: LadderOptions = {},
): Promise<LadderReport> {
  const pool = loadCardPool(cardsDir);
  const cells: LadderCell[] = [];
  const perDeck = { A: { wins: 0, games: 0 }, B: { wins: 0, games: 0 }, C: { wins: 0, games: 0 }, D: { wins: 0, games: 0 }, E: { wins: 0, games: 0 } };

  const pairings = options.cell ? [options.cell] : options.mirrorsOnly ? [] : PAIRINGS;
  for (const [a, b] of pairings) {
    for (const challengerSeat of [0, 1] as const) {
      const agents: [AgentKind, AgentKind] =
        challengerSeat === 0 ? [challenger, baseline] : [baseline, challenger];
      const cellSeed = startSeed + challengerSeat * 500_000;
      let wins = 0;
      let draws = 0;
      let turns = 0;
      for (let i = 0; i < gamesPerCell; i++) {
        if (i % 25 === 0) await new Promise((r) => setTimeout(r, 0)); // event-loop air (see fuzz.ts)
        const r = await runPairingMatch(pool.cards, cellSeed + i, a, b, agents, options.startingLife ?? 20);
        if (r.winner === challengerSeat) wins += 1;
        else if (r.winner === null) draws += 1;
        turns += r.turns;
        onProgress?.(`${a}-${b} seat${challengerSeat}`, i + 1);
      }
      const deck = challengerSeat === 0 ? a : b;
      cells.push({
        pairing: `${a}-${b}`,
        challengerSeat,
        challengerDeck: deck,
        games: gamesPerCell,
        challengerWins: wins,
        draws,
        meanTurns: turns / gamesPerCell,
      });
      perDeck[deck].wins += wins;
      perDeck[deck].games += gamesPerCell;
    }
  }

  // Mirror cells: same deck on both sides — pure agent-skill measurement.
  const mirrors: LadderCell[] = [];
  const mirrorDecks = options.cell ? [] : (Object.keys(perDeck) as DeckKey[]);
  for (const d of mirrorDecks) {
    for (const challengerSeat of [0, 1] as const) {
      const agents: [AgentKind, AgentKind] =
        challengerSeat === 0 ? [challenger, baseline] : [baseline, challenger];
      const cellSeed = startSeed + 1_000_000 + challengerSeat * 500_000;
      let wins = 0;
      let draws = 0;
      let turns = 0;
      for (let i = 0; i < gamesPerCell; i++) {
        if (i % 25 === 0) await new Promise((r) => setTimeout(r, 0)); // event-loop air (see fuzz.ts)
        const r = await runPairingMatch(pool.cards, cellSeed + i, d, d, agents, options.startingLife ?? 20);
        if (r.winner === challengerSeat) wins += 1;
        else if (r.winner === null) draws += 1;
        turns += r.turns;
        onProgress?.(`${d}-${d} seat${challengerSeat}`, i + 1);
      }
      mirrors.push({
        pairing: `${d}-${d}`,
        challengerSeat,
        challengerDeck: d,
        games: gamesPerCell,
        challengerWins: wins,
        draws,
        meanTurns: turns / gamesPerCell,
      });
    }
  }

  const perDeckMajority =
    cells.length > 0 &&
    (Object.keys(perDeck) as DeckKey[]).every((d) => perDeck[d].games === 0 || perDeck[d].wins * 2 > perDeck[d].games);
  const gateMirror = mirrors.length > 0 && mirrors.every((m) => m.challengerWins * 2 > m.games);
  return { challenger, baseline, cells, mirrors, perDeck, perDeckMajority, gateMirror };
}

export function formatLadder(report: LadderReport): string {
  const lines: string[] = [];
  lines.push(`ladder: ${report.challenger} vs ${report.baseline}`);
  for (const c of report.cells) {
    const pct = ((100 * c.challengerWins) / c.games).toFixed(1);
    lines.push(
      `  ${c.pairing} seat${c.challengerSeat} (${report.challenger} plays ${c.challengerDeck}): ${c.challengerWins}/${c.games} (${pct}%), mean turns ${c.meanTurns.toFixed(1)}`,
    );
  }
  lines.push(`  mirrors (same deck both sides — deck-neutral skill):`);
  for (const c of report.mirrors) {
    const pct = ((100 * c.challengerWins) / c.games).toFixed(1);
    lines.push(`    ${c.pairing} seat${c.challengerSeat}: ${c.challengerWins}/${c.games} (${pct}%), mean turns ${c.meanTurns.toFixed(1)}`);
  }
  lines.push(`  per-deck over pairing cells (${report.challenger}'s hands):`);
  for (const [d, r] of Object.entries(report.perDeck)) {
    lines.push(`    ${d}: ${r.wins}/${r.games} (${((100 * r.wins) / r.games).toFixed(1)}%)`);
  }
  lines.push(`  info/per-deck (majority in every deck's hands over pairings — deck-imbalance measure, NOT a gate; ADR-061): ${report.perDeckMajority ? "yes" : "no"}`);
  lines.push(`  gate/mirror (majority in every mirror, both seatings): ${report.gateMirror ? "PASS" : "FAIL"}`);
  return lines.join("\n");
}

// ---------- ADR-204 (S74): the gate is wider than the ladder ----------

/** The two sixty-card lists the ladder gained (report only in S74): a RAMP list and a COUNTED-SIZE list. Books 174–175
 * passed the five slice decks' mirrors while Dungrove Elder went uncast and land searches went unpriced — no slice deck
 * holds either kind of card. */
export const LADDER_LISTS: { format: string; key: string; why: string }[] = [
  { format: "open", key: "wurmspeaker", why: "ramp" },
  { format: "peasant", key: "elder", why: "counted size" },
];

export interface ListMirror { list: string; why: string; challengerSeat: 0 | 1; games: number; challengerWins: number; draws: number; meanTurns: number }

/** Each ladder list against itself, the challenger in one seat and the baseline in the other, both seatings. */
export async function runListMirrors(cardsDir: string, challenger: AgentKind, baseline: AgentKind, gamesPerCell: number, startSeed: number, startingLife = 20): Promise<ListMirror[]> {
  const pool = loadCardPool(cardsDir).cards, out: ListMirror[] = [];
  const agent = (kind: AgentKind, seed: number, l: { archetype: string; decklist: readonly { cardId: string; count: number }[] }) =>
    kind.startsWith("heuristic") ? new HeuristicAgent(seed, pool, difficultyProfile((kind.split(":")[1] ?? "journeyman") as never, l.archetype as never, [...l.decklist], [...l.decklist])) : makeAgent(kind, seed, pool);
  for (const { format, key, why } of LADDER_LISTS) {
    const l = FORMAT_DECKS[format]?.[key];
    if (!l) throw new Error(`ladder: no list ${format}:${key}`);
    for (const challengerSeat of [0, 1] as const) {
      const kinds: [AgentKind, AgentKind] = challengerSeat === 0 ? [challenger, baseline] : [baseline, challenger];
      let wins = 0, draws = 0, turns = 0;
      for (let i = 0; i < gamesPerCell; i++) {
        if (i % 25 === 0) await new Promise((r) => setTimeout(r, 0));
        const seed = startSeed + 2_000_000 + challengerSeat * 500_000 + i;
        const spec = { seed, players: [{ name: l.name, decklist: [...l.decklist], agent: kinds[0] }, { name: l.name, decklist: [...l.decklist], agent: kinds[1] }], rules: { startingLife, handSize: 7, mulligan: "london", maxTurns: 120 }, modifiers: [] } as MatchSpec;
        const r = await runMatch(spec, pool, [agent(kinds[0], seed * 2 + 1, l), agent(kinds[1], seed * 2 + 2, l)]);
        if (r.winner === challengerSeat) wins += 1; else if (r.winner === null) draws += 1;
        turns += r.turns;
      }
      out.push({ list: `${format}:${key}`, why, challengerSeat, games: gamesPerCell, challengerWins: wins, draws, meanTurns: turns / gamesPerCell });
    }
  }
  return out;
}

export function formatListMirrors(challenger: AgentKind, baseline: AgentKind, rows: ListMirror[]): string {
  const lines = [`  lists (ADR-204 — a ramp list and a counted-size list, each against itself; REPORT ONLY in S74, not a gate): ${challenger} vs ${baseline}`];
  for (const r of rows) lines.push(`    ${r.list} (${r.why}) seat${r.challengerSeat}: ${r.challengerWins}/${r.games} (${((100 * r.challengerWins) / r.games).toFixed(1)}%), mean turns ${r.meanTurns.toFixed(1)}`);
  return lines.join("\n");
}
