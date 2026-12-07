# Handoff — after Session 74 (2026-12-05)

*ADR-203: four sections and nothing else. The record is `docs/decision-updates/s74.md`; older sessions are in `s72.md` and `s73.md` (each ends with the old handoff's text, moved there whole). How to run: `docs/implementer-notes.md`, "How to run".*

## State of the world
- **The game**: a rules engine, a world, a Convocation of fourteen formats with fields, and a pilot. Pool **326** cards (R-135 the last rule entry). `pnpm viewer` runs it; `pnpm test` is **1,421 passed, 2 skipped**; the ladder is PASS and has not moved since book 177.
- **The pilot is version 190** (the highest book). Books 178–187 came from Chris's games since S73a: the five legends' modes; Whelkin's untap; end-step taps; Manaba's mana, a fight's target and the Cobra trick. Books 188–190 are this session's (the decking clock; two rules that change play and no win rate, kept by Chris).
- **What is recorded on which pilot**: every format's tables are pilot **190**'s (re-recorded 2026-12-05; 100 game ones, 60 matches a pairing, seed 91). Card-rating v1.7 is still pilot **177**'s and was not rebuilt.
- **The tops, as recorded**: the Open — Emerald Snakes 73.4, Mardu Control 71.7; Peasant — Dungrove Auras 66.4, White Skies 64.5; Bodies — Emerald Snakes 71.9, Reaper Clio 68.0; Nothing Dear — Emerald Snakes 68.6, the Minefield 65.1; Bant — Bant Sower 71.1. Five-colour lists are mid-table in the pilot's hands; Peasant is led by mono-coloured lists.
- **Chris's lists registered since S73a**: Bant Silt (Bant; his 16–1; the pilot's 30.5 in matches, last of twelve) and Mono-Black Midrange (Bodies; registered this session; his 14–3; the pilot's 40.8 in matches, ninth of twelve). After the brief's parts: **Gr Drakonyx** (Temur; his 16–0 and the Umbel, 38–6 in games; the pilot's **56.1** in matches, fifth of twelve, 51.5 in game one). Temur's tables were re-run with twelve lists (pilot 190, seed 91); its top is Temur Snakes 76.1. **Grixis Abyss** (Grixis; his 16–3 in matches and the Umbel; with his two changes after the run the pilot's **69.0**, 59.7 in game one); Grixis re-run with fourteen lists, the Rabble 72.1.
- **The five High Ground legends** (Hydroilaur, Drakonyx, Whelkin, Corontzasol, Abyssalume) are in the pool as printed, prizeOnly, each with a book. Two lists of record play one: Gr Drakonyx in Temur and Grixis Abyss in Grixis (Chris's rulings, after the brief).
- **A bracket match plays on until a seat has two wins**; a Swiss match may end drawn.

## This session
Brief: `docs/briefs/session-74-brief.md`. By its parts:
- **Part 0 — rulings and ADRs: done.** ADR-202 to 205 and the amendments to 199 and 201 are written into `s74.md` (the planner's briefs were their only copy). Chris's ten answers before the session are there too.
- **Part 1 — this handoff: done.** *What moved where*: the S72 parts of the old handoff (done, deviations, concerns 1–58, registry list, suggestions) to the end of `s72.md`; its state, the S73, S73a and later sections (concerns 59–103 inside them) and the test status to the end of `s73.md`; the how-to-run block to `implementer-notes.md`. `s74.md` has a table of every concern number and where it went.
- **Mono-Black Midrange registered in Bodies** (Chris's answer 2).
- **Part 6 — the basics census: done** (`analysis/s74/basics-census.md`, 174 lists). Four basics of one type is a mono-colour gate as the field stands: a two-colour list has it by turn six in 4.5% of goldfish games, a one-colour list in 43% (30% by turn four). Two basics is open to two-colour lists mainly in green and red. White and blue are thin: three lists reach four Plains by turn six, none four Islands. Three-colour lists average 1.2 basics of their best type. No list was rebuilt to price the trade.
- **Part 4 — read, not applied.** The eight-card threshold flags ten of S73a's thirty-two rule swaps in 27 planner lists, more than the brief names: beside the Chancel, the three Eddies and Sultai Mill's Nightbower, it reverts Abzan Tokens' Nightbower (four green cards) and Hearthspire in the three Warband ports (four white cards). Five lists hold two grounds (Abzan Warden, Grixis Clio, the Chancel, Sultai Reeve, Sultai Mill). **Chris holds amendment (a)**: a ground is mostly upside over the land it replaces, so the test may be mana made in both colours, not cards cast. The ten are measured as paired rows in the batch and the rows guide the principle; nothing is reverted before that. He agrees the grounds are unequal (Burnfallow wants basics put into play; Shevelport's targets are mostly Black Lotus and the Meathook Massacre).
- **Part 2 — the gate: built, not run.** The ladder prints the Wurmspeaker and Dungrove Auras against themselves, report only. `pnpm cast-census` counts, for eighteen fixed lists, each card's uses per game in which the engine offered it (casts, land plays, abilities), and flags a fall of a third against another pilot. An older pilot is its agent code from git beside today's engine and lists. A smoke run already shows the Elder at 0.19 casts a game on pilot 176 against 1.63 now. Eighteen lists agreed with Chris (his additions: Reaper Clio and Bant Silt), then the Levy; `analysis/s74/batch1.sh` is the first batch (ladder, census on pilots 176, 177 and 187, Part 4's ten rows).
- **Part 4, amendments (c) and (d): no list changes.** Wrackroot's only rule swap is Sultai Mill's, kept by its row; UR Pyroclasm Control never held the Court (trialled, not adopted).
- **Batch one, read:**
  - *The ladder on pilot 187*: PASS. The new lists against the sane agent: the Wurmspeaker 87 and 88 by seat, Dungrove Auras 87 and 81.5 (report only).
  - *The census's proof* (pilot 176 read against 177): **seven flags** — Evolving Wilds −99%, Earthrise −89%, Dungrove Elder −84%, Thawing Glaciers −63% and −36%, Burnfallow −62%, the Observatory −49%. Of the brief's four: the Elder and Evolving Wilds flag; **Rampant Growth cannot** (no active list plays it); **Wood Elves did not move** (1.32 against 1.35), unexplained against S73a's probe.
  - *Pilot 177 against 187*: **no flag — the rating table stands.** Two intended rises from book 184 (Library of Alexandria, Birds of Paradise's granted mill).
  - *The ten ground rows*: **taking the ground out costs every list, clear of error — from −2.0 (Sultai Mill's Nightbower) to −10.4 (Jeskai's Warband, four white cards).** **Chris's ruling: the eight-card threshold (ADR-201 amendment (a)) is dropped and every ground stays.** Chris's reading holds for the three rule grounds and Wrackroot in Sultai Mill.
- **Deviations so far**: the census set is nineteen (the Levy added after the first run so that a list plays Evolving Wilds); a flag needs ten uses in the reference run; the proof is read 177 → 176.
- **Part 4, amendment (b): all five two-ground lists keep both.** Both against neither, each loses clear of error: Abzan Warden −13.4 ± 1.8, the Chancel −6.8 ± 1.4, Sultai Reeve −6.2 ± 1.6, Grixis Clio −5.5 ± 1.5, Sultai Mill −4.8 ± 1.5. **Part 4 in sum changes no list in any format.**
- **Part 3 — all 79 lists measured** (ten on pilot 187, 69 on pilot 190; `analysis/s74/side-pool.md`). Sideboarding is worth **+0.9 ± 0.3** match points to the average list. **The worklist is seven lists** losing two or more to their own fifteen: Abzan Tokens −4.3 ± 3.9, Naya Warband −4.0 ± 3.4, Jund Ashen −3.7 ± 2.7, Nothing Dear's Tally −3.5 ± 2.8 (those four clear of error), Jund Wurmspeaker −2.5, Mardu BR Removal −2.1, Peasant Naya −2.0 (inside it). All one seed and under five, so none is a finding yet (ADR-202). Sultai Auras' −10.2 was rating v1.6 and is +0.2 ± 3.2 now. **The four-of floor fails the bar and is not adopted**: −0.6 ± 0.3 against today's sideboarding over the 71 lists it touches, +0.5 ± 1.2 on the worklist, −1.9 ± 0.7 on the 21 lists that sideboard well. Its effect is real and of both signs by list (Peasant Rabble +6.8 ± 3.2, Nothing Dear's Tally +3.3 ± 2.6; Peasant UR Control −7.6 ± 2.8, Peasant Tokens −6.7 ± 2.8): a count of copies does not tell a list's engine from its dead removal. The line the data draws is per list — a protected-cards field, or guide rows at the pairings where the loss sits. Not built; the planner's call.
- **Part 5 — three books, pilot 190; ladder PASS and census clean at 188 and at 190.**
  - *188 `deckclock`* ships: no voluntary draw that leaves our library under ten cards. Jeskai Sweepers +4.1 ± 0.9 (its decked losses 326 → 225 in 2,200; the Tallyflame Court was drawing its last cards), Jeskai Locks +1.1 ± 0.5. Its other half (survive when the opponent has two cards left) changes no game in 11,000; concern 96 as written closes as rare.
  - *189 `tapholds`* (an attacker pays for the tap mill it gives up) and *190 `ownturnbounce`* (Wrackroot in our own main phase with mana to spare): both fire (Wrackroot 1.37 → 2.19 uses a game in Bant Silt against Chris's 3.0; attack turns down a fifth in Sultai Mill) and **neither moves a win rate** (190 pooled +0.09 ± 0.16 over ten lists; 189 Bant Silt −0.1 ± 0.4, Sultai Mill +0.8 ± 0.6). **Chris rules both stay on** (2026-12-04).
  - Probes: with a Silt Spirit out the pilot attacked on 26% of its turns, Chris on 12% and with Whelkin only; Chris used Wrackroot 18 times of 21 in his own main phase.
  - Bant Silt in the pilot's hands is still 37%.
- **Part 7 — the re-record, done.** Fourteen formats on pilot 190, recorded; `open:gen`, the reference pages and sub-tables rebuilt; `analysis/s74/record-diff.md` has every list against its old row. The field barely moved (173 lists, mean +0.1 in matches, sd 1.4). The moves past noise: Bodies' Reaper Clio +8.0 and Mardu Control −3.6 (a twelfth list joined that field), Bant Silt +5.7, Jeskai Sweepers +5.5 (book 188), Jeskai Locks −3.1 (not explained; one seed). The reading list is read from his logs (concern 29). The audit's remainder is restated lowest first in `analysis/s74/audit-remainder.md`: Grixis's Undertow 24.2, Temur's Tally 27.3, Peasant's UR Control 28.3, Grixis's Barrow 28.5, Jund's Kindling 33.2, Mardu's BR Removal 35.8, Jeskai's Tally 36.0, Bodies' Aerie 37.1.

- **After the brief — Chris's Gr Drakonyx run, read and registered** (`s74.md`, last section). Thirty games read: one missed lethal of his, the AI's repeatable misplays (concerns 104–109). Registered in Temur with one Forest become a sixth Mountain, his fifteen, and a guide read from his swaps. His three questions, paired on two seeds (4,400 games each): **a second Baloths for the fourth Drakonyx −0.8 ± 0.6; for the Pelakka Wurm −0.8 ± 0.7; the sixth Mountain 0.0 ± 0.7** — the list stays as registered. The guide measures level with the general rules (56.1 both).
- **A "download this run" button on the Convocation door** (Chris): the file his console script wrote, named by the run's format and record (`runExport`).
- **A rules bug fixed after the brief (Chris's report)**: the opponent's Control Magic on a creature he had taken with Correspondence did nothing. R-087's logged simplification (a resolved control effect always outranks an Aura) was harmless while every resolved steal ended with the turn; R-126's indefinite exchange made it permanent. The control layer now applies Auras and resolved effects in one timestamp order (CR 613.7); an attached permanent carries `attachedAt`. Fixtures both ways. *For the planner to check*: the Aura's stamp is taken at attachment (613.7e as the implementer recalls it — not re-read against the CR this session).
- **Five duals re-illustrated (Chris)**: Badlands, Bayou, Plateau, Savannah, Scrubland — new art crops and printed faces, ledgered.
- **After the brief — Chris's Grixis Abyssalume run, read and registered** (`s74.md`, last sections): thirty games read, three match losses (the Rabble twice, the Writ). As he played it the pilot had it at 52.0, sixth. **His two changes: the Odiles become Flametongue Kavus (game one 51.4 → 59.7) and a guide written from his swaps (matches 63.9 without it, 68.8 with it).** The guide's Clio plan is the gain (Mono-Black Clio 44 → 55, Grixis Clio 43 → 50 of all games); its small-or-wide plan reads worse than no guide against the Rabble (49 against 55) and the Kindling (71 against 76) on about 150 games each. **Probed and dropped**: the row that took Abyssalume out for Protocol against small or wide decks cost 3.3 ± 3.2 in matches (1,600 an arm, two seeds; the Rabble 46.2 → 53.5 without it). The guide as recorded keeps Abyssalume in; the table of record has the list at 69.0. Protocol is the field's answer to it (cast on his creatures 13 times; nearly everything in the list has 2 power or less). The export button now keeps the event's rounds after leaving.

## Live concerns
Numbers are kept from the old handoff; the dead are dropped. Owner in brackets: **I** the implementer, **P** the planner, **C** Chris.

*The pilot against Chris (the reading list)*
- **29 [I]** — ADR-191's reading list, now read from his logs (`analysis/s74/reading-list.md`; his game record less the pilot's game one): Bant Silt 57, the Depths 55, the Writ 50, the Kiln 48, the Sweep 45, Countersnake 44, WB Basilisk 44, Temur Control 42, the Minefield in Jeskai 41, BW Massacrats 40, Mono-Black Midrange 38, Lumen Clio 37, Massocrafts 36. The Minefield in the Open is 32 over three runs, not S73's 48. A log is matched to the nearest registered sixty, so an early build counts for the list as registered.
- **93 [I]** — the pilot cannot play Bant Silt. It loses the defence, not the race: 20 of 31 read losses had no mill. Book 184 was +3.0.
- **94 [P]** — it attacks out of a wall deck: book 189 written and kept (Chris), neutral in the tables. Close?
- **95 [P]** — Wrackroot on our own turn: book 190 written and kept (Chris), uses up by half, neutral in the tables. Close?
- **96 [P]** — the decking clock: our own library fixed (book 188, Sweepers +4.1); surviving to the opponent's decking measured as rare. Close?
- **63 [I]** — Jeskai Sweepers decks itself in 23% of its games (Part 5's clock, read for ourselves).
- **98 [I]** — not written from the Bant Silt games: milling before the first Whelkin; the block with the only Silt Spirit; `untapSpellBonus` is an untested weight. Waits for Part 5.
- **102 [I]** — Wrackroot's target is a coin when every line loses. Minor.
- **12 [I]** — the pilot cannot play WB Basilisk (last in Peasant; his 11–3).
- **14, 19, 24 [I]** — both Valakut lists, Lumen Clio and Earthrise read far below him.
- **51 [I]** — his Bodies Snakes' remaining habits (the Forerunner's tokens, Den of Vipers' timing, fewer blocks).
- **1 [I]** — the pilot does not carry out his sideboard plans; the Pinnacle has no guide for that reason.
- **47 [P]** — Mystic Snake is never cast as a body at the end step; a trial of new behaviour if wanted.
- **104 [I]** — removal spent on a body whose value is already banked (Chris's Gr Drakonyx run, 30 games read): Lightning Bolt on a Reaper's Forerunner with its trigger on the stack (twice), Char on a 1/1 Burnfallow Exuberant in response to its land search, a Bolt on a Snake token in his upkeep. A probe first (ADR-167).
- **105 [I]** — a Forerunner's fight aimed at an untapped Order Druid whose controller has green open: he sacrifices in response and the fight does nothing. One sighting; the rule would be "not at a creature that can leave by its own ability".
- **106 [I]** — Savage Twister for one or two that kills more of ours than theirs (its own Manaba and two Elementals for one Flametongue Kavu in the bracket; twice more in the Swiss).
- **107 [I]** — Temur Ramp draws instead of deploying: Harmonize, then a Penumbra Wurm and a Baloths discarded to hand size; it died three times holding five to seven cards, and cast two Harmonizes at 3 life.
- **110 [I]** — Seasoned Pyromancer discards Char (two in one game, one in each of two more, in Chris's Grixis run) against a deck whose best cards are Clio and Drana; and a Char on a 1/1 Faerie token (104's family). A probe first.
- **108 [I]** — Flametongue Kavu took a 1/1 Forerunner over a 4/4 Beast token or a Manaba. One sighting. Minor.
- **109 [C]** — *withdrawn as misplays, Chris's reading*: the Rabble attacking into three open mana and the Snake lists emptying their hands into Pyroclasm are the gamble an aggressive list has to take. What may be left: which creatures attack (the Chieftain beside its tokens is what makes a flashed Forerunner a blowout), and that a list whose bodies pay after dying (Clutch Guard, Seasoned Pyromancer) can overextend where a Manaba engine cannot — per-list knowledge, like concern 75. Nothing built.

*The gate and the tables*
- **76 [I]** — the ladder holds no ramp list and no counted-size creature; books 174–175 passed it and moved eight lists (ADR-204, Part 2).
- **92 [I]** — the rating table is pilot 177's; ADR-150 will not pool its runs with new ones. Part 2's census decides whether it stands.
- **99 [I]** — Bant's tables are pilot 183's; Bant Silt has no guide and an archetype (control) the implementer chose; Corontzasol and Abyssalume have books and no study.
- **91 [P]** — a table now holds a legend: Gr Drakonyx is in Temur's by Chris's ruling after the brief (the brief: none is added this session). The planner's call whether it stays in the field's seat draw; no legend has a measured rating row.
- **85 [I]** — eight three-colour legends still read their tier's mean in Limited (under 500 forced sightings).
- **84 [I]** — Lightning Bolt's Limited number is back at 2.27; which change returned it is not traced.
- **82 [I]** — Jund Reaper rose 14.4 with no edit; books and ratings explain half.
- **83 [I]** — the Minefield probe leaves 197 turns with a ramp card in hand and never castable.
- **4 [I]** — the ritual audit's win rates (54%) do not match the grid's (36%); undiagnosed since S70.

*Sideboards*
- **75 [P]** — a built fifteen can side out the list's own best card. All 79 lists measured: seven lose two or more to their fifteen (four clear of error, one seed); the four-of floor costs the field −0.6 ± 0.3 and is not adopted. Whether a per-list protected-cards field or pairing guide rows replace ADR-205's four-of line is the planner's; a second seed on the worklist is owed first.
- **64 [I]** — Clutch Guard's gain in Emerald Snakes is mostly the out-rule (game one +2.1, later games +9.1).
- **15 [I]** — the Naya fifteen is the bare nine for the pilot.
- **67 [P]** — `landdeck` fires against eight Open lists, not three: any list with four High Grounds has it.
- **49 [P]** — Nothing Dear's `large` threshold derives to 0 and is frozen at 2; Mardu Control's guide keys on it.

*The grounds (ADR-201; Part 4 applies the amendments)*
- **77 [I]** — no threshold for a splash. **78 [I]** — five lists took two grounds, never measured together. **79 [I]** — Wrackroot's place rests on +2.06. **80 [I]** — the Court costs UR Pyroclasm Control a pairing by twenty.

*Cards*
- **89 [C]** — Order Druid makes six coloured pips no gate. Ruled a watch item: the Druid stays; the cards watched ahead of it are Flametongue Kavu, Clio and the Jet Witch.
- **90 [I]** — Order Druid never searches against a goldfish, so a goldfish understates its lists.
- **17, 20 [C]** — Confession measured level with Sign in Blood and is a power-shrink payoff beside Clio; his play is the test.
- **33 [C]** — the pilot cannot make Correspondence good; its numbers are a floor.
- **34 [I]** — the pilot will not play a Mountain or Swamp to switch on Domain Pouncer.
- **36 [I]** — Bant Countersnake loses to Mono-Black Clio 27–73; no test guide recovered it.
- **38, 40 [I]** — each-player recoil and Discontinuous Flash are priced flat; unmeasured.
- **66 [C]** — pool gaps seen in the slot pass, for the Cube (326 of 360): mill beyond Silt Spirit; a white-black token payoff; control finishers outside the legends; two-drops outside the hybrid cycle; an answer to nonbasic lands and legends.

## Owed
- **This session**: nothing of the brief. A second seed on Part 3's seven worklist lists and the six the floor helps (about 25 minutes), if the worklist is to be acted on.
- **To Chris**: his lists and ports that still lack a rule ground (Volmaw 15, Nightbower 15, Hearthspire 8; `npx tsx analysis/s73/grounds-worklist.mts`); whether Mono-Black Midrange stays now Bodies' table has it ninth of twelve at 40.8.
- **To the planner**: whether a legend list stays in a table of record (concern 91); concerns 104–108 as candidates for books; the basics cycle's numbers (Part 6); the audit's remainder (68 lists in today's fields; the audit's own count of 69 names 70), rows next session; whether the card rating is rebuilt on pilot 190.
- **Not this session**: studies for Corontzasol and Abyssalume; the other gate formats (Nothing Small, Nothing Sudden, Half Ground); the mono-colour cycle's design.
