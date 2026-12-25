import type { UiPhase } from "./match-controller.js";

/**
 * Post-S77 (the playtest's item 13): the keyboard at the table. Space passes, Enter confirms, Escape backs out, and
 * Shift+Space passes until the opponent acts. Two keys on purpose: a run of Space never confirms an attack, a block or
 * a cast, and Enter never passes. Only a pause that asks nothing (their spell shown, the final board) takes either.
 */
export type KeyCommand = "pass" | "passUntilTheyAct" | "continue" | "confirm" | "cancel";
export interface KeyPress { key: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; repeat?: boolean }

/** A pause the player did not bring about ignores the keys this long: a Space meant for the last window must not
 * carry them past the opponent's spell, or off the final board. */
export const SURPRISE_MS = 350;
export const FINAL_BOARD_MS = 700;

/** The mouse's half: every prompt's main button sits in one place, so a click meant for Pass must not confirm an attack
 * or wave the opponent's spell through the instant that prompt replaces it. The player's own steps (a cast) never wait. */
export function promptSettled(phase: UiPhase, seen: { surprise: boolean; shownForMs: number }): boolean {
  const wait = phase.kind === "gameOver" ? FINAL_BOARD_MS
    : phase.kind === "stackStop" || phase.kind === "attackers" || phase.kind === "blockers" || (phase.kind === "priority" && seen.surprise) ? SURPRISE_MS : 0;
  return seen.shownForMs >= wait;
}

export function keyCommand(press: KeyPress, phase: UiPhase, seen: { /** the pause carries a reason ("Opponent cast X") */ surprise: boolean; shownForMs: number }): KeyCommand | null {
  if (press.repeat || press.ctrlKey || press.metaKey || press.altKey) return null;
  const space = press.key === " ", enter = press.key === "Enter";
  if (phase.kind === "gameOver") return (space || enter) && seen.shownForMs >= FINAL_BOARD_MS ? "continue" : null;
  if ((space || enter) && seen.surprise && seen.shownForMs < SURPRISE_MS) return null;
  if (phase.kind === "stackStop") return space || enter ? "continue" : null;
  if (phase.kind === "priority") return space ? (press.shiftKey ? "passUntilTheyAct" : "pass") : null;
  if (enter) {
    switch (phase.kind) {
      case "confirmCast": case "manualTap": case "attackers": return "confirm";
      case "blockers": return phase.mustAddBlocker ? null : "confirm";
      case "targeting": return phase.canFinish ? "confirm" : null;
      case "dialog": return phase.selected !== null ? "confirm" : null;
      default: return null;
    }
  }
  if (press.key === "Escape") {
    switch (phase.kind) {
      case "confirmCast": case "manualTap": case "targeting": case "chooseX": case "chooseColor": case "chooseAbility": case "chooseMode": case "chooseTapColor": case "castOrActivate": case "attackers": case "blockers": return "cancel";
      default: return null;
    }
  }
  return null;
}
