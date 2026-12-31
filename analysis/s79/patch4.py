def ed(p,prs):
    s=open(p).read()
    for a,b in prs: assert s.count(a)==1,(p,a[:80],s.count(a)); s=s.replace(a,b)
    open(p,'w').write(s)
ed('packages/agents/src/heuristic-agent.ts',[
("""    if (this.relianceTurn !== view.turn) { this.grantReliance.clear(); this.relianceTurn = view.turn; }
    const plain = await this.scoreAttackSetCore(view, creatures, me, attackers, "");
""","""    if (this.relianceTurn !== view.turn) { this.grantReliance.clear(); this.relianceTurn = view.turn; }
    const foe = attackers.length > 0 && me === view.you ? this.flashBlocker(view) : null;
    if (foe) {
      const bare = await this.scoreAttackSetSeen(view, creatures, me, attackers, ""), met = await this.scoreAttackSetSeen(view, [...creatures, foe.body], me, attackers, `|${foe.body.id}`);
      return bare + foe.chance * Math.min(0, met - bare); // a blocker they may hold never makes an attack better
    }
    return this.scoreAttackSetSeen(view, creatures, me, attackers, "");
  }
  /** S79 Part 4 (`openattack`; concern 139 — 482 attacks into open flash mana in the probe's games, priced as if it were
   * not there): the body their untapped mana can put in front of us — a flash creature of their list, or a token an
   * ability on their table makes — the one that costs an attack most at a glance (its power, deathtouch, its size), and
   * the chance we meet it: held, and used. A removal spell is not priced: it is there whether we attack or not. Exposed. */
  flashBlocker(view: GameView): { body: SimObject; chance: number } | null {
    if (!this.profile.trial?.includes("openattack") || this.profile.holdTricks === false) return null;
    if (view.combat.blocks.length > 0) return null;
    const t = this.openThreat(view), opp = (1 - view.you) as PlayerId;
    const bodies = t.items.flatMap((x) => {
      const tok = x.kind === "ability" && x.objectId ? (this.def(x.cardId)?.abilities?.[x.abilityIndex!] as { effects?: Effect[] } | undefined)?.effects?.find((e) => e.type === "createToken") as { tokenId?: string } | undefined : undefined;
      const d = x.kind === "flash" ? this.def(x.cardId) : tok?.tokenId ? this.defs.get(tok.tokenId) : undefined;
      if (!d || !d.types.includes("Creature")) return [];
      const power = d.power ?? 0, toughness = d.toughness ?? 0, keywords = [...(d.keywords ?? [])] as string[];
      return [{ chance: x.chance, menace: (keywords.includes("deathtouch") && power > 0 ? 6 : power) + toughness / 2, body: { id: `foe_${d.id}`, controller: opp, power, toughness, keywords, tapped: false, damage: 0 } as SimObject }];
    });
    if (bodies.length === 0) return null;
    const best = bodies.sort((a, b) => b.chance * b.menace - a.chance * a.menace || a.body.id.localeCompare(b.body.id))[0]!;
    return best.chance * FLASH_BLOCKS < 0.1 ? null : { body: best.body, chance: best.chance * FLASH_BLOCKS };
  }
  private async scoreAttackSetSeen(view: GameView, creatures: SimObject[], me: PlayerId, attackers: string[], seen: string): Promise<number> {
    const plain = await this.scoreAttackSetCore(view, creatures, me, attackers, seen);
"""),
('const withGrant = (await this.scoreAttackSetCore(view, boosted, me, attackers, "|grant")) - 1.5;','const withGrant = (await this.scoreAttackSetCore(view, boosted, me, attackers, `|grant${seen}`)) - 1.5;'),
("    this.grantReliance.set(key, withGrant > plain);","    if (!seen) this.grantReliance.set(key, withGrant > plain);"),
("const AMBUSH_FLOOR = 0.5,","/** S79 Part 4: how often a flash body that is held and pays is put in front of an attack it is good against. */\nconst FLASH_BLOCKS = 0.7;\nconst AMBUSH_FLOOR = 0.5,"),
])
