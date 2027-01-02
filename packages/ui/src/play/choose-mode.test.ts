import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import type { Modifier } from "@shandalar/engine";
import { MatchController } from "./match-controller.js";
import { actionLabel } from "../labels.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
// @ts-ignore the components are outside tsc (no --jsx); vitest compiles this one
import { Board } from "../components/Board.js";

const pool = loadCardPool(join(dirname(fileURLToPath(import.meta.url)), "../../../../data/cards")).cards;
const perm = (player: 0 | 1, cardId: string): Modifier => ({ type: "permanentOnBattlefield", player, cardId });

/**
 * Post-S71a (Chris — Command of the Depths, "choose two —"): the six pairs of its modes are its modes, and several share a target
 * shape (draw + −2/−2 and −2/−2 + a Faerie both aim at one creature), so clicking a target could not say which mode. The cast now
 * asks the mode first, by its printed label (CR 700.2a), and the targeting holds only that mode's targets.
 */
describe("a modal spell asks which mode before its targets (post-S71a, Chris — Command of the Depths)", () => {
  it("the six pairs listed; a creature mode targets creatures only; the discard pair a player first; the untargeted pair goes straight to confirm", async () => {
    const c = new MatchController(pool, { humanSeat: 0, seed: 5, aiDelayMs: 0, custom: {
      human: { name: "me", decklist: [{ cardId: "command_of_the_depths", count: 40 }] },
      enemy: { name: "ai", decklist: [{ cardId: "hill_giant", count: 40 }], difficulty: "master", archetype: "midrange" },
      rules: { startingLife: 20, ante: 0, startingPlayer: 0 },
      modifiers: [perm(0, "island"), perm(0, "swamp"), perm(1, "grizzly_bears"), perm(1, "hill_giant")],
    } });
    void c.start();
    for (let g = 0; g < 200; g++) {
      await new Promise((r) => setTimeout(r, 0));
      if (c.phase.kind === "priority" && c.game.state.step === "MAIN1" && c.game.state.activePlayer === 0) break;
      if (c.phase.kind === "dialog") { c.selectDialog(0); c.confirmDialog(); }
      else if (c.phase.kind === "priority") c.pass();
    }
    const st = c.game.state;
    const cmd = st.players[0].hand.find((id) => st.objects[id]!.cardId === "command_of_the_depths")!;
    c.clickHand(cmd);
    expect(c.phase.kind).toBe("chooseMode");
    const options = (c.phase as { options: { mode: number; label: string }[] }).options;
    expect(options.map((o) => o.label)).toEqual([
      "You draw a card; target creature gets -2/-2 until end of turn",
      "You draw a card; create a 1/1 blue Faerie creature token with flying",
      "You draw a card; target player discards a card",
      "Target creature gets -2/-2 until end of turn; create a 1/1 blue Faerie creature token with flying",
      "Target creature gets -2/-2 until end of turn; target player discards a card",
      "Create a 1/1 blue Faerie creature token with flying; target player discards a card",
    ]);

    c.chooseMode(3); // −2/−2 and a Faerie
    const t = c.phase as { kind: string; highlightObjects: Set<string>; highlightPlayers: Set<number> };
    expect(t.kind).toBe("targeting");
    expect(t.highlightPlayers.size).toBe(0);
    expect([...t.highlightObjects].map((id) => st.objects[id]!.cardId).sort()).toEqual(["grizzly_bears", "hill_giant"]);

    c.cancel(); c.clickHand(cmd); c.chooseMode(4); // −2/−2 and a discard: the player first
    const u = c.phase as { kind: string; highlightObjects: Set<string>; highlightPlayers: Set<number> };
    expect(u.kind).toBe("targeting");
    expect([...u.highlightPlayers].sort()).toEqual([0, 1]);

    c.cancel(); c.clickHand(cmd); c.chooseMode(1); // a draw and a Faerie: no targets
    expect(c.phase.kind).toBe("confirmCast");
    c.concede();
  }, 30_000);
});

/** Chris, 2027-01-01: the enchanted Plains offered "Mode 1" and "Mode 2" — the words were looked for on the land, which prints no ability. */
describe("a land's granted modal ability names its modes (Frontier Outpost)", () => {
  it("the menu gives each mode's words, and the confirm line names the one chosen", async () => {
    const c = new MatchController(pool, { humanSeat: 0, seed: 5, aiDelayMs: 0, custom: {
      human: { name: "me", decklist: [{ cardId: "frontier_outpost", count: 40 }] },
      enemy: { name: "ai", decklist: [{ cardId: "hill_giant", count: 40 }], difficulty: "master", archetype: "midrange" },
      rules: { startingLife: 20, ante: 0, startingPlayer: 0 },
      modifiers: [perm(0, "plains"), perm(0, "plains"), perm(0, "plains"), perm(1, "grizzly_bears")],
    } });
    void c.start();
    const until = async (done: () => boolean) => {
      for (let g = 0; g < 400 && !done(); g++) {
        await new Promise((r) => setTimeout(r, 0));
        if (done()) return;
        if (c.phase.kind === "dialog") { c.selectDialog(0); c.confirmDialog(); }
        else if (c.phase.kind === "priority" || c.phase.kind === "stackStop") c.pass();
      }
      expect(done()).toBe(true);
    };
    await until(() => c.phase.kind === "priority" && c.game.state.step === "MAIN1" && c.game.state.activePlayer === 0);
    const st = c.game.state, land = st.battlefield.find((id) => st.objects[id]!.cardId === "plains")!;
    c.clickHand(st.players[0].hand.find((id) => st.objects[id]!.cardId === "frontier_outpost")!);
    if (c.phase.kind === "castOrActivate") c.chooseCastOrActivate("cast");
    expect(c.phase.kind).toBe("targeting");
    c.clickBattlefield(land);
    if (c.phase.kind === "confirmCast") c.confirmCast();
    await until(() => c.phase.kind === "priority" && st.battlefield.some((id) => st.objects[id]!.attachedTo === land));

    // the board draws the Aura beside its land, as it does for a creature's (the lands row drew none of them)
    const html = renderToStaticMarkup(createElement(Board, { ctx: c.game.ctx, oracle: {}, revealOpponent: false, onHover: () => {}, onClick: () => {}, selected: null }));
    expect(html).toMatch(/class="host-group"><div class="tile small[^>]*title="Plains[\s\S]*?class="attach-stack n1"[\s\S]*?title="Frontier Outpost/);

    await until(() => c.phase.kind === "priority" && c.game.state.step === "MAIN1" && c.game.state.activePlayer === 0 && !st.objects[land]!.tapped); // the casting may have tapped it
    c.clickBattlefield(land);
    expect(c.phase.kind).toBe("chooseMode");
    expect((c.phase as { options: { label: string }[] }).options.map((o) => o.label)).toEqual(["Create a 1/1 white Soldier creature token", "Put a +1/+1 counter on target creature"]);
    c.chooseMode(0);
    expect(c.phase.kind).toBe("confirmCast");
    expect(actionLabel(st, pool, (c.phase as unknown as { action: never }).action)).toBe("Activate Plains — Create a 1/1 white Soldier creature token");
    c.concede();
  }, 30_000);
});
