# Session 77 brief — open mana, the discard, and Ranksmere's second rule

*Planner → Implementer. 2026-12-14. Follows handoff.md (after S76 and the work to 2026-12-14; pilot 198, pool 326). One session. In order: a probe of what the pilot does into an opponent's open mana; the discard book; a survey of a new rule for Ranksmere; the repair's mana and the three gates still on seeds; the re-record. Process rules unchanged: appends to `docs/decision-updates/s77.md`; the handoff in ADR-203's four sections; probe before rule (ADR-167); every book ladder- and census-gated (ADR-204); push only when Chris asks.*

## Part 0 — Rulings and ADR appends
- **Ratified, S76 and since**: books 194–198; `maxCards` (Volmaw exactly forty at the Convocation, forty at most over the Journey's minimum — Chris); the six seeded fields and `open-no-power` as a study control; the Depths' and the Wurmspeaker's swaps; Nothing Sudden with a field and a door; `NO_POWER` as the base of all ten gate rules (Chris); Bant Flash Snakes registered. The implementer's calls stand.
- **ADR-168, one wording** (concern 136): a row clears when its estimate is at least +2 and its lower bound is positive, **on two seeds pooled** (ADR-202 for any clear under +5). The stricter reading (gain less error at least +2) was the planner's in S73 and is withdrawn; the two seeds do its work. By it **the Tally's Storm Shaman (+2.6 ± 1.2) and the Barrow's Nyxathid (+3.0 ± 1.8), both already pooled, are adopted.**
- **ADR-209 amended** (concern 129): against an opponent-facing plan, rule 4 brings two graveyard answers, not four; and the five combo-only readings (walls dead; spot removal out first; the plan guide shape; the −2 on a counter at an unnamed spell; book 114's Forerunner hold) are never taken from a fair list's plan.
- **Hydro Rock (concern 128) closes.** The Druid is answered, the loop starts in 13% of games, and the list holds 71: it wins as a list. The planner's 65% trigger was set for the loop and is withdrawn. Sultai's open matter is its bottom (concern 137 — Sultai Mill's Command row is Chris's).
- **Volmaw's rule stands** (concern 133): by Chris's own test it is a mill format with answers — the mill lists at 50.2% against the rest, five other lists level or better, none over 65. The play is worth 4.6 points there; that cost is accepted until his own run says otherwise.
- **Ranksmere's rule is replaced, pending a survey** (concern 132; Chris). Power-at-most-toughness is, in this pool, a ban on Flametongue Kavu that crowns the Rabble (74.2) and leaves Whelkin's list last in Whelkin's gate. The candidate: **no creature card with printed toughness under three.** If the survey shows a format, its name is **Nothing Weak** (Chris). Part 3.
- **Flash in Nothing Sudden** stays legal for now (Chris's call when he makes it): the table does not make a case — Flash Snakes is third at 64.5 behind two lists with no counter-magic — and the table understates the list for as long as concern 139 stands.
- **Book 198 stays narrow** (concern 140) until Part 1 reads; **concern 104 is parked** (12% is not plainly a fault).
- **Owed after this session**: the audit's remainder; the second seed on S74's sideboard worklist; attack triggers beyond the legends (130); card-rating v1.8 (every table will be on one pilot after Part 5 — the planner schedules it next); studies for Corontzasol and Abyssalume; Nothing Small and Half Ground; the basics cycle.

## Part 1 — The opponent's open mana (concern 139; a probe, and a book only if it is plain)
`pnpm open-mana-probe`, over saved games (Bant Flash Snakes, Bant Countersnake, the Writ, Countersnake and the Reeve list as the opponents holding up mana; six field lists against each, 20 matches a pairing):
- **Casts**: every spell cast into untapped mana that could pay for a counter or a flash creature *the opponent's registered list holds* — what was cast, what else was castable (a cheaper spell, two spells, nothing), what the opponent did, and the game after. Split by whether the caster had a second play that turn.
- **Attacks**: every attack into untapped mana and a known flash body or a tap ability on the table (Mystic Snake, Restoration Angel, Reaper's Forerunner, the Sower's Sphinx) — the attackers lost to it.
- **The counts that decide a book**: how often walking in cost a card against the line that did not (bait the cheaper spell first; cast two; hold the best for a tapped-out turn), by matchup.
**The read**: one shape repeating at ten percent of casts or more, with a line the pilot could have taken, names the book — the planner expects *the lesser spell first into open counter mana* as the narrowest, and wants the probe to say so or not. If no single shape carries it, the report is the result and the model (a price on the opponent's open mana and known instant-speed plays, read by cast, attack and block alike) is scoped for a session of its own. Either way: what book 198 would gain if widened to noncreature sorceries, read from the same games.

## Part 2 — The discard (concerns 107, 110; a book)
`lowestValueCard` throws away the highest mana value first: Char with a land in hand, the Reeve from its own list. **The rule**: a land the hand does not need (lands in play at or above the dearest card held, or two more lands held) goes first; then a further copy of a legend already in play or in hand; then the card rated lowest *in this matchup* (the list's guide and the opponent's shape where they speak, the rating where they do not) — never by cost alone. Seasoned Pyromancer's discard and the cleanup step both read it. *Measure*: the Pyromancer lists, the Reeve lists and Temur Ramp, paired, in their formats; the field at large must not move beyond noise; ladder and census. The 331 Pyromancer discards re-counted after.

## Part 3 — Ranksmere's second rule: the survey for Nothing Weak
- **First, say what Nothing Small's rule is** as it stands in `formats.ts`, and whether the candidate overlaps it.
- **`creatureShape: "toughnessAtLeast3"`** beside the existing shape (which stays in the code; the first Ranksmere table stays as a study).
- **Creatures with a star** (Chris's question) — the census is run on both readings:
  - *(a) a star is not a number: the card is illegal.* The rule reads "printed toughness three or more"; a player checks it at a glance; Dungrove Elder, a keystone elsewhere, is out with the others.
  - *(b) a star is legal*, as S75 read it under the first rule.
  List every starred creature in the pool and how each reading treats it (a \*/\*+1 is a star too). The planner leans (a); Chris rules on the census.
- **The census** (`grounds:census`, the Power banned): creatures legal by colour, tier and mana value (the planner's worry is the curve — how many legal creatures cost two or less, by colour); the keystones that leave (Flametongue Kavu, the Snakes, the Goblins, the Jet Witch) and those that stay (Clio; the walls; the Snail token's makers; the five guardians); the token makers legal, since tokens are not cards; registered lists by distance; and what removal is left to do — which burn and −X/−X spells no longer kill anything legal.
- **If the census shows twelve lists can be made**: seeds by the repaired repair (Part 4), Bant Silt and the mill lists among them, and a first table (100 game ones, 60 matches a pairing, seed 91), not recorded. *The read*: no list over 65; where Whelkin's list lands; and whether the format is something other than walls staring at walls (the mean game length and the share of games ended by decking, beside the Open's).

## Part 4 — The repair's mana, and the three gates on seeds (concern 134)
- **The repair replaces a mana source with a mana source**: a removed Mox or Lotus becomes a land of the list's colours (the list's land count is restored to its source's share), never a spell. And the fill is spread: no card enters more than a third of a format's seeds by repair alone unless nothing else is legal in the slot — say where that fires.
- **Re-seed** Hearthspire, Burnfallow and Nightbower (and Volmaw's fourteen, whose table is then re-run); Nightbower's Pall drops its plan or is replaced (concern 135).
- **First tables** for the three (100 game ones, 60 matches a pairing, seed 91; recorded as first tables, the seeds named as seeds). For each: the top and the cliff; the guardian's list's place; and for Burnfallow the colours lists actually ran, for Hearthspire what the mana looked like at one dual a pair.

## Part 5 — The re-record
The thirteen formats on pilot 195 and Volmaw, on the session's final pilot; `open:gen`; sub-tables; the reading list refreshed.

## Handoff
In ADR-203's shape. This session: the open-mana report and the book or the scope that follows it; the discard book's numbers; Nothing Small's rule; the Nothing Weak census on both star readings and its table if one was run; the repair's fix and the three first tables; the tables of record. Live concerns only. Owed.
