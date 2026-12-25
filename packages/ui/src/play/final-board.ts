import type { MatchController } from "./match-controller.js";

/**
 * Post-S77 (the playtest's item 14): the finished game's board stays on screen until the player moves on. The hosts
 * (the Convocation, a single match, the world) record the result and choose their next screen exactly as before; this
 * only says which match is still being looked at, so nothing is lost by closing the page here. A concession is not held.
 */
export class FinalBoard {
  private match: MatchController | null = null;
  private released = true;
  private waiting: (() => void)[] = [];

  /** The match on the table now (null once the host has moved on) → the finished match to keep showing, or null. */
  track(live: MatchController | null): MatchController | null {
    if (live && live !== this.match) { this.match = live; this.released = false; this.flush(); }
    return this.holding() ? this.match : null;
  }
  private holding(): boolean {
    return !this.released && !!this.match?.result && this.match.result.reason !== "CONCEDE";
  }
  release(): void { this.released = true; this.flush(); }
  private flush(): void { const w = this.waiting; this.waiting = []; for (const f of w) f(); }
  /** Resolves when no final board is being looked at (work that would freeze the page waits for it). */
  clear(): Promise<void> { return this.holding() ? new Promise((r) => this.waiting.push(r)) : Promise.resolve(); }
}
