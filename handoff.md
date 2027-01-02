# Handoff — after Session 80 (2026-12-31)

*ADR-203: four sections and nothing else. The record is `docs/decision-updates/s80.md`; earlier sessions are `s79.md` back to `s72.md` beside it. How to run: `docs/implementer-notes.md`, "How to run" and "Standing procedures".*

## State of the world
- **The game**: a rules engine, a world, a Convocation of **eighteen formats** with fields and a door, and a pilot. Pool **345**, forty-one cards a mono colour; R-145 is the last rule entry. `pnpm viewer` runs it.
- **The pilot is version 217.** Books 214 to 217 play the five cards added after the session and touch nothing else. **The rating table is v1.9**, built on pilot 213, and has not seen those five; the builder, the drafter and the sideboard AI read it.
- **Tables of record**: all eighteen formats and the two gates without a door (Nightbower, Volmaw) stand on pilot 213 and v1.9 (books 214 to 217 change none of their games; the pairings of the Marshal's two lists were played again on 217), 60 matches a pairing on one seed. A list's own error is 3 to 4 points. The study control `open-no-power` is still pilot 195's.
- **Leaders, in matches**:

| Format | First | Second |
|---|---|---|
| The Open | Emerald Snakes 76.3 | Mardu Control 70.7 |
| Peasant | White Skies 74.7 | Dungrove Auras 64.9 |
| Naya | Emerald Snakes 61.8 | Corona Midrange 60.6 |
| Esper | the Eddy 58.5 | the Roll 54.4 |
| Mardu | Mardu Control 72.0 | the Watch 60.9 |
| Grixis | the Rabble 74.2 | the Kindling 65.9 |
| Jund | Reaper Control 64.3 | the Rabble 60.3 |
| Jeskai | Jeskai Theft 69.7 | the Rabble 69.3 |
| Sultai | the Reeve 74.3 | Hydro Rock 72.0 |
| Abzan | the Chancel 60.8 | Dungrove Auras 58.0 |
| Temur | Temur Snakes (the Reaper) 75.0 | Emerald Snakes 64.4 |
| Bant | Bant Sower 72.5 | Sour Worms 59.2 |
| Bodies | Emerald Snakes 72.3 | Reaper Clio 68.2 |
| Nothing Dear | Emerald Snakes 71.3 | the Minefield 63.3 |
| Nothing Sudden | Bant Flash Snakes 72.1 | Emerald Snakes 66.9 |
| Nothing Weak | Corona Collapse 80.7 | the Rabble 79.2 |
| Hearthspire | the Rabble 64.0 | Mardu Control 63.3 |
| Burnfallow | Dungrove Druids 70.6 | the Rabble 67.9 |
| Nightbower (no door) | the Muster 68.0 | Mardu Control 65.9 |
| Volmaw (no door) | the Stampede 73.5 | the Undertow 71.4 |

- **Tests**: 1,609 passed, 2 skipped, no failures and no Errors line (2026-12-31, in three shards); typecheck clean.
- **Git**: Session 80 and the five cards after it (`88317988`) are pushed (2026-12-31). The Marshal's two adoptions with their tables, and two table fixes for Frontier Outpost (its Aura beside the land, its modes in words), are pushed (2027-01-01). The deployed site plays pilot 217 on v1.9, with Burnfallow open. Push only when Chris asks, after `pnpm build:web`.

## This session
Brief `docs/briefs/session-80-brief.md`, Parts 0 to 5 done. Matches are 160 a pairing over two seeds unless said.

**Burnfallow (Part 1): the rule stands, and the format is open.** Four mono-coloured lists built. The Rabble's three numbers:

| The Rabble | with its Primals | with Flametongue Kavu for them |
|---|---|---|
| against the ten built lists | **60.4 ± 2.5** | 57.1 ± 2.5 |
| against the four new mono lists | **43.8 ± 3.9** | 41.6 ± 3.9 |
| over the whole field (it leads neither way: green, then black) | 68.1 | 65.9 |

- Under 65, so the question is not red's. The rule pays any one-colour list, and only red had been built: white, black and green all beat it.
- **The format wants all five of the cycle.** Each against the next four-drop in its own list: the Master +8.7, the Alpha +6.6, the Lord +4.3, the King +2.1, the Primal +3.8 (S78).
- Chris kept green and black as built, over the field clause's line, and opened the format on the Convocation screen (2026-12-30).

**The other three gates on built lists (Part 2).** The old leader is the list that led on seeds:

| Gate | The old leader against built lists | Against the rest | What the build found |
|---|---|---|---|
| Nightbower | Corona 42.5 ± 3.2 | 75.6 ± 3.5 | the filler was the loss: replacing it is worth 15 points to every list |
| Volmaw | the Rabble 48.5 (one seed) | 76.7 | forty cards is for four of the best six, not three of everything |
| Nothing Weak | Corona Collapse 70.9 ± 3.2; Mardu Control 64.6 ± 3.2 | 89.0; 80.9 | three lists rebuilt, three already right; the mono-red Rabble gained 29 and joins the top |

- **The guardians' lists**: Hydro Rock third at Nightbower, level with the first two; Grixis Abyss sixth at Volmaw (59.0).
- **Chris's test at Volmaw**: two mill lists in the top six (three on seeds); mill against the rest 51.0% (50.2); the play worth 8.6 points against 7.9 at sixty cards, so forty does not make the play matter more; 33% of games end by decking. Mill is a real deck there and not the best one.
- **Nothing Weak has three poles, not two**: Collapse, the Rabble, and Mardu Control behind them. All three hold Daunting Terror.
- Chris's ruling (2026-12-31): every list stays as built, those over 65 included.

**Which gates are ready for a door (Part 5)**

| Gate | Matches among built lists alone | Verdict |
|---|---|---|
| Burnfallow | 67 to 36 | open |
| Nothing Weak | 69 to 36 | open; the most top-heavy |
| **Nightbower** | 57 to 38, the flattest | **ready once five seeds are built or cut**: the Pall, Grixis Abyss, Mill, Bant Silt, Countersnake |
| Volmaw | 65 to 39 | not yet: seven of fourteen lists are unbuilt, and the Stampede loses to no built list |

**Rating v1.9 (Part 3).** *Constructed*: no card moved a point. *Limited*: 24 did (30 last time); 13 of them are v1.8's thin numbers put right.
- **The 500 line stopped the swing in its own band and about half of it overall**: twelve of v1.8's thirty movers moved again. What is left sits at 500 to 1,600 sightings (184).
- **Order Druid**: 1.43 to **1.42**. It is no longer the lowest card in Hydro Rock's sixty (Unearth is, by 0.06), and the general rules no longer side it out in any Sultai pairing. Chris's guide stays, because the margin is thin.
- **Silt Spirit** traced: the pilot learned to mill at the end step (book 184). **Lightning Bolt** is sampling noise.
- 56 of the 96 fifteens the builder makes changed, nearly all by a card or two.

**The sideboard worklist (Part 4): empty.** Four of the five lists still lost to their own fifteen; each is fixed and now breaks even with never boarding.

| List | v1.9's fifteen against not boarding | The fix | Gain over v1.9's fifteen |
|---|---|---|---|
| Jund Ashen | −4.8 ± 1.9 | a guide: 2 Drana and 2 Daunting Terror for Typhoid Rats, no Phyrexian Purge | +6.0 ± 2.2 |
| Abzan Tokens | −2.9 ± 2.2 | `protect` Soul Warden; no Wrath of God | +4.2 ± 1.9 |
| Naya Warband | −3.5 ± 2.0 | a guide: 2 Flametongue Kavu for 2 Goblin Piker | +4.1 ± 1.9 |
| Nothing Dear's Tally | −2.8 ± 1.8 | `protect` Counterspell; no Aetherbolts | +2.6 ± 1.7 |
| Peasant Naya | −0.5 ± 1.9 | none needed | |

- `protect` (ADR-208) is built: `protect: { key: [cards] }` in a format's `lists.json`. It is the smaller tool: in three of the four the fault was mainly the card coming in, which it cannot see.
- The fixes were picked among several arms on the same two seeds, so the gains are a little flattered.

**The run of record (Part 5).** The average list moved 0.9 points. The only new leader is Jeskai's, a tie. Over 65 and ten clear of second, none new: Mardu Control in Mardu (11 clear), the Reaper in Temur (10.6), the Sower in Bant (13.3).

**Order Druid, watched** (from `/metrics`: prevalence; edge; lift, shrunk):

| Format | Order Druid | Flametongue Kavu | Clio |
|---|---|---|---|
| Nothing Sudden | 0.80; +12.7; +6.1 | 1.73; +2.7; +3.7 | 0.53; +6.3; +1.7 |
| Burnfallow | 0.75; +11.2; +5.0 | 0.62; +2.9; +1.1 | 0.94; −5.7; −3.6 |
| Nightbower | 0.25; +12.2; +1.8 | 0.58; +6.4; +2.9 | 0.42; −5.9; −1.8 |
| Hearthspire | 0.69; +2.6; +1.1 | 1.77; +1.7; +2.4 | 0.38; +0.3; +0.1 |
| Sultai | 0.67; +0.9; +0.3 | none | 2.25; +4.5; +7.8 |
| Volmaw | 0.43; +0.6; +0.1 | 1.00; +14.3; +9.5 | 1.64; +6.2; +7.9 |
| Naya | 0.31; −3.7; −0.4 | 1.62; −2.1; −2.7 | none |
| Bant | 0.33; −4.5; −0.5 | none | none |
| Jund | 0.36; −6.3; −0.8 | 2.18; +4.8; +7.9 | none |
| The Open | 0.20; −12.3; −0.8 | 1.45; +4.6; +5.3 | 1.15; +0.7; +0.6 |
| Temur | 0.67; −2.5; −0.8 | 2.58; +1.7; +3.5 | none |
| Bodies | 0.33; −18.9; −2.1 | 2.17; +3.9; +6.5 | 0.67; +12.9; +4.3 |

Its lists do best in Nothing Sudden, Burnfallow and Nightbower, and worst in Bodies and the Open.

**After the brief, with Chris (2026-12-31): five cards that reward one colour**, less firmly than the basic-land cycle. The record is the last section of `s80.md`.

| Card | | Its rule | Read in Burnfallow's mono lists |
|---|---|---|---|
| Marshal of the Pure | {W}{W}{W} 2/2, custom, tier 3 | R-142 | 257 wins of 480 in the place of Glorious Anthem, which makes 239 |
| Bribery | tier 3 | R-143 | 178 of 480 for two Control Magics, against 181: level |
| Nightmare | tier 2 | none new | 292 of 480 for two Dranas, against 299: level |
| Molten Tide | {R} instant, custom, tier 1 | R-145 | the Rabble has no use for it; in a big-mana red list 216 of 480, against Highland Ritual's 239 |
| Gaea's Touch | tier 1 | R-144 | 221 of 480 for Rancor, which makes 252 |

- Four of the five needed a pilot rule (books 214 to 217). The Marshal is in two registered lists (190); the other four are in none.

**Deviations**
1. **Bant's Thicket was fixed outside the brief's five lists.** v1.9 sided its Pacifism out and it fell 6.2 points; `protect` on Pacifism is +4.1 ± 2.1, and it is back at 47.4.
2. Volmaw's trials were half length (80 a pairing). Only the Reeve, which fell short of the bar, was re-read at full length: −0.6 ± 2.3, so its seed stays.
3. Lists over the field clause's line were put in their fields and reported, not held back; Chris has since ruled on them.
4. Eight formats kept their game ones from earlier pilot 213 runs, since game one reads no rating. One list of each was replayed first and matched.
5. Adopting v1.9 overwrote the Peasant run's header. The run was replayed, every row came back identical, and the header is restored.

## Live concerns
Numbers are kept; new ones start at 184. Owner in brackets: **I** the implementer, **P** the planner, **C** Chris.

*Session 80*
- **184 [P]** — **The forced-run line should be about 1,500 sightings, not 500.** The count stands in for the error, which is still 1.3 to 2 points of lift between 500 and 1,600. It would have caught five of the seven cards still swinging. Cost: 36 more cards, about 35 minutes on an 85-minute run. *My recommendation*: yes, at the next rebuild.
- **185 [P]** — **A rating rebuild can break a sideboard without a sign.** It moves which card is lowest, and so what is sided out. All 79 built lists were last read on v1.7, and only the worst seven since. The Thicket was caught because it fell six points; a list that fell two would not be. *My recommendation*: re-read every built list after each rebuild, one seed, then a second for those that lose.
- **186 [P]** — **The sweeper rule does not count tokens.** It brings a sweeper in when their small creatures are at least twice ours, counting creature cards alone. It cost Abzan Tokens 3.5 points. 23 other lists with eight or more token makers bring one in somewhere (named in `s80.md`, Part 4); some of those are right.
- **187 [P]** — **Daunting Terror is in all three of Nothing Weak's leaders**: a 3/3 for two that the rule lets in, where nearly every other two-drop is out. Not measured: no trial took it out.
- **188 [C]** — **The Stampede at Volmaw** loses to no built list. Kept by ruling; the first thing to re-read when the other seven are built.
- **189 [I]** — The Mox Jets nine built fifteens gained in v1.9 are never sided in: a wasted slot, not a loss.

*The five new cards*
- **190 [C]** — **The Marshal is in two lists, on his word** (2027-01-01): mono-white at Burnfallow for Glorious Anthem (+5.9 ± 1.2; table 56.6 to 61.8) and White Skies in Bant for Restoration Angel (+3.2 ± 1.5; table 47.1 to 50.0). The King's place at Burnfallow was worth +7.5, and he kept the King. Below the bar in Abzan's White Skies; not legal in Peasant. The other four new cards have no home and want a list built around them.
- **191 [P]** — **The rating has not seen them**, and Peasant's score lacks the three it may play (Nightmare, Molten Tide, Gaea's Touch). They read their tier's mean until the next rebuild.
- **192 [I]** — The pilot weighs the Marshal's block bonus once blocks are chosen, not while it chooses them, and it does not plan an attack around a Tide and a pump.

*The gates and the tables*
- **148 [C]** — First drafts for him to correct: Corona at Hearthspire, Gr Drakonyx at Burnfallow, Hydro Rock at Nightbower, Grixis Abyss at Volmaw. Bant Silt suits no gate in the pilot's hands.
- **172 [P]** — The Lord cost Mono-Black Removal its small-creature matchups in Peasant when adopted (S78). On the new table it is 50 against Naya and 30 against White Skies. Whether Naya is a defining matchup is still unruled.
- **137 [C]** — The Undertow and Sultai Mill have no main-deck answer to Order Druid that clears the bar (13 and 10 against Hydro Rock). Mill with three Commands for three Tidewalls is +8 there: a sideboard row if he wants it.
- **138 [I]** — A gate without a door is not in `CONSTRUCTED_FORMATS`; use `fieldFormat` to look a format up. Two are left, and the study control.
- **149 [I]** — `gate:seeds` depends on the order of `--lists`: the first named get first pick of the fill.
- **150 [I]** — Countersnake at Burnfallow is on four colours of basics; the repair does not cut a colour the rule has made unpayable.
- **76 [I]** — The pilot's ladder holds no ramp list and no counted-size creature.
- **82 [I]** — Jund Reaper once rose 14.4 with no edit; books and ratings explain half.
- **83 [I]** — The Minefield probe leaves 197 turns with a ramp card in hand and never castable.
- **85 [I]** — Eight three-colour legends still read their tier's mean in Limited. A forced build needs a three-colour mana rule first.
- **126 [I]** — The Druid audit's "stopped by" names the last spell cast before it left, so its attributions are approximate; the 30% is exact.
- **4 [I]** — The ritual audit's win rates (54%) do not match the grid's (36%); undiagnosed since S70.

*Sideboards*
- **15 [I]** — The Naya fifteen is the bare nine for the pilot.
- **49 [P]** — Nothing Dear's `large` threshold derives to 0 and is frozen at 2; Mardu Control's guide keys on it.
- **64 [I]** — Clutch Guard's gain in Emerald Snakes is mostly the out-rule.
- **67 [P]** — `landdeck` fires against eight Open lists, not three: any list with four High Grounds has it.
- **127 [I]** — The rating cut to forty takes Counterspell before Arcane Collector: the table puts most counterspells low.

*The pilot against Chris* (under ADR-214 none of these is scheduled; each waits for one of its three reasons)
- **29 [I]** — The reading list, gap in points of game rate (`analysis/s80/record/reading-list.md`, local): Bant Silt 59, the Depths 54, the Writ 50, the Kiln 48, WB Basilisk 48, the Sweep 46, Countersnake 44, then Mono-Black Midrange, the Sacred Minefield and Temur Control at 43.
- **1 [I]** — The pilot does not carry out his sideboard plans; the Pinnacle has no guide for that reason.
- **12, 14, 19, 24 [I]** — WB Basilisk, both Valakut lists, Lumen Clio and Earthrise play far below him.
- **51 [I]** — His Bodies Snakes' remaining habits: the Forerunner's tokens, Den of Vipers' timing, fewer blocks.
- **63 [I]** — Jeskai Sweepers decked itself in 23% of its games when last counted.
- **93, 98 [I]** — The pilot cannot play Bant Silt: it loses the defence, not the race. Unwritten from his games: milling before the first Whelkin, and the block with the only Silt Spirit.
- **102, 108, 112 [I]** — One sighting or a coin: Wrackroot's target when every line loses; a Kavu on a 1/1 over a 4/4; a sick Druid trading at 12 life.
- **106 [I]** — Savage Twister for one or two that kills more of ours than theirs (three sightings).
- **111 [I]** — Emerald Snakes chump-blocks Lumen with Birds of Paradise at 18 to 20 life.
- **167 [I]** — It casts any creature with an ability before combat and a plain one after, even when the ability does nothing; ADR-212's inert control corrects a probe for it.
- **174 [I]** — Grixis Abyss cast The Meathook Massacre for one onto an empty board on turn three. Not looked at.

*Cards*
- **161 [C]** — 312 cards could be in a Cube, 48 short of 360; 55 of them are prize-only. Which of those belong in it is his. Thin: colourless (14) and three-colour (10).
- **66 [C]** — Pool gaps for the Cube: mill beyond Silt Spirit, a white-black token payoff, control finishers outside the legends, two-drops outside the hybrid cycle, an answer to nonbasic lands and legends.
- **141 [C]** — Flash in Nothing Sudden stays legal: the planner's read, his call still open.
- **142 [C]** — The six Forest bodies in Bant Flash Snakes' fifteen: cast five times in 21 sideboarded games of his. Replacements to trial.
- **151 [C]** — Frontier Outpost has no home; a slower white list is the fair one to try.
- **156 [C]** — The UR Storm sixty is unregistered; it lives in the Caller's fuzz file.
- **17, 20 [C]** — Confession measured level with Sign in Blood; his play is the test.
- **33 [C]** — The pilot cannot make Correspondence good; its numbers are a floor.
- **34 [I]** — The pilot will not play a Mountain or Swamp to switch on Domain Pouncer.
- **36 [I]** — Bant Countersnake loses to Mono-Black Clio; no test guide recovered it.
- **38, 40 [I]** — Each-player recoil and Discontinuous Flash are priced flat; unmeasured.
- **90 [I]** — Order Druid never searches against a goldfish, so a goldfish understates its lists.
- **154 [I]** — No registered list holds Wash Out. `pnpm art:fetch` writes Scryfall scans for Nyxathid, which carries Chris's own art: leave them untracked.

*The code*
- **152 [I]** — `agents/granted-view.ts` mirrors the engine's scopes by hand and nothing checks that the two agree. A missing scope makes the pilot fire an ability blind.
- **159 [I]** — `modeChoice` still reads labels for most modal triggers, so a new modal card can be decided by a word in its label.
- **168 [I]** — Our frame cuts long rules text in the gallery and deck editor; the printed faces and the hover show it whole.
- **169 [I]** — Valakut and Arcane Collector were reported with blank art on the deployed site and load locally; nobody has looked since. Also left from the playtest package: automatic payment by the hand's colours, in the UI only.
- **180 [I]** — The four-stage Convocation test takes 103 of its 120 seconds alone. Run shards one and two together, then three by itself.

## Owed
**To Chris** (every ▶ that is his)
1. **Nightbower**: its five seeds built or cut, his choice which; then its door and an event of his own there.
2. **One event with Bant Flash Snakes in Nothing Sudden**, against the pilot that reads open mana (S79). What will be read from it: spells walked into Mystic Snake mana, the lesser spell first or a hold, and flash blockers.
3. **First drafts to correct**: the four lists in 148; the third Counterspell for Time Walk in Alpha Blue at Burnfallow; the working names *Dungrove Druids*, *Specters*, *Weenie* and *Forty-Card Mill*; the Pall and Countersnake at Hearthspire.
4. **His to build, as he means to**: the white-blue Whelkin and Silt Spirit list, for Nothing Weak; a slower white list for Frontier Outpost.
5. **Events that would teach most after that**: one with the King, the Lord or the Primal in a list of his; Peasant against White Skies; a list of his against the Rabble in each gate.
6. **Homes for the five new cards** (190), if he wants one of them in a list before the next rebuild.
7. **Rulings still open**: the prize-only cards in the Cube (161); the Command in Sultai Mill's fifteen (137); flash in Nothing Sudden (141); the Flash Snakes fifteen (142); the UR Storm sixty (156).

**From the planner**
- *To rule on*: the forced-run line at 1,500 (184); re-reading every built sideboard after a rebuild (185); whether the sweeper rule counts tokens (186); Mono-Black Removal's Naya matchup (172).
- *To bring Chris*: the capstone, phase three's open design, as a design note and not a brief; whether Daunting Terror is what Nothing Weak should be about (187); which seeds Volmaw needs built before a door.

**Next, in the implementer's view**: Nightbower's five seeds and its door, then every built sideboard re-read on v1.9 (185), since that is the one place this session's rebuild may have left a loss nobody has seen.

**Carried**: the remainder of the list audit (68 lists, by Session 76's count); a test that `granted-view` mirrors the engine's scopes (152); the three-colour forced build (85); Nothing Small and Half Ground; studies for Corontzasol and Abyssalume; a second playtest package, on a Constructed event.
