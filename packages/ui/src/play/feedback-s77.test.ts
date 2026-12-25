import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import type { Modifier } from "@shandalar/engine";
import { actionLabel, eventLabel } from "../labels.js";
import { MatchController } from "./match-controller.js";
import { optionFacts } from "./option-facts.js";

const pool = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../../../data/cards")).cards;
const perm = (cardId: string): Modifier => ({ type: "permanentOnBattlefield", player: 0, cardId });
const tick = () => new Promise((r) => setTimeout(r, 0));

function match(mine: string[], deck: { cardId: string; count: number }[]): MatchController {
  return new MatchController(pool, { humanSeat: 0, seed: 11, aiDelayMs: 0, custom: {
    human: { name: "me", decklist: deck },
    enemy: { name: "ai", decklist: [{ cardId: "forest", count: 40 }], difficulty: "master", archetype: "midrange" },
    rules: { startingLife: 20, ante: 0, startingPlayer: 0 },
    modifiers: mine.map(perm),
  } });
}
async function until(c: MatchController, ok: () => boolean): Promise<void> {
  for (let g = 0; g < 400; g++) {
    await tick();
    if (ok()) return;
    if (c.phase.kind === "dialog") { c.selectDialog(0); c.confirmDialog(); }
    else if (c.phase.kind === "attackers") c.confirmAttackers();
    else if (c.phase.kind === "stackStop") c.continueFromStop();
    else if (c.phase.kind === "priority") c.pass();
  }
  throw new Error(`never reached (phase ${c.phase.kind}, step ${c.game.state.step})`);
}
const main1 = (c: MatchController) => () => c.phase.kind === "priority" && c.game.state.step === "MAIN1" && c.game.state.activePlayer === 0;

/** Post-S77: the quick fixes from the first playtest package (a Sealed event played through the browser). */
describe("post-S77 — the playtest's quick fixes", () => {
  it("item 5: a creature with haste, granted, is not listed as summoning sick; one without is", async () => {
    const c = match(["goblin_chieftain", "skirk_prospector", "grizzly_bears"], [{ cardId: "mountain", count: 40 }]);
    void c.start(); await until(c, main1(c));
    const s = c.game.state, id = (x: string) => s.battlefield.find((o) => s.objects[o]!.cardId === x)!;
    for (const x of ["skirk_prospector", "grizzly_bears"]) s.objects[id(x)]!.summoningSick = true;
    expect(optionFacts(c.game.ctx, id("skirk_prospector"), 0)!.facts).not.toContain("summoning sick");
    expect(optionFacts(c.game.ctx, id("grizzly_bears"), 0)!.facts).toContain("summoning sick");
    c.concede();
  });

  it("item 10: a spell paid for by hand is taken back by its own name, not its first land's", async () => {
    const c = match(["forest", "forest", "forest"], [{ cardId: "grizzly_bears", count: 40 }]);
    void c.start(); await until(c, main1(c));
    c.clickHand(c.game.state.players[0].hand[0]!);
    expect(c.phase.kind).toBe("confirmCast");
    c.beginManualTap();
    c.clickBattlefield(c.game.state.battlefield[0]!);
    for (let g = 0; g < 50 && c.phase.kind !== "manualTap"; g++) await tick();
    expect(c.phase.kind).toBe("manualTap");
    c.castNow(true); // priority held: the cast is the last thing done
    for (let g = 0; g < 50 && c.phase.kind !== "priority"; g++) await tick();
    expect(c.undoLabel()).toBe("casting Grizzly Bears");
    c.undo();
    await until(c, main1(c));
    expect(c.game.state.battlefield.every((o) => !c.game.state.objects[o]!.tapped)).toBe(true); // the whole gesture came back
    c.concede();
  });

  it("item 11: a discard nobody chose is in the log, and named", async () => {
    const c = match([], [{ cardId: "grizzly_bears", count: 40 }]); // no land: eight cards at a cleanup, one kind — no choice to log
    void c.start();
    const found = () => c.log.entries.find((e) => e.t === "EVENT" && e.name === "DISCARD");
    await until(c, () => !!found());
    const e = found() as { payload: Record<string, unknown> };
    expect(eventLabel(pool, "DISCARD", e.payload, 0)).toBe("You discard Grizzly Bears");
    expect(eventLabel(pool, "DISCARD", e.payload, 1)).toBe("Opponent discards Grizzly Bears");
    c.concede();
  });

  it("item 19: a mode is named by its words; only a creature dies; the verbs agree", async () => {
    const c = match(["mountain"], [{ cardId: "abrade", count: 40 }]);
    void c.start(); await until(c, main1(c));
    const cast = { type: "castSpell" as const, objectId: c.game.state.players[0].hand[0]!, targets: [], mode: 0 };
    expect(actionLabel(c.game.state, pool, cast as never)).toBe("Cast Abrade — Abrade deals 3 damage to target creature");
    expect(eventLabel(pool, "DIES", { cardId: "grizzly_bears" })).toBe("Grizzly Bears dies");
    expect(eventLabel(pool, "DIES", { cardId: "evolving_wilds" })).toBe("Evolving Wilds goes to the graveyard");
    expect(eventLabel(pool, "LIFE_CHANGE", { player: 0, delta: 2, total: 22 })).toBe("You gain 2 life (22)");
    expect(eventLabel(pool, "LIFE_CHANGE", { player: 1, delta: -2, total: 18 })).toBe("Opponent loses 2 life (18)");
    c.concede();
  });
});
