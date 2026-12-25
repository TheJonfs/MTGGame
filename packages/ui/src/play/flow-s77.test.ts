import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import type { Modifier, PlayerId } from "@shandalar/engine";
import { FinalBoard } from "./final-board.js";
import { inShades } from "../components/shades.js";
import { FINAL_BOARD_MS, SURPRISE_MS, keyCommand, promptSettled } from "./keys.js";
import { MatchController, type UiPhase } from "./match-controller.js";

const pool = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../../../data/cards")).cards;
const tick = () => new Promise((r) => setTimeout(r, 0));
const forty = (cardId: string) => [{ cardId, count: 40 }];
function match(mine: string[], theirs: string[], myDeck: { cardId: string; count: number }[], theirDeck: { cardId: string; count: number }[], life = 20): MatchController {
  const on = (player: PlayerId) => (cardId: string): Modifier => ({ type: "permanentOnBattlefield", player, cardId });
  const c = new MatchController(pool, { humanSeat: 0, seed: 11, aiDelayMs: 0, custom: {
    human: { name: "me", decklist: myDeck }, enemy: { name: "ai", decklist: theirDeck, difficulty: "master", archetype: "aggro" },
    rules: { startingLife: life, ante: 0, startingPlayer: 0 }, modifiers: [...mine.map(on(0)), ...theirs.map(on(1))],
  } });
  c.autoAimDrains = true;
  return c;
}
/** Answer what the game asks (keep, attack with nothing, block nothing) until `ok`; `onPriority` handles priority. */
async function run(c: MatchController, ok: () => boolean, onPriority: () => void): Promise<void> {
  for (let g = 0; g < 4000; g++) {
    await tick();
    if (ok()) return;
    if (c.phase.kind === "dialog") { c.selectDialog(0); c.confirmDialog(); }
    else if (c.phase.kind === "attackers") c.confirmAttackers();
    else if (c.phase.kind === "blockers") c.confirmBlocks();
    else if (c.phase.kind === "stackStop") c.continueFromStop();
    else if (c.phase.kind === "priority") onPriority();
  }
  throw new Error(`never reached (phase ${c.phase.kind}, turn ${c.game.state.turn} ${c.game.state.step})`);
}
const paused = (c: MatchController) => c.phase.kind === "priority" || c.phase.kind === "stackStop";
const myMain = (c: MatchController) => () => c.phase.kind === "priority" && c.game.state.step === "MAIN1" && c.game.state.activePlayer === 0;
/** The pauses met from here to the player's next main phase, pressing `press` at each. */
async function pauses(c: MatchController, press: () => void): Promise<string[]> {
  const from = c.game.state.turn, seen: string[] = [];
  press();
  await run(c, () => { const there = myMain(c)() && c.game.state.turn > from; return there; }, () => { seen.push(`${c.game.state.activePlayer}:${c.game.state.step}`); press(); });
  return seen;
}

/** Post-S77, Group C: the play-flow items of the first playtest package. */
describe("item 3 — pass until the opponent acts", () => {
  it("with an instant up and an opponent who does nothing, one press runs to the next main phase; Pass alone does not", async () => {
    const a = match(["mountain"], [], forty("shock"), forty("forest")); void a.start(); await run(a, myMain(a), () => a.pass());
    const byPass = await pauses(a, () => a.pass());
    expect(byPass.length).toBeGreaterThan(5);
    a.concede();
    const b = match(["mountain"], [], forty("shock"), forty("forest")); void b.start(); await run(b, myMain(b), () => b.pass());
    b.passUntilTheyAct();
    expect(b.fastForwardMode).toBe("acts");
    await run(b, myMain(b), () => { throw new Error(`paused at ${b.game.state.step}`); });
    expect(b.game.state.turn).toBe(3);
    expect(b.fastForwarding).toBe(false);
    b.concede();
  });

  it("stops on their spell with the reason, even with the menu's spell pause off", async () => {
    const c = match(["mountain"], ["forest", "forest"], forty("shock"), forty("grizzly_bears")); c.stopOnOpponentSpells = false;
    void c.start(); await run(c, myMain(c), () => c.pass());
    c.passUntilTheyAct();
    await run(c, () => paused(c), () => undefined);
    expect(c.game.state.activePlayer).toBe(1);
    expect(c.stopReason).toBe("Opponent cast Grizzly Bears.");
    expect(c.game.state.stack).toHaveLength(1);
    expect(c.fastForwarding).toBe(false);
    c.concede();
  });

  it("stops on their spell when nothing can answer it, and on their attack", async () => {
    const c = match([], ["mountain"], forty("forest"), forty("raging_goblin"));
    void c.start(); await run(c, myMain(c), () => c.pass());
    c.passUntilTheyAct();
    await run(c, () => paused(c), () => undefined);
    expect(c.phase.kind).toBe("stackStop");
    expect(c.stopReason).toBe("Opponent cast Raging Goblin.");
    c.concede();
    const d = match(["mountain"], ["raging_goblin"], forty("shock"), forty("forest")); d.stopOnCombat = false;
    void d.start(); await run(d, myMain(d), () => d.pass());
    d.passUntilTheyAct();
    await run(d, () => paused(d), () => undefined);
    expect(d.stopReason).toMatch(/^Opponent attacks with Raging Goblin/);
    expect(d.game.state.step).toBe("DECLARE_ATTACKERS");
    d.concede();
  });

  it("a menu stop holds on the opponent's turn, once, and not on the player's own", async () => {
    const c = match(["mountain"], [], forty("shock"), forty("forest")); c.stops = new Set(["END"]);
    void c.start(); await run(c, myMain(c), () => c.pass());
    expect(await pauses(c, () => c.passUntilTheyAct())).toEqual(["1:END"]);
    c.concede();
  });

  it("pressed in the player's own upkeep it runs to this turn's main phase", async () => {
    const c = match(["mountain"], [], forty("shock"), forty("forest"));
    void c.start(); await run(c, () => c.phase.kind === "priority" && c.game.state.activePlayer === 0 && c.game.state.step === "UPKEEP" && c.game.state.turn > 1, () => c.pass());
    const turn = c.game.state.turn;
    c.passUntilTheyAct();
    await run(c, () => paused(c), () => undefined);
    expect([c.game.state.turn, c.game.state.step]).toEqual([turn, "MAIN1"]);
    c.concede();
  });

  it("a mana ability alone does not stop a quiet window; with an instant to pay for it does", async () => {
    const seen = async (deck: string) => { const c = match(["skirk_prospector", "mountain"], [], forty(deck), forty("forest")); void c.start(); await run(c, myMain(c), () => c.pass()); const p = await pauses(c, () => c.pass()); c.concede(); return p; };
    const quiet = await seen("plains");
    expect(quiet.filter((x) => x.startsWith("1:"))).toEqual([]);
    expect(quiet).toContain("0:END"); // the player's own end step is an anchor (S10)
    expect((await seen("counterspell")).some((x) => x.startsWith("1:"))).toBe(true); // blue mana it cannot make: a doubt is a stop
  });
});

describe("item 13 — the keyboard", () => {
  const p = (kind: string, more: object = {}) => ({ kind, ...more }) as unknown as UiPhase;
  const calm = { surprise: false, shownForMs: 10_000 };
  it("Space passes and never confirms; Enter confirms and never passes", () => {
    const STAGES = [p("confirmCast"), p("manualTap"), p("attackers"), p("blockers", { mustAddBlocker: false }), p("targeting", { canFinish: true }), p("dialog", { selected: 0 })];
    for (const s of STAGES) { expect(keyCommand({ key: "Enter" }, s, calm)).toBe("confirm"); expect(keyCommand({ key: " " }, s, calm)).toBeNull(); }
    expect(keyCommand({ key: " " }, p("priority"), calm)).toBe("pass");
    expect(keyCommand({ key: " ", shiftKey: true }, p("priority"), calm)).toBe("passUntilTheyAct");
    expect(keyCommand({ key: "Enter" }, p("priority"), calm)).toBeNull();
  });
  it("nothing is confirmed that the button would refuse; a held key and a shortcut are not ours", () => {
    expect(keyCommand({ key: "Enter" }, p("dialog", { selected: null }), calm)).toBeNull();
    expect(keyCommand({ key: "Enter" }, p("targeting", { canFinish: false }), calm)).toBeNull();
    expect(keyCommand({ key: "Enter" }, p("blockers", { mustAddBlocker: true }), calm)).toBeNull();
    expect(keyCommand({ key: " ", repeat: true }, p("priority"), calm)).toBeNull();
    expect(keyCommand({ key: "Enter", metaKey: true }, p("confirmCast"), calm)).toBeNull();
    expect(keyCommand({ key: " " }, p("waiting"), calm)).toBeNull();
  });
  it("a pause the player did not expect ignores a key meant for the last one", () => {
    const now = { surprise: true, shownForMs: SURPRISE_MS - 1 }, later = { surprise: true, shownForMs: SURPRISE_MS };
    expect(keyCommand({ key: " " }, p("stackStop"), now)).toBeNull();
    expect(keyCommand({ key: " " }, p("stackStop"), later)).toBe("continue");
    expect(keyCommand({ key: " " }, p("priority"), now)).toBeNull();
    expect(keyCommand({ key: " " }, p("gameOver"), { surprise: false, shownForMs: FINAL_BOARD_MS - 1 })).toBeNull();
    expect(keyCommand({ key: "Enter" }, p("gameOver"), { surprise: false, shownForMs: FINAL_BOARD_MS })).toBe("continue");
  });
  it("Group D, item 12: the main button sits in one place, so a prompt that replaces another refuses a click meant for it; the player's own steps never wait", () => {
    for (const k of ["attackers", "blockers", "stackStop"]) {
      expect(promptSettled(p(k), { surprise: false, shownForMs: SURPRISE_MS - 1 })).toBe(false);
      expect(promptSettled(p(k), { surprise: false, shownForMs: SURPRISE_MS })).toBe(true);
    }
    expect(promptSettled(p("priority"), { surprise: true, shownForMs: 0 })).toBe(false);
    for (const k of ["priority", "confirmCast", "targeting", "dialog"]) expect(promptSettled(p(k), { surprise: false, shownForMs: 0 })).toBe(true);
  });
  it("Escape backs out of what can be cancelled", () => {
    for (const k of ["confirmCast", "manualTap", "chooseX", "castOrActivate", "attackers"]) expect(keyCommand({ key: "Escape" }, p(k), calm)).toBe("cancel");
    expect(keyCommand({ key: "Escape" }, p("dialog", { selected: 0 }), calm)).toBeNull();
  });
});

describe("item 14 — the final board", () => {
  it("a finished match is held until released, the host's screen already moved on; work that would freeze the page waits", async () => {
    const c = match([], ["raging_goblin"], forty("forest"), forty("mountain"), 1), board = new FinalBoard();
    expect(board.track(c)).toBeNull(); // still being played
    void c.start(); await run(c, () => c.phase.kind === "gameOver", () => c.pass());
    expect(c.result!.reason).toBe("LIFE");
    expect(c.game.state.players[0].life).toBeLessThanOrEqual(0); // the winning damage is on the board shown
    expect(board.track(null)).toBe(c);
    let cleared = false; void board.clear().then(() => { cleared = true; });
    await tick(); expect(cleared).toBe(false);
    board.release(); await tick();
    expect(cleared).toBe(true);
    expect(board.track(c)).toBeNull(); expect(board.track(null)).toBeNull(); // the same match does not come back
  });
  it("a concession is not held", async () => {
    const c = match([], [], forty("forest"), forty("forest")), board = new FinalBoard(); board.track(c);
    void c.start(); await run(c, myMain(c), () => c.pass());
    c.concede(); await run(c, () => !!c.result, () => undefined);
    expect(board.track(null)).toBeNull();
    await board.clear();
  });
});

describe("Group D, item 20 — the deck editor's colours", () => {
  it("none picked shows all; a gold card shows under each of its colours; colourless is its own", () => {
    const see = (id: string, ...picked: string[]) => inShades(pool.get(id)!, new Set(picked));
    expect(see("gallows_djinn")).toBe(true);
    expect(see("gallows_djinn", "B")).toBe(true);
    expect(see("gallows_djinn", "W", "G")).toBe(false);
    expect([see("putrefy", "B"), see("putrefy", "G"), see("putrefy", "R"), see("putrefy", "C")]).toEqual([true, true, false, false]);
    expect([see("mind_stone", "C"), see("mind_stone", "B")]).toEqual([true, false]);
  });
});
