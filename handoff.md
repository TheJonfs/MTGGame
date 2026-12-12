# Handoff — after Session 75 (2026-12-11)

*ADR-203: four sections and nothing else. The record is `docs/decision-updates/s75.md` (and `s74.md` for the session before, which ends with the handoff as it stood); older sessions are in `s72.md` and `s73.md` (each ends with the old handoff's text, moved there whole). How to run: `docs/implementer-notes.md`, "How to run".*

## State of the world
- **The game**: a rules engine, a world, a Convocation of fourteen formats with fields, and a pilot. Pool **326** cards (R-135 the last rule entry). `pnpm viewer` runs it; `pnpm test` is **1,438 passed, 2 skipped**, exit 0; the ladder is PASS and has not moved since book 177.
- **The pilot is version 193** (the highest book; 191–193 are after the brief — a five with no land and no Mox goes back; a permanent never taps for mana toward its own tap ability; under the legend rule the copy whose enter trigger has it fight is the one kept). Books 178–187 came from Chris's games since S73a: the five legends' modes; Whelkin's untap; end-step taps; Manaba's mana, a fight's target and the Cobra trick. Books 188–190 are Session 74's (the decking clock; two rules that change play and no win rate, kept by Chris).
- **What is recorded on which pilot**: Sultai's tables are pilot **193**'s (twelve lists, 2026-12-11; Sultai Reeve 76.1, Hydro Rock 70.9); Naya's are pilot **191**'s (thirteen lists, 2026-12-09); every other format's are pilot **190**'s (re-recorded 2026-12-05; 100 game ones, 60 matches a pairing, seed 91). Card-rating v1.7 is still pilot **177**'s and was not rebuilt.
- **The tops, as recorded**: the Open — Emerald Snakes 73.4, Mardu Control 71.7; Peasant — Dungrove Auras 66.4, White Skies 64.5; Bodies — Emerald Snakes 71.9, Reaper Clio 68.0; Nothing Dear — Emerald Snakes 68.6, the Minefield 65.1; Bant — Bant Sower 71.1. Five-colour lists are mid-table in the pilot's hands; Peasant is led by mono-coloured lists.
- **Chris's lists registered since S73a**: Bant Silt (Bant; his 16–1; the pilot's 30.5 in matches, last of twelve) and Mono-Black Midrange (Bodies; registered this session; his 14–3; the pilot's 40.8 in matches, ninth of twelve). After the brief's parts: **Gr Drakonyx** (Temur; his 16–0 and the Umbel, 38–6 in games; the pilot's **56.1** in matches, fifth of twelve, 51.5 in game one). Temur's tables were re-run with twelve lists (pilot 190, seed 91); its top is Temur Snakes 76.1. **Grixis Abyss** (Grixis; his 16–3 in matches and the Umbel; with his two changes after the run the pilot's **69.0**, 59.7 in game one); Grixis re-run with fourteen lists, the Rabble 72.1.
- **The five High Ground legends** (Hydroilaur, Drakonyx, Whelkin, Corontzasol, Abyssalume) are in the pool as printed, prizeOnly, each with a book and each inside a list Chris registered (ADR-206): Hydro Rock (Sultai), Gr Drakonyx (Temur), Bant Silt (Bant), Corona Midrange (Naya), Grixis Abyss (Grixis). **Phase three's five gates exist as draft rules only** (`formats.PHASE_THREE_DRAFTS`; the census is `docs/reference/phase-three-formats-census.md`): no field, no door, nothing in the Journey.
- **A bracket match plays on until a seat has two wins**; a Swiss match may end drawn.

## This session
Session 75 (brief `docs/briefs/session-75-brief.md`): the rule words for five draft gates, their census, and the Druid audit. No AI code moved (no ladder, no cast census); no table of record re-run; no list edited.
- **Part 0**: CR 613.7e read in the CR of 2026-11-06 — "An Aura, Equipment, or Fortification receives a new timestamp each time it becomes attached to an object or player." It is what the S74 control-layer fix assumed.
- **Parts 1 and 2 — the rule words** (`world/src/legality.ts`): `copiesByTier {1,2,3,R}` (a prize-only card reads as R; basics exempt), `landsWithin` (the nonbasic lands allowed, by id), `creatureShape: "powerAtMostToughness"`, and the existing `minCards` for Volmaw's forty (Chris: no new `minDeck`). **One function, `copyLimit`, now reads every cap** (four copies, restricted, singleton, tier — the lowest wins), and the check, the builder, the repair, both sideboard paths, the seventy-five check and the deck screen's legal pool read it. `singleton` is kept beside `{1,1,1,1}`. Peasant could be written `{4,4,0,0}` (tested equal; not migrated). The five drafts are `formats.PHASE_THREE_DRAFTS`, on no door. Eleven tests (`s75-rule-words.test.ts`).
- **Part 3 — the census** (`docs/reference/phase-three-formats-census.md`; `pnpm grounds:census`), on the Convocation's reading, 286 cards and 119 distinct registered sixties:
  - **Burnfallow** (basics and High Grounds): 258 legal; 7 lists untouched by the rule, median distance 12. Only basics carry a land type. Valakut out. The Library is out of the Journey's reading too.
  - **Ranksmere** (no power above toughness): **19 of 158 creatures leave** — fewer than the rule sounds, as the planner expected; 42 lists untouched, median 4. Flametongue Kavu is the card it takes (51 lists).
  - **Nightbower** (one of each): every card legal, no list untouched, median 33. **The Time Walk loop cannot be assembled in the Convocation's reading** (Time Walk is the Power) **and can in the Journey's**, on one copy of each piece.
  - **Hearthspire** (4/3/2/1): median 15. **582 of the 1,062 R copies it takes are lands** — an original dual is tier R (concern 119).
  - **Volmaw** (forty cards): no list changes. The study: **a mill list beats a pilot's forty 62.8% of the time and its sixty 33.1%**; a forty-card deck alone is worth nothing (+0.1 outside control mirrors) and is decked in stalls.
  - The guardians' lists with the Power out: Bant Silt and Grixis Abyss legal; Gr Drakonyx 12 by the rule (its lands and Valakut); Corona Midrange 13; **Hydro Rock 29 under singleton, and without Time Walk and Demonic Tutor it has no loop**.
- **Part 4 — the Druid audit** (Sultai; `docs/decision-updates/s75.md` has the tables):
  - **The count**: no list holds nothing in (a) through (c), so the worklist as worded is empty. The Undertow and Sultai Mill have no answer to a resolved Druid; the Wurmspeaker has two Prey Upon.
  - **The pilot's use**, 539 saved games: **30% of Order Druids are countered or dead before they untap** (the Writ 49%, the Eddy 48%, the Reeve 45%, the Barrow 44%; Massocrafts 14%). In 128 of the 434 that lived the opponent held an instant-speed answer uncast (concern 123).
  - **Rule 4 never fires on Hydro Rock** (no plan; five graveyard cards against a threshold of eight), and the field's sideboarding takes Counterspells **out** against it (concern 124).
  - **The loop's rate on pilot 193: 83 of 539 games (15%)**, the second Time Walk on game turn 17 on average; Hydro Rock won 80. Nothing in the field broke it on purpose.
  - **Hydro Rock in the Open** (unrecorded): **55.5 ± 2.9 in matches**, seventh of twenty beside the table of record and under every pillar (Emerald Snakes 13 of 60, the Pall 16, Mardu Control 17, Reaper Clio 25); the loop in 14% of games.
- **Deviations**: (1) `minDeck` is `minCards` (Chris). (2) ADR-208 `protect` is not built (Chris). (3) The Volmaw study has a second cut the brief did not ask for (scaled), because the rating cut measured its own choices. (4) Hydro Rock's Open row was run in the Wurmspeaker's seat, so it has no row against the Wurmspeaker. (5) The audit's worklist is given by what the games show, the brief's wording having produced none.

## Live concerns
Numbers are kept from the old handoff; the dead are dropped. Owner in brackets: **I** the implementer, **P** the planner, **C** Chris.

*The pilot against Chris (the reading list)*
- **29 [I]** — ADR-191's reading list, now read from his logs (`analysis/s74/reading-list.md`; his game record less the pilot's game one): Bant Silt 57, the Depths 55, the Writ 50, the Kiln 48, the Sweep 45, Countersnake 44, WB Basilisk 44, Temur Control 42, the Minefield in Jeskai 41, BW Massacrats 40, Mono-Black Midrange 38, Lumen Clio 37, Massocrafts 36. The Minefield in the Open is 32 over three runs, not S73's 48. A log is matched to the nearest registered sixty, so an early build counts for the list as registered.
- **93 [I]** — the pilot cannot play Bant Silt. It loses the defence, not the race: 20 of 31 read losses had no mill. Book 184 was +3.0.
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
- **111 [I]** — Emerald Snakes chump-blocks Lumen (a 3/4 lifelinker) with Birds of Paradise at 18–20 life, four times in Chris's Corona finals, once on turn two. It loses a mana creature to stop 3 damage — and the life he would gain grows its own Rage Cobras.
- **112 [I]** — a summoning-sick Order Druid blocks and trades with a Flametongue Kavu at 12 life instead of living to search (Chris baited it; one sighting).
- **114 [C]** — Hydroilaur and Time Walk: **ruled as printed, with an audit** (S75 Part 0). The audit: the loop starts in 15% of Hydro Rock's Sultai games on pilot 193 and 14% in the Open, and wins nearly all of them; the field stops 30% of Druids before they untap. Order Druid stays a watch item.
- **116 [I]** — **the pilot does not finish a game it has locked.** In the same game (round 14, game two) the Reeve list had the loop, a Hydroilaur, the Reeve and a stolen Jet Witch against 13 life and two untapped blockers, and never attacked: Hydroilaur's attack trigger (fight the blocker, or return Time Walk free) is not read by the attack planner, and the Reeve's mill was never pointed at a 26-card library. Book 193 makes the loop kill a creature a turn; attacking and milling under extra turns are untouched. A probe first.
- **117 [I]** — Wrackroot on its own turn: Massocrafts put his Hydroilaur on top of his library nine turns running (round 16, game one) with him at 2–6 life. It kept Hydroilaur from attacking, and each recast gave him the enter trigger again (Black Lotus back four times, a Nighthawk twice); he won from 3 life on turn 43. In his upkeep the cost is the same and the card is the same, so the timing is not the fault; the fault is that the list never attacked a player at 3 life through it. Same family as 116.
- **118 [I]** — **the general rules side Order Druid out of the list built on it.** In every matchup Hydro Rock's own swaps were three or four Druids for Putrefy, Tendrils and the Archer, because the rating table (v1.7, pilot 177) has the Druid at 1.149, the lowest card in the sixty. Chris ruled the Druids stay: the list has a whole-plan guide (two Putrefy for Seedborn Muse and Mystic Snake, Tendrils for an Unearth), **+1.7 in matches over 1,320 an arm on two seeds — under ADR-168's bar, kept on his word**; the planner may want that exception written down. The guide is no better than no sideboarding (71.2 on seed 91), and the list still loses 4.5 after game one to the field's sideboards (the Writ, the Depths). The rating is the cause and is not rebuilt: any other list with Order Druid will be sided the same way. **A candidate rating built on pilot 193 after S75 (`card-rating-p193.json`, not adopted) leaves the Druid at 1.115 with Hydro Rock in its lists**: a rebuild is not the fix, and `protect` (ADR-208) or a guide is.
- **115 [C]** — Wrackroot holds a draw step: in the same run Chris put the Reeve list's Seraphina on top of its library in its upkeep for seven turns running; it drew and recast her each turn and saw no new card. Five mana a turn for a soft lock on a deck with one threat down. As printed; noted for the planner beside 114.
- **113 [C]** — his life gain is the field's answer to Corona: Rage Cobra took fourteen counters from one Sacred Helix in the match he lost. Counterplay as designed; noted, not a defect.
- **108 [I]** — Flametongue Kavu took a 1/1 Forerunner over a 4/4 Beast token or a Manaba. One sighting. Minor.
- **109 [C]** — *withdrawn as misplays, Chris's reading*: the Rabble attacking into three open mana and the Snake lists emptying their hands into Pyroclasm are the gamble an aggressive list has to take. What may be left: which creatures attack (the Chieftain beside its tokens is what makes a flashed Forerunner a blowout), and that a list whose bodies pay after dying (Clutch Guard, Seasoned Pyromancer) can overextend where a Manaba engine cannot — per-list knowledge, like concern 75. Nothing built.

*Session 75 — the five gates and the audit*
- **119 [P]** — **Hearthspire's draft rule is a mana-base rule first.** An original dual is tier R, so `{4,3,2,1}` makes it a one-of, while a shock land (tier 2) is a three-of: 582 of the 1,062 R copies the rule takes are lands. If the rule is meant for spells and legends, lands need an exemption or the duals a tier.
- **120 [P]** — **Volmaw at forty is a mill format**: the four mill lists go from 33% to 63% against a pilot's deck when it shrinks from sixty to forty, and a forty-card deck gains nothing else. The rule needs something beside it, or the guardian's format is decided by one archetype.
- **121 [P]** — Nightbower: no registered list is within 16 copies of legal (median 33). A field there is 12 new lists, or the builder's repair (legal on every seed tested; its quality unmeasured).
- **122 [P]** — Burnfallow keeps the Library of Alexandria out of the Journey's reading by the rule as written; the brief asked. And only basics carry a land type there, which the land-count cards read.
- **123 [I]** — **the pilot holds an instant-speed answer while an Order Druid untaps**: 128 of 434 Druids in the Sultai audit (Reaper's Forerunner 71, Doom Blade 37, Putrefy 27). A Druid has no window after its controller's main phase begins. Mana at the time was not read. A probe first (ADR-167); S76 with 116 and 117.
- **124 [P]** — **the sideboard rules weaken the field against Hydro Rock**: rule 4 never fires (no plan; five graveyard cards under a threshold of eight), and rules 3 and 6 take Counterspell out (the Reeve list: three for three Walls of Blossoms). A plan for Hydro Rock is sketched in `s75.md`; the vocabulary's piece returns to the battlefield and a plan belongs to a combo list.
- **125 [P]** — two readings the implementer took: a restricted card stays at one under a tier cap that allows more (the lower wins), and `singleton` is kept beside `copiesByTier {1,1,1,1}`.
- **126 [I]** — the audit's "stopped by" is the opponent's last spell before the Druid left, so combat deaths are named after whatever was cast last. The 30% is exact; the attributions are approximate.
- **127 [I]** — the Volmaw study's bases: the builder's repair refills a Mox with a spell (the Writ at 20 lands in sixty), and the rating cut takes Counterspell before Arcane Collector — the rating table's view of counterspells, again (concern 92).

*The gate and the tables*
- **76 [I]** — the ladder holds no ramp list and no counted-size creature; books 174–175 passed it and moved eight lists (ADR-204, Part 2).
- **92 [I]** — the rating table is pilot 177's; ADR-150 will not pool its runs with new ones. Part 2's census decides whether it stands.
- **99 [I]** — Bant's tables are pilot 183's; Bant Silt has no guide and an archetype (control) the implementer chose; Corontzasol and Abyssalume have books and no study.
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

## Owed
- **To Chris — the audit's worklist**: which of the Undertow, Sultai Mill, the Depths and the Wurmspeaker get cheap answers to a Druid, and which cards; the rows are then measured paired against Hydro Rock and against the rest of Sultai (ADR-168). And whether Dungrove Auras, Massocrafts and Black Forest Ham wait for the pilot's fix (concern 123) instead.
- **To the planner, before any of the five has a field**: Burnfallow — the Library, and what a two-colour deck's mana is on one dual; Ranksmere — nothing blocks it (the nearest of the five: 42 lists untouched); Nightbower — where twelve singleton lists come from (121); Hearthspire — lands under the tier cap (119); Volmaw — mill (120). And concerns 124 and 125.
- **S76, carried from the brief**: the attack planner's blindness to attack triggers (116, 117; a probe first) with 123 beside it; 104, 107 and 110 as probes; the audit's remainder; the second seed on the S74 sideboard worklist; one re-record of every format on the final pilot (only Sultai and Naya are current); card-rating v1.8 after it; `protect` (ADR-208) when a list needs it.
- **Not this session**: studies for Corontzasol and Abyssalume; the other gate formats (Nothing Small, Nothing Sudden, Half Ground); the mono-colour cycle's design; the three existing High Ground formats still to seed.
