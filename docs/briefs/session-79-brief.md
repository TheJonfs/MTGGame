# Session 79 brief — the opponent's open mana

*Planner → Implementer. 2026-12-29. Follows handoff.md (after S78 and the work to 2026-12-29; pilot 211, pool 340, rating v1.8). One session, and one subject: the pilot reads what an opponent's untapped mana and known list can do. No list is edited and no gate is built; those are Session 80's. Process rules unchanged: appends to `docs/decision-updates/s79.md`; the handoff in ADR-203's four sections; probe before rule (ADR-167); every book ladder- and census-gated (ADR-204); push only when Chris asks.*

## Part 0 — Rulings and ADR appends
- **Ratified, S78 and since**: card-rating v1.8; the cycle's twelve adopted rows; Alpha Blue as tuned and registered; the built lists and tables for Hearthspire and Burnfallow; `sideboardProblem` (the cap over the seventy-five); Nothing Weak kept as Ranksmere's gate with a field and a door (Chris); Hearthspire at the Convocation; Corona Collapse, AltCorona and Order Snakes registered; book 211. The implementer's deviations stand.
- **ADR-168 gains a field clause** (concern 173): a row that clears the bar but would put its list **over 65 in its format's table, or ten points clear of second**, is not adopted on the bar alone — it is reported with the table as it would stand, and Chris rules. Already adopted and standing under watch (ADR-170), not reverted: the King in Peasant's White Skies (75.5, ten clear) and the Primal in Jeskai's Rabble (70.4). ▶ Chris plays Peasant against White Skies before anything there changes; the lever, if one is wanted, is the King's tier.
- **Burnfallow (concern 147) — no change to the rule yet.** The Rabble is 71 against six built lists with the Primal in it, and the field has one mono-coloured list. The cycle's own format gets its other four first (a mono-white, a mono-black and a mono-green list built for it, and Alpha Blue): Session 80. If the Rabble is still over 65 against those, the question is red's alone — the Primal's pump or the rule — and goes to Chris.
- **Small rulings**: the forced-run line is 500 sightings from the next rebuild (170); the Lord stays in Mono-Black Removal (172); no further discard book (146); `ownyard` ships in this session's batch as a correctness fix (176; ADR-213); `PHASE_THREE_DRAFTS` carries Nothing Weak for Ranksmere, a starred toughness illegal, and the first rule's seeds and table are archived (132, 144).
- **Order Druid is a watched card in earnest** (89, 177): book 211 lifted every Druid list about five points; Bant Flash Snakes leads Nothing Sudden at 72.3 and Hydro Rock is at 71.7. One line in the handoff from `/metrics`: its prevalence, edge and lift in each format that plays it, beside Flametongue Kavu and Clio. No change to the card. **Flash in Nothing Sudden** (141) is Chris's call again on the new table; this session's work is what will say how good the list is against an opponent who reads its mana.
- **The rating is not rebuilt this session.** This session changes how the pilot plays more than book 211 did; v1.9 follows it, on the 500 line.
- **Session 80, carried**: Burnfallow's four mono lists; built lists for Nightbower, Volmaw and Nothing Weak; v1.9; the second seed on the sideboard worklist; Mardu's and Nothing Dear's match columns (179).

## Part 1 — The reading (one function, no behaviour yet)
`openThreat(view, opponent)`: from the opponent's untapped lands and other mana, **their registered list as it stands after sideboarding** (decklist less what has been seen), and the phase — what they can do before our next untap, in four kinds, each with the mana it needs and the chance they hold it (copies unseen over cards unseen, the hand's size):
1. **a counter** (and which spells it can take: Essence Scatter a creature, Mystic Snake anything);
2. **a flash body** (its size and keywords as a blocker; its enter trigger — the Forerunner's fight, the Snake's counter, the Angel's blink);
3. **an instant-speed removal or trick** on an attacker or blocker;
4. **an ability already on the table** that the mana pays (a token ability, a pump, the Sower's Sphinx).
It is priced once per decision point and cached; it reads nothing the pilot could not know (the opponent's hand is never read — test this: the reading is identical for two hands of the same size). The Convocation's field knows its opponents' lists as it does today; say what the reading falls back to where a list is not known (a journey duel against the player's deck: the colours and mana alone).
**Deliverable**: the reading, its tests, and its numbers printed over the S77 probe's 1,490 saved games — for the 6,322 casts into counter mana, what it said the chance of a counter was against how often one came (a calibration table, by the opponent's list). If the reading is not calibrated to within ten points, fix it before anything reads it.

## Part 2 — The holder's ambush (first behaviour; it makes the rest measurable)
The pilot holding the mana takes a flash play 6 times in the 130 chances it had. **The book** (`ambush`): with a flash creature in hand and its mana open in the opponent's turn —
- in their declare-blockers or after attackers are declared, it is cast as a blocker when the block it makes is one the block search would take (kills an attacker, or saves more than its worth in damage), its enter trigger priced as cast;
- at their end step when no better use of the mana came (this closes concern 47, Mystic Snake as a body, as a measured rule rather than a trial);
- and a flash counter is still held for a spell worth it (book 108's hold is not weakened: the ambush is for the mana that would otherwise go unspent, and for the combat where the body is worth more than the counter).
*Measure*: flash plays taken of chances (6 of 130 today); the flash lists (Bant Flash Snakes, Bant Countersnake, Countersnake, the lists with Restoration Angel or the Forerunner) paired, 160 matches a pairing, in their formats — and the lists across from them. Ladder and census. **Then re-run the open-mana probe's attack count**: attacks into open mana now have a price in the tables.

## Part 3 — Our own casts into their mana (cast order, bait, the wait)
The three shapes the probe found (6.0%, 6.5% and 5.2% of casts into counter mana; together 62% of the spells countered). One rule, read from `openThreat`'s counter line:
- **order**: two spells castable and both payable — the one we mind losing less goes first;
- **bait**: two castable, not both payable — the lesser first when the reading's chance of a counter is high and the better spell is the one the game needs; the better when we are behind and cannot wait;
- **the wait**: nothing lesser to cast — hold the spell a turn only when the reading says they are likely to tap low (their own curve and plan) and we lose little by waiting; never past the point the board is lost. An aggressive list's gamble (concern 109, Chris's reading) stays a gamble: the rule prices the wait against the clock, it does not forbid walking in.
*Measure*: the probe's three shares and the share of spells countered (28% today), by matchup; the field against the five counter-holding lists, paired, and those five against the field (their rate should fall — say by how much; a counter list that falls under 40 is reported under the field clause's spirit, not patched). Ladder and census.

## Part 4 — The attack and the block into open mana
The attack search reads `openThreat`'s lines 2 to 4: an attacker is priced against the flash blocker or the trick the mana allows, at the reading's chance — small creatures into a likely Forerunner or the Sphinx ability are the probe's case; the Chieftain beside its tokens is concern 109's. The block search reads line 3 (a trick on the attacker). Book 198 (cast after combat) is then widened to whatever this prices as worth holding, and concern 140 closes or is restated. *Measure*: attackers lost to a flash play or an on-table ability per game, before and after; the same paired lists as Part 2. Ladder and census.

## Part 5 — What it is worth, and to whom
- **AI against AI**: each part's paired numbers, and one table: the five counter lists and the flash lists against the field on pilot 211 and on the session's pilot.
- **Against a person's play**: replay Chris's Bant Flash Snakes run (event 944990) and his Alpha Blue run with the new pilot in the opponents' seats from each recorded position where he held mana open — how often the opponent now baits, waits or holds an attacker where it walked in before (a count over his games; ADR-183: no claim about the result).
- ▶ **For Chris**: one event with a counter or flash list against the new pilot — Bant Flash Snakes in Nothing Sudden is the natural one. His two readers found about twenty spells cast one a turn into Mystic Snake mana in 33 games; the same count from his new run is the session's real measure.
- **Tables of record**: re-run for the formats where a row moved beyond noise (ADR-213), and for Mardu and Nothing Dear, whose match columns are owed (179).

## If the session runs short
Parts 1 and 2 are the session. Part 3 next; Part 4 can wait for a half-session of its own. Say where it stopped.

## Handoff
In ADR-203's four sections. This session: the reading's calibration; each book with its measure, ladder and census; the before-and-after table; the count over Chris's games; `ownyard` in the batch; the Druid's line from `/metrics`; deviations. Live concerns only. Owed — Session 80's list from Part 0, and every ▶.
