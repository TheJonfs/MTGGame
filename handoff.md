# Handoff — after Session 76 (2026-12-12)

*ADR-203: four sections and nothing else. The record is `docs/decision-updates/s76.md`; older sessions are in `s75.md`, `s74.md`, `s73.md` and `s72.md`. How to run: `docs/implementer-notes.md`, "How to run" and "Standing procedures".*

## State of the world
- **The game**: a rules engine, a world, a Convocation of fourteen formats with fields, and a pilot. Pool **326** cards (R-135 the last rule entry). `pnpm viewer` runs it; `pnpm test` is **1,444 passed, 2 skipped**, exit 0, no Errors line; the ladder is PASS and identical to pilot 193's log line for line.
- **The pilot is version 195.** Book 194: the attack planner reads the five legends' attack triggers. Book 195: an answer is spent on a creature whose window is closing (it leaves by its own tap ability, or the opponent's plan names it) while it cannot yet tap. Cast census 193 → 195: no flags.
- **Every table of record is pilot 195's** (2026-12-12; 100 game ones and 60 matches a pairing, seed 91; card-rating v1.7, not rebuilt). In matches: the Open — Emerald Snakes 73.8, Mardu Control 71.7; Sultai — Sultai Reeve 75.9, Hydro Rock 71.2; Grixis — the Rabble 71.6, Grixis Abyss 71.2; Temur — Reaper Control 75.8, Gr Drakonyx 59.5; Naya — Corona Midrange 63.1; Bant — Bant Sower 70.5, Bant Silt 30.9 (last); Bodies — Emerald Snakes 71.7; Nothing Dear — Emerald Snakes 68.8; Peasant — the Elder 66.4.
- **The five gates have fields and no door** (`formats.GATE_FIELD_IDS`; lists in `data/convocation/formats/<id>/`): Ranksmere (14 seeds) and Volmaw (14 seeds at forty) have tables of record; Hearthspire, Burnfallow and Nightbower have twelve seeds each and a smoke run. `open-no-power` is a study control (the Open less the Power). None is offered at the Convocation or in the single-match picker. Every seed is the builder's repair of a registered list (`pnpm gate:seeds`).
- **A deck rule may carry `maxCards`**: Volmaw is exactly forty at the Convocation and forty at most over the Journey's own minimum (Chris).
- **A fair list may carry a plan for its opponents** (`plan.for: "opponents"`, ADR-209): Hydro Rock's is the first. Its own pilot never reads it.
- **Chris's lists and the legends** are as in Session 75: Hydro Rock, Gr Drakonyx, Bant Silt, Corona Midrange, Grixis Abyss, Mono-Black Midrange. Sultai's Depths and Wurmspeaker changed this session (below); the Open's did not.
- **Not committed, not pushed.** Session 75 is committed (07b77259) and not pushed.

## This session
Session 76 (brief `docs/briefs/session-76-brief.md`). AI code moved: ladder run alone and logged (`analysis/s76/ladder-195.log`), cast census run (`analysis/s76/census/193-to-195.md`).
- **Part 0 — rulings taken**: the brief's defaults, with one change from Chris — Volmaw in the Journey keeps its minimum and takes a forty-card maximum.
- **Part 1 — the pilot.** Probes first (3,400 saved games on pilot 193): a legend was held back on 564 of 2,489 turns it could attack, nearly all priced at or under zero; 169 of 599 surviving Druids lived past a castable instant-speed answer, the holder passing 638 times (book 117's hold, book 115's flash timing). **Book 194** (+0.77 ± 0.18 over the six legend lists, paired, 13,800 games). **Book 195** (no Sultai list moves beyond its error but the Wurmspeaker, −1.2 ± 1.0). The three counts (104, 107, 110) are in the concerns; no book.
- **Part 2 — Hydro Rock's plan** (ADR-209): written, generated, read by the counter aim, the graveyard aim, sideboard rule 4 and book 195. Four arms against Sultai (60 matches a pairing): Hydro Rock 70.9 → 70.8 → 72.0 → 72.4. The pilot answers the Druid; the rate does not move (concern 128).
- **Part 3 — Sultai's answers, with Chris** (paired, 160 matches a pairing, two seeds where a row held): **the Depths, 3 Command of the Depths for Boomerang and two Temporal Springs, +2.5 ± 1.6 (against Hydro Rock +12.3 ± 5.9) — adopted. The Wurmspeaker, 4 Reaper's Forerunner for two Snarespinners and two Prey Upons, +2.3 ± 1.4 — adopted.** The Undertow and Sultai Mill: no swap adopted (concern 137).
- **Part 4 — `maxCards` and the gates**: the rule word, the builder's scaled cut, six seeded fields, Ranksmere against its control (concern 132), Volmaw's test (133), three smoke runs (134).
- **Part 5 — the run of record**: all fourteen formats and the two gates on pilot 195; `open:gen`; reference docs; the reading list refreshed.
- **Deviations**: (1) rule 4 capped at two answers for an opponent-facing plan (129). (2) A study control format, `open-no-power`, the brief did not ask for. (3) A combo list's plan is carried through the repair less its missing cards. (4) Two probe rows in Part 3 Chris did not ask for (the mill lists with their Control Magics kept); neither adopted. (5) No book for 104, 107 or 110. (6) The two adopted rows clear ADR-168 on its S58 wording only (136).

## Since Session 76

*(2026-12-14. Detail: `docs/decision-updates/s76.md`, "Since Session 76".)*

- **Nothing Sudden has a field and a door.** Chris chose it first of the eight pending Constructed formats, to test whether creatures with flash undo "no instants". It is in `FIELD_FORMAT_IDS` (the Convocation and the single-match picker offer it). Fifteen lists: fourteen seeds ported from no-Power sources by `pnpm gate:seeds`, and Chris's Bant Flash Snakes.
- **Every gate format bans the Power.** Chris's ruling: the twelve Power cards (`POWER_IDS`) are banned in Nothing Small, Nothing Sudden and Half Ground as in Bodies and Nothing Dear; legends stay legal, High Grounds one each. One const (`NO_POWER`) is now the base of all ten gate rules.
- **Chris's run: Bant Flash Snakes, 19–0 in matches, 38–2 in games** (event 944990). Four each of Mystic Snake, Restoration Angel and Reaper's Forerunner behind Order Druid; 23 Druid activations, 11 for Rampaging Baloths. Registered as `nothing-sudden:flashsnakes`, as he played it.
- **Books 196, 197, 198 — the pilot is 198.** Ladder gate PASS, cast census 195→198 no flags, 1,446 tests pass (exit 0).
  - **196 `xsink`** — Manaba taps that bought nothing. Four faults: {X}{X} priced as one X; an X spell's colours never checked; Snakes tapped toward Clutch Guard's *graveyard* ability while the Guard stood on the battlefield; a tap's colour checked against every Snake standing instead of the fewest taps that pay.
  - **197 `counterspread`** — a creature that already out-sizes every creature opposite takes no more of the Rage Cobra's counters; they build the next body. (All 79 triggers in his run went onto the pilot's largest creature; one Cobra reached 50/50 behind a deathtouch blocker.)
  - **198 `secondmain`** — with an attacker ready, a creature that cannot change this combat is cast in the second main phase; the attack is read with the held bodies standing. Chris asked for this: the pilot made 246 of 250 own-turn casts before combat.
- **Nothing Sudden's table of record (pilot 198, 100 game ones and 60 matches a pairing, seed 91)**, matches / game one: Emerald Snakes 67.6 / 63.5, Reaper Clio 67.1 / 62.4, **Bant Flash Snakes 64.5 / 58.9**, Dungrove Auras 63.3 / 58.4, Gr Drakonyx 59.9 / 57.7, Mardu Control 58.6 / 57.7, Wurmspeaker 48.2, Massocrafts 48.1, Mono-Black Midrange 44.2, Thicket 43.3, Stampede 41.5, Jund Dragons 39.6, Bant Countersnake 38.8, Rabble 38.2, Minefield 27.0. Flash Snakes loses only to Emerald Snakes (43%) and is level with Mardu Control (52%).
- **The other thirteen formats' tables are still on pilot 195.**

## Live concerns
Numbers are kept from the old handoff; the dead are dropped. Owner in brackets: **I** the implementer, **P** the planner, **C** Chris.

*The pilot against Chris (the reading list)*
- **29 [I]** — ADR-191's reading list, refreshed on pilot 195's tables (`analysis/s76/reading-list.md`, local; his game record less the pilot's game one): Bant Silt 57, the Depths 55, the Writ 50, the Kiln 48, the Sweep 45, Countersnake 44, WB Basilisk 44, Temur Control 42, the Minefield in Jeskai 40, BW Massacrats 40, Massocrafts 40, Mono-Black Midrange 38, Lumen Clio 37. Hydro Rock 27, Gr Drakonyx 31, Corona 18. The two books moved no list on it.
- **104 [P]** — removal at a body whose value is banked: **635 of 5,518 removal spells (12%) are aimed at a creature with its own ability on the stack**, 148 at a token of power one or less. Counted, no book (the brief: none unless plain). Whether 12% is a fault is the planner's: some of those are the right play (the body still attacks).
- **107, 110 [P]** — **one plain cause, no book written: the discard rule throws away the highest mana value first** (`lowestValueCard`). Temur Ramp's own discards are rare (once in 47 games); the Reeve list discards most (113 turns in 584 games — the Reeve 35 times, Control Magic 34). Seasoned Pyromancer discarded 331 times: Char 64, other removal 109, and 47 of those with a land in hand. A rule that reads the card's rating or the matchup in place of its cost is a behaviour change across every list; the planner's choice.
- **93 [I]** — the pilot cannot play Bant Silt. It loses the defence, not the race: 20 of 31 read losses had no mill. Book 184 was +3.0.
- **63 [I]** — Jeskai Sweepers decks itself in 23% of its games (Part 5's clock, read for ourselves).
- **98 [I]** — not written from the Bant Silt games: milling before the first Whelkin; the block with the only Silt Spirit; `untapSpellBonus` is an untested weight. Waits for Part 5.
- **102 [I]** — Wrackroot's target is a coin when every line loses. Minor.
- **12 [I]** — the pilot cannot play WB Basilisk (last in Peasant; his 11–3).
- **14, 19, 24 [I]** — both Valakut lists, Lumen Clio and Earthrise read far below him.
- **51 [I]** — his Bodies Snakes' remaining habits (the Forerunner's tokens, Den of Vipers' timing, fewer blocks).
- **1 [I]** — the pilot does not carry out his sideboard plans; the Pinnacle has no guide for that reason.
- **47 [P]** — Mystic Snake is never cast as a body at the end step; a trial of new behaviour if wanted.
- **106 [I]** — Savage Twister for one or two that kills more of ours than theirs (its own Manaba and two Elementals for one Flametongue Kavu in the bracket; twice more in the Swiss).
- **111 [I]** — Emerald Snakes chump-blocks Lumen (a 3/4 lifelinker) with Birds of Paradise at 18–20 life, four times in Chris's Corona finals, once on turn two. It loses a mana creature to stop 3 damage — and the life he would gain grows its own Rage Cobras.
- **112 [I]** — a summoning-sick Order Druid blocks and trades with a Flametongue Kavu at 12 life instead of living to search (Chris baited it; one sighting).
- **114 [C]** — Hydroilaur and Time Walk: **ruled as printed, with an audit** (S75 Part 0). The audit: the loop starts in 15% of Hydro Rock's Sultai games on pilot 193 and 14% in the Open, and wins nearly all of them; the field stops 30% of Druids before they untap. Order Druid stays a watch item.
- **118 [I]** — **the general rules side Order Druid out of the list built on it.** In every matchup Hydro Rock's own swaps were three or four Druids for Putrefy, Tendrils and the Archer, because the rating table (v1.7, pilot 177) has the Druid at 1.149, the lowest card in the sixty. Chris ruled the Druids stay: the list has a whole-plan guide (two Putrefy for Seedborn Muse and Mystic Snake, Tendrils for an Unearth), **+1.7 in matches over 1,320 an arm on two seeds — under ADR-168's bar, kept on his word**; the planner may want that exception written down. The guide is no better than no sideboarding (71.2 on seed 91), and the list still loses 4.5 after game one to the field's sideboards (the Writ, the Depths). The rating is the cause and is not rebuilt: any other list with Order Druid will be sided the same way. **A candidate rating built on pilot 193 after S75 (`card-rating-p193.json`, not adopted) leaves the Druid at 1.115 with Hydro Rock in its lists**: a rebuild is not the fix, and `protect` (ADR-208) or a guide is.
- **115 [C]** — Wrackroot holds a draw step: in the same run Chris put the Reeve list's Seraphina on top of its library in its upkeep for seven turns running; it drew and recast her each turn and saw no new card. Five mana a turn for a soft lock on a deck with one threat down. As printed; noted for the planner beside 114.
- **113 [C]** — his life gain is the field's answer to Corona: Rage Cobra took fourteen counters from one Sacred Helix in the match he lost. Counterplay as designed; noted, not a defect.
- **108 [I]** — Flametongue Kavu took a 1/1 Forerunner over a 4/4 Beast token or a Manaba. One sighting. Minor.
- **109 [C]** — *withdrawn as misplays, Chris's reading*: the Rabble attacking into three open mana and the Snake lists emptying their hands into Pyroclasm are the gamble an aggressive list has to take. What may be left: which creatures attack (the Chieftain beside its tokens is what makes a flashed Forerunner a blowout), and that a list whose bodies pay after dying (Clutch Guard, Seasoned Pyromancer) can overextend where a Manaba engine cannot — per-list knowledge, like concern 75. Nothing built.

*Session 76 — the pilot, Hydro Rock, the gates*
- **128 [P]** — **Hydro Rock is not held up by Druids the field failed to kill.** Books 194–195 and the plan halve the Druids that live past an instant-speed answer in hand (364 → 175), raise the share stopped from 28% to 34% and cut loop starts from 16% to 13% — and Hydro Rock's match rate does not move (70.9 → 72.4 ± 3.4 in the study; **71.2 in the table of record**). The brief's premise, that the field loses to its own sideboarding, is not what pilot 193 shows: the field already gained 4.5 after game one. What beats the field is the list, not the leak.
- **129 [P]** — **rule 4 brings two graveyard answers against an opponent-facing plan, not four** (a deviation). With four, the Reeve list's Walls all left for graveyard hate and its Doom Blades stayed in the fifteen. And five combo-only readings are **not** taken from a fair deck's plan (walls dead; spot removal out first; the `plan` guide shape; −2 on a counter at an unnamed spell; book 114's Forerunner hold). ADR-209 may want both written down.
- **130 [I]** — attack triggers still unread: `attackTriggerRead` knows the five legends' shapes only. The Warden, the Bailiff, Yuloke and Drakuseth attack on the old price. Book 194 was +0.77 ± 0.18 over the six legend lists (Gr Drakonyx +1.9, Grixis Abyss +1.6; Bant Silt 0.0).
- **131 [I]** — book 195's window is a tap-and-sacrifice ability, or a creature the opponent's plan names. The Jet Witch (the brief's other example) has no tap ability and is not covered. Across Sultai the book changes 69 of 6,600 games; the Wurmspeaker −1.2 ± 1.0 (its own Druids are answered now).
- **132 [P]** — **Ranksmere's rule is, in this pool, a ban on Flametongue Kavu**, and it does not lift Bant Silt (34 game one against 33 in the control; 36.4 against 33.1 in matches). It makes the Rabble the format: 74.2 in matches against 63.6, the only list over 65. Whelkin's list is last in Whelkin's gate.
- **133 [P]** — **Volmaw at forty, Chris's test**: three of the top six are mill lists (Sultai Mill first, 64.2 in matches); the play is worth 4.6 points against 0.7 at sixty (11 ± 8 in mill mirrors); 36% of games end by decking against 7%; and the mill lists win 50.2% against the rest — the Rabble (71), the Kindling (71), the Stampede (59), Gr Drakonyx (57.5) and Sultai Reeve (52.8) hold 50 or better. No list over 65. It is a mill format with answers, not a solved one; the play/draw gap is the new cost. Replaces 120.
- **134 [P]** — **the repair's mana.** The builder refills a removed Mox or Lotus with a spell, not a land, and reaches for the same few cards (Daunting Terror in eleven of twelve Hearthspire seeds, Correspondence in ten to twelve, Discontinuous Flash in eight to ten; Undermine into Hydro Rock; Correspondence into the Rabble). The three smoke fields play (the Rabble 69 and 71 in Hearthspire and Burnfallow; Nightbower flat, Corona 58), but these are seeds, not lists. The seeds follow the gates' rules as the brief ruled them.
- **135 [I]** — Nightbower's Pall carries a plan its singleton sixty no longer matches (two copies of a piece are asked); it plays as midrange. Hydro Rock's opponent-facing plan drops wherever Time Walk is banned.
- **136 [P]** — **which ADR-168?** The Depths (+2.5 ± 1.6) and the Wurmspeaker (+2.3 ± 1.4) clear S58's wording (estimate at least +2, lower bound positive) on two seeds pooled, and not S73a's strict reading (gain less error at least +2). Adopted on Chris's word.
- **137 [C]** — **the Undertow and Sultai Mill have no main-deck answer to a Druid that clears the bar.** Both need their Control Magics (−9.8 and −8.8 without them); Chris kept the Tome Scours and Essence Scatters. Sultai Mill with three Commands for three Tidewalls is +8 against Hydro Rock and +1.1 over the field — a sideboard row if wanted. They are 8% and 10% against Hydro Rock in matches.
- **138 [I]** — the gates' lists are fields without a door: a deck-rule picker or tool that lists formats by `CONSTRUCTED_FORMATS` will not see them, and one that lists by lists.json will. `fieldFormat` is the one lookup. A gate's seeds leaked into the Open's seat pool once they had recorded means (caught by six tests; closed in `FIELD_GROUPS`).
*Session 75 — the audit, what is left*
- **126 [I]** — the audit's "stopped by" is the opponent's last spell before the Druid left, so combat deaths are named after whatever was cast last. The 30% is exact; the attributions are approximate.
- **127 [I]** — the Volmaw study's bases: the builder's repair refills a Mox with a spell (the Writ at 20 lands in sixty), and the rating cut takes Counterspell before Arcane Collector — the rating table's view of counterspells, again (concern 92).

*The gate and the tables*
- **76 [I]** — the ladder holds no ramp list and no counted-size creature; books 174–175 passed it and moved eight lists (ADR-204, Part 2).
- **92 [I]** — the rating table is pilot 177's (v1.7); every table is now pilot 195's. A candidate on pilot 193 exists, not adopted. v1.8 is not scheduled (the brief).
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

*Cards*
- **89 [C]** — Order Druid makes six coloured pips no gate. Ruled a watch item: the Druid stays; the cards watched ahead of it are Flametongue Kavu, Clio and the Jet Witch.
- **90 [I]** — Order Druid never searches against a goldfish, so a goldfish understates its lists.
- **17, 20 [C]** — Confession measured level with Sign in Blood and is a power-shrink payoff beside Clio; his play is the test.
- **33 [C]** — the pilot cannot make Correspondence good; its numbers are a floor.
- **34 [I]** — the pilot will not play a Mountain or Swamp to switch on Domain Pouncer.
- **36 [I]** — Bant Countersnake loses to Mono-Black Clio 27–73; no test guide recovered it.
- **38, 40 [I]** — each-player recoil and Discontinuous Flash are priced flat; unmeasured.
- **66 [C]** — pool gaps seen in the slot pass, for the Cube (326 of 360): mill beyond Silt Spirit; a white-black token payoff; control finishers outside the legends; two-drops outside the hybrid cycle; an answer to nonbasic lands and legends.

**139. The pilot does not read the opponent's open mana.** *(new, post-S76; Chris's Bant Flash Snakes run)* Two readers of the 33 Swiss games listed about twenty spells cast one a turn into untapped Mystic Snake mana (or into Restoration Angel blinking a Snake already out), and several small creatures sent into open mana with the Sower's Sphinx ability on the table. Nothing in the block or cast logic prices what the opponent's untapped mana and known flash cards can do. This is larger than book 198 and is the other half of the same complaint. *Planner: scope it as its own piece — a probe first (ADR-167) of how often a cast or attack walks into a flash play the opponent's list and mana allow.*

**140. Book 198 cannot be measured by the tables.** *(new)* The pilot's own blocks do not read the attacker's hand or mana, so holding a creature to the second main phase changes nothing AI-against-AI; the ladder and census show only that it does no harm. Its worth is against Chris. It is also narrow on purpose: creatures only, and not one whose cost needs a creature's mana, so in Snake decks most casts still come first (about a quarter of attack-turn casts moved in a 42-game check). Sorceries that do not touch the board (Harmonize) are not held. *Planner: rule on whether to widen it.*

**141. Flash creatures in Nothing Sudden — the evidence so far.** *(new; Chris's question)* In his hands the list went 38–2; in the pilot's it is third of fifteen at 64.5, behind two lists with no counter-magic, and the best flash deck is not the best deck. The gap is the usual one (concern 104). Bant Countersnake's seed (38.8) is a rough repair and says nothing. *Chris: whether to extend the rule to flash is his call; the table alone does not make the case for a ban.*

**142. The six Forest bodies in Bant Flash Snakes' fifteen.** *(new; Chris's own doubt)* Dungrove Elder, Gaean Wurm and Pelakka Wurm were cast five times in 21 sideboarded games of his run; Terrain Collapse 7, Control Magic 5, Tormod's Crypt 3. The list has no guide. *Chris: replacements to trial, under ADR-168.*

## Owed
- **To the planner**: 128 (what, if anything, should lower Hydro Rock, now that the Druid is answered); 129 (ADR-209's reach); 107/110 (the discard rule); 104; 132 (Ranksmere's rule as a Kavu ban that crowns the Rabble); 133 (Volmaw's play/draw gap); 134 (the repair's mana) before the three smoke fields are tuned or recorded; 136 (which bar).
- **To Chris**: 137 — whether Sultai Mill takes the Command as a sideboard row; and his own play of a Volmaw forty if he wants the test in his hands.
- **Carried**: card-rating v1.8 when the planner schedules it (every table is now on one pilot); the second seed on the S74 sideboard worklist (75); `protect` (ADR-208) when a list needs it (118); attack triggers beyond the legends (130).
- **Not this session**: studies for Corontzasol and Abyssalume; the other gate formats (Nothing Small, Nothing Sudden, Half Ground); the mono-colour cycle's design; the three existing High Ground formats still to seed.
