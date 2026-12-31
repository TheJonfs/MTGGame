# Handoff — after Session 79 (2026-12-29)

*ADR-203: four sections and nothing else. The record is `docs/decision-updates/s79.md`, then `s78.md`; `s77.md` holds Session 77 and the twelve days after it (the nine cards, the playtest package, the basic-land cycle), older sessions `s72.md` to `s76.md`. How to run: `docs/implementer-notes.md`, "How to run" and "Standing procedures".*

## State of the world
- **The game**: a rules engine, a world, a Convocation of seventeen formats with fields and a door, and a pilot. Pool **340** (R-141 the last rule entry; forty cards a mono colour; 312 can go in a Cube, 48 short of 360). `pnpm viewer` runs it. The full suite is **1,573 passed, 2 skipped**, no failures and no Errors line (run in three shards, one after another rather than together, 2026-12-29); typecheck clean.
- **The pilot is version 213** (2026-12-29). New since 211: book 212 casts a flash creature as a blocker when the block is worth it, `ownyard` uses a Crypt on our own graveyard, and book 213 plays around open counter mana (the lesser spell first; a lone spell held when they are likely to tap low). Ladder PASS, census without flags, for both. The rating table is still pilot 210's.
- **The rating table is v1.8**, on pilot 210, with the fourteen new cards in it. It is what the builder, the drafter and the sideboard AI read.
- **Tables of record**: pilot 213 for Bodies, Nothing Sudden, Mardu and Nothing Dear; pilot 211 for the Open, Bant, Temur, Jund, Naya, Sultai, Hearthspire, Burnfallow, Nightbower and Volmaw; pilot 210 for Peasant, Grixis, Jeskai, Esper, Abzan and Nothing Weak. Books 212 and 213 can touch most pairings and move most lists by under a point, so they compare to within that. `open-no-power` stays pilot 195's; Ranksmere's first rule is archived.
- **Leaders, in matches**: the Open — Emerald Snakes 75.8, Mardu Control 71.2; Peasant — White Skies 75.5, Mono-Black Removal 64.6; Grixis — the Rabble 73.8, the Kindling 63.3, Abyss 63.0; Temur — Reaper Control 75.4; Jund — the Reaper 66.4; Naya — Emerald Snakes 61.4, the Rabble 60.4; Jeskai — the Rabble 70.4, the Theft 69.2; Sultai — the Reeve 73.6, Hydro Rock 71.7; Esper — Tempo 55.2; Abzan — the Chancel 61.0; Bant — Bant Sower 70.5; Bodies — Emerald Snakes 72.4; Mardu — Mardu Control 72.3, twelve clear; Nothing Dear — Emerald Snakes 69.7; Nothing Sudden — **Bant Flash Snakes 72.3**, Emerald Snakes 66.9; Nothing Weak — Chris's Corona Collapse 83.1, Mardu Control 79.9, Lumen Clio 73.1 (sixteen lists; the wide Levy 59.5); Hearthspire — the Rabble 63.9, Mardu Control 62.0, the Reeve 57.0, Chris's Order Snakes 55.8 (thirteen lists; he won the Grand Convocation there with it, 2026-12-29).
- **The gates** (`formats.GATE_FIELD_IDS`, fields with no door; Hearthspire left them for the Convocation on 2026-12-28, its twelve lists built, and Chris's makes thirteen): **Burnfallow has six built lists** and the rest seeds; Nightbower and Volmaw are all seeds. Ranksmere keeps S76's seeds under the rule being replaced.
- **Git**: everything through Session 79 is pushed (2026-12-30), so the deployed site plays pilot 213. Push only when Chris asks, after `pnpm build:web`.

## This session
Session 78 (brief `docs/briefs/session-78-brief.md`), Parts 0 to 4 done.
- **Part 1 — card-rating v1.8.** *Constructed*: no card moved a point (largest +0.66). *Limited*: thirty did, none by a book: cards v1.7 had barely seen came down to their true number, and cards it rated at the floor are no longer picked, so they drift back up on 100 to 500 sightings (concern 170). Silt Spirit +2.29 is unexplained (171). *The fourteen*: in Limited the Lord 3.46 (sixth of tier 2), Undead Gargantuan 3.12, the Primal 2.72, the King 2.66, the Master 2.49, the Alpha 2.12, down to Cloudshift 0.21; in Constructed they sit near their tier, having almost no lists when it was run. *Order Druid* 1.43, still the lowest card in Hydro Rock's sixty: a rebuild does not fix it. *Lightning Bolt* in Limited 2.27 to 1.84.
- **Part 2 — the cycle in matches** (two seeds pooled, 160 matches a pairing; the bar is +2 with a positive lower bound). **Twelve rows adopted:**

| Card | Adopted, matches before and after | Below the bar |
|---|---|---|
| King of the Plains | White Skies: Peasant 65.8 to 72.3, Abzan 50.6 to 53.1 | Bant White Skies +1.3 |
| Lord of the Swamps | Mono-Black Removal in Peasant 56.2 to 62.9; the Barrow in Grixis 28.1 to 41.7, Esper 35.9 to 43.9, Sultai 37.2 to 46.3 | Mono-Black Clio −11.2 (Chris's; reported, not swapped) |
| Primal of the Mountains | the Kindling in Grixis 45.2 to 67.0, Jund 37.7 to 50.5, Temur 36.3 to 54.4; the Rabble in Naya 52.6 to 61.2, Temur 60.3 to 64.3, Jeskai 65.4 to 71.7 | the Rabble in eight other fields, from +0.9 to −11.2 (Grixis −10.6, the Open −5.9) |
| Alpha of the Forests | none | Dungrove Auras +2.0 ± 2.5 |

  - The Primal helps the Rabble only where it runs twenty Mountains, and so not in Grixis, the format the brief asked about. The pump at {1}{R} costs the Kindling under two points: it is not a lever the tables can see.
  - *Limited*: a seventeen-land Sealed deck has four basics of the type by turn eight in 14 to 32% of games. The risk the brief named does not happen often.
- **Alpha Blue, Chris's mono-blue** (event 116413, Grixis): **16–0 in the Swiss, out 1–2 to the Rabble in the semi-final; 35–7 in games.** The Master over the first 22 games: drawn in 20, cast 28 times, always with two Islands; four Islands in 16 games, on about his sixth turn; 48 attacks. Tuned after with Chris (two Commands of the Depths and a Tidewall for the Looter, the Flayer and Brainsurge; two Tidewalls for the Collectors in the board; +3.7 ± 0.8) and registered so: **45.6 in the pilot's hands, eighth of fifteen**, from 40.6.
- **Part 3 — two gates on built lists** (47 rows on seed 91, the winners on 91 and 173). Every built list gained: Hearthspire's six by 7.2 to 16.5 points, Burnfallow's by 3.3 to 8.9. **The Rabble's two numbers:**

| Gate | Against the six built | Against the five seeds | The read |
|---|---|---|---|
| Hearthspire | **61.7 ± 2.2** | 86.2 ± 2.5 | the seeding was the cause; Nightbower and Volmaw are next |
| Burnfallow, as seeded | 65.3 ± 2.2 | 81.8 ± 2.5 | on the line |
| Burnfallow, with 4 Primal (adopted, +3.8 ± 1.2) | **71.2 ± 2.2** | 83.0 ± 2.5 | the rule is the cause |

  - At Hearthspire the filler and the mana were the loss. At Burnfallow two colours is not a rule: the Reeve and Hydro Rock gained by dropping one, the Muster and Mardu Control by keeping three.
- **Part 4 — the tables**: fourteen formats. Beside the adopted rows, the guardians' lists: Corona 47.4 to 60.8 at Hearthspire (sixth, two points off third), Drakonyx 55.3 to 64.7 at Burnfallow (second).
- **A fault found and fixed**: the copy cap counted the sixty and the fifteen apart, so 36 seeded fifteens broke their format's cap across the seventy-five. `sideboardProblem` (`world/src/legality.ts`) now checks both together and the seed tools use it; the fifteens are repaired.
- **The sideboard worklist re-read on v1.8** (one seed): five of S74's seven lists still lose two or more points to their own fifteen (concern 75).
- **After the brief, with Chris**: Alpha Blue tuned (above), and **Nothing Weak opened on the Convocation screen** with its first table and a test of the door. **He played it and won it (16–3 in games)** with AltCorona, now registered: level with Corona over the common field and opposite in its matchups. The standings' colour marks now tell a deck's main colours from its splashes and hybrids.
- **Session 79 (brief `docs/briefs/session-79-brief.md`), done; the event against the new pilot is Chris's:**
  - *The reading* (`agents/open-threat.ts`): what the opponent's untapped mana and known list can do, their hand never read. Said 29% of 6,182 casts would be countered, and 29% were; within ten points for every list. A counter is 2.3 times as likely as another card to be still in hand.
  - *The ambush* (book 212): **+0.7 ± 0.3 in matches** over four flash lists, none losing. Mystic Snake as an end-step body is worth nothing and stays off (concern 47 closed).
  - *Our casts into their mana* (book 213): order and the wait on, bait off, on Chris's word. **−0.85 ± 0.70 for the five counter lists they face.** In his two blue runs the pilot now plays 24 of 218 casts otherwise.
  - *The attack into open mana* (`openattack`): nothing (+0.02 ± 0.25). Off.
- **Book 211 (2026-12-29)**: the pilot waited for the opposing end step to crack an Order Druid, and lost it first; it now cracks in its own upkeep, as Chris does. **+5.1 ± 0.9 in matches** over eight lists (5,580 an arm, two seeds), cracked in 67% of the games it is cast in, from 39%. Every Druid list rose in the twelve re-recorded tables; the largest is Chris's Bant Flash Snakes, third to first in Nothing Sudden (72.3). Nine tables were re-run in part; the Open, Bant and Bodies whole, because they predated rating v1.8's sideboards.
- **Chris won the Hearthspire Grand Convocation with Order Snakes** (15–1, then the bracket; 37–10 in games, 18–0 on the play and 19–10 on the draw; the final's third game was restarted once). Registered as played, with a guide from his swaps: **55.8, fourth of thirteen**. The logs' lesson is mana: 9–5 when he began his seventh turn on four lands or fewer, 20–2 on more.
- **Deviations**: (1) the Mono-Blue list was registered before the rating run, so the rating reads it. (2) The three-colour forced build (concern 85) is not a small job; not done. (3) The Barrow was added to the Lord's trials: Mono-Black Clio holds four Swamps and Midrange none, so neither tests it. (4) A study word, `gcost`, was added to `card-variants.ts` for the {1}{R} row; no card uses it. (5) Burnfallow's Rabble took the Primal although it is the list the read is about; both readings are given.

## Live concerns
Numbers are kept; the dead and the ruled are dropped (162 to 164 answered; 143, 145, 153, 160 ruled in the brief). Owner in brackets: **I** the implementer, **P** the planner, **C** Chris.

*Session 78*
- **147 [P]** — **Burnfallow's rule favours the Rabble; Hearthspire's does not.** With basics only, a mono-red list pays nothing for the rule and the Primal rewards it: 71 against six built lists. A change to the rule is the planner's to bring to Chris. Nightbower (the Rabble 55.3, all seeds) and Volmaw (69.4) are read after their built lists.
- **170 [P]** — **Limited ratings swing between rebuilds.** A card rated at the floor stops being picked, and its next number comes from a few hundred sightings near its tier's mean. The forced-run line is 100 sightings; 500 would stop it. *My recommendation*: 500 at the next rebuild.
- **171 [I]** — **Silt Spirit's Limited number went from 3.42 to 5.72** on the same 11,500 sightings, the highest on its tier by more than a point. Not traced.
- **172 [P]** — **the Lord costs Mono-Black Removal its small-creature matchups** in Peasant: Naya 69 to 52, White Skies 41 to 33, on two seeds. Adopted because neither becomes a new loss; the planner's if Naya is a defining matchup.
- **173 [P]** — **lists judged one at a time can unbalance a field.** White Skies is ten points clear in Peasant, and the Rabble now leads Jeskai and is second in Temur, Jund and Naya. Each row cleared the bar on its own; the bar does not ask what the field looks like after.
- **174 [I]** — Grixis Abyss cast The Meathook Massacre for X = 1 onto an empty board on turn three (Chris's run, match 9, game 2). Not looked at.
- **148 [C]** — Corona and Gr Drakonyx under their own gates' rules are first drafts. Hydro Rock is fourth of twelve at Nightbower on a seed; Bant Silt has no gate that suits it in the pilot's hands.
- **161 [C]** — **312 cards could be in a Cube, 48 short of 360.** Of them **55 are prize-only** (the Moxen, the Lotus, the High Grounds, the legends); without them it is 257. *Chris: which of the prize-only cards belong in it.* What is thin is colourless (14) and three-colour (10).
- **165 [I]** — the pilot does not plan around a self-pump: book 90 pumps after blocks, book 210 takes the kill. The Primal's numbers are a floor.
- **166 [C]** — the Master has one list, his. No swap trial of it was run there, so the table does not say what the card is worth.
- **167 [I]** — the pilot casts any creature with a triggered or activated ability before combat and a plain one after (book 198), even when the ability does nothing; ADR-212's inert control corrects a probe for it.
- **168 [I]** — our own frame cuts long rules text in the gallery and the deck editor; the printed faces and the hover show it whole.
- **169 [I]** — Valakut and Arcane Collector were reported with blank art on the deployed site and load locally; nobody has looked at the live page since. Also left from the playtest package: automatic payment by the hand's colours (in the UI only: an engine change would break saved replays).

*The pilot against Chris (the reading list)*
- **29 [I]** — ADR-191's reading list, refreshed (`analysis/s78/reading-list.md`, local; his game record less the pilot's game one): Bant Silt 58, the Depths 54, the Writ 50, the Kiln 48, WB Basilisk 48, the Sweep 46, Countersnake 45, Temur Control 43, Mono-Black Midrange 42, the Minefield in Jeskai 42, BW Massacrats 41, Bant Flash Snakes 39, **Alpha Blue 38** (new; 35–7, before the tuning), Massocrafts 38, Lumen Clio 37.
- **104 [P]** — *parked by ruling (S77 Part 0)*: 12% of removal spells are aimed at a creature with its own ability on the stack. Counted in S76; no book.
- **93 [I]** — the pilot cannot play Bant Silt. It loses the defence, not the race: 20 of 31 read losses had no mill. Book 184 was +3.0.
- **63 [I]** — Jeskai Sweepers decks itself in 23% of its games (Part 5's clock, read for ourselves).
- **98 [I]** — not written from the Bant Silt games: milling before the first Whelkin; the block with the only Silt Spirit; `untapSpellBonus` is an untested weight. Waits for Part 5.
- **102 [I]** — Wrackroot's target is a coin when every line loses. Minor.
- **12 [I]** — the pilot cannot play WB Basilisk (last in Peasant; his 11–3).
- **14, 19, 24 [I]** — both Valakut lists, Lumen Clio and Earthrise read far below him.
- **51 [I]** — his Bodies Snakes' remaining habits (the Forerunner's tokens, Den of Vipers' timing, fewer blocks).
- **1 [I]** — the pilot does not carry out his sideboard plans; the Pinnacle has no guide for that reason.
- **106 [I]** — Savage Twister for one or two that kills more of ours than theirs (its own Manaba and two Elementals for one Flametongue Kavu in the bracket; twice more in the Swiss).
- **111 [I]** — Emerald Snakes chump-blocks Lumen (a 3/4 lifelinker) with Birds of Paradise at 18–20 life, four times in Chris's Corona finals, once on turn two. It loses a mana creature to stop 3 damage — and the life he would gain grows its own Rage Cobras.
- **112 [I]** — a summoning-sick Order Druid blocks and trades with a Flametongue Kavu at 12 life instead of living to search (Chris baited it; one sighting).
- **114 [C]** — Hydroilaur and Time Walk: **ruled as printed, with an audit** (S75 Part 0). The audit: the loop starts in 15% of Hydro Rock's Sultai games on pilot 193 and 14% in the Open, and wins nearly all of them; the field stops 30% of Druids before they untap. Order Druid stays a watch item.
- **115 [C]** — Wrackroot holds a draw step: in the same run Chris put the Reeve list's Seraphina on top of its library in its upkeep for seven turns running; it drew and recast her each turn and saw no new card. Five mana a turn for a soft lock on a deck with one threat down. As printed; noted for the planner beside 114.
- **113 [C]** — his life gain is the field's answer to Corona: Rage Cobra took fourteen counters from one Sacred Helix in the match he lost. Counterplay as designed; noted, not a defect.
- **108 [I]** — Flametongue Kavu took a 1/1 Forerunner over a 4/4 Beast token or a Manaba. One sighting. Minor.
- **109 [C]** — *withdrawn as misplays, Chris's reading*: the Rabble attacking into three open mana and the Snake lists emptying their hands into Pyroclasm are the gamble an aggressive list has to take. What may be left: which creatures attack (the Chieftain beside its tokens is what makes a flashed Forerunner a blowout), and that a list whose bodies pay after dying (Clutch Guard, Seasoned Pyromancer) can overextend where a Manaba engine cannot — per-list knowledge, like concern 75. Nothing built.
- **118 [I]** — **the general rules side Order Druid out of the list built on it.** Three rating tables have had it lowest in Hydro Rock's sixty (1.43 on v1.8), so a rebuild is not the fix; `protect` (ADR-208) or a guide is. Chris ruled the Druids stay, and the list's whole-plan guide (+1.7 in matches, under the bar) is kept on his word. Any other list with Order Druid will be sided the same way.

*Session 76 — the pilot, Hydro Rock, the gates*
- **130 [I]** — attack triggers still unread: `attackTriggerRead` knows the five legends' shapes only. The Warden, the Bailiff, Yuloke and Drakuseth attack on the old price. Book 194 was +0.77 ± 0.18 over the six legend lists (Gr Drakonyx +1.9, Grixis Abyss +1.6; Bant Silt 0.0).
- **131 [I]** — book 195's window is a tap-and-sacrifice ability, or a creature the opponent's plan names. The Jet Witch (the brief's other example) has no tap ability and is not covered. Across Sultai the book changes 69 of 6,600 games; the Wurmspeaker −1.2 ± 1.0 (its own Druids are answered now).
- **132, 144** — answered: `PHASE_THREE_DRAFTS` carries Nothing Weak for Ranksmere, the star illegal; the first rule is in `data/convocation/archive` (S79 Part 0).
- **137 [C]** — **the Undertow and Sultai Mill have no main-deck answer to a Druid that clears the bar.** Both need their Control Magics (−9.8 and −8.8 without them); Chris kept the Tome Scours and Essence Scatters. Sultai Mill with three Commands for three Tidewalls is +8 against Hydro Rock and +1.1 over the field — a sideboard row if wanted. They are 8% and 10% against Hydro Rock in matches.
- **138 [I]** — the gates' lists are fields without a door: a deck-rule picker or tool that lists formats by `CONSTRUCTED_FORMATS` will not see them, and one that lists by lists.json will. `fieldFormat` is the one lookup. A gate's seeds leaked into the Open's seat pool once they had recorded means (caught by six tests; closed in `FIELD_GROUPS`).

*Session 75 — the audit, what is left*
- **126 [I]** — the audit's "stopped by" is the opponent's last spell before the Druid left, so combat deaths are named after whatever was cast last. The 30% is exact; the attributions are approximate.
- **127 [I]** — the rating cut to forty takes Counterspell before Arcane Collector — the rating table puts most counterspells low. (The Mox half of this concern is fixed: the repair now refills with a land.)

*The gate and the tables*
- **76 [I]** — the ladder holds no ramp list and no counted-size creature; books 174–175 passed it and moved eight lists (ADR-204, Part 2).
- **85 [I]** — eight three-colour legends still read their tier's mean in Limited. The forced build is not a small job: the Limited builder splashes one basic and only one-pip cards, so it needs a three-colour mana rule first.
- **84 [I]** — Lightning Bolt's Limited number is 1.84 (it was 2.27): above its tier's mean, well below where a player would take it. Not traced.
- **82 [I]** — Jund Reaper rose 14.4 with no edit; books and ratings explain half.
- **83 [I]** — the Minefield probe leaves 197 turns with a ramp card in hand and never castable.
- **4 [I]** — the ritual audit's win rates (54%) do not match the grid's (36%); undiagnosed since S70.

*Sideboards*
- **75 [P]** — a built fifteen can side out the list's own best card. **v1.8 did not fix it**: Jund Ashen −5.2, Nothing Dear's Tally −4.9, Naya Warband −3.1, Peasant Naya −3.1 (clear of error), Abzan Tokens −2.7; the Wurmspeaker in Jund −0.4 and Mardu BR Removal +0.2 are off the list. So the fault is in the rules or the lists. One seed each time; the second is still owed. Whether per-list protected cards or guide rows replace ADR-205's four-of line is the planner's.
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
- **66 [C]** — pool gaps seen in the slot pass, for the Cube (count in 161): mill beyond Silt Spirit; a white-black token payoff; control finishers outside the legends; two-drops outside the hybrid cycle; an answer to nonbasic lands and legends.

*Session 77 and after*
- **139** — answered: the opponent's open mana is read, and three of its four uses are in play or measured at nothing. What is left is 140 (the attack, a small price, built and off) and what his event says.
- **182 [C]** — **Mardu Control is twelve points clear in Mardu** (72.3; the Rabble 60.0), over the field clause's line with no row adopted there.
- **183 [I]** — the ambush reads flash creatures in hand only: the Sower's Sphinx is still made at the end step and not when attacked. The lists with Restoration Angel or the Forerunner outside the four measured were not paired.
- **146 [P]** — **book 199 discards removal more often** (40% of Pyromancer discards against 33%) and is worth nothing the tables see but the Pinnacle (+2). The rating puts burn under bodies; in the matchup where the burn is the answer, `matchupWorth` only moves a card the guide or the sideboard AI names. If the planner wants removal held, the worth needs a term for "kills something they play" — a further book, with a probe first.
- **149 [I]** — the spread in `gate:seeds` depends on the order of `--lists` (the first named get first pick of the fill); the guardians' lists are named first. And the mana-source repair now applies to the Convocation's select-and-repair decks: no table moved for it, but it was not measured apart.
- **150 [I]** — Countersnake at Burnfallow is on four colours of basics; the repair does not cut a colour the rule has made unpayable. (Hydro Rock's case is gone: its built list has no blue.)
- **141 [C]** — flash in Nothing Sudden stays legal for now (S77 Part 0); Bant Flash Snakes **leads at 72.3 on pilot 211** (66.1 and third before book 211), and still 72.3 on pilot 213, against a field that reads its mana. His call when he makes it.
- **142 [C]** — the six Forest bodies in Bant Flash Snakes' fifteen: cast five times in 21 sideboarded games of his run. Replacements to trial, under ADR-168.
- **151 [C]** — Frontier Outpost has no home: the probe put every version under Unearth in WB Basilisk. A slower white list (White Skies, Peasant's tokens) is the fairer one to try, and Chris means to build one.
- **152 [I]** — **`agents/granted-view.ts` mirrors the engine's scopes by hand** and nothing checks the two agree: a scope the engine grants by and the mirror lacks makes an ability the pilot fires blind, at a flat 0.1 (book 201 took a 2,240-match arm to notice). A test that walks every `grantAbility` scope in the pool through both would have caught it.
- **154 [I]** — no registered list holds Wash Out. `pnpm art:fetch` also wrote Scryfall scans for Nyxathid (untracked; the card carries Chris's own art) and still flags Shocking Sharpshooter as having no high-resolution printing.
- **155 [P]** — **book 203 is the floor of spell chaining, and its pricing half moves nothing in the tables** (2026-12-25: 21 rows of Young Pyromancer and Guttersnipe lists, mean +0.2). The pilot chains once the Caller is out but does not plan the turn before it lands (keep the cantrips, cast the Caller, untap). Part (1) prices Young Pyromancer's and the Guttersnipe's triggers in every list that plays them; the ladder, the census and now the tables did not move — his red-blue-white spells list (about 40% in the pilot's hands) is the first to re-read.
- **159 [I]** — `modeChoice` still reads LABELS for most modal triggers ("return", "draw", "token", "damage"); books 178–183 and 206 read effects. A new modal card whose labels happen to hold one of those words is decided by the word. Esper's Reanimator list is in the lists file but not in the active field.
- **158 [P]** — book 205 does not use Cloudshift in combat (an attacker or blocker taken out of a losing fight) or against an Aura of theirs on our creature; Cloudshift's tier (1 is mine).
- **157 [I]** — the pilot loots with Brainsurge in its upkeep and draw step a third of the time (91 of 266) and never Snaps its own creature; neither is a book yet.
- **156 [C]** — the UR Storm sixty is unregistered (it lives in the Caller's fuzz file; 50 wins of 120 at three mana).

- **176** — answered: `ownyard` is in play since pilot 212 (S79 Part 0).

*Book 211 and Order Snakes (2026-12-29)*
- **177 [P]** — **the rating table lags the pilot on Order Druid.** v1.8 has it lowest in Hydro Rock's sixty on pilot 210, which cracked it in 39% of the games it was cast in. The next rebuild should raise it, and with it what the general rules side out (118) and what the builder picks.
- **178 [I]** — the Druid cracked in our own **main phase**, after the draw and the land, is untested; Chris did it as often as in the upkeep. `fetchland` (Baloths over the Wurm with a land in hand) is on trial and off: +2.7 ± 1.5 from the same position, nothing in ordinary games.
- **179** — answered: Mardu and Nothing Dear re-recorded on pilot 213.
- **180 [I]** — the four-stage Convocation test takes 103 of its 120 seconds alone and times out when the three test shards run together. Run shard three by itself, or give the test more time.
- **181 [C]** — Order Snakes: his guide is −3.2 ± 3.8 against the general rules' boarding in the pilot's hands and stays as his plan; the Swamp for a Forest is +1.5 ± 0.8, under the bar. He is content with the list as it sits.

## Owed
- **To Chris, every ▶ in one list**:
  0. **One event with a counter or flash list against the new pilot** (Session 79): Bant Flash Snakes in Nothing Sudden is the natural one. And Peasant against White Skies, before anything there changes.
  1. **Hearthspire: done** (his event won with a list of his own, 2026-12-29). The Pall and Countersnake there are still his to rename or correct. Next gate by the implementer's recommendation: Nightbower, its lists built first. Also his, for later: a noncreature aristocrat payoff in black or white in the next card round, and a white-blue Whelkin and Silt Spirit list.
  2. One event with **the King, the Lord or the Primal** in a list of his own; the pilot's number for the Primal is a floor.
  3. **A built list against the Rabble in each gate**: the Muster at Burnfallow (38). At Hearthspire his Order Snakes beat the Rabble 5–0 in matches, and makes 40 against it in the pilot's hands.
  4. **Corona for Hearthspire and Gr Drakonyx for Burnfallow** are his to correct (148).
  5. Carried: which prize-only cards belong in the Cube (161); whether Sultai Mill takes the Command as a sideboard row (137); flash in Nothing Sudden (141); the Flash Snakes fifteen (142); the UR Storm sixty (156).
- **To the planner**: Burnfallow's rule (147); the forced-run line at 500 (170); Mono-Black Removal's Naya matchup (172); whether the bar should look at the field (173); 146 (removal in the discard).
- **Coming from Chris** (2026-12-30): a new five-card cycle, a card a colour, that rewards playing one colour less firmly than the basic-land cycle; and a Nothing Sudden event with Bant Flash Snakes against pilot 213, for the read of Session 79.
- **Next**: Session 80: Burnfallow's four mono lists, built lists for Nightbower, Volmaw and Nothing Weak, rating v1.9 on the 500 line.
- **Then**: built lists for Nightbower and Volmaw, by the method of `analysis/s78/gates`; the second seed on the sideboard worklist (75); attack triggers beyond the legends (130); a test that `granted-view` mirrors the engine's scopes (152); the audit's remainder.
- **Later**: studies for Corontzasol and Abyssalume; Nothing Small and Half Ground; the three High Ground formats still to seed; a second playtest package, on a Constructed event.
