def ed(p,prs):
    s=open(p).read()
    for a,b in prs: assert s.count(a)==1,(p,a[:80],s.count(a)); s=s.replace(a,b)
    open(p,'w').write(s)
ed('packages/agents/src/heuristic-agent.ts',[
("    const scores = pool.map((a) => this.scorePriorityAction(view, a));\n    this.offered = null;\n    const pick = pool[this.softmaxPick(scores)]!;\n",
"""    const scores = pool.map((a) => this.scorePriorityAction(view, a));
    this.offered = null;
    this.orderHold = null;
    const lead = this.openManaRead(view, pool, scores); // S79 Part 3: the casts read against their open counter mana
    const pick = pool[this.softmaxPick(lead.scores)]!;
    if (lead.orderHold && pick === lead.lead) this.orderHold = lead.orderHold; // the lesser goes first and is paid so that the better can follow
"""),
("    const hold = counter ?? this.burstHold(view, pick) ?? this.sacSearchHold(view, pick);","    const hold = counter ?? this.orderHold ?? this.burstHold(view, pick) ?? this.sacSearchHold(view, pick);"),
("  private pendingPay: { taps: Tap[]; then: string } | null = null;",
"""  /**
   * S79 Part 3 (`openmana`; concern 139 — of the field's casts into open counter mana 28% were countered, and in 62% of
   * those another line kept the card): our own main phase, an empty stack, a chance p that the better spell is
   * countered. What each line is worth against casting the better spell now, its gain over passing vB, a lesser vL:
   *   order  both can be paid for: the lesser first, when it would draw the counter too — pL × (vB − vL);
   *   bait   only one can: the same, less a turn's delay of the difference — (0.75 pL − 0.3)(vB − vL): their second
   *          counter is a quarter as likely, and a delayed spell loses three tenths. Not when we are losing the race;
   *   wait   nothing lesser: pass, when they are likely to tap low before our next turn (their own spells at their
   *          mana) and the delay costs less than the counter. Never for an aggressive list (concern 109: walking in is
   *          its gamble), never in a losing race.
   * Rewrites scores only; every gate and every other play stands. Exposed for the tests.
   */
  openManaRead(view: GameView, pool: readonly Action[], scores: readonly number[]): { scores: number[]; lead: Action | null; orderHold: string | null } {
    const none = { scores: [...scores], lead: null, orderHold: null };
    if (!this.profile.trial?.includes("openmana") || this.profile.holdTricks === false || this.profile.plan || view.activePlayer !== view.you || view.stack.length > 0 || (view.step !== "MAIN1" && view.step !== "MAIN2")) return none;
    const passAt = pool.findIndex((a) => a.type === "pass"); if (passAt < 0) return none;
    const threat = this.openThreat(view); if (!threat.items.some((x) => x.kind === "counter")) return none;
    const only = (r: string) => !this.profile.trial!.some((t) => t.startsWith("openmana:")) || this.profile.trial!.includes(`openmana:${r}`); // one line alone, for its measure
    const base = scores[passAt]!;
    // each spell once, at its best variant (targets, X)
    const best = new Map<string, { i: number; d: CardDef; v: number; p: number }>();
    pool.forEach((a, i) => {
      if (a.type !== "castSpell" || !Number.isFinite(scores[i]!)) return;
      const d = this.def(view.hand.find((c) => c.objectId === a.objectId)?.cardId ?? ""); if (!d) return;
      const v = scores[i]! - base, had = best.get(a.objectId);
      if (v > 0 && (!had || v > had.v)) best.set(a.objectId, { i, d, v, p: threat.counter(d) });
    });
    const spells = [...best.values()].sort((x, y) => y.v - x.v), B = spells[0];
    if (!B || B.p < OPEN_MANA.least) return none;
    const out = [...scores], racing = this.losingRace(view, view.you), sources = this.manaSources(view), pool0 = Object.values(view.manaPool).every((n) => n === 0);
    const setBelow = (cap: number) => pool.forEach((a, i) => { if (a.type === "castSpell" && a.objectId === (pool[B.i] as { objectId: string }).objectId && Number.isFinite(out[i]!)) out[i] = Math.min(out[i]!, cap); });
    let win: { gain: number; L: (typeof spells)[number]; both: boolean } | null = null;
    for (const L of spells.slice(1)) {
      if (L.p < B.p / 2 || L.d.id === B.d.id) continue; // a spell they would let by, or cannot counter, draws nothing
      const both = pool0 && !!reserveTaps(sources, L.d.manaCost, (pool[L.i] as { x?: number }).x ?? 0, B.d.manaCost);
      if (both ? !only("order") : !only("bait") || racing) continue;
      const gain = (both ? L.p : 0.75 * L.p - OPEN_MANA.delay) * (B.v - L.v);
      if (gain > 0 && (!win || gain > win.gain)) win = { gain, L, both };
    }
    if (win) { setBelow(scores[win.L.i]! - Math.max(win.gain, OPEN_MANA.margin)); return { scores: out, lead: pool[win.L.i]!, orderHold: win.both ? B.d.manaCost : null }; }
    if (spells.length === 1 && only("wait") && !racing && this.profile.archetype !== "aggro") {
      const low = this.tapsLowChance(view, threat), now = 1 - B.p, later = (1 - OPEN_MANA.delay) * (1 - B.p * (1 - low));
      if (later > now) { setBelow(base - Math.max((later - now) * B.v, OPEN_MANA.margin)); return { scores: out, lead: pool[passAt]!, orderHold: null }; }
    }
    return none;
  }
  private orderHold: string | null = null;
  /** The chance they spend their next turn's mana below their cheapest counter: a spell of their list, cast at sorcery
   * speed, that their lands pay for and that leaves less than the counter costs — held, and drawn into by one card. */
  private tapsLowChance(view: GameView, threat: OpenThreat): number {
    const opp = (1 - view.you) as 0 | 1, lands = view.battlefield.filter((o) => o.controller === opp && this.def(o.cardId)?.types.includes("Land")).length;
    const cheapest = Math.min(...threat.items.filter((x) => x.kind === "counter").map((x) => this.mv(x.cardId)));
    if (!threat.known || !Number.isFinite(cheapest)) return 0;
    const seen = [...view.graveyards[opp], ...view.battlefield.filter((o) => (o.owner ?? o.controller) === opp && !o.token).map((o) => o.cardId)];
    let copies = 0;
    for (const e of this.profile.opponentDecklist) {
      const d = this.def(e.cardId); if (!d || d.types.includes("Land") || isFast(d)) continue;
      const mv = this.mv(e.cardId); if (mv <= lands + 1 && lands + 1 - mv < cheapest) copies += Math.max(0, e.count - seen.filter((id) => id === e.cardId).length);
    }
    return holdChance(copies, view.opponentHandCount + 1, threat.unseen);
  }

  private pendingPay: { taps: Tap[]; then: string } | null = null;"""),
("const AMBUSH_FLOOR = 0.5,","/** S79 Part 3: the least chance of a counter worth reading; what a turn's delay costs a spell; the least step between two scores (the softmax). */\nconst OPEN_MANA = { least: 0.15, delay: 0.3, margin: 0.6 } as const;\nconst AMBUSH_FLOOR = 0.5,"),
("import { countersWhat, isFlashBody, openThreat, type OpenThreat }","import { countersWhat, holdChance, isFast, isFlashBody, openThreat, type OpenThreat }"),
])
