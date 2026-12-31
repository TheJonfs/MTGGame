# Pool Registry

Every card in the pool, its status, and the vocabulary it uses. Implementer updates status; planner curates membership.

Status: `planned` / `implemented` / `tested` / `cut`.

## Session 1 slice

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| mountain | Mountain | tested | addMana | |
| plains | Plains | tested | addMana | |
| island | Island | tested | addMana | |
| raging_goblin | Raging Goblin | tested | haste | exercised via fuzz (haste path unit-covered by eligibleAttackers) |
| goblin_piker | Goblin Piker | tested | — | vanilla 2/1; fixture 1 |
| hill_giant | Hill Giant | tested | — | vanilla 3/3; fixtures 13–14 |
| gray_ogre | Gray Ogre | tested | — | vanilla 2/2 for 2R; fixtures 2, 8, 9 |
| lightning_bolt | Lightning Bolt | tested | damage(anyTarget) | fixtures 1–3, 13 |
| shock | Shock | tested | damage(anyTarget) | same path as Bolt; fuzz-exercised |
| brute_force | Brute Force | tested | modifyPT(EOT) | fixtures 2, 14 |
| savannah_lions | Savannah Lions | tested | — | fixtures 4, 5 |
| suntail_hawk | Suntail Hawk | tested | flying | fuzz-exercised; flying path fixture 9 |
| wind_drake | Wind Drake | tested | flying | fixture 9 |
| serra_angel | Serra Angel | tested | flying, vigilance | fixture 7 |
| man_o_war | Man-o'-War | tested | triggered(ETB) bounce | fixture 6 (self-bounce edge, no carve-out needed) |
| cloudkin_seer | Cloudkin Seer | tested | flying, triggered(ETB) draw | fixture 12 |
| counterspell | Counterspell | tested | counter | fixture 3 |
| boomerang | Boomerang | tested | bounce(permanent) | fixture 4 |
| pacifism | Pacifism | tested | aura, restrict(both) | fixtures 4, 5; uses new `attached` scope |
| divination | Divination | tested | draw | unit-covered (sorcery timing) + fuzz |

## Session 2 additions

(Implementer-derived in S2; ratified by ADR-023, including the Rumbling Baloth substitution.)

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| forest | Forest | tested | addMana | |
| grizzly_bears | Grizzly Bears | tested | — | vanilla 2/2 |
| elvish_visionary | Elvish Visionary | tested | triggered(ETB) draw | S2 fixture 9 |
| timberland_guide | Timberland Guide | tested | triggered(ETB) addCounters | fixtures 8, 9; self-target edge like Man-o'-War |
| centaur_courser | Centaur Courser | tested | — | vanilla 3/3; anthem + block-order fixtures |
| rumbling_baloth | Rumbling Baloth | tested | — | vanilla 4/4; **substituted for the brief's Rhox Brute**, which is {2}{R}{G} (uncastable in mono-green); Chris-approved 2026-08-19 |
| pelakka_wurm | Pelakka Wurm | tested | trample, triggered(ETB) gainLife, triggered(DIES) draw | dies-trigger quadruple fixture |
| giant_growth | Giant Growth | tested | modifyPT(EOT) | |
| blaze | Blaze | tested | damage(anyTarget, X) | X enumeration (ADR-017) |
| raise_the_alarm | Raise the Alarm | tested | createToken | |
| glorious_anthem | Glorious Anthem | tested | static modifyPT(creaturesYouControl) | |
| soldier_1_1 | Soldier Token | tested | — | token def, `data/cards/tokens/` |

## Session 3 additions

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| siege_gang_commander | Siege-Gang Commander | tested | triggered(ETB) createToken ×3, activated(sac Goblin) damage | S3 fixtures 1, 1b, 2 |
| goblin_1_1 | Goblin Token | tested | — | token def, colors R (ADR-019) |
| boggart_brute | Boggart Brute | tested | menace | fixtures 9–9c; dead-end-free enumeration |
| bonesplitter | Bonesplitter | tested | equipment, static modifyPT(attached) | fixtures 4, 8 |
| loxodon_warhammer | Loxodon Warhammer | tested | equipment, static modifyPT + grantKeyword(trample, lifelink)(attached) | fixtures 5, 6b, 13 |
| mind_stone | Mind Stone | tested | addMana {C}, activated(sac self) draw | first non-land producer (R-033); fuzz-caught canPay fix |
| darksteel_myr | Darksteel Myr | tested | indestructible | fixture 12 |
| fencing_ace | Fencing Ace | tested | double strike | fixtures 8, 8b |
| prey_upon | Prey Upon | tested | fight | ADR-022; fixtures 7, 7b, 13 |
| deadly_recluse | Deadly Recluse | tested | reach, deathtouch | fixtures 6, 6b, 7 |
| gladecover_scout | Gladecover Scout | tested | hexproof | fixture 10 |
| blurred_mongoose | Blurred Mongoose | tested | shroud, can't be countered | fixture 11 (R-032) |

## Session 4 additions

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| swamp | Swamp | tested | addMana | |
| doom_blade | Doom Blade | tested | destroy(nonblack creature) | S4 fixture 1, 1b |
| terror | Terror | tested | destroy(nonartifact nonblack creature) | regeneration clause ignored; fixture 1 |
| swords_to_plowshares | Swords to Plowshares | tested | exile, gainLife(ref targetPower, controllerOfTarget) | ADR-028; fixtures 2, 2b |
| wrath_of_god | Wrath of God | tested | destroyAll | fixture 3 |
| pyroclasm | Pyroclasm | tested | damageAll(2) | fixture 4 |
| duress | Duress | tested | discard(casterChooses, filter noncreature nonland) | ADR-029; fixtures 5, 5b; targets opponentPlayer (new predicate) |
| mind_rot | Mind Rot | tested | discard(ownerChooses, 2) | fixtures 6, 6b |
| hymn_to_tourach | Hymn to Tourach | tested | discard(random, 2) | power level flagged for later curation; fixture 7 |
| phyrexian_rager | Phyrexian Rager | tested | triggered(ETB) draw + loseLife | fixture 8; first loseLife user |
| nekrataal | Nekrataal | tested | first strike, triggered(ETB) destroy(targeted) | fixture 9; 603.3d path |
| vampire_nighthawk | Vampire Nighthawk | tested | flying, deathtouch, lifelink | keyword composition; fixture 12 |
| child_of_night | Child of Night | tested | lifelink | fixture 2 |
| typhoid_rats | Typhoid Rats | tested | deathtouch | fixtures 4, 9 |
| goblin_chieftain | Goblin Chieftain | tested | haste, static modifyPT + grantKeyword scope{creaturesYouControl, Goblin, other} | ADR-020 first user; fixture 10 |
| curiosity | Curiosity | tested | aura, triggered(DEALS_DAMAGE_TO_PLAYER, source attached, player opponentOfController, optional) draw | ADR-021/027 first user; fixtures 11a-c |

## Session 5 additions

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| control_magic | Control Magic | tested | aura, static gainControl(attached) | ADR-033; R-020; S5 fixtures 1–4 |
| zombify | Zombify | tested | returnFromGraveyard(to battlefield) | fixtures 7–7c |
| gravedigger | Gravedigger | tested | triggered(ETB, optional) returnFromGraveyard(to hand) | fixtures 8–8c |
| rancor | Rancor | tested | aura, static modifyPT + grantKeyword(trample)(attached), triggered(DIES, self) return to owner's hand | scope `self` first user (R-041); fixtures 9–9c |
| drana_kalastria_bloodchief | Drana, Kalastria Bloodchief | tested | flying, legendary, activated(X) modifyPT ×2 | legend rule (R-025); "-X" P/T deltas; fixtures 5–6c; prizeOnly since ADR-081 (was shopTier 3 — pooled before guardianhood) |
| mystic_snake | Mystic Snake | tested | flash, triggered(ETB) counter(target spell) | fixtures 10–11 |

## Session 8 additions

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| cunning_tactician | Cunning Tactician | tested | vigilance, activated({W}+T) tapTarget | **first custom card** (ADR-053); `source: custom`, `text` field; s8 fixtures 1–3; first tapTarget user; art per ADR-052 (4 candidates → Chris picks) |

Deck B swap (S8): −1 Savannah Lions, −1 Fencing Ace, +2 Cunning Tactician.

## Session 15 additions (the tutor batch, ADR-068)

| cardId | name | status | vocabulary | prizeOnly | notes |
|---|---|---|---|---|---|
| rampant_growth | Rampant Growth | implemented | searchLibrary(basicLand → battlefield, entersTapped) | no | Amendment 1; enters-tapped special ETB rule (manifest §4 sanctioned); landfall fires; shuffle after (CR 701.19) |
| demonic_tutor | Demonic Tutor | implemented | searchLibrary(anyCard → hand) | no | Amendment 1; power-outlier drawer with Hymn (Shandalar-nasty by design) |
| black_lotus | Black Lotus | implemented | activated({T}, sac self) addMana(choice 3 of any one colour) | **yes** | Amendment 2: five colour actions at activation, no stack; never auto-paid; never shop stock — boss/lair treasure (M6b content) |

Deck swaps (S15, ADR-068): C −1 Forest −1 Centaur Courser +2 Rampant Growth; D −1 Zombify +1 Demonic Tutor; Lotus in no deck.

## Session 16 additions (the one-drops, ADR-070)

| cardId | name | status | vocabulary | prizeOnly | notes |
|---|---|---|---|---|---|
| llanowar_elves | Llanowar Elves | implemented | activated({T}) addMana({G}) on a creature | no | Scryfall re-verified ({G} Elf Druid 1/1, "{T}: Add {G}."); first creature mana producer — R-047 summoning-sickness gate; Green starter ×2 |
| cathartic_adept | Cathartic Adept | implemented | activated({T}, target player) mill(1, target) | no | Scryfall re-verified ({U} Human Wizard 1/1, "{T}: Target player mills a card."); Amendment 3 / R-046; Blue starter ×2; AI mill value 0.1 (nuisance) |

Starters (S16, ADR-069/070): the five authored 30-card mono starters live in `data/world/starters.json` (Green +2 Elves −1 Forest −1 Bears; Blue +2 Adept −1 Island −1 Seer, per ADR-070); slice decks A–E are enemy/ladder infrastructure only.

## Session 17 additions (Expansion 1 — the Bestiary's Arsenal, ADR-074/075/076)

All real cards Scryfall re-verified before encoding; ⚠-row outcomes are in the S17 handoff (nine rows differed from the planner's draft — Scryfall values encoded). prizeOnly: none.

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| werebear | Werebear | implemented | creature mana ability; conditional static (graveyardCount ≥ 7 → +3/+3) | A4 threshold |
| little_bear | Little Bear | implemented | flash; ETB untapTarget(other creatureYouControl) + addCounters `if` Bear | first untapTarget resolver |
| mother_bear | Mother Bear | implemented | graveyard-zone ability {3}{G}{G}, exileSelf, sorcery → two bear_2_2 | A5; cost {3}{G}{G} (planner draft said {1}{G}) |
| moss_viper | Moss Viper | implemented | deathtouch | |
| treetop_snarespinner | Treetop Snarespinner | implemented | reach, deathtouch; sorcery-speed {2}{G} counter on creatureYouControl | |
| airship_crash | Airship Crash | implemented | destroy anyOf(artifact, enchantment, creature withKeyword flying); cycling {2} | A5 cycling; or-predicate |
| baru_wurmspeaker | Baru, Wurmspeaker | implemented | static Wurms +2/+2 trample (subtype scope); {7}{G},{T} wurm_4_4 with reduceBy maxPower(Wurm) | A4 reduction; legendary (pool-legal, ADR-076) |
| gaean_wurm | Gaean Wurm (custom #2) | implemented | static modifyPT count(Forest you control) | A4; art candidates S18 |
| mist_raven | Mist Raven | implemented | flying; ETB bounce target creature | cost {2}{U}{U} (draft said {2}{U}) |
| waterfront_bouncer | Waterfront Bouncer | implemented | {U},{T}, discard 1: bounce creature | cost {1}{U} (draft {U}); discard cost |
| essence_scatter | Essence Scatter | implemented | counter target creatureSpell | spell-type predicate |
| gravitational_shift | Gravitational Shift | implemented | statics withKeyword/withoutKeyword flying ±2/+0 | keyword-filtered scopes |
| aether_channeler | Aether Channeler | implemented | ETB modal: bird token / bounce other nonlandPermanent / draw | A6 |
| aven_fisher | Aven Fisher | implemented | flying; DIES optional draw | cost {3}{U} |
| air_elemental | Air Elemental | implemented | 4/4 flying | ADR-074 |
| master_decoy | Master Decoy | implemented | {W},{T}: tapTarget creature | |
| scepter_of_dominance | Scepter of Dominance | implemented | {W},{T}: tapTarget permanent | cost {1}{W}{W} (draft {W}{W}) |
| disenchant | Disenchant | implemented | destroy anyOf(artifact, enchantment) | |
| youthful_valkyrie | Youthful Valkyrie | implemented | flying; observed ETB (other Angel you control) → counter on self | 1/3 (draft 1/1?) |
| restoration_angel | Restoration Angel | implemented | flash, flying; optional ETB exileThenReturn(other non-Angel creatureYouControl) | A8; "you may … target" — not "up to one" |
| inspiring_overseer | Inspiring Overseer | implemented | flying; ETB gain 1 + draw | |
| skirk_prospector | Skirk Prospector | implemented | sac Goblin: add {R} (deliberate, one action) | |
| hordeling_outburst | Hordeling Outburst | implemented | three goblin_1_1 | |
| goblin_grenade | Goblin Grenade | implemented | additionalCost sac Goblin; 5 damage anyTarget | A7 |
| goblin_matron | Goblin Matron | implemented | optional ETB searchLibrary subtype:Goblin → hand | subtype search |
| indulgent_aristocrat | Indulgent Aristocrat | implemented | lifelink; {2}, sac a creature: +1/+1 counter on each Vampire (scope) | "a creature" incl. itself; Vampire Noble |
| blood_artist | Blood Artist | implemented | observed DIES (source any, creature) → target player loses 1, you gain 1 | cost {1}{B} (draft {B}); look-back under Wrath |
| bitterblossom | Bitterblossom | implemented | UPKEEP (yours): lose 1, faerie_rogue_1_1_flying | Kindred Enchantment — Faerie encoded as Enchantment + subtype |
| dark_ritual | Dark Ritual | implemented | spell addMana {B}{B}{B} | book of shame 12 |
| waste_not | Waste Not | implemented | DISCARD (opponent) ×3: creature → zombie_2_2; land → {B}{B}; noncreature nonland → draw | triggered mana |
| tendrils_of_corruption | Tendrils of Corruption | implemented | damage count(Swamp you control) + gainLife same | A4 at resolution |
| hypnotic_specter | Hypnotic Specter | implemented | flying; DEALS_DAMAGE_TO_PLAYER (self, opponent) → discard 1 random | ADR-074 |

Tokens added: bear_2_2 (G), bird_1_1_flying (W), wurm_4_4 (G), zombie_2_2 (B), faerie_rogue_1_1_flying (B). Pool 72 → 104 cards (+5 tokens = 109 loader entries). Beast decklists (30 cards as listed; ADR-074 says 40 — planner reconciles in S18) live in `packages/sim/src/expansion-decks.ts` for fuzz/ladder until the S18 catalog adopts them.

## Session 19 additions (bestiary round 2 + quests, ADR-078)

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| faerie_formation | Faerie Formation | tested | flying, activated (createToken + draw) | {4}{U} 5/4; activation {3}{U} Scryfall-confirmed (the Gatherer bare-{3} was an artifact); U tier-3 signature; shopTier 3 |
| faerie_1_1_u | Faerie Token (1/1 U, flying) | tested | token def | colors ["U"] per ADR-019; distinct from Bitterblossom's black Faerie Rogue |
| *(manalinks)* | — | — | `permanentOnBattlefield` of a plain basic | S19 round 2 (Chris): a manalink starts every duel with a REGULAR basic land of its colour in play — no bespoke defs (the five manalink_* artifacts were cut the same session they were born) |

## Session 20 additions (dungeons and duals, ADR-079)

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| tundra / underground_sea / badlands / taiga / savannah / scrubland / volcanic_island / bayou / plateau / tropical_island | ABU duals (×10) | tested | two plain tap abilities (the solver's customers) | shopTier R; OLGC printings (earlier of two); unsellable ("priceless") pending the R economy |
| hallowed_fountain / watery_grave / blood_crypt / stomping_ground / temple_garden / godless_shrine / steam_vents / overgrown_tomb / sacred_foundry / breeding_pool | Ravnica shocklands (×10) | tested | A9 entersChoice {pay 2 life, else tapped} | shopTier 2, priceOverride 45; RVR retro-frame printings (#397–415) |
| secluded_steppe/lonely_sandbar/barren_moor/forgotten_cave/tranquil_thicket | cycling lands | tested | entersTapped + cycling {C} | shopTier 1, priceOverride 10 |
| evolving_wilds | Evolving Wilds | tested | tap+sac self → searchLibrary basic to battlefield tapped | shopTier 1, priceOverride 12; BRC #184 old frame |
| reya_dawnbringer | Reya Dawnbringer | tested | upkeep optional trigger + returnFromGraveyard(creature) | prizeOnly (ADR-081 unification — sole channel: her own defeat-drop); INV #33 |
| arcanis_the_omnipotent | Arcanis the Omnipotent | tested | {T}: draw 3; {2}{U}{U}: bounce scope self | prizeOnly (ADR-081); ONS #66 |
| drakuseth_maw_of_flames | Drakuseth, Maw of Flames | tested | ATTACKS trigger + A8 range targets + targetSpec damage fan-out | prizeOnly (ADR-081); CMM #535 |
| titania_protector_of_argoth | Titania, Protector of Argoth | tested | ETB returnFromGraveyard(LAND — new predicate); observed land-DIES → token | prizeOnly (ADR-081); MH2 #416 |
| mox_pearl / mox_sapphire / mox_jet / mox_ruby / mox_emerald | the five Moxen | tested | {0} artifact, tap for one colour | prizeOnly (dungeon prizes); LEA Dan Frazier by the default rule; 4-cap applies once owned (Chris) |
| elemental_5_3_g | Elemental Token (5/3 G) | tested | token def | Titania's token |

## Session 22 additions (the Lords' Expansion — A10, ADR-081/082)

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| the_unwinder | The Unwinder | tested | RETURNED_TO_HAND observed trigger (w1); returnToHand cost (w2) | custom Legendary {1}{U}{U}{R}{G} 3/4; prizeOnly (Spiral Spire sole-drop); printedAsset. **2026-09-15 (Chris): the trigger deals 3 damage (was 1)** — def, text and the as-printed render v2 together. |
| the_usher | The Usher | tested | temporary reanimate (w3) + who:any graveyard target; observed DIES drain | custom Legendary {1}{B}{B}{W}{R} 5/5; prizeOnly (Charnel Court); printedAsset |
| the_warden | The Warden | tested | UNTAPPED law + event addressing (w5); ATTACKS + A8 range tap | custom Legendary {1}{W}{W}{G}{B} 4/4 vigilance reach; prizeOnly (Argent Bastion); printedAsset |
| the_stoker | The Stoker | tested | unlessPay fork (w7); grantAbility hand cycling (w8); SPELL_CAST activation | custom Legendary {1}{R}{R}{B}{U} 5/5; prizeOnly (Furnace Gate); printedAsset |
| the_sower | The Sower | tested | LAND_PLAYED activation; subtype:Forest search; sphinx token maker | custom Legendary {1}{G}{G}{W}{U} 4/4; prizeOnly (Verdant Throne); ?-cost {3}{W}{U} pending S22b sims; printedAsset |
| aetherbolt | Aetherbolt | tested | two independent targets, per-target fizzle (zero new words) | custom {1}{U}{U}{R} Instant; shopTier R; printedAsset |
| tainted_phoenix | Tainted Phoenix | tested | graveyard-zone UPKEEP trigger + optionalCost (w9) | custom {1}{B}{R} Zombie Phoenix 2/2 flying haste (type line per ruling); shopTier R; printedAsset |
| aether_mutation | Aether Mutation | tested | targetManaValue count-ref tokens | APC #91; gold→R; tokens fizzle with the target (matches ruling) |
| graceful_restoration | Graceful Restoration | tested | withCounters rider; powerAtMost + A8 range mode; returnFromGraveyard targetSpec fan-out | MH2 #201; gold→R |
| phyrexian_purge | Phyrexian Purge | tested | any-number request-loop (w4) + additionalCost life perTarget | MIR #273 (sole printing, Reserved List); gold→R; no refund on counter (fixture) |
| experimental_overload | Experimental Overload | tested | typed graveyardCount pt-ref token (basePT lock); instantOrSorcery graveyard predicate; selfExileOnResolve | M21 #218; gold→R; may-return encoded as up-to-one target at cast (R-074 simplification) |
| glare_of_subdual | Glare of Subdual | tested | tapCreature cost (w6); artifact-or-creature anyOf target | RAV #207; gold→R |
| vindicate | Vindicate | tested | destroy anyPermanent (existing predicate) — the pool's first land destruction | APC #126; gold→R |
| temporal_spring | Temporal Spring | tested | bounce to:libraryTop | APC #125; gold→R; deliberately never fires RETURNED_TO_HAND (ratified) |
| frondland_felidar | Frondland Felidar | tested | grantAbility battlefield scope withKeyword(vigilance) (w8 sibling) | IKO #186; gold→R; grants to himself per ruling (fixture) |
| abrade | Abrade | tested | A6 modal (zero new words) | shopTier 1, priceOverride 12; BRC #111 printing override (red's law-breaker, accessible-answers doctrine) |
| saproling_1_1_g | Saproling Token (1/1 G) | tested | token def | Aether Mutation's tokens |
| sphinx_4_4_wu | Sphinx Token (4/4 WU, flying vigilance) | tested | token def | the Sower's activation |
| weird_x_x_ur | Weird Token (X/X UR) | tested | token def (printed 0/0; basePT locks X at creation) | Experimental Overload |
| law_risen_tide / law_tithe / law_intake / law_toll / law_season | the five stronghold laws | tested | uncastable prizeOnly Artifact Enchantments (extraLandDrops; observed DIES; imposeEntersTapped; SPELL_CAST + eventPlayer damage; scoped UPKEEP counters) | S22b (R-077): battlefield furniture, injected per-battle on the lord's side; never shop/roll/deck-legal; data/cards/laws/ |

### S23 — the fun batch (ADR-084; fun-batch-s23.md is the spec)

| cardId | name | status | vocabulary | notes |
|---|---|---|---|---|
| thundersnake | Thundersnake | tested | END_STEP trigger (first collector, R-084) + self-`sacrifice` effect word (new) | custom {R}{R} Elemental Snake 4/1 trample haste; shopTier 2 (formula 18g — the spec's 12 was ruled a slip); the Ball Lightning family at 10-life scale; Unearth breadcrumbed as its second act |
| gallows_djinn | Gallows Djinn | tested | ATTACKS + BLOCKS triggers (BLOCKS first collector, R-084) with eventPlayer/eventObject damage addressing (zero new words) | custom {2}{B}{B} Djinn 5/5; shopTier 2 (30g); the Juzam homage — the upkeep tax redesigned as an aggression tax; Djinn typed to keep the Stoker's efreet unique |
| traumatizer | Traumatizer | tested | **S31 retext (ADR-107; R-094 words 1–2)**: triggered(DEALS_DAMAGE_TO_PLAYER, source any + controller you + type Creature, player any) mill {ref: eventDamage ×2} who: eventPlayer | custom {2}{U}{U} Nightmare 2/4 flying; shopTier 2 (30g). S23: its own combat damage only (eventDamage ref ×times, ref-family member six). **S31: the archetype anchor — every creature its controller has drives the mill; copies stack additively; deals damage, not combat damage (Arc Mage, a pinger); damage to a creature does not count** (six fixtures in s31-anchors; the three S23 fixtures still hold). AI: book 45. Printed render v3 (Chris, 2026-09-07). Tessaly ×3, Pell ×3, Varro ×2, Quill ×1. |

## Ceiling anchors (not yet scheduled)
Ceiling complete as of S5 (see mechanics-manifest §3). Further additions are card batches using existing vocabulary.

## Slice decklists (S5 brief Part 3; 40 cards each)
- **A red:** 17 Mountain, 4 Raging Goblin, 2 Goblin Piker, 3 Lightning Bolt, 2 Shock, 2 Blaze, 3 Boggart Brute, 2 Siege-Gang Commander, 2 Bonesplitter, 2 Goblin Chieftain, 1 Pyroclasm.
- **B white-blue (S8 swap: −1 Savannah Lions, −1 Fencing Ace, +2 Cunning Tactician):** 8 Plains, 9 Island, 2 Serra Angel, 2 Man-o'-War, 2 Cloudkin Seer, 2 Counterspell, 1 Pacifism, 1 Raise the Alarm, 1 Glorious Anthem, 1 Fencing Ace, 2 Cunning Tactician, 1 Loxodon Warhammer, 1 Mind Stone, 2 Swords to Plowshares, 1 Wrath of God, 2 Curiosity, 2 Control Magic.
- **C green:** 17 Forest, 3 Elvish Visionary, 3 Timberland Guide, 2 Centaur Courser, 2 Rumbling Baloth, 2 Pelakka Wurm, 1 Giant Growth, 3 Prey Upon, 2 Deadly Recluse, 2 Gladecover Scout, 1 Blurred Mongoose, 2 Rancor.
- **D black:** 17 Swamp, 2 Typhoid Rats, 2 Child of Night, 3 Vampire Nighthawk, 2 Phyrexian Rager, 3 Nekrataal, 2 Doom Blade, 1 Terror, 1 Duress, 1 Hymn to Tourach, 2 Drana, 2 Gravedigger, 2 Zombify.
- **E Simic (new, S5):** 9 Forest, 8 Island, 3 Mystic Snake, 2 Counterspell, 2 Boomerang, 2 Wind Drake, 2 Man-o'-War, 2 Cloudkin Seer, 2 Curiosity, 3 Grizzly Bears, 3 Elvish Visionary, 2 Deadly Recluse.

(Rotated out of decks but still `tested` pool members: Gray Ogre, Boomerang, Hill Giant, Brute Force, Suntail Hawk, Wind Drake, Darksteel Myr, Savannah Lions.)

## Test-only cards (not pool members)
`test_fs_soldier` (first strike body), `test_pinger` ({1},T: 1 damage), `test_wrath` ({2} sorcery, destroy all creatures), `test_goblin_martyr` ({R} 1/1 Goblin, dies: draw), `test_pyroclasm` ({1}{R} sorcery, 2 to all creatures) — live in the engine test harness, never in `data/cards/`. Per ADR-018 they are permanent fixtures: engine tests never depend on pool membership.

## Scryfall printings (art:fetch)

Resolved per `docs/art/printings.md`; regenerate with `pnpm art:fetch`. Flagged rows appear in the session handoff, not here.

| cardId | set | collector | artist | scryfallId |
|---|---|---|---|---|
| abrade | brc | 111 | Jonas De Ro | cccbc616-5592-4051-a066-a325209f349e |
| absorb | inv | 226 | Andrew Goldhawk | 5d6a0f3e-457f-41f5-be26-5fb249874f1a |
| aether_channeler | dmu | 42 | Caio Monteiro | 60afeb75-2c1e-4634-8c83-88b1dddb77c2 |
| aether_mutation | apc | 91 | Ron Spencer | a9507116-ede8-40a1-8fa3-705e6f6f64c0 |
| air_elemental | lea | 46 | Richard Thomas | 69c3b2a3-0daa-4d42-832d-fcdfda6555ea |
| airship_crash | fin | 171 | Enora Mercier | ec91c4e4-711f-464d-bc83-e6813f4fdcdb |
| altar_of_dementia | tmp | 276 | Brom | 4f2da99f-3c53-4980-97d6-2158c765aac0 |
| angel_of_the_ruins | brc | 68 | Viko Menezes | f95bbb9b-aeae-4c3d-9106-3bb4cd8140c2 |
| angelic_destiny | m12 | 3 | Jana Schirmer & Johannes Voss | a0cd7438-fde2-4e26-9c34-52c476a971e9 |
| arc_mage | nem | 77 | Terese Nielsen | 62982dab-4c27-45b3-9740-38fec3df7226 |
| arcanis_the_omnipotent | ons | 66 | Justin Sweet | 90865f52-c062-4505-a204-b4d7d4b3fc4c |
| artisan_of_kozilek | roe | 2 | Jason Felix | 3ac80eb8-321d-476a-87e7-d25bdac6a91c |
| aven_fisher | ody | 63 | Christopher Moeller | 5b27130d-2296-4076-9829-15ab63081896 |
| badlands | olgc | 2016NA | Filip Burburan | 644aba21-1fa7-4483-b9bf-56c5fe4d8975 |
| balance | leb | 3 | Mark Poole | 0f2c32a0-ee97-4239-94e3-aabab91dab83 |
| barren_moor | ons | 312 | Heather Hudson | 45be3811-a223-4c45-9b24-0317f2d53c60 |
| baru_wurmspeaker | dmc | 26 | Andrew Mar | 2cae4149-d8ef-4772-9db4-cb576bef61b5 |
| basilisk_collar | wwk | 122 | Howard Lyon | 55cdba1b-7a80-435f-9cff-b9365f62e311 |
| bayou | olgc | 2019A | Raoul Vitale | 771ab45c-1a14-4ea1-b35a-1cb00a0fc5ff |
| birds_of_paradise | lea | 186 | Mark Poole | 55fe6449-1f23-43dc-adee-d144cd505b5c |
| bitterblossom | mor | 58 | Rebecca Guay | 8145fed6-6b51-420a-84cf-4ea5e0aa1883 |
| black_lotus | lea | 232 | Christopher Rush | b0faa7f2-b547-42c4-a810-839da50dadfe |
| blanchwood_armor | usg | 237 | Paolo Parente | 9b5f3776-74f4-4626-833b-e1b0921d3cbc |
| blaze | por | 118 | Gerry Grace | f175c959-3b5d-46a3-9194-fad2359bbff9 |
| blood_artist | avr | 86 | Johannes Voss | 2e1fb442-68ff-4249-8e44-87edf6fae211 |
| blood_crypt | rvr | 397 | Rob Alexander | 0a4abd89-28d2-4458-81d7-4f3b43fd0184 |
| blurred_mongoose | inv | 183 | Heather Hudson | 4b073e3f-6a6f-495a-ab16-39d906b660f1 |
| boggart_brute | ori | 133 | Igor Kieryluk | 9d735ebf-61a4-4507-9399-6d32c8903ded |
| bonesplitter | pal03 | 8 | Darrell Riche | ae31d513-7412-4467-b497-a7183ff29a42 |
| boomerang | leg | 48 | Brian Snõddy | b8286edd-644b-4135-8dca-af97f3920de3 |
| brainstorm | ice | 61 | Christopher Rush | 8d42d7aa-7f53-4cfc-842a-086aab2448d1 |
| brainsurge | mh3 | 399 | Liiga Smilshkalne | 95a6997b-a8b1-4655-a9b0-5f9a305ca96e |
| breeding_pool | rvr | 399 | Rob Alexander | f920e32c-8a4b-4152-be3a-02810f3e5f13 |
| bribery | mmq | 62 | Andrew Robinson | dfc0ea8a-62f6-49e8-8eec-9748870bc596 |
| brute_force | plc | 116 | Wayne Reynolds | 82d43220-1e4e-4b61-9844-51c8bb5dde35 |
| buried_alive | wth | 63 | Brian Horton | 56b92eb5-72b0-46b4-8b16-8a7a7ac80f56 |
| captain_of_the_watch | m10 | 6 | Greg Staples | e6c26b98-790e-403b-b94b-261a4c92e721 |
| cathartic_adept | ala | 34 | Carl Critchlow | 8e63626d-f55c-4155-9712-511f591c0614 |
| centaur_courser | m10 | 172 | Vance Kovacs | 03354b67-7df2-4b4b-a996-a37550e58561 |
| char | rav | 117 | Adam Rex | ff3a24af-e995-4d05-ac2c-e9676048675d |
| child_of_night | m10 | 88 | Ash Wood | e1f7a9a7-3679-4a18-a52a-e3a8ab16ad32 |
| cloudkin_seer | m20 | 54 | Anastasia Ovchinnikova | e2111753-a930-403f-9d94-a86dfcb069da |
| cloudshift | avr | 12 | Howard Lyon | 35b06c8f-5f08-43bd-a548-2a98ba30fd41 |
| control_magic | lea | 52 | Dameon Willich | 7b52f459-c703-4a0b-9114-ff69eec61287 |
| counterspell | lea | 54 | Mark Poole | 0df55e3f-14de-46ef-b6b1-616618724d9e |
| curiosity | exo | 29 | Val Mayerik | fee17ef5-7e1a-42ae-b680-df81204df7dd |
| dark_ritual | lea | 98 | Sandra Everingham | ebb6664d-23ca-456e-9916-afcd6f26aa7f |
| darksteel_myr | som | 151 | Randis Albion | 0f5712cf-c6a9-4a2e-90db-8ca17c621724 |
| dawnwing_marshal | fdn | 570 | Aldo Domínguez | 807db84f-addb-4ef0-b9ba-32b3e1bced3d |
| dazzling_angel | fdn | 9 | Daneen Wilkerson | 027dc444-e544-4693-8653-3dcdda530162 |
| deadly_recluse | m10 | 175 | Warren Mahy | 6ab810f1-21d6-4a98-b77a-e455370aa6cc |
| demonic_tutor | lea | 104 | Douglas Shuler | 711d4d54-5520-4de8-9b93-79902ed8e562 |
| diabolic_edict | tmp | 128 | Ron Spencer | a2ecf2ee-1e2d-4ab2-8b2c-717c794b09b2 |
| disenchant | lea | 18 | Amy Weber | 2722d7e2-61c6-4934-9c21-875ee78fd06c |
| divination | m10 | 49 | Howard Lyon | 3102cec9-1cdc-4946-a2dd-caf04eaa8b97 |
| doom_blade | m10 | 93 | Chippy | 6e19acff-f3dd-417a-a9ab-ea3e36c1ba61 |
| dragon_fodder | ala | 97 | Jaime Jones | 9eab4120-e7d8-4132-a304-30b88e3175e2 |
| dragon_mage | scg | 87 | Matthew D. Wilson | 7687a201-0ecc-4739-86e3-3b4090d345a8 |
| drakuseth_maw_of_flames | cmm | 535 | Grzegorz Rutkowski | c34ec655-4210-4237-92e4-c9adf207e2e0 |
| drana_kalastria_bloodchief | roe | 107 | Mike Bierek | aca8d295-e8e9-4213-bc9b-f1acf57fb520 |
| dread_presence | m20 | 96 | Anthony Palumbo | 0430db1a-5cad-4444-ba93-57fb32e65606 |
| dungrove_elder | m12 | 171 | Matt Stewart | b8b4ebbf-1613-42a0-97ff-2f36dc8d984a |
| duress | usg | 132 | Lawrence Snelly | ca367f49-0f4a-4b7f-8104-851893fbcd8a |
| elvish_visionary | ala | 130 | D. Alexander Gregory | faccfa5f-4d89-4a86-92d7-36cb5a16c5c9 |
| emeria_angel | zen | 11 | Jim Murray | 8b386d39-ba41-42f8-ba05-f9ed602ee23f |
| entomb | ody | 132 | Ron Spears | f60a2091-fb97-4f04-911b-fce9b6351044 |
| essence_scatter | m10 | 51 | Jon Foster | c231101e-6620-46fc-a0ad-a53291d12dc2 |
| evolving_wilds | brc | 184 | Steven Belledin | 1334e6ac-1edb-4945-935c-0e0ccdde134d |
| experimental_overload | m21 | 218 | Lie Setiawan | 6f1bace4-a327-4eb6-a6ef-8394e76c06b7 |
| faerie_formation | eld | 316 | Ryan Yee | 15709316-7382-46b9-9b70-53a5147e7051 |
| faerie_macabre | shm | 66 | rk post | ead8befa-27dd-4ec4-b317-1c231407e0ac |
| fencing_ace | rtr | 11 | David Rapoza | a42d3066-f4ec-4d28-83ab-e48141206c72 |
| flametongue_kavu | pls | 60 | Pete Venters | e5056bca-bd90-4b50-8630-105558f8ef92 |
| forest | leb | 300 | Christopher Rush | b5a922eb-49c7-45f0-92bc-671d7a8758f4 |
| forgotten_cave | ons | 317 | Tony Szczudlo | c5202668-a32c-4473-b272-e86264992576 |
| frondland_felidar | iko | 186 | Steve Prescott | ab220695-e1a9-45ec-a1b1-5a82c9c90a03 |
| furnace_whelp | 5dn | 65 | Matt Cavotta | a1726eba-c471-40bd-a487-40d910b75d64 |
| gaeas_touch | drk | 77 | Mark Poole | 0e1ae3d6-6d96-4db6-bbc4-cee91bae6cf7 |
| giant_growth | lea | 197 | Sandra Everingham | 367dbefe-3366-408e-9fcf-7dc00f8cc201 |
| gladecover_scout | m12 | 178 | Allen Williams | 26710d5c-01d1-498b-9f54-521dfd195843 |
| glare_of_subdual | rav | 207 | Zoltan Boros & Gabor Szikszai | ed6166c1-3c2e-47af-873e-d3b39f42bd27 |
| glimpse_the_unthinkable | rav | 208 | Brandon Kitkouski | 48058253-54b8-403b-8d95-94d8da986e69 |
| glorious_anthem | usg | 15 | Kev Walker | 61f867c5-0727-4408-b479-b81518daa0ec |
| goblin_chieftain | m10 | 139 | Sam Wood | f5c8a4a4-1611-4188-9c59-8aefb016b5ad |
| goblin_grenade | fem | 56a | Ron Spencer | 8837eaba-9602-4f63-9897-85583fcdcf51 |
| goblin_matron | p02 | 100 | Daniel Gelon | f99dc21c-8600-49bf-b0a3-c981f7ec7ac3 |
| goblin_piker | p02 | 102 | DiTerlizzi | 2786834d-dbda-40ce-82a4-e518cd554312 |
| godless_shrine | rvr | 401 | Rob Alexander | f34831d4-1624-4c95-a08b-baa1e0978742 |
| graceful_restoration | mh2 | 201 | Robbie Trevino | f03d7c3c-02f2-4c42-bcfa-0b83de30f607 |
| gravedigger | por | 95 | Scott M. Fischer | b979d70e-d514-420f-886c-f60e2bb1861f |
| gravitational_shift | roe | 69 | Svetlin Velinov | bad32b9f-0aa4-4036-90e6-c087cffd52e7 |
| gray_ogre | lea | 156 | Dan Frazier | 73ae5276-b607-4f23-a9d2-e8cc7b8e3693 |
| grazing_gladehart | zen | 163 | Ryan Pancoast | 078b5290-a613-496f-bd23-8fd109549f31 |
| grizzly_bears | lea | 199 | Jeff A. Menges | ce2d603a-3231-4a8c-bf39-1617586ea870 |
| guttersnipe | rvr | 332 | Steve Prescott | 937e6fd7-ff20-46cd-8107-1f5339267a6f |
| hallowed_fountain | rvr | 404 | Rob Alexander | 438fb324-2c51-4763-a32a-6e315e9f769c |
| harmonize | plc | 149 | Rob Alexander | 4b90dbd0-4672-4c0b-92eb-262ddd11cd32 |
| hedron_crab | zen | 47 | Jesper Ejsing | f0fa1946-4f97-4c52-b5f2-b80571230616 |
| hill_giant | lea | 157 | Dan Frazier | 0ddb98e8-13fe-4786-83f7-b72c56db135a |
| hordeling_outburst | ktk | 111 | Zoltan Boros | a5c1bf52-2737-423a-b340-07448afcaea6 |
| hymn_to_tourach | fem | 38b | Liz Danforth | 8601f082-7e43-44ef-97d0-dead272b7eb4 |
| hypnotic_specter | lea | 112 | Douglas Shuler | b43b900f-2d9b-442b-9699-058483604ec9 |
| indulgent_aristocrat | soi | 118 | Anna Steinbauer | f24200d4-cd98-424c-bc2f-69f8b361d8fc |
| inspiring_overseer | snc | 18 | Irina Nordsol | 35d9da1d-8678-4252-b0f8-9960795642f0 |
| island | leb | 291 | Mark Poole | bff33e91-8e52-43f2-b8ae-603b456b08fc |
| library_of_alexandria | arn | 76 | Mark Poole | ee266113-34ce-4189-84e7-ee2c86a2722c |
| lightning_bolt | lea | 161 | Christopher Rush | d573ef03-4730-45aa-93dd-e45ac1dbaf4a |
| little_bear | hob | 128 | Tomas Duchek | 8a50858a-33b5-4c45-9c31-5956ae5a33a6 |
| llanowar_elves | lea | 210 | Anson Maddocks | d4f1cc9e-4f99-4c26-ac1b-8ef069fa8ceb |
| lonely_sandbar | ons | 320 | Heather Hudson | d8ddab06-aff7-4c40-bcaa-10cbfe899dd9 |
| longbow_archer | vis | 12 | Eric Peterson | e2ee185d-f5ae-4b1d-90a4-840182f87ab8 |
| loxodon_warhammer | mrd | 201 | Jeremy Jarvis | a1a6e375-5c47-4447-9453-adf0038693e3 |
| man_o_war | vis | 37 | Jon J Muth | 4dbf9bf9-75cd-4b25-a3a1-43b7e029700b |
| master_decoy | tmp | 29 | Phil Foglio | f3e11097-1ace-4ae8-a9e8-d00b9f709e54 |
| mentor_of_the_meek | isd | 21 | Jana Schirmer & Johannes Voss | bd8f179a-f6ab-4d4c-8195-ed077a7770d3 |
| merfolk_looter | exo | 39 | Ron Spencer | 0fbb1c41-388f-4ff2-af37-ad64a0f4618e |
| mind_rot | por | 101 | Steve Luke | b91d355d-8409-4f0b-87ce-7590a8b9ebc0 |
| mind_stone | wth | 153 | Adam Rex | 162e81d3-6cd4-4cb8-8ed8-cfbd8d34ca71 |
| mist_raven | avr | 67 | John Avon | 0d98f0c4-021a-407a-8b0c-5500d804f959 |
| moaning_wall | hou | 72 | Piotr Jabłoński | ef494f81-638a-4e5d-b987-0dde7f2a135c |
| molten_rain | tsr | 348 | Hugh Jamieson | f0f29ab4-79f8-4bcf-ab0e-c21d3c40d63e |
| moss_viper | thb | 179 | Mike Bierek | a4d35ec4-0e0d-4611-8ad9-39d2c8a2ad6e |
| mother_bear | mh1 | 171 | Winona Nelson | efae4d84-8134-461a-a352-a5bdff7259a7 |
| mountain | leb | 297 | Douglas Shuler | 7af9c715-8d72-4eae-b412-fc89138ff588 |
| mox_emerald | lea | 261 | Dan Frazier | b0e1427c-05cd-465b-be59-97ed6e39f7ba |
| mox_jet | lea | 262 | Dan Frazier | 92bcd1ce-19b1-4d78-8b09-95242ca08d76 |
| mox_pearl | lea | 263 | Dan Frazier | 8ebe4be7-e12a-4596-a899-fbd5b152e879 |
| mox_ruby | lea | 264 | Dan Frazier | 8945585f-4773-493d-a0fe-d707db910b38 |
| mox_sapphire | lea | 265 | Dan Frazier | 82da0972-b17b-4600-9efd-e9430a0db04b |
| mystic_snake | apc | 112 | Daren Bader | f098a28c-5f9b-4a2c-b109-c342365eb948 |
| nekrataal | vis | 66 | Adrian Smith | dba3e342-88b7-4692-a3f7-a3f56c0cf6b5 |
| nightmare | lea | 118 | Melissa A. Benson | b8cdd6a7-f772-4ccb-914f-63f52ed54d6b |
| nyxathid | con | 49 | Raymond Swanland | 80c706ef-5a31-419d-83a3-d60522c14451 |
| orcish_lumberjack | ice | 210 | Dan Frazier | 21ef13e3-658c-43a3-a290-4c5dde8e8b55 |
| overgrown_tomb | rvr | 407 | Rob Alexander | 15c1114f-5f7c-4ecf-8aac-e48853df008b |
| pacifism | mir | 32 | Robert Bliss | c891df1b-bae6-4d6d-85ee-42901c149f98 |
| pelakka_wurm | roe | 204 | Daniel Ljunggren | 8e732593-0bdc-4dd4-9b07-9aa1a780e6e8 |
| penumbra_wurm | apc | 84 | Jeff Easley | ae3dffe7-ecaf-4cf0-a43e-8e2746282992 |
| phyrexian_purge | mir | 273 | Robert Bliss | 312bbc1b-4c2a-44c1-8e62-c0f94fd2ba8e |
| phyrexian_rager | apc | 49 | Mark Tedin | 3addf34c-ea54-42a3-bccd-b73453d964d2 |
| phyrexian_reclamation | ulg | 63 | rk post | 228a2bb7-d9f0-47b5-a0d9-2adf1b33e995 |
| plains | leb | 288 | Jesper Myrfors | b7331b03-be66-419c-94bc-ed494c042ea3 |
| plateau | olgc | 2018A | Mark Poole | 0829af6e-7dd9-4bce-bf14-1c5d509556cb |
| plumecreed_escort | blb | 65 | Manuel Castañón | f71320ed-2f30-49ce-bcb0-19aebba3f0e8 |
| poison_tip_archer | m19 | 220 | Dmitry Burmak | 5e058ff8-043c-498b-8310-0ca45466ac27 |
| ponder | lrw | 79 | Mark Tedin | ba6b6fc5-5077-4812-b8e9-906783dbaf67 |
| powerstone_minefield | apc | 115 | Greg Hildebrandt | b17807b9-8feb-48ac-813a-829577f5b9e8 |
| prey_upon | isd | 200 | Dave Kendall | b7b3eaf0-4207-4bac-923d-29f348c95a35 |
| putrefy | rav | 221 | Jim Nelson | 0a16086c-5a74-45d0-8b38-e832cfbc80f7 |
| pyroclasm | ice | 214 | Pat Lewis | 88040748-ad76-4b9a-bd4e-87e5980e9816 |
| raging_goblin | por | 145 | Pete Venters | fed57a17-7847-4e60-bc40-4452880f12a3 |
| raise_the_alarm | mrd | 16 | John Matson | 4be510c8-fc01-4374-ac04-7968d24480fe |
| rampaging_baloths | fdn | 645 | Steve Prescott | c25ee47b-d099-4788-9c2b-73d151bf56fb |
| rampant_growth | mir | 235 | Pat Lewis | a9dd8043-4099-42bb-9d54-4efc8b38fe18 |
| rancor | ulg | 110 | Kev Walker | 59e256c2-38df-4012-9308-ce17dd889e5f |
| reassembling_skeleton | arc | 22 | Austin Hsu | 655f983e-3b23-48ee-89d5-d01d469d5a6f |
| restoration_angel | avr | 32 | Johannes Voss | c2ad8639-e586-47f4-baca-2a1af5aa281b |
| retribution_of_the_meek | vis | 19 | Nathalie Hertz | 860b8633-1bfc-426a-8666-5e6a584d4525 |
| reya_dawnbringer | inv | 33 | Matthew D. Wilson | e1e0e72b-e65e-4578-b610-9f529daa32d7 |
| rumbling_baloth | m14 | 193 | Jesper Ejsing | d8610ff1-064b-4c75-a8df-d3b076370d1e |
| sacred_foundry | rvr | 409 | Rob Alexander | a9eb59ea-bddd-4d5f-96e8-0c1f0ce84c11 |
| savage_twister | mir | 280 | Bob Eggleton | eb73313b-d39a-46ab-abfc-76f94a75dfca |
| savannah | olgc | 2017NA | Mark Poole | 931184cf-0b9a-49d5-8234-a25b90dbaedb |
| savannah_lions | lea | 38 | Daniel Gelon | d05b92bd-797e-413f-a8b0-32e0937a1ee0 |
| scepter_of_dominance | con | 17 | Howard Lyon | 888bc7ca-f9fa-4da4-b466-b9dc273d5319 |
| scrubland | olgc | 2018 | Mark Poole | d1428846-e0da-4b62-b0e9-25efe846cc33 |
| seasoned_pyromancer | mh1 | 145 | Cynthia Sheppard | 2e139ad1-1079-49e9-babd-6399c44ad333 |
| secluded_steppe | ons | 324 | Heather Hudson | ea454280-f7f4-4315-bb46-b56050c02c97 |
| seedborn_muse | lgn | 138 | Adam Rex | 35b13321-e429-4497-aef2-93a9df421d38 |
| serra_angel | lea | 39 | Douglas Shuler | f8ac5006-91bd-4803-93da-f87cf196dd2f |
| shadow_summoning | ltr | 226 | Campbell White | ec0984b2-bed6-41b1-9087-2cfd16749037 |
| shock | sth | 98 | Randy Gallegos | f9b2ff2a-6dfe-4635-8da2-22d525e82b94 |
| shocking_sharpshooter | tdm | 121 | Warren Mahy | 4a10342d-ca04-4d1e-bca9-79f531951a16 |
| siege_gang_commander | scg | 103 | Christopher Moeller | 92e78cec-aaf9-4fe8-887b-b7e356d63315 |
| sign_in_blood | m10 | 112 | Howard Lyon | 1975ed97-acb8-4bb6-804a-e5da725d876e |
| skirk_prospector | ons | 230 | Doug Chaffee | eb545dcd-3a7a-46a7-9c35-d28faebc6d17 |
| snap | ulg | 43 | Mike Raabe | f7e0549e-2d23-4ea8-b8d1-ae21af2c9091 |
| soul_warden | exo | 21 | Randy Gallegos | d5ee24ee-4d28-4634-bd43-90eff15c16dd |
| spirit_link | leg | 37 | Kaja Foglio | 5e2d35f8-3cf6-4843-9030-0e9a885d836c |
| steam_vents | rvr | 412 | Rob Alexander | 5575e0ad-a2f5-4e56-bf45-100001d2bdca |
| stomping_ground | rvr | 413 | Rob Alexander | cc3390a5-cb7c-40d1-85a7-80a56ba88d53 |
| suntail_hawk | jud | 28 | Heather Hudson | 5fbdae0b-b4aa-40ff-9017-b4349bd6b627 |
| swamp | leb | 294 | Dan Frazier | d1309a80-a761-4b80-8cf1-1a8b83190511 |
| swords_to_plowshares | lea | 40 | Jeff A. Menges | 386ea9eb-abc1-4862-aa2d-8fb808d79490 |
| taiga | olgc | 2017EU | Mark Poole | 453e1bf8-e570-4b9b-8f41-5f4f31ae3b0e |
| temple_garden | rvr | 414 | Rob Alexander | 25f1e1bc-b32e-473b-9c6f-4fbe6f657bbf |
| temporal_spring | apc | 125 | John Matson | b584dfd1-a56c-406e-8504-47ea136dc102 |
| tendrils_of_corruption | tsp | 136 | Mike Dringenberg | 7f61db9e-ef88-4dc8-b90c-1f8b2d7e9bb9 |
| terror | lea | 130 | Ron Spencer | 21004958-2c7e-4a55-bc80-411c4d780106 |
| thawing_glaciers | all | 144 | Jeff A. Menges | 6411a8c6-010f-4863-a0fa-bbebe09d5c34 |
| the_meathook_massacre | inr | 387 | Chris Seaman | 09dbe391-a817-4347-986f-13849746db56 |
| thought_scour | dka | 52 | David Rapoza | 88bf1ebb-9d85-4b9b-a614-c7f965c0893d |
| timberland_guide | avr | 197 | Zoltan Boros | ae80fefb-af78-4f98-8058-71b61e91842f |
| time_walk | lea | 83 | Amy Weber | e0139f60-d48e-46fb-9f5a-1e3d7558c834 |
| titania_protector_of_argoth | mh2 | 416 | Magali Villeneuve | bab161d9-45d7-48b7-af47-21e3dbae4d85 |
| tome_scour | m10 | 76 | Steven Belledin | fdbdf96b-e7c5-42e5-9a16-03daafde40af |
| tormods_crypt | drk | 112 | Christopher Rush | 0f9668ba-d26d-4484-b4b8-6fb91fbfb617 |
| tranquil_thicket | ons | 326 | Heather Hudson | afcb7cef-8aeb-4c84-88e9-6df17768e292 |
| treetop_snarespinner | fdn | 114 | Steve Ellis | 88e68fa3-159d-49a6-8ac6-afc9bd6f1718 |
| tropical_island | olgc | 2019 | Mark Poole | 2674e6d9-51b9-405c-ab01-75474abcf690 |
| tundra | olgc | 2015 | Raoul Vitale | 8ef5d61d-2648-4cbc-8083-3f3c6b362825 |
| typhoid_rats | isd | 120 | Kev Walker | 4490ce65-c73a-4809-abd1-ccc3175bd2a4 |
| underground_sea | olgc | 2016EU | Filip Burburan | 962719f7-ff8e-480b-985e-bd53a111793b |
| undermine | inv | 282 | Massimiliano Frezzato | 2334bc71-5f85-47ff-b393-601a1e746a4e |
| unearth | ulg | 72 | Don Hazeltine | b6cb2549-e485-44d6-9d65-7605c568909e |
| valakut_the_molten_pinnacle | zen | 228 | Kieran Yanner | 37bce60d-2cb0-4772-9f5c-122a7ed426a0 |
| vampire_nighthawk | zen | 116 | Jason Chan | 44f19fe3-7a17-4c45-adfa-590f73dfebfa |
| vindicate | apc | 126 | Brian Snõddy | 2a1bfefd-dae8-49e9-9d56-cc852e3dc93b |
| volcanic_island | olgc | 2018NA | Mark Poole | 154ce456-38d2-4195-93b7-302e11c006e2 |
| voracious_cobra | inv | 288 | Terese Nielsen | 9d8c5669-11a9-4d95-8431-7065037f1fb6 |
| wall_of_air | lea | 89 | Richard Thomas | da56fdf3-6a8f-4833-a5c3-197650cc4889 |
| wall_of_blossoms | sth | 125 | Heather Hudson | 7eb4a1a3-efcf-4c9a-ad1f-0a3f8f2b456f |
| wall_of_razors | sth | 100 | Michael Sutfin | 0bb37bcd-0bbd-4f3f-9623-803885750344 |
| wall_of_reverence | con | 20 | Wayne Reynolds | 2fa3fc82-fc5a-4f60-bcd6-363c2deb769d |
| wash_out | inv | 87 | Matthew D. Wilson | 7719d043-5827-4479-825b-23d9e979ead7 |
| waste_not | m15 | 122 | Matt Stewart | 241d8f7d-3981-47c1-b7b8-748277fa452f |
| waterfront_bouncer | mmq | 114 | Paolo Parente | 8dbdce9e-94fa-4ed5-9b97-d2026cffe7cb |
| watery_grave | rvr | 415 | Rob Alexander | ef7f4762-4283-4368-948b-e60a29e78a0c |
| wave_of_reckoning | mmq | 56 | Bradley Williams | 0b101b5e-d478-4686-b3cf-bdc545f089e5 |
| werebear | ody | 282 | Carl Critchlow | 964cf7e3-932d-432f-8ad4-9bd651aada96 |
| wheel_of_fortune | leb | 184 | Daniel Gelon | 9052369f-840f-438e-b86d-e2f8d6339585 |
| wind_drake | por | 77 | Zina Saunders | 5486d2dc-9a5d-4f58-a5ec-d94de54b852f |
| wood_elves | por | 195 | Rebecca Guay | b7f1fb90-5c85-46a5-802d-248cc0250921 |
| wrath_of_god | lea | 45 | Quinton Hoover | a2788d69-6a3a-42f0-8736-cc6b57755ecd |
| young_pyromancer | m14 | 163 | Cynthia Sheppard | e349c204-3a93-4bf7-b79a-5f5f261ea2d3 |
| youthful_valkyrie | khm | 382 | Anna Steinbauer | ffe93b27-f8ae-4abf-8ade-90f503f132c2 |
| zombify | ody | 171 | Mark Romanoski | 513a2a6f-9ae6-42cb-b75f-6b45fc35f36e |


## Session 25 additions — the Mox court (ADR-088; mox-court.md, Chris-designed)

Pool 174 → **179**. The great swap: the five real legends moved to the power-dungeons (defs untouched, decks travel via GUARDIAN_DECKS); the court guards the Moxen (COURT_DECKS, planner-drafted v1, guardian-sim tabled S25). All five custom, prizeOnly (sole-mechanism: each drops only from its bearer's defeat); printedAsset JPGs follow Chris's pipeline on receipt.

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| the_pearl_cleric | The Pearl Cleric | tested | exileTop activation cost (w4, parameterized); grantKeyword-until-EOT resolved effect (w5, indestructible) | custom Legendary {1}{W}{W} Human Cleric 3/3; prizeOnly (Mox Pearl seat); the Witch's mirror twin — cards for life |
| the_sapphire_sage | The Sapphire Sage | tested | permanentYou[Dont]Control predicates (quarter-word B) — per-player two-target ETB bounce | custom Legendary {1}{U}{U}{U}{U} Faerie Wizard 2/2 flash flying; prizeOnly (Mox Sapphire seat); the Sage-loop (self-bounce) fixtured; CR 603.3d all-or-nothing pinned |
| the_jet_witch | The Jet Witch | tested | life as activation cost (w3) | custom Legendary {B}{B}{B} Human Shaman 2/2; prizeOnly (Mox Jet seat); pay-to-exactly-0 legal (CR 118.4), pin 25 holds the floor at life ≤ 2 |
| the_ruby_tyrant | The Ruby Tyrant | tested | damage to:"you" (quarter-word A — the recoil) | custom Legendary {2}{R}{R}{R} Dragon 4/4 flying haste; prizeOnly (Mox Ruby seat); never-lethal-recoil pin (the Djinn's sibling) |
| the_emerald_keeper | The Emerald Keeper | tested | double-X cost (w1); {ref: xPaid} ETB counters (w2, family member seven) | custom Legendary {X}{X}{G}{G} Hydra 2/2 trample; prizeOnly (Mox Emerald seat); death-in-response pump fixtured (LKI, CR 603.3) |

## Session 26 additions — the Corolla's court (ADR-090/091; the-bloom-gauntlet-v1.md §3, Chris-designed)

Pool 179 → **184**. The five still-pair signatures — all custom, gold, prizeOnly (sole-mechanism: each drops only from its petal's defeat in the Corolla; ante copies withheld). Lumen, Clio, and Seraphina carry Chris's own art and printed faces (external provenance, the Drana precedent); Yuloke and Faldor went through the ADR-052 ceremony (four candidates each; candidate 1 wired provisionally pending Chris's pick; printed faces on receipt).

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| lumen_the_hearth_fire | Lumen, the Hearth Fire | tested | gainControl RESOLVED form (target + UNTIL_END_OF_TURN — the threaten class) riding untapTarget + grantKeyword-until-EOT | custom Legendary {2}{R}{W} Human Advisor 3/4 haste lifelink; WR; the Tithe petal (B); returns tapped at cleanup, revert survives her leaving (CR 611.2c), the steal-swing under the Tithe fixtured |
| clio_lady_of_the_depths | Clio, Lady of the Depths | tested | named counter kinds (depth); {ref: countersOnSelf, times: −1} static tax (family member eight); cost.removeCounters; the creaturesYouDontControl scope | custom Legendary {1}{U}{B} Human Advisor 2/4; UB; the Toll petal (R); the static's live amount, the cost gate at two, the Mind Rot chooser fixtured; hold-vs-spend pin (book 26) |
| seraphina_the_initiative | Seraphina, the Initiative | tested | tappedCreature target predicate (the status door); observed DIES with controller: opponent (Blood Artist machinery) | custom Legendary {2}{B}{G} Human Assassin 2/3; BG; the Intake petal (W); kills the arrived-tapped under the Intake, mid-combat on an attacker, the untap-in-response fizzle (CR 608.2b) fixtured |
| yuloke_the_animus | Yuloke, the Animus | tested | LAND_ENTERS_UNDER_YOUR_CONTROL's first collector (skeleton); optional targeted ATTACKS regrowth (Titania's land predicate to hand) | custom Legendary {2}{R}{G} Human Druid 3/3 trample haste; RG; the Risen Tide petal (U); the cycle-recover-drop loop, Wilds as two landfalls, the turn-two 5/3 under the Risen Tide fixtured; name Chris-ruled at the S26 kickoff |
| faldor_the_muster | Faldor, the Muster | tested | DRAW trigger event's first collector (skeleton; gated to turn ≥ 1 — CR 103.4) | custom Legendary {2}{W}{U} Human Soldier 2/2; WU; the Season petal (G); draw step = one, Divination = two, cycling = one, pre-game = none fixtured; name Chris-ruled at the S26 kickoff |

## Session 27 additions — the Heart (ADR-093; the-bloom-gauntlet-v1.md v1.4, Chris-designed)

Pool 184 → **185**. The last card. Custom, five-colour, prizeOnly (sole-mechanism: drops once from the Manafleur's own fall; never staked). Art through the ADR-052 ceremony (four candidates; the fourth in a register new to the project — stained glass) and four portrait candidates (Chris asked for four of each); candidate 1 of each wired provisionally; printed face on receipt.

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| the_manafleur | The Manafleur | tested | exile-by-scope (`laws`); `createLaw` (manifest-from-def on the game-level law sequence — family: the sequence pointer, `random` / `accumulate` modes as data hooks); `law: true` on the five laws | custom Legendary {W}{U}{B}{R}{G} Avatar 7/7; the Heart; "At the beginning of your end step, exile all laws, then create a copy of the next law." — blooms the turn cast, one petal per round, the ring W→B→R→U→G→W, thefts/copies/reanimations continue the sequence (fixtured ×8); the Manafleur's sixty in `@shandalar/sim/heart-deck` |

## Session 28 additions — five one-drops (ADR-098; Chris's cycle, planner-verified on Scryfall 2026-09-04, implementer re-verified)

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| unearth | Unearth | tested | targets(creatureCardInYourGraveyard, `manaValueAtMost` 3); returnFromGraveyard → battlefield; cycling {2} | ULG first printing; tier 2 / 12g. The MV ceiling is R-091's fifth word. AI: the graveyard target is worth its card (MV + body + ETB); cycling rides the "dead card" rule. |
| brainstorm | Brainstorm | tested | draw 3; `putOnTop` 2 (R-091 word 2) | ICE first printing; tier 2 / 12g. AI: cast at the opponent's end step or in response (book 36); puts back the two lowest-valued cards, lands first at ≥ 4 lands between play and hand. |
| orcish_lumberjack | Orcish Lumberjack | tested | activated {T}, sacrifice `land.subtype:Forest` (R-091 word 3): addMana choice `anyCombinationOf [R, G]` ×3 (R-091 word 4) | ICE first printing; tier 1 / 8g. Four logged variants (RRR/RRG/RGG/GGG). AI: a burst only when its multiset enables a cast; the LAST Forest is never fed while a green card waits with no other green source. A manalink Forest may be sacrificed (Chris-ratified; it returns next duel like any manalink). |
| spirit_link | Spirit Link | tested | aura (enchant creature — any); triggered(`DEALS_DAMAGE`, source attached) gainLife {ref: eventDamage} (R-091 word 1) | LEG first printing; tier 1 / 8g. The gain is the AURA controller's, as a trigger (not lifelink) — fixtures: player damage, creature damage, the lethal ordering. AI (book 35): our best evasive creature by default; THEIR biggest when it out-powers ours (Chris's neutralizer line). |
| birds_of_paradise | Birds of Paradise | tested | flying; five fixed {T}: addMana abilities (the dual path — 0 words) | LEA first printing; tier 2 / 12g. Encoded like a dual so auto-pay fixes colours for both seats; the oracle text renders from Scryfall. |

*The Heart (ADR-096, S28):* the sixty loses its five basics (now the ROOTS on the battlefield before turn one) and gains Disenchant, Counterspell, Doom Blade, Lightning Bolt, Prey Upon — see enemies.md.

## Session 29 additions — six cards for the mage archetypes (ADR-101; planner-verified, implementer re-verified on Scryfall 2026-09-05)

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| soul_warden | Soul Warden | tested | triggered(ENTERS_BATTLEFIELD, source other, controller any, type Creature) gainLife 1 | EXO first printing; tier 1 / 8g. Fires on the opponent's creatures and on tokens (fixture). Sister Oriel ×4, Vael ×3, Brennor ×2. |
| hedron_crab | Hedron Crab | tested | triggered(LAND_ENTERS_UNDER_YOUR_CONTROL) targets player: mill 3 | ZEN first printing; tier 1 / 8g. Evolving Wilds triggers twice; Rampant Growth's basic triggers (fixture). Tessaly ×4, Pell ×4, Varro ×3, Quill ×3. |
| young_pyromancer | Young Pyromancer | tested | triggered(SPELL_CAST, controller you, type Instant/Sorcery) createToken elemental_1_1_r | M14 first printing; tier 2 / 12g (priceOverride). A countered spell still makes the token (fixture). AI: the engine comes down before the cheap spells it feeds (book 40). Brann ×3, Kessa ×3, Varro ×2, Sorrel ×3. |
| arc_mage | Arc Mage | tested | activated {2}{R}, {T}, discard 1: MODES {2→A} / {1→A, 1→B} (R-092 word 1) | NEM first printing; tier 2 / 16g (priceOverride). Never zero targets; the card is discarded as the cost (fixture). AI: kill over face, split over two X/1s (pinned). Brann ×2, Kessa ×2, Varro ×2, Sorrel ×2. |
| altar_of_dementia | Altar of Dementia | tested | activated sacrifice creature: target player mills {ref: sacrificedPower} (R-092 word 2) | TMP first printing; tier 2 / 16g (priceOverride). X = power at the moment of sacrifice (fixture: a resolved Giant Growth counts, one on the stack does not). ADR-102's loop fixtured. AI (book 37): lethal mill takes the biggest body; otherwise only a doomed creature; never the last blocker while behind. Tessaly ×2, Pell ×1, Quill ×2. |
| blanchwood_armor | Blanchwood Armor | tested | aura; static modifyPT +count(Forest, you)/+count (scope attached) | USG first printing; tier 1 / 12g (priceOverride). Temple Garden counts (fixture). AI (book 39): the hexproof host first, worth the Forests. Hask ×3, Brennor ×2, Ysolde ×2. |
| elemental_1_1_r | Elemental Token | token | — | 1/1 red Elemental; the Pyromancer's token. No plate yet (renders the placeholder icon) — an art-round item. |

*The mage cleansheet (ADR-099):* fifteen decks in `packages/sim/src/mage-decks.ts`, one per named mage (`mage:<key>`); the slice decks A–E retired from the catalog (Chris, S29 kickoff) and kept as sim/test infrastructure. Reya Dawnbringer (prizeOnly) left Lord Corvane's list for a third Serra Angel. The Cunning Tactician is a beast (ADR-100). Orcish Lumberjack stayed shop-only until phase two (ADR-101); **S42b closes that note** — it lives in Brennor's and Quill's flood lists (the mage inversion, ADR-122 §9; `packages/sim/src/mage-decks-flood.ts`, generated from `docs/mage-inversion-lists.md`).

## Session 30 additions — six cards for the floor (ADR-104; planner-verified, implementer re-verified on Scryfall 2026-09-06)

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| wall_of_blossoms | Wall of Blossoms | tested | defender; triggered(self ETB) draw 1 | STH first printing; tier 1 / 12g (priceOverride). Never an eligible attacker (fixture). Hask ×2, Pell ×2, Quill ×2. |
| wood_elves | Wood Elves | tested | triggered(self ETB) searchLibrary subtype:Forest → battlefield (untapped) | POR first printing (the earliest Scryfall carries at high resolution). A Breeding Pool / Temple Garden / Tropical Island / Savannah qualifies; the fetched land triggers a Crab (fixture). AI (book 44): the dual when a colour wants it, else a Forest. Pell ×2, Quill ×2. |
| wall_of_air | Wall of Air | tested | defender, flying | LEA first printing; tier 1 / 12g (priceOverride). Blocks a flier; never attacks (fixture). Tessaly ×2. |
| buried_alive | Buried Alive | tested | searchLibrary creatureCard → graveyard, count 3 (R-093 word 1) | WTH first printing; tier 2 / 16g (priceOverride). "Up to three" — two in the library take two (fixture). AI (book 42): only with a reanimator in hand; **S31 (book 47): the picks are the best reanimation targets (the Artisan, then Serras), not the Tutor's castable-soon card**. Corvane ×3 (S31). |
| reassembling_skeleton | Reassembling Skeleton | tested | activated (graveyard zone) {1}{B}: returnFromGraveyard self → battlefield tapped (R-093 word 2) | M12 def / the art fetched from the oldest printing (ARC, 2010). tier 1 / 8g (priceOverride). Returns tapped, from the graveyard only; a legal Unearth target (fixture). AI (book 43): their turn or when behind, never over a spell the mana wants. Edric ×2. |
| thought_scour | Thought Scour | tested | targets player: mill 2; draw 1 | **DKA first printing (2012) — the brief said Innistrad**; tier 1 / 8g. Self or opponent (fixture); AI (book 41) targets the opponent. Tessaly ×2. |

*ADR-105:* nine lists amended in `packages/sim/src/mage-decks.ts` (Tessaly, Edric, Brann, Hask, Pell, Kessa, Maelin, Corvane, Quill); Oriel, Vael, Brennor, Varro, Sorrel, Ysolde unchanged. The Pyromancer's Elemental token has its plate (`token-elemental-red`).

## Session 31 additions — the Traumatizer's anchor, the Artisan, the Gladehart (ADR-107/108; planner-verified, implementer re-verified on Scryfall 2026-09-07)

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| artisan_of_kozilek | Artisan of Kozilek | tested | triggered(SPELL_CAST, zone stack, source self — "when you cast") targets creatureCardInYourGraveyard: returnFromGraveyard → battlefield, optional (R-094 word 4); triggered(ATTACKS, source self) sacrifice who: opponent, count 2, predicate permanent (R-094 word 3 — annihilator 2) | ROE first printing (2010); **tier R, the R-table formula** (4 × (1 + 9) × 2.5 = 100g — no override; the duals and Demonic Tutor price the same way; R never stocks); not prizeOnly — the first reanimation target that shows up. The cast trigger resolves under a Counterspell (fixture); annihilator resolves before blockers, the defender picks one at a time, the two leave together; a deathtouch blocker kills it (fixtures). AI (book 46): attacks unless a deathtouch blocker waits; as the defender, tokens first and lands last; the cast-trigger target by the Zombify valuation. Corvane ×1. |
| grazing_gladehart | Grazing Gladehart | tested | triggered(LAND_ENTERS_UNDER_YOUR_CONTROL) gainLife 2 you, optional | ZEN first printing (2009); tier 1 / 12g (priceOverride). Landfall — a Wood Elves' fetched Forest triggers it (fixture). Pell ×2. |

*ADR-106/107/108 lists:* Tessaly (3 Traumatizer, 1 Wall of Air, 1 Counterspell, 16 Island), Pell (the pump-mill deck: 3 Traumatizer, 2 Gladehart, 2 Baloth, 2 Rancor, 2 Giant Growth; no counters), Corvane (+Terror, +1 Buried Alive, +Artisan; −Overseer, −2 Dark Ritual), Quill (−1 Wall of Blossoms, +1 Traumatizer); Varro unchanged. The five starters amended per ADR-106 (`data/world/starters.json`; `docs/reference/starters.md`).

## Session 32 additions — the Escort and the Edict (ADR-109; planner-verified, implementer re-verified on Scryfall 2026-09-07)

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| plumecreed_escort | Plumecreed Escort | tested | flash, flying; triggered(self ETB) targets creatureYouControl: grantKeyword hexproof, duration UNTIL_END_OF_TURN | BLB first printing (2024); tier 1 / 12g (priceOverride). **Zero words** — the resolved `grantKeyword` with the S22 haste rider's until-end-of-turn duration; hexproof is honoured by the targeting predicate (a Bolt / Pacifism at the saved creature fizzles; the grant ends at cleanup; an Escort saves another Escort; alone it is its own forced target — fixtures). AI (book 49): an instant, not a creature spell — the opponent's end step by default, in response to a spell aimed at ours (the flash cast IS the save; the ETB goes to the creature under fire), on our own turn only with idle mana. The view's stack now carries its targets (the S29 "doomed" read had been blind live). Tessaly ×2, Kessa ×1; the blue starter ×2. |
| diabolic_edict | Diabolic Edict | tested | targets player: sacrifice who: target, count 1, predicate creature (R-094 word 3) | TMP first printing (1997); tier 2 / 16g (priceOverride). **Zero words** on S31's edict. The lone creature goes forced; no creatures resolves doing nothing; the defender picks (fixtures). AI (book 50): worth the LEAST creature the target would give up — never into no creatures, a token shield, or our own face. Sorrel ×1. |

*ADR-110 lists:* Tessaly (−1 Wall of Air −1 Boomerang +2 Escort), Corvane (−1 Gravedigger −1 Unearth +2 Dark Ritual), Sorrel (−1 Terror +1 Edict), Kessa (−1 Boomerang +1 Escort); Dawn Levy and Tidal Grimoire amended (`starters.json`). *ADR-111:* the two mid-road references live in `packages/sim/src/road-decks.ts` (`roadMidW`, `roadMidB`; a world test keeps them equal to their starter plus the planner's eight cards). *S32 AI corrections:* the S28 cantrip window compared the step to "END_STEP" while the engine's step is "END" — Brainstorm's end-step cast never happened live (only the in-response path); fixed with the Escort's gate. The pump-waste gate reads instants and sorceries only (a permanent's until-end-of-turn ETB is a body, not a trick).

## Session 36 additions — four cards for the blue road (ADR-121; planner-verified, implementer re-verified on Scryfall 2026-09-09)

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| thawing_glaciers | Thawing Glaciers | tested | land, entersTapped; activated {1},{T}: searchLibrary basicLand → battlefield tapped; returnSelfAtCleanup (R-096 word 1) | ALL first printing (1996); tier 2 / 20g (priceOverride). The fetched basic enters tapped and triggers a Crab; the Glaciers goes home at the next cleanup and is the land drop again (entering tapped, so no fetch the turn it lands) — fixture. AI (book 52): the drop only as the only land, with a landfall permanent out, or when the lands already meet the curve; the fetch at their end step or for a colour we lack. Quill ×1 (Pell's copy left in S37: −7 against the starters). |
| library_of_alexandria | Library of Alexandria | tested | land; {T}: add {C}; {T}: draw 1 with activateOnlyIf handSize 7 (R-096 word 2) | ARN first printing (1993); tier R (the R formula). No draw at six or eight, the draw at seven (fixture). AI: the draw at the opponent's end step only. Shop-only (R table); not in the Manafleur's sixty. |
| arcane_collector | Arcane Collector | tested | custom; activated {1}{U},{T}: revealRandomIfNamed → onHit draw 2 (R-096 words 3–4: name-a-card, reveal at random) | Custom (Chris's pick for the blue road; art candidates 1–4 rendered, Chris to verdict; the as-printed render to follow). Tier 2 / 16g. The name is a logged choice among the hand's distinct names (forced when one); the random reveal is a REVEALED event and the card stays in hand; one card in hand hits every time (fixtures). AI: the most-duplicated name; their end step, or every turn at one card. Tessaly ×1, Kessa ×1. |
| angel_of_the_ruins | Angel of the Ruins | tested | artifact creature, flying; triggered(self ETB) targets {0..2} artifactOrEnchantment: exile targetSpec 0; cycling {2} + cyclingSearch subtype:Plains (plainscycling) | BRC printing (The Brothers' War Commander, 2022 — Chris's pick for the old frame; the earliest is C21 2021); tier 3 / 50g (priceOverride). Plainscycling fetches a Godless Shrine (revealed); the ETB exiles a law token and an opposing Control Magic (our creature comes home); zero targets resolves; Disenchant destroys it (fixtures). AI (book 53): cycle with a reanimator in hand or short on lands by turn three; the ETB takes their aura on our creature first, never our own. Corvane ×1 (over the third Serra). |

*ADR-121 placements:* Pell −1 Island +1 Glaciers; Quill −1 Forest +1 Glaciers; Tessaly −1 Cathartic Adept +1 Collector; Kessa −1 Shock +1 Collector; Corvane −1 Serra Angel +1 Angel of the Ruins.

*S37 placement (the brief's Part 0, after the S36 read of −7):* Pell of the Shallows −1 Thawing Glaciers +1 Island — Pell's list is the S35 list again (measured: his five cells against the stock starters land exactly on the S35 baseline, +0 each); the Glaciers stays in Quill and in the shop.

## Session 40 additions — the flood's twenty-seven (ADR-128; docs/phase-two-legends-working.md; the ten real cards re-verified on Scryfall 2026-09-19)

Pool 198 → **225** (the brief's "twenty-two" and "198 → 220" left the five High Grounds out of the count: ten legends + ten golds + five grounds + two adds = 27). Two token defs beside them. None enters a phase-one list.

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| the_bailiff | The Bailiff | tested | custom legend (Angel 3/4, W·ur); flying, vigilance, haste; triggered(self ATTACKS, optional) target tappedCreature: bounce | The Intake's phase-two lord (Tidelock Weir). prizeOnly. The 'may' bounces a TAPPED creature only (fixture); AI book 57: their most valuable tapped creature; a may whose only targets are ours is declined (the self-bounce is never taken — the evaluator cannot price it). Art: four candidates, Chris to verdict. |
| odile_the_tallyflame | Odile, the Tallyflame | tested | custom legend (Elemental Shaman 1/4, UR); triggered(DRAW you): damageAll allCreatures `tapped`, amount `sourcePower` (R-097) | The Intake's court (Tallyflame Court). prizeOnly. Each draw burns every tapped creature, both sides, for her live power; a counter scales it (fixture). The damage is hers. Known simplification: zero once she has left (no LKI for a trigger's own source). |
| the_reeve | The Reeve | tested | custom legend (Nightmare Warlock 3/5, B·ug); deathtouch; {1}{U}: target player mills 3; {3}{B}{G}: returnFromGraveyard → battlefield, target creatureCardInYourGraveyard `who: any` | The Tithe's lord (Marrowfen). prizeOnly. Reanimates from A graveyard — the second who:any customer after the Usher (the ADR-038 sweep pin amended); the body enters under his controller (fixture). AI book 65: the best creature card in either yard; the mill at their end step, at them; self-mill never (unpriceable — said so). |
| zinnia_the_undertow | Zinnia, the Undertow | tested | custom legend (Merfolk Druid 2/4, UG); triggered(LEAVES_BATTLEFIELD, source other, controller opponent, type Creature): mill `eventPower` opponent (R-097) | The Tithe's court (the Wrackroot Shallows). prizeOnly. The observed LEAVES_BATTLEFIELD collector's first customer; last-known power (counters count — fixture); bounce, death and put-on-top all leave. |
| the_fordkeeper | The Fordkeeper | tested | custom legend (Spirit Warrior 4/5, R·wg); triggered(DEALS_DAMAGE, source any, controller you, `notType` Creature): gainLife eventDamage; static grantAbility battlefield `permanentsYouControl` cardType Land: {2},{T}: damage 1 anyTarget | The Toll's lord (Emberford). prizeOnly. The document's ⚠ confirmed: the law is a noncreature source its controller controls — the Toll's tax is his lifegain (fixture). Twister gains X per creature hit (one damage event each). AI book 60: pings at their end step (a kill, else face), any time it kills; burn priced with the gain. |
| ovna_the_enchantress | Ovna, the Enchantress | tested | custom legend (Nymph 2/2, WG); static modifyPT self by count(Enchantment, you); triggered(SPELL_CAST you, type Enchantment): draw 1 | The Toll's court (Shevelport Green). prizeOnly. The law counts (an Artifact Enchantment she controls — 3/3 on arrival, fixture). AI book 66: an enchantment cast is priced as a cantrip while she is out. |
| the_dredger | The Dredger | tested | custom legend (Sphinx 3/4, U·bw); flying; {W}{U}{B} + sacrifice `land`: returnFromGraveyard → hand, target instantOrSorceryCardInYourGraveyard | The Risen Tide's lord (Lockmere). prizeOnly. The `land` sacrifice predicate (the Lumberjack's word without the subtype). AI book 64: a SPARE land only (lands > the hand's top mana value + 1), the dearest spell, at their end step. |
| isaura_the_levy | Isaura, the Levy | tested | custom legend (Human Cleric 2/3, WB); {1}{B}: modifyPT −1/−1 target EOT; {2}{W}{W}: addCounters +1/+1 scope creaturesYouControl | The Risen Tide's court (the Obsidian Observatory). prizeOnly. Negative pump already held (zero engine work). AI book 61: the shrink only where it kills (their end step, or in combat); the team counters on our main phase with three or more creatures. |
| the_reaper | The Reaper | tested | custom legend (Snake 4/4, G·br); triggered(UPKEEP, controller any): createToken snake_1_1_g; {B}{R}{G} + sacrifice creature: modifyPT +sacrificedPower/+0, grantKeyword haste, lifelink — scope creaturesYouControl, EOT | The Season's lord (Harrowmoor). prizeOnly. Team-wide, no trample (fixture). AI book 62: the harvest before combat for a lethal or near-lethal (three-fifths) alpha; the body that makes the team biggest, never himself; never down to the last body while behind. NOT built: 'the freshest for haste' (the view carries no summoning sickness). |
| meliyan_the_torment | Meliyan, the Torment | tested | custom legend (Devil 2/3, BR); triggered(DIES, source other, controller you, type Creature) target opponentPlayer: damage `eventPower` (R-097) | The Season's court (Cairnbrand Pyre). prizeOnly. The damage is hers (fixture reads the DAMAGE source). Art: Chris-delivered, punched in past the painted frame. AI book 63: a dying blocker is worth its power under her. |
| static_sphere | Static Sphere | tested | custom artifact (UW); triggered(self ETB) target permanent: addCounters `static`; triggered(UPKEEP, controller any): tapTarget scope `allPermanents` `withCounter` static (R-097) | Tier R. The mark outlives the Sphere (fixture). AI book 58: a named counter on a target is hostile — their best creature, never ours. |
| sacred_helix | Sacred Helix | tested | custom instant (RW, {X}{R}{R}{W}{W}); damage `manaSpent` anyTarget; gainLife `manaSpent` (R-097) | Tier R. X=0 is four and four (fixture). AI book 59: the view-sim substitutes the spent mana, so X for a kill or for lethal prices itself. |
| glimpse_the_unthinkable | Glimpse the Unthinkable | tested | mill 10 target player | RAV #208; tier R. Oracle matches the document. |
| putrefy | Putrefy | tested | destroy target anyOf(artifact, creature) | RAV #221; tier R. 'It can't be regenerated' is a no-op (no regeneration in the engine). |
| powerstone_minefield | Powerstone Minefield | tested | enchantment; triggered(ATTACKS source any) and triggered(BLOCKS source any): damage 2 `to: eventObject` (R-097 — the observed attack/block triggers' first customer) | APC #115; tier R. Oracle matches. A 2/2 blocker dies before damage (fixture). |
| savage_twister | Savage Twister | tested | damageAll X allCreatures | MIR #280; tier R. |
| undermine | Undermine | tested | counter target spell; loseLife 3 `controllerOfTarget` (the spell's controller — a stack-item LKI added) | INV #282; tier R. |
| absorb | Absorb | tested | counter target spell; gainLife 3 you | INV #226; tier R. |
| poison_tip_archer | Poison-Tip Archer | tested | creature 2/3 reach, deathtouch; triggered(DIES source other, type Creature): loseLife 1 opponent | M19 #220; tier R. |
| voracious_cobra | Voracious Cobra | tested | creature 2/2 first strike; triggered(DEALS_DAMAGE self, `combat`, `recipient: creature`): destroy `eventObject` (R-097) | INV #288; tier R. **Oracle differs from the document** (which had 'blocks or becomes blocked by'): 'Whenever this creature deals combat damage to a creature, destroy that creature.' Encoded verbatim. AI: blockGain treats the shape as deathtouch. |
| char | Char | tested | damage 4 anyTarget; damage 2 to you | RAV #117; tier 2. |
| shadow_summoning | Shadow Summoning | tested | createToken spirit_1_1_w_flying ×2 `tapped` | LTR #226 (the first printing — The Lord of the Rings; the TDC reprint has no highres scan yet); tier 2 → **R** post-S43 (Chris, 2026-09-28: gold is R, ADR-078). The document named no set. |
| tallyflame_court | Tallyflame Court | tested | custom Legendary Land; {T}: {U} / {T}: {R}; {2}{U}{R},{T}: draw 1 | Odile's High Ground. prizeOnly. |
| wrackroot | Wrackroot | tested | custom Legendary Land; {T}: {U} / {T}: {G}; {3}{U}{G},{T}: bounce target creature `to: libraryTop` | Zinnia's. prizeOnly. The creature leaves before it lands on top: she mills it (fixture). |
| shevelport | Shevelport | tested | custom Legendary Land; {T}: {W} / {T}: {G}; {2}{G}{W},{T}: returnFromGraveyard → hand, target `artifactEnchantmentOrLandCardInYourGraveyard` | Ovna's. prizeOnly. |
| obsidian_observatory | Obsidian Observatory | tested | custom Legendary Land; {T}: {W} / {T}: {B}; {2}{W}{B},{T}: grantKeyword vigilance + menace, scope creaturesYouControl, EOT | Isaura's. prizeOnly. |
| cairnbrand | Cairnbrand | tested | custom Legendary Land; {T}: {B} / {T}: {R}; {4}{B}{R},{T} + sacrifice creature: returnFromGraveyard → battlefield, target creatureCardInYourGraveyard (YOUR graveyard) | Meliyan's. prizeOnly. Under her the sacrifice is her burn (fixture). |
| snake_1_1_g | Snake Token | tested | token def 1/1 green Snake | The Reaper's. Rendered frame (no plate yet). |
| spirit_1_1_w_flying | Spirit Token | tested | token def 1/1 white Spirit, flying | Shadow Summoning's. Rendered frame (no plate yet). |

## Session 42a additions — the flood's capstone and its prize (ADR-131/133; Time Walk re-verified on Scryfall 2026-09-21)

Pool 225 → **227**.

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| the_cinquefont | The Cinquefont | tested | custom legend (Elemental 7/7, WBRUG); triggered(END_STEP you): exile scope laws `ifLawsAtLeast` 5; createLaw next with `order` U G W B R (R-098) | The flood's capstone (ADR-131) — not the Manafleur: the source the flower stilled. prizeOnly; three in the fount's sixty (the Manafleur's deck with the three flowers replaced). The tide: one law at each of its end steps; five stand for a turn cycle; the wash, then U again. The place in the tide is the duel's (fixtures: blink, theft, a destroyed law, both sides counted, the legend rule, the Season's counter on itself). AI: the Manafleur master's policy by shape (book 67). Art: four candidates + two portraits with Chris. |
| time_walk | Time Walk | tested | sorcery; `extraTurn` you (R-098) | LEA #83 (Amy Weber — the brief's printing; override pinned). prizeOnly: the deep water's prize, the flood's only Power (ADR-133). AI (book 68): priced by the board it buys another attack for. |

## Session 42b — the mage inversion (ADR-122 §9; no new cards: pool stays 227)

In a phase-two world the ten tier-2/3 mages play the five STILL pairs — one colour kept, the other turned (Vael WB→WR, Kessa UR→UB, Maelin BR→BG, Brennor WG→GR, Pell UG→UW; Corvane WB→BG, Varro UR→UB, Sorrel BR→RW, Ysolde WG→WU, Quill UG→GR). Forty / seventeen, no gold, no prizeOnly, the S29 title caps (≤ 1 at tier 2, ≤ 2 at tier 3; the Artisan is R-table, not a title). Every card was already in the pool — the lists were validated by script before a line of code (all ten clean). `mageListFor(key, phase)` is the one switch; `pnpm mage-inversion:gen` regenerates `packages/sim/src/mage-decks-flood.ts` from `docs/mage-inversion-lists.md`; `s42b-mage-inversion.test.ts` pins them together. The post-lords references (`salvage-WR+lords` / `salvage-UB+lords`, sim/road-decks) use pool cards only.

## Session 45 additions — the tier-3 round (ADR-140; Oracle re-verified on Scryfall 2026-09-30)

Pool 227 → **233**. Every card tier 3 (the formula's price: Guttersnipe and Tidewall 40, Dread Presence and Emeria Angel 50, Seedborn Muse 60, Dragon Mage 80), none prizeOnly; each fields as a roaming tier-3 beast on both maps.

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| dragon_mage | Dragon Mage | tested | flying; triggered(DEALS_COMBAT_DAMAGE_TO_PLAYER self): discard `count: "all"` eachPlayer, then draw 7 eachPlayer (R-099) | SCG #87 (Matthew D. Wilson — the first printing, old frame; override pinned). Beast: `beast:dragonmage`. |
| guttersnipe | Guttersnipe | tested | triggered(SPELL_CAST you, Instant/Sorcery): damage 2 `to: "opponent"` (R-099) | **RVR #332** (Steve Prescott — Ravnica Remastered, old frame, per Chris; the brief's "M13" was an error, the first printing is RTR). Beast: `beast:guttersnipe` — red's Wellhouse (ADR-141). |
| dread_presence | Dread Presence | tested | triggered(LAND_ENTERS_UNDER_YOUR_CONTROL, `subtype: Swamp`) modal: draw 1 + lose 1 / 2 damage any target + gain 2 (R-099) | M20 #96 (Anthony Palumbo; modern frame only). A dual with the Swamp type counts. Beast: `beast:dreadpresence` — black's Wellhouse. |
| emeria_angel | Emeria Angel | tested | flying; triggered(LAND_ENTERS_UNDER_YOUR_CONTROL you, optional): createToken bird_1_1_flying | ZEN #11 (Jim Murray; modern frame only). Zero words. Beast: `beast:emeria` — white's Wellhouse. |
| seedborn_muse | Seedborn Muse | tested | static `untapDuringOthersUntap` (R-099) | LGN #138 (Adam Rex — the first printing, old frame). Beast: `beast:seedborn` — green's Wellhouse. |
| tidewall | Tidewall | tested | custom Wall 0/4 flying, defender; triggered(BLOCKS self): returnFromGraveyard target instant-or-sorcery card to hand | {1}{U}{U}. Art: the classical oil (Chris, of four). Beast: `beast:tidewall` — blue's Wellhouse. Printed face (Chris, 2026-09-30) verified word-for-word; `printedAsset`. |

## Session 46 additions — the Open's pool round (ADR-143; Oracle re-verified on Scryfall 2026-10-01)

Pool 233 → **238** (+ the Beast 4/4 token). The Open format (ADR-142) and its twelve seed lists (`pnpm open:gen` → `packages/sim/src/open-decks.ts`).

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| entomb | Entomb | tested | searchLibrary anyCard → graveyard, count 1 | ODY #132 (Ron Spears). T2. AI: Buried Alive's gate (a reanimator in hand or on our board) and its chooser (the best body back). |
| rampaging_baloths | Rampaging Baloths | tested | trample; triggered(LAND_ENTERS_UNDER_YOUR_CONTROL you): createToken beast_4_4_g (mandatory) | **FDN #645** (Steve Prescott — Chris: a printing whose text matches the Oracle; ZEN's "you may" is superseded). T3. |
| ponder | Ponder | tested | `reorderTop` 3 `mayShuffle`, then draw 1 (R-100) | LRW #79 (Mark Tedin). T1. AI: the top by the hand's needs; the shuffle when all three are poor. |
| angelic_destiny | Angelic Destiny | tested | Aura; static +4/+4, flying, first strike, `grantSubtype` Angel; DIES `source: attached` → returnFromGraveyard self to hand (R-100) | M12 #3 (Jana Schirmer & Johannes Voss). T3. AI: the hexproof host first (S29's view-sim rule). |
| vitalist | Vitalist | tested | custom Human Cleric 1/1 {2}{W}; triggered(LIFE_GAINED you) target creature: addCounters +1/+1 `eventLife` (R-100) | T2. Art: the watercolor storybook (#4, Chris); printed face installed (verified word for word). AI: counters on our evasive creature, never theirs; a lifegain term while she is out. |

## Session 50 additions — red for Limited (ADR-149; Oracle re-verified on Scryfall 2026-10-03)

Pool 238 → **244**. Six cards that are good alone in a forty-card deck.

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| flametongue_kavu | Flametongue Kavu | tested | triggered(ENTERS self, mandatory) target creature: damage 4 | **PLS #60** (Pete Venters — the brief said Invasion; its first printing is Planeshift). T2. Zero words. The trigger must take a target if one exists — with no other creature, itself (CR 603.3d). AI (book 89): the best creature it kills; held when it could only hit us. |
| furnace_whelp | Furnace Whelp | tested | flying; activated {R}: modifyPT +1/+0 self until end of turn | 5DN #65 (Matt Cavotta). T2. Zero words (a self-pump activation: the existing `modifyPT` at scope self). AI (book 90): combat only — unblocked, or a fight it wins and survives. |
| shocking_sharpshooter | Shocking Sharpshooter | tested | reach; triggered(ENTERS other, controller you, Creature): damage 1 to opponent | **TDM #121 — a 1/3 Human Archer** (the brief had a 2/2 Lizard Archer from Bloomburrow; no such card). T1. *Known simplification*: the Oracle's "target opponent" is encoded untargeted (`to: opponent`) — the pool has no player-targeting word for a trigger and no effect that makes a player an illegal target. **Art (Chris, 2026-10-05)**: our own — the storm archer (Scryfall has no high-resolution English scan); printed face verified word-for-word (name-in-text, the older template of Oracle's "this creature"); `art.asset`, `printedAsset`. AI: cast before the creatures it watches (book 87). |
| dragon_fodder | Dragon Fodder | tested | createToken goblin_1_1 × 2 | ALA #97. T1. Zero words. |
| seasoned_pyromancer | Seasoned Pyromancer | tested | triggered(ENTERS self): discard 2 (you choose), draw 2, createToken elemental_1_1_r × `discardedNonland` (R-102); activated from the graveyard {3}{R}{R}, exile self: two Elementals | MH1 #145 (Cynthia Sheppard). T3. One word: the `discardedNonland` ref. AI (book 91): a land first when the mana is comfortable; the graveyard activation with idle mana. |
| rage_cobra | Rage Cobra | tested | custom Snake 2/2; triggered(LIFE_GAINED opponent) target creature: addCounters +1/+1 `eventLife` | **{1}{R} 2/2 (post-S53, Chris, 2026-10-03 — was {2}{R} 1/1; `pnpm card-test`: +2.5 ± 0.4 over the old card, ≈ 2.3 on the Limited score; the face re-printed and verified).** T2. Zero words (Vitalist's collector at `controller: opponent`). Art: the watercolor storybook with a hooded ranger at the fire (Chris, 2026-10-03 — #4, the modern hiker replaced). Printed face (Chris, 2026-10-03) verified word-for-word; `printedAsset`. AI: Vitalist's rule (book 92). |

## Session 55 additions — graveyard hate for sideboards (ADR-162; Oracle verified on Scryfall 2026-10-05)

Pool 244 → **246**. Two answers to a graveyard loop that any deck can sideboard: one on the board, one in the hand. The field's builder never mains them; its fourth sideboarding rule brings them in.

| id | Card | Status | Vocabulary | Notes |
|---|---|---|---|---|
| tormods_crypt | Tormod's Crypt | tested | activated {T}, sacrifice self; target player: `exileGraveyard` who target (R-104 — the one new word) | DRK #112 (Christopher Rush). T2. {0} Artifact. As briefed. |
| faerie_macabre | Faerie Macabre | tested | flying; activated from the HAND, cost `discardSelf` (cycling's cost, no mana): exile `targetSpec` 0 — up to two `cardInYourGraveyard` who any | SHM #66 (rk post). T2. **{1}{B}{B} Creature — Faerie Rogue 2/2 with flying** — the brief flagged its memory of the cost and body; these are Scryfall's. Zero new words: the hand-zone activation (A5), the up-to range (A8) and the fan-out exile (S36) existed; `exile` now reaches a card in a graveyard. |

## Session 56 addition — Protocol (Chris's card, delivered 2026-10-06)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| protocol | Protocol | tested | static `modifyPT` −2/−0 on attached; static `gainControl` on attached with `condition: {value: {ref: "attachedPower"}, atMost: 0}` (R-105 — the one new word) | CUSTOM. {U}{U} Enchantment — Aura. **T2** (Chris allowed T2 or T3; measured below the T3 Control Magic in every slot tried — results/s56/protocol-grid.md). Card art and "as printed" face delivered by Chris. **Reworded by Chris the same day** ("You control enchanted creature as long as its power would be 0 or less if you didn't control it") so the card states the reading the engine uses; the corrected face (no power/toughness box) is wired. Pool 246 → 247. |

## Post-Session 58 addition — Reaper's Forerunner (Chris's card, delivered 2026-10-09)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| reapers_forerunner | Reaper's Forerunner | tested | flash, deathtouch; modal ENTERS trigger: `fight` self at `creatureYouDontControl` (R-106 — the one new word) / `exileGraveyard` who target (R-104) / `createToken` snake_1_1_g ×2 | CUSTOM. {1}{G}{G} Creature — Snake 1/1 (the face reads "Summon Snake"). **T2 as printed (Chris's ruling, 2026-10-09)** (the matrix, results/s58/forerunner-matrix.md: +5.3 and +2.8 to the two green shells at the printed rate; cost is the sensitive axis). Card art and "as printed" face delivered by Chris; the art's painted border trimmed (MANIFEST). In no Open list yet. Pool 247 → 248. |

## Session 62 additions — ten for Peasant (ADR-177, 2026-10-13)

All real, re-verified against Scryfall by exact name on 2026-10-13. **Mismatches with the brief:** Penumbra Wurm costs {5}{G}{G} (the brief: {4}{G}{G}{G}); Moaning Wall is a Zombie Wall whose first printing is Hour of Devastation (the brief: Urza's Saga); Dungrove Elder's is Magic 2012 (the brief: Innistrad); Sign in Blood resolved to Magic 2010 under the oldest-highres rule (the brief: Shards of Alara); Longbow Archer and Captain of the Watch are Human Soldiers. Dawnwing Marshal is Foundations, as Chris had it.

| id | card | status | vocabulary | notes |
|---|---|---|---|---|
| penumbra_wurm | Penumbra Wurm | tested | triggered DIES self: `createToken` wurm_6_6_b_trample (a new token def) | APC #84 (Jeff Easley). T2. {5}{G}{G} 6/6 Wurm, trample. |
| wave_of_reckoning | Wave of Reckoning | tested | `damageAll` `amount: "ownPower"` scope allCreatures (R-108 — the one new word) | MMQ #56 (Bradley Williams). T2. {4}{W} Sorcery. |
| harmonize | Harmonize | tested | `draw` 3 | PLC #149 (Rob Alexander). T2. {2}{G}{G} Sorcery. |
| sign_in_blood | Sign in Blood | tested | target player: `draw` 2 who target + `loseLife` 2 who target | M10 #112 (Howard Lyon). T1. {B}{B} Sorcery. |
| dungrove_elder | Dungrove Elder | tested | hexproof; static `modifyPT` by a count of Forests, scope self, on a printed 0/0 | M12 #171 (Matt Stewart). T2. {2}{G} Treefolk */*. **Simplification:** the printed characteristic-defining ability (layer 7a) is a +N/+N on 0/0 (layer 7c) — the same on the battlefield (with no Forest it dies, as printed); in other zones it reads 0/0, and an effect that SETS power and toughness would differ. No card in the pool sets them. |
| moaning_wall | Moaning Wall | tested | defender; `cycling` {2} | HOU #72 (Piotr Jabłoński). T1. {2}{B} Zombie Wall 0/5. |
| dawnwing_marshal | Dawnwing Marshal | tested | flying; activated {4}{W}: `modifyPT` +1/+1 scope creaturesYouControl until end of turn | FDN #570 (Aldo Domínguez). T2. {1}{W} Cat Soldier 2/2. |
| longbow_archer | Longbow Archer | tested | first strike, reach | VIS #12 (Eric Peterson). T1. {W}{W} Human Soldier Archer 2/2. |
| captain_of_the_watch | Captain of the Watch | tested | vigilance; static `modifyPT` +1/+1 and `grantKeyword` vigilance, creaturesYouControl subtype Soldier, other; triggered ENTERS self: `createToken` soldier_1_1 ×3 | M10 #6 (Greg Staples). T2 (the brief: may rise to 3). {4}{W}{W} Human Soldier 3/3. |
| tome_scour | Tome Scour | tested | target player: `mill` 5 | M10 #76 (Steven Belledin). T1. {U} Sorcery. |

## Post-Session 62 additions — two for the Elder round (Chris, 2026-10-13)

Real, verified against Scryfall by exact name on 2026-10-13. **Tiers are Chris's (2026-10-13): Dazzling Angel tier 1, Wall of Reverence tier 2.** Wall of Reverence's first printing is Conflux (Chris had Shards of Alara, its block).

| id | card | status | vocabulary | notes |
|---|---|---|---|---|
| dazzling_angel | Dazzling Angel | tested | flying; triggered ENTERS, source other, controller you, type Creature: `gainLife` 1 (Soul Warden's trigger narrowed to our own creatures) | FDN #9 (Daneen Wilkerson). T1. {2}{W} Angel 2/3. |
| wall_of_reverence | Wall of Reverence | tested | defender, flying; triggered END_STEP controller you, optional, target creatureYouControl: `gainLife` amount `targetPower` | CON #20 (Wayne Reynolds). T2. {3}{W} Spirit Wall 1/6. Zero words. |

## Session 64 addition — Karmic Mentor (Chris's card, 2026-10-15)

Custom, Chris's design after a single-factor study in White Skies (cost, trigger, cap and body; the decision record is in the handoff): the 1WW cap-2 2/2 — it cannot return itself or a sibling (mana value three), so no Altar loop; it dies to Pyroclasm and to its own deck's Wave. Tier 2 (Chris). Art: Chris's mosaic (`assets/generated/card-art/karmic_mentor.png`) and printed face.

| id | card | status | vocabulary | notes |
|---|---|---|---|---|
| karmic_mentor | Karmic Mentor | tested | flying; triggered ENTERS self: target `permanentCardInYourGraveyard` (post-S65; S64 it was `nonAuraPermanentCardInYourGraveyard`) `manaValueAtMost` 2 → `returnFromGraveyard` to battlefield (an Aura is attached as it enters — R-114) | custom. T2. {1}{W}{W} Angel 2/2. "…return target permanent card with mana value 2 or less from your graveyard to the battlefield." Post-S65 (Chris): the Auras adopted after a study (the Aura-capable Mentor beside the registered one, Pacifisms added, paired: White Skies +0.4 and +0.8 with two and four of each, UW Skies with walls +0.2 — a Pacifism is seldom in the graveyard); his second face. |

## Post-S65 addition — Tidal Shackle (Chris's card, 2026-10-16; tier 1)

Custom, Chris's design: a one-mana artifact that is a pre-paid tap-down — sacrificed for free, it taps a creature and stuns it (the next untap is lost). Tested in UB Mill (Peasant) and the Writ (the Open).

| id | card | status | vocabulary | notes |
|---|---|---|---|---|
| tidal_shackle | Tidal Shackle | tested | Artifact; activated, cost `sacrifice: self`, target creature: `tapTarget`, `addCounters` "stun" 1 (R-113, new: the stun replacement), `draw` 1 | custom. T1. {U}. "Sacrifice Tidal Shackle: Tap target creature and put a stun counter on it. Draw a card." Chris's choice after the study (the printed one-stun card read as a blank in UW Skies; the draw beat a second stun counter in every slot). Art and printed face Chris's. The pilot's timing: book 138. |

## Post-S65 addition — Foxglove Dose (Chris's card, 2026-10-16; tier 2)

Custom, Chris's design: a pump that kills what it makes too big. The study is a single-factor grid around the centroid (cost R / 1R / 2R; pump +2 / +3; the kill line — the printed power that dies — 2 / 3 / 4) in the Rabble's Char slot, in Peasant and the Open. Expected tier 2.

| id | card | status | vocabulary | notes |
|---|---|---|---|---|
| foxglove_dose | Foxglove Dose | tested | Instant; target creature: `modifyPT` +3/+0 until end of turn, then `destroy` with `if: {target, powerAtLeast: 5}` (R-112, new) | custom. {1}{R}. "Target creature gets +3/+0 until end of turn. Then if its power is 5 or greater, destroy it." Chris's choice after the study (2026-10-16): the pump at +3 with the threshold held at 5 — the kill line at printed power 2. **Adopted at tier 2 (Chris, 2026-10-16)**; art and printed face Chris's; the Peasant score 1.80 (Char 1.08). The study's variants stay in `analysis/runs/scratch/foxglove/`. |

## Session 64 addition — Mentor of the Meek (ADR-180)

Real, verified against Scryfall by exact name on 2026-10-15. **First printed in Innistrad** (the brief had M12). Tier 2 (ADR-180).

| id | card | status | vocabulary | notes |
|---|---|---|---|---|
| mentor_of_the_meek | Mentor of the Meek | tested | triggered ENTERS source other, controller you, type Creature, `powerAtMost` 2 (R-110); optional with `optionalCost` {1} (the Phoenix's rider): `draw` 1 | ISD (Jana Schirmer & Johannes Voss). T2. {2}{W} Human Soldier 2/2. Half a word. The pilot pays only with idle mana (book 132). |

## Post-Session 62 additions — Basilisk Collar, Wall of Razors and Retribution of the Meek (Chris, 2026-10-13 and 14)

Real, verified against Scryfall by exact name on 2026-10-13. Chris's idea for the Elder round: deathtouch and lifelink on Peasant's first strikers (Longbow Archer, Nekrataal, Fencing Ace). **Tier 2 (Chris, 2026-10-14).** A rare in every printing.

| id | card | status | vocabulary | notes |
|---|---|---|---|---|
| retribution_of_the_meek | Retribution of the Meek | tested | `destroyAll` allCreatures, `powerAtLeast` 4 (R-109) | VIS (first printing). T2 (Chris, 2026-10-14). {2}{W} Sorcery. One word. A rare. "Can't be regenerated" is moot: nothing in the pool regenerates (as for Wrath of God). Chris's second white sweeper (verified 2026-10-14): the Wave spares toughness over power, this spares the small. |
| wall_of_razors | Wall of Razors | tested | defender, first strike | STH (its only printing). T2 (Chris, 2026-10-14). {1}{R} Creature — Wall 4/1. Zero words. Chris's idea for the Elder round beside the Collar (verified 2026-10-14). |
| basilisk_collar | Basilisk Collar | tested | static `grantKeyword` deathtouch and lifelink, scope attached; equip {2} | WWK (first printing). T2 (Chris, 2026-10-14). {1} Artifact — Equipment. Zero words (the Warhammer's shape). |

## Post-Session 59 addition — the Manaba (Chris's card, 2026-10-10)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| manaba | Manaba | tested | activated, cost `tapCreature` creature.subtype:Snake ×1: `addMana` choice (one of any colour) + `gainLife` 1 who opponent — a mana ability with a rider (R-107 — the one new word) | CUSTOM. {G} Creature — Snake 1/1 (the face reads "Summon Snake"). **T2, interim — Chris has not named a tier.** Tried at 0/1, at 1/1 giving two life and at 1/1 giving one; Chris took the last (the three were within noise of each other and of Llanowar Elves in his green-red list once the pilot stopped wasting the taps — book 119). Card art: candidate 3 of 4 (watercolor), generated; "as printed" face delivered by Chris. In no Open list yet. Pool 248 → 249. |

## Post-Session 66 addition — Vigil Keeper (Chris's card, 2026-10-17)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| vigil_keeper | Vigil Keeper | tested | triggered ENTERS_BATTLEFIELD self: `draw` 1; static `exileOpponentsDying` (R-116 — the one new word) | CUSTOM. {2}{W} Creature — Human Cleric 1/3. "When Vigil Keeper enters, draw a card. / If a creature an opponent controls would die, exile it instead." Chris's answer to the Usher's loop (the bottoming study, R-115, came first and measured negative). Tried in three copies in the Watch's Young Pyromancer slot and Mardu Control's Soul Warden slot (160 matches a pairing, paired): at 2/2 +3.7 / +0.4 overall, at 1/3 +2.0 / −0.2, both +6 to +13 against the Usher decks; Hallowed Warder ({1}{W}, the static alone) at 1/4 and 2/3 behind it. Chris took the 1/3. **T2, interim — Chris has not named a tier.** Card art: candidate 4 of 4 (art nouveau), generated, cropped top-anchored; "as printed" face delivered by Chris (read word for word). Peasant score 2.43 (rebuilt, 10,360 games; Soul Warden 2.60). Pool 285 → 286. In no list yet (Chris: the slots tested may not be the right ones). The study variants stay in `data/cards-proposed`. |

## Post-Session 68 addition — The Meathook Massacre (Chris, 2026-10-21)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| the_meathook_massacre | The Meathook Massacre | tested | Legendary Enchantment {X}{B}{B}; triggered ENTERS self: `modifyPT` −X/−X (`xPaid` with `times: −1` — R-117, the one new word) scope allCreatures until end of turn; DIES (a creature you control): `loseLife` 1 each opponent; DIES (a creature an opponent controls): `gainLife` 1 you | REAL. Innistrad Remastered #387 (Chris Seaman; the retro frame). **T3 (Chris)** — "it hits hard"; a dialled-back custom may follow. Studied in Mono-Black Clio's fifteen: +0.8 ± 0.5 overall, +5.0 ± 2.9 against the Rabble, +3.3 ± 1.3 against the swarm lists (Fiery Cannonade +0.6 / +5.0 / +2.1); two in the main −1.6 (−5.9 against the Clio lists). In no list yet (Chris's next Grixis build). Pool 286 → 287. |

## Session 70 addition — the still-pair High Grounds (ADR-192, 2026-10-29)

Names Chris's (2026-10-29: the planner's placeholders the Hearthway, the Drowning Stair, the Gallows Garden, the Muster Field and the Scorchbank replaced). Art: Chris's woodblock row (the first cycle's register), installed 2026-10-29. Nominal text as the brief; the corners are the study's (`--swap` variants `~acost=`, `~n=`, `~ping=`). All prizeOnly, restricted in the Open (`HIGH_GROUNDS`), in the power slot (`sets.json` power, `POWER_SLOT`).

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| hearthspire | Hearthspire | implemented | custom Legendary Land; {T}: {R} / {T}: {W}; {2}{R}{W},{T}: `damage` 2 anyTarget + `gainLife` 2 you | Lumen's (RW). "You gain that much life" written as a fixed 2: the engine has no damage prevention, so the two are the same (re-read if prevention ever enters). Fixture `sim/s70-grounds.test.ts`. |
| volmaw | Volmaw | implemented | custom Legendary Land; {T}: {U} / {T}: {B}; {2}{U}{B},{T}: `mill` 6, target player | Clio's (UB). "Volition Maw". Fixture. |
| nightbower | Nightbower | implemented | custom Legendary Land; {T}: {B} / {T}: {G}; {X}{B}{G},{T}: `destroy` target nonlandPermanent with `manaValueAtMostX` (R-119 — new) | Seraphina's (BG). The ceiling is the X announced (CR 601.2b–c via 602.2b); a token reads 0. **Chris (2026-10-29): {X}{B}{G}, not the brief's {X}{1}{B}{G}** (the Open stage: +1.0 and +1.4 over the +1). Fixture (X=1 refuses the Bears, X=2 takes them; a land never). |
| ranksmere | Ranksmere | implemented | custom Legendary Land; {T}: {W} / {T}: {U}; {1}{W}{U},{T}: `copyToken` (R-118 — new) target creatureTokenYouControl (new predicate) | Faldor's (UW). The copy is the target's def and locked base P/T, nothing else (no counters, damage, tapped status). Fixture (Dragon Fodder's Goblin copied; the Bears never a target). |
| burnfallow | Burnfallow | implemented | custom Legendary Land; {T}: {R} / {T}: {G}; {1}{R}{G},{T}, sacrifice `otherLand` (new cost predicate): `searchLibrary` basicLand ×2 → battlefield tapped | Yuloke's (RG). **Chris (2026-10-29): card (b), the land sacrifice, is the nominal**; card (a) is the study def `burnfallow_ping`. The pilot never sacrifices with no basic left or a land's last colour (book 152). Fixture (the cost never offers itself). |
| burnfallow_ping | Burnfallow (a) | study | custom Legendary Land; {T}: {R} / {T}: {G}; {2}{G}{R},{T}: `searchLibrary` basicLand → battlefield tapped, then `damage` 1 anyTarget | The brief's card (a), in `data/cards-study/` (not the pool). The ping is the ability's only target: if it becomes illegal the whole ability does nothing (CR 608.2b). Fixture. |

## Post-Session 70 addition — Thought Replacement (Chris, 2026-10-29)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| thought_replacement | Thought Replacement | tested | Sorcery {B}; target player: `discard` 1 casterChooses filter `nonland` (the one new word — a discard filter beside Duress's `noncreatureNonland`), then `draw` 1 who target | CUSTOM, tier 2 (Chris). "Target player reveals their hand. You choose a nonland card from it. That player discards that card. Then that player draws a card." A hand with no nonland card is revealed, nothing is discarded, and the player still draws. Art and printed face Chris-delivered. AI book 153: the caster's pick is worth more than the hand counts say (`CASTER_PICK_WORTH`, Duress too). Fixture `sim/s70-thought-replacement.test.ts`; fuzz `s70-thought-replacement-fuzz.test.ts` (64 games, 123 casts). |

## Post-Session 70 addition — Valakut, the Molten Pinnacle (Chris, 2026-10-29)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| valakut_the_molten_pinnacle | Valakut, the Molten Pinnacle | tested | Land, `entersTapped`; triggered LAND_ENTERS_UNDER_YOUR_CONTROL, condition subtype Mountain, `interveningIf` (R-120 — the one new word: at least five OTHER Mountains you control) optional: `damage` 3 anyTarget; {T}: {R} | REAL (Scryfall ZEN #228, oracle verified 2026-10-29). Tier 2 (Chris). The payoff for Burnfallow: its two basics enter together and each sees the other (two triggers). Art: Chris's custom painting for the old frame; printed face Chris-delivered. Fixture `sim/s70-valakut.test.ts`; fuzz `s70-valakut-fuzz.test.ts`. |

## Post-Session 70 addition — Balance and Wheel of Fortune (Chris, 2026-10-29)

The restricted cycle's other colours beside Demonic Tutor (B) and Time Walk (U): Wheel of Fortune (R) and Balance (W), both restricted in Vintage today (Scryfall, 2026-10-29). Green's slot is open (a custom card under discussion). Wheel at tier R; **Balance prize-only and in the power slot with Time Walk (Chris, 2026-10-29)**; both on the Open's restricted list.

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| balance | Balance | tested | Sorcery {1}{W}; `sacrifice` eachPlayer count `overFewest` land, predicate `land` (new for the edict); `discard` eachPlayer count `overFewest` hand; `sacrifice` eachPlayer count `overFewest` creature (R-121 — the one new word) | REAL (LEB #3, Mark Poole — the Beta printing, Chris). Three steps, each counted as it happens (the 2016 Scryfall ruling). Simplification: each player's choices are taken in seat order, not active player first (the choosers know earlier picks either way; the sacrifices are simultaneous per player). Fixture `sim/s70-balance-wheel.test.ts`; book 154. |
| wheel_of_fortune | Wheel of Fortune | tested | Sorcery {2}{R}; `discard` all eachPlayer; `draw` 7 eachPlayer — no new word (the Dragon Mage's wheel) | REAL (LEB #184, Daniel Gelon — the Beta printing, Chris). Fixture; book 154. |

## Post-Session 70 addition — Earthrise (Chris, 2026-10-29)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| earthrise | Earthrise | tested | Sorcery {1}{G}; `searchLibrary` landCard (the one new word — any land card) ×2 → battlefield tapped | CUSTOM — the restricted cycle's green (Chris: Primeval Titan's trigger as a spell; {1}{G} over {2}{G} on the Temur study — Temur Ramp +1.6 for a Harmonize, level with one Time Walk's +0.8). Interim tier R; restricted in the Open. Name Chris's (2026-10-29). Art: round two's fourth classical oil (the stone shoulder and the shepherd), Chris's pick; printed face Chris's. Fuzz and fixture `sim/s70-earthrise.test.ts`. |

## Post-Session 70 addition — five tier-2 creatures (Chris, 2026-10-30)

For underrepresented archetypes. All custom, tier 2. Fuzz `sim/s70-tier2-five-fuzz.test.ts` (320 games); fixtures `sim/s70-tier2-five.test.ts`. Art: Chris's picks — the Quartermaster and the Dryad in classical oil, the Exuberant and the Flayer in stained glass, the Den in ink-and-gouache; his printed faces installed.

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| shevelport_quartermaster | Shevelport Quartermaster | tested | Creature — Human Soldier Artificer 1/1 {W}{W}; first strike; optional ENTERS `searchLibrary` subtype:Equipment → hand | The Equipment enabler. Three Equipment in the pool; Chris plans another enabler or payoff round. |
| burnfallow_exuberant | Burnfallow Exuberant | tested | Creature — Satyr Druid 1/1 {R}{R}; haste; ENTERS `searchLibrary` subtype:Mountain → battlefield tapped | A dual with the Mountain type counts; the entry triggers Valakut. Satyr, not Goblin, to stay out of the Rabble's tribal cards (Chris). |
| notion_flayer | Notion Flayer | tested | Creature — Nightmare 2/1 {U}{U}; ATTACKS self: `mill` `sourcePower`, who opponent | If it has left the battlefield the mill is 0, not its last-known power (the registered `sourcePower` simplification). AI book 155. |
| den_of_vipers | Den of Vipers | tested | Creature — Snake 1/1 {B}{B}; deathtouch; ENTERS `addCounters` +1/+1, creaturesYouControl subtype Snake | Counts itself (Chris): a 2/2 deathtouch. Wants a turn after the Forerunner's tokens, and double black beside double green. |
| highland_ritual | Highland Ritual | tested | Sorcery {1}{R}, tier 1; `addMana` {R} `times` count subtype Mountain (R-122); `cycling` {2} + `cyclingSearch` subtype:Mountain (R-096) | Custom. Price study in decision-updates/s70 |
| sapwell_dryad | Sapwell Dryad | tested | Creature — Dryad 1/3 {G}{G}; {T}: `untapTarget` target `land` (new predicate) | 1/3 over 1/1 (Chris), against the real Voyaging Satyr ({1}{G} 1/2). It targets, so it is not a mana ability. AI book 156. |

## Shop tiers (ADR-078, S19)

The `shopTier` column (`1 | 2 | 3 | R`) is repo-canonical **on the card defs themselves** (`data/cards/*.json`, validated by the loader: every non-token, non-basic, non-prizeOnly card must carry one) rather than duplicated per row above; `docs/card-tier-audit-v2.md` is the curation source (planner-maintained), and `pnpm card-manifest` regenerates the human-readable price sheet. Distribution at adoption: **T1 ×53 · T2 ×31 · T3 ×10 · R ×2** (Demonic Tutor, Mystic Snake) + Lotus `prizeOnly` + 5 basics; Faerie Formation joins at T3 this session (→ T3 ×11). Availability: a town stocks `shopTier ≤ ring` (civilized 1 / approach 2 / wild 3); price × `shopTierMultiplier` (1.0/1.5/2.5 knobs); **R never stocks** — ante/quest/treasure circulation only.

## Post-Session 70 addition — Molten Rain (Chris, 2026-11-03)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| molten_rain | Molten Rain | tested | Sorcery {1}{R}{R}, tier 2; target `land`; `destroy`; `damage` 2 `to: controllerOfTarget` with `if: {target: 0, nonbasic: true}` (R-123) | REAL (Scryfall TSR #348, the old-frame bonus sheet, Hugh Jamieson; oracle verified 2026-11-03). Red counterplay to Valakut and the High Grounds (Chris). Chosen by the land destruction study (decision-updates/s70) over Implode and Lay Waste. In no list yet. Pilot: book 162 (`landhit`) aims it at utility lands. |

## Post-Session 70 addition — Confession (Chris, 2026-11-03)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| confession | Confession | tested | Sorcery {1}{B}, tier 2; target `creatureYouDontControl` `greatestPower: "opponents"` (R-124); `loseLife` you `targetPower`; `draw` you `targetToughness` (R-124) | Custom (Chris). Priced by trial against Sign in Blood (decision-updates/s71: every cost level; Chris took {1}{B}, to errata if play finds it strong). Art and printed face Chris-delivered. In no list yet. |

## Post-Session 71a addition — Correspondence (Chris, 2026-11-11)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| correspondence | Correspondence | tested | Instant {U/R}{U/R} (R-125), tier R; targets `permanent`, `permanent` `sharesTypeWithPrior` (R-126); `exchangeControl` (R-126) | Custom (Chris). Priced by trial in two slots — for Control Magic/Phyrexian Purge (Theft, Kiln, Mardu Control) and for Protocol (Theft, Lumen Clio, Grixis Clio, Locks), 160 matches a pairing: every version below the card it replaced (−2.5 to −8), cost ({U/R}{U/R} to {2}{U}{R}) and type (instant/sorcery) not separating. Chris took {U/R}{U/R} at R with the other golds, to revise up if his play finds it strong. Hybrid: blue and red for every colour gate (202.2d). Art and printed face Chris-delivered. In no list yet. |
| domain_pouncer | Domain Pouncer | tested | Creature — Cat 1/1 {G/W}{G/W} (R-125), tier R; vigilance, reach; two A4 conditional statics — `count` {Land, Mountain} ≥ 1 → `grantKeyword` first strike scope self; {Land, Swamp} ≥ 1 → deathtouch | Custom (Chris, 2026-11-11). No new word. Hybrid green-white: Naya, Bant, Abzan (and the Emberford). Art cropped from Chris's printed face. In no list yet. |
| terrain_collapse | Terrain Collapse | tested | Sorcery {R/G}{R/G} (R-125), tier R; target `land` `nonbasic` (R-127); `destroy` | Custom (Chris, 2026-11-11). Hybrid red-green: Naya, Jund, Temur (and the Emberford, the Harrowmoor). Art cropped from Chris's printed face. In no list yet. |
| clutch_guard | Clutch Guard | tested | Creature — Snake 1/1 {G/U}{G/U} (R-125), tier R; ETB `draw` 1; graveyard-zone activated (A5) {3}{G/U}{G/U} + `exileSelf` → `createToken` snake_1_1_g ×2, `draw` 2 | Custom (Chris, 2026-11-11). No new word — Seasoned Pyromancer's graveyard shape; the first hybrid ability cost (fixtures pay it with Forests alone, Islands alone, and both). Hybrid green-blue: Sultai, Temur, Bant (and the Marrowfen). Art cropped from Chris's printed face. In no list yet. |
| revivalist | Revivalist | tested | Creature — Human Cleric 1/1 {W/B}{W/B} (R-125), tier R; lifelink; DIES trigger, target `permanentCardInYourGraveyard` `manaValueAtMost` 3 `other` → `returnFromGraveyard` to hand | Custom (Chris, 2026-11-11). No new word — Dutiful Attendant's shape (JMP #226; "another" excludes the dead card itself, which the trigger follows to its new id) with Unearth's ceiling. Hybrid white-black: Esper, Mardu, Abzan (and the Lockmere). Art cropped from Chris's printed face. In no list yet. |
| daunting_terror | Daunting Terror | tested | Creature — Horror 3/3 {B/R}{B/R} (R-125), tier R; menace; DEALT_DAMAGE trigger → `damage` eventDamage `to: "you"` and `to: "opponent"` (R-128) | Custom (Chris, 2026-11-11). "Whenever this creature is dealt damage, it deals that much damage to each player." Designed by study from Flesh Reaver (USG) and Jackal Pup (TMP): a recoil on damage DEALT priced −5 to −12 in the Rabble whatever its stats; on damage TAKEN, to each player, 3/3 menace measured +4.2/+3.8 in the Rabble (Grixis/Mardu) and +17 to +18 in a B/R Suicide build against Goblin Piker. Hybrid black-red: Grixis, Jund, Mardu (and the Harrowmoor). Art cropped from Chris's printed face. In no list yet. |
| discontinuous_flash | Discontinuous Flash | tested | Instant {W/U}{W/U} (R-125), tier R; target `permanent`; `exileThenReturn` `under: "owner"` (R-129), `draw` 1 | Custom (Chris, 2026-11-12). "Exile target permanent, then return it to the battlefield under its owner's control. Draw a card." Chris's uses: out of combat, an enters trigger again, a stolen permanent home, an untapped blocker, a removal spell left without its target, a cantrip — the AI prices all but the blocker plan (book 167). Hybrid white-blue: Esper, Jeskai, Bant (and the Tidelock Weir and the Lockmere). Art cropped from Chris's printed face. In no list yet. |
| intuitive_mastery | Intuitive Mastery | tested | Enchantment — Aura {R/W}{R/W} (R-125), tier R; flash; target `creature`; static `modifyPT` −1/−1 and `grantKeyword` double strike, scope `attached` | Custom (Chris, 2026-11-12). No new word. Studied against −1/−0 and no penalty in five slots (160 matches a pairing): −1/−1 beat −1/−0 by 2.0 to 5.6 in the token and Goblin lists (its removal on an X/1 pays for the toughness) and was level in the Elder lists (Naya Auras, Naya Stompy). Every version fell below the card it replaced in the AI's hands (−10 to −21 at −1/−1; below four lands in two hosts) — the pool has no build for it and the AI prices double strike flat (book 168; handoff concern 43). Hybrid red-white: Mardu, Jeskai, Naya (and the Tidelock Weir and the Emberford). Art cropped from Chris's printed face. In no list yet. |
| command_of_the_depths | Command of the Depths | tested | Instant {U/B}{U/B} (R-125), tier R; "choose two" encoded as its six pairs (`modes`): draw 1; `modifyPT` −2/−2 EOT at a creature; `createToken` faerie_1_1_u; `discard` 1 `who: target` (ownerChooses) — a pair with the discard puts its player slot first (`who: target` reads the first target), effects in printed order | Custom (Chris, 2026-11-12). No new word (A6 modal spells; CR 700.2a, 700.2d, 608.2c). The play screen now asks a modal spell's mode before its targets (two pairs share a target shape). Hybrid blue-black: Esper, Grixis, Sultai (and the Marrowfen and the Lockmere). Art cropped from Chris's printed face. In no list yet. |
| glory_hound | Glory Hound | tested | Creature — Dog Spellshaper 2/2 {B/G}{B/G} (R-125), tier R; activated {B/G}{B/G} + discard 1 (no tap): team `modifyPT` +1/+1 and team `grantKeyword` menace, until end of turn | Custom (Chris, 2026-11-12) — the tenth and last of the two-mana hybrid cycle. No new word (Arc Mage's discard cost, the Marshal's team pump, a team keyword grant). Book 169: spent before blocks for the menace (3+ more damage through, or lethal), after blocks for the pump (a fight flipped, or lethal); held otherwise. Hybrid black-green: Abzan, Sultai, Jund (and the Marrowfen and the Harrowmoor). Art cropped from Chris's printed face. In no list yet. |

## Post-Session 72 additions — Nyxathid and the Banishing Cleric (Chris, 2026-11-17)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| nyxathid | Nyxathid | tested | Creature — Elemental 7/7 {1}{B}{B}, T2 (Chris); `entersChoose: "opponent"` (R-131); static `modifyPT` `handCount` chosen ×−1 both, scope self | **CON #49** (Scryfall-verified 2026-11-17: "As this creature enters, choose an opponent. This creature gets −1/−1 for each card in the chosen player's hand."; also BBD #153 and JMP #259 in the 2015 frame). Chris supplies the old-frame printed face. Fixtures: 4/4 into three cards, Mind Rot to 6/6, 0/0 into seven, stolen still counts the chooser. In no list yet. |
| banishing_cleric | Banishing Cleric | tested | Creature — Human Cleric 2/2 {1}{W}{W}, T2 (Chris); ETB trigger, target `nonlandPermanentYouDontControl` (R-130), `exile` `untilSourceLeaves` (R-130) | Custom (Chris, 2026-11-17) — **working name; Chris to name.** Banisher Priest widened from creatures to nonland permanents (auras, laws, artifacts, enchantments). Fixtures: exile and return, killed in response (610.3b), token gone, an Aura back to a chosen host or staying with none, the returned Man-o'-War's ETB. In no list yet. |
| order_druid | Order Druid | tested | Creature — Elf Druid 2/2 {1}{G}{G}, T2 (Chris); activated {G}, {T}, sacrifice self (R-023) → `searchLibrary` creatureCard `color: "G"` to battlefield (R-132) | Custom (Chris, 2026-11-17) — **working name; Chris to name after the art.** Studied in three Open shells (3,040 games a version): as written −1.5 Wurmspeaker, −9.3 Reaper Clio, +2.3 Countersnake — not too strong; the limiter is summoning sickness (it dies to sweepers before it can tap). A mana-value cap at 5 cost Wurmspeaker ten points; mono-green changed nothing there. Fixtures: green finds only (Pelakka and the gold Reaper offered, the Hill Giant not), the sacrifice is a cost, no activation while sick. In no list yet. |
| storm_shaman | Storm Shaman | tested | Creature — Elemental Shaman 2/2 {1}{R}{R}, T2 (Chris); ETB trigger, target `instantOrSorceryCardInYourGraveyard` → `returnFromGraveyard` to hand (Chris's rider, after round 1); SPELL_CAST trigger (controller you, Instant/Sorcery) → `addMana` {R} | Custom (Chris, 2026-11-17) — **working name; Chris to name after the art.** No new word (Waste Not's triggered mana, Guttersnipe's condition — not a mana ability, CR 605.1b, it uses the stack; Revivalist's regrowth shape). Studied in Chris's RUW Spells in the Nothing Dear field (1,920 games a version). Without the rider: −9.1 for Seasoned Pyromancer, −7.9 for Young Pyromancer. With it: −3.3, −1.6, and +0.6 for Ponder. `analysis/s72/shaman/README.md`. Fixtures: two Bolts off one Mountain, no trigger on a creature spell, two Shamans add two, the {R} empties with the phase, the regrowth takes the Bolt and never the creature card. In no list yet. |
| silt_spirit | Silt Spirit | tested | Creature — Spirit Wizard 0/3 {1}{U}{U}, T2 (Chris); static `grantAbility` scope creaturesYouControl: activated {T}, target `player`, `mill` count `sourceToughness` (R-133) | Custom (Chris, 2026-11-17) — **working name, second type pending; Chris to name after the art.** The Phenax route to the toughness payoff. Studied (160 games a pairing): Sultai Mill +7.9 for its Tome Scours (46.1 → 53.9), the Peasant walls Skies −2.0 for its Escorts. `analysis/s72/silt/README.md`. Fixtures: the Spirit mills three and a Wall of Air five; killed in response it still mills three (CR 608.2h); not while summoning-sick; nothing without the Spirit. In no list yet. |

## Post-Session 73a additions — the five High Ground legends and the Snail token (Chris, 2026-11-19)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| hydroilaur | Hydroilaur | tested | Creature — Hydra, Legendary 5/5 {B}{B}{B/G}{B/G}{G}{G}, prizeOnly; `deathtouch`; two triggers (`ENTERS_BATTLEFIELD`, `ATTACKS`, source self) with the same `modes`: `fight` self against `creatureYouDontControl`; `returnFromGraveyard` to hand, target `cardInYourGraveyard` | Custom (Chris, 2026-11-19) — **taken as printed (Chris, 2026-11-19).** One of five High Ground legends (phase three's bosses). No new vocabulary. With Time Walk it loops (attack, return, cast, extra turn): `analysis/s73/legends/hydro-report.md`. The pilot has no book for it. |
| drakonyx | Drakonyx | tested | Creature — Dragon, Legendary 5/5 {R}{R}{R/G}{R/G}{G}{G}, prizeOnly; `haste`; two triggers (enters, attacks) with the same `modes`: `searchLibrary` `landCard` to battlefield tapped; `modifyPT` +1/+0 and `grantKeyword` trample, scope creaturesYouControl, until end of turn | Custom (Chris, 2026-11-19) — **taken as printed (Chris, 2026-11-19).** No new vocabulary. Goldfished in the Pinnacle: `analysis/s73/legends/drako-report.md`. The pilot has no book for it (it takes the land every time). |
| whelkin | Whelkin | tested | Creature — Snail, Legendary 5/5 {W}{W}{W/U}{W/U}{U}{U}, prizeOnly; `vigilance`; two triggers (enters, attacks) with the same `modes`: `createToken` snail_0_3_wu ×2; `untapTarget` scope creaturesYouControl (R-134) | Custom (Chris, 2026-11-19) — **taken as printed in its SECOND text (Chris, 2026-11-19)** (the first: each player may draw; untap each nonland permanent). Its token: snail_0_3_wu, a 0/3 white and blue Snail. Studied at 0/3 and 1/3: level (`analysis/s73/legends/whelkin-*-report.md`). The pilot takes the tokens every time. |
| corontzasol | Corontzasol | tested | Creature — Angel Snake, Legendary 5/5 {R}{R}{R/W}{R/W}{W}{W}, prizeOnly; `flying`; two triggers (enters, attacks) with the same `modes`: `addCounters` +1/+1 ×2 scope self; `damage` amount `sourcePower`, target `creature` | Custom (Chris, 2026-11-19) — taken as printed. No new vocabulary. The counters feed the damage (Chris: intended). "Target creature" may be itself: with nothing else to aim at, the damage mode kills it (fixtured; the pilot takes the counters). A Snake: legal beside the Snake lists' tribal cards in Naya. No study run. |
| abyssalume | Abyssalume | tested | Creature — Serpent, Legendary 5/5 {U}{U}{U/B}{U/B}{B}{B}, prizeOnly; `menace`; two triggers (enters, attacks) with the same `modes`: `modifyPT` −1/−1 scope allCreatures `other`, until end of turn (R-135); `bounce` target `nonlandPermanent` | Custom (Chris, 2026-11-19) — taken as printed. No study run. |
| snail_0_3_wu | Snail Token | tested | Token: Creature — Snail 0/3, white and blue | Whelkin's token (Chris, 2026-11-19). Art: `docs/art/subjects/token-snail.md`; a Convocation face. |

## Post-Session 77 addition — Frontier Outpost (Chris, 2026-12-16)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| frontier_outpost | Frontier Outpost | tested | Enchantment — Aura {W}, T2 (for its Peasant trial; Chris to set); targets `land` with `subtype` Plains (R-136); static `grantAbility` scope attached: activated {W}, {T} with `modes`: `createToken` soldier_1_1; `addCounters` +1/+1 on target `creature`; `cycling` {2} with `cyclingSearch` subtype:Plains | Custom (Chris, 2026-12-16) — built at {W}{W}, **taken at {W} as printed (Chris, 2026-12-16)**, the counter mode kept; the study variants `~omode=life1`, `~omode=life2`, `~omode=none` stay in `world/card-variants.ts`. Art and printed face from his render (MANIFEST). Unscored in Peasant's rating until the rebuild. Book 200: the pilot casts it on its own Plains. |

## Post-Session 77 addition — Wash Out (Chris, 2026-12-16)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| wash_out | Wash Out | tested | Sorcery {3}{U}, T2 (for its probe; Chris to set); `bounce` scope allPermanents with `chosenColor` (R-137) | Real (Invasion; Scryfall-verified 2026-12-16). The first of Chris's five blue cards toward 39 a colour. Unscored in Peasant's rating until the rebuild. Book 202: the pilot names the colour with the best swing. |

## Post-Session 77 addition — Clique Caller (Chris, 2026-12-16)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| clique_caller | Clique Caller | tested | Creature — Elemental Wizard 2/2 {1}{U}{U} (built and first played at {2}{U}{U}; Chris took it to three mana on 2026-12-17, after his first run), T2 (for its probe; Chris to set); trigger `SPELL_CAST` (you, Instant or Sorcery): `addCounters` charge ×1 scope self, then `createToken` faerie_1_1_u × `countersOnSelf` charge; trigger `END_STEP` (each): `removeCounters` charge scope self (R-138) | Custom (Chris, 2026-12-16) — the second of his five blue cards; "the other side of a storm payoff from Storm Shaman". Levers he named: mana cost and P/T (toughness 3 escapes Pyroclasm, not Lightning Bolt); the fallback is one spell, one creature. Named and typed by Chris the same day (built as "Faerie Caller", Human Wizard). Art: candidate 2 of four, the storm elemental, in his own crop; his printed face installed (MANIFEST). Unscored in Peasant. His UR Storm sixty for it is in `sim/s77-clique-caller-fuzz.test.ts` (`UR_STORM`) — not registered; four Divinations for the four Tidewalls (tier 3) make it Peasant-legal. |

## Post-Session 77 additions — Snap, Merfolk Looter, Brainsurge (Chris, 2026-12-17)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| snap | Snap | tested | Instant {1}{U}, T1 (Chris); target `creature`: `bounce`; `untapLands` ×2 (R-139) | Real (Urza's Legacy #43; Scryfall-verified 2026-12-17). A cheap instant for blue, and a free one for Clique Caller's chain. |
| merfolk_looter | Merfolk Looter | tested | Creature — Merfolk Rogue 1/1 {1}{U}, T1 (Chris); activated {T}: `draw` 1, `discard` 1 (ownerChooses) | Real (Exodus #39; Scryfall-verified 2026-12-17). Chris: for Limited more than Constructed; blue's fourth two-drop creature. |
| brainsurge | Brainsurge | tested | Instant {2}{U}, T2 (mine — Chris named no tier); `draw` 4, `putOnTop` 2 | Real (Modern Horizons 3; printing #399, the old frame, by Chris — an override in `scripts/art-fetch.ts` and `docs/art/printings.md`; Scryfall-verified 2026-12-17). Blue's big draw spell; Brainstorm's vocabulary. |

## Post-Session 77 addition — Cloudshift (Chris, 2026-12-17)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| cloudshift | Cloudshift | tested | Instant {W}, T1 (mine — Chris named no tier); target `creatureYouControl`: `exileThenReturn` under yourControl | Real (Avacyn Restored; Scryfall-verified 2026-12-17). The planner's earlier suggestion, for the self-blink play; white's fourth instant and its thirty-ninth card. No new vocabulary (Restoration Angel's). Book 205: the pilot casts it for the save or for an enters trigger worth a card. |

## Post-Session 77 addition — Undead Gargantuan (Chris, 2026-12-17)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| undead_gargantuan | Undead Gargantuan | tested | Creature — Zombie Giant 5/5 {5}{B}{B}, T3 (Chris: as Angel of the Ruins); `menace`; trigger `ENTERS_BATTLEFIELD` (source self) with `modes`: `sacrifice` who opponent ×1 creature; `createToken` zombie_2_2 ×2; `cycling` {2} with `cyclingSearch` subtype:Swamp | Custom (Chris, 2026-12-17) — black's first creature above five mana, built to be cycled early and reanimated (his model: Angel of the Ruins). His first second mode was "each opponent discards two cards"; the sacrifice took its place. No new vocabulary; the Zombie token is the dungeons' and Waste Not's. Art: candidate 3 of four in his crop, with his printed face (MANIFEST). Book 206: the pilot weighs the sacrifice against the tokens. |

## Post-Session 77 addition — Phyrexian Reclamation (Chris, 2026-12-17)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| phyrexian_reclamation | Phyrexian Reclamation | tested | Enchantment {B}, T2 (mine — Chris named no tier); activated {1}{B} and `life` 2, target `creatureCardInYourGraveyard`: `returnFromGraveyard` to hand | Real (Urza's Legacy #63; Scryfall-verified 2026-12-17). Black's thirty-ninth card — every colour is at thirty-nine — and its fourth enchantment; another use for creatures that die. No new vocabulary. Book 207: the pilot pays the life only when it can afford it and wants the card. |

## Session 78 additions — the basic-land cycle (Chris, 2026-12-26; ratified in Session 78, whose batch it is by his word)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| king_of_the_plains | King of the Plains | tested | Creature — Cat 3/3 {2}{W}{W}, T2 (Chris); two `static`s conditioned on a `count` of basic lands of the type (R-140): `grantKeyword` vigilance and first strike at two; `modifyPT` +2/+2 at four | Custom (Chris, 2026-12-26), his art, name and printed face. The cycle's benchmark. +5.8 ± 3.4 in White Skies for Restoration Angel; +2.4 in UW Skies. |
| master_of_the_islands | Master of the Islands | tested | Creature — Drake 3/3 {2}{U}{U}, T2 (Chris); two `static`s conditioned on a `count` of basic lands of the type (R-140): `grantKeyword` flying at two; trigger `ATTACKS` (source self, `onlyWhile` two basics, R-141): `draw` 1, `discard` 1 ownerChooses; `modifyPT` +2/+2 at four | Custom (Chris, 2026-12-26), his art, name and printed face. +0.5 in the Eddy for Traumatizer. No mono-blue list exists to judge it in. |
| lord_of_the_swamps | Lord of the Swamps | tested | Creature — Vampire 3/3 {2}{B}{B}, T2 (Chris); two `static`s conditioned on a `count` of basic lands of the type (R-140): `grantKeyword` menace and lifelink at two; `modifyPT` +2/+2 at four | Custom (Chris, 2026-12-26), his art, name and printed face. +6.8 ± 3.7 in Mono-Black Removal for Nekrataal; -1.4 in BR Removal. |
| primal_of_the_mountains | Primal of the Mountains | tested | Creature — Elemental 3/3 {2}{R}{R}, T2 (Chris); two `static`s conditioned on a `count` of basic lands of the type (R-140): `grantKeyword` haste and `grantAbility` {R}: `modifyPT` +1/+0 until end of turn, at two; `modifyPT` +2/+2 at four | Custom (Chris, 2026-12-26), his art, name and printed face. +7.5 ± 3.3 in the Rabble for Flametongue Kavu. The one to watch: the pilot plans no attack around the pump (book 210 only takes the kill). |
| alpha_of_the_forests | Alpha of the Forests | tested | Creature — Snake 3/3 {2}{G}{G}, T2 (Chris); two `static`s conditioned on a `count` of basic lands of the type (R-140): `grantKeyword` reach at two; trigger `DEALT_DAMAGE` (`onlyWhile` two basics, R-141): `createToken` snake_1_1_g; `modifyPT` +2/+2 at four | Custom (Chris, 2026-12-26), his art, name and printed face. +3.0 in Dungrove Auras. One Snake for damage dealt at the same time (R-128 as amended). |

## Post-Session 80 additions — five that reward one colour (Chris, 2026-12-31)

| id | name | status | vocabulary | notes |
|---|---|---|---|---|
| marshal_of_the_pure | Marshal of the Pure | tested | Creature — Human Soldier 2/2 {W}{W}{W}, T3; two triggers, `ATTACKS` and `BLOCKS` (source any, yours, `color` W): `modifyPT` `eventObject` +1/+0 (+0/+1) for each other white creature declared (R-142) | Custom (Chris), his name, text, art and printed face. Two attackers get +2 in all, three +6, four +12; it need not attack, and two stack. Book 216. |
| bribery | Bribery | tested | Sorcery {3}{U}{U}, T3; target `opponentPlayer`; `searchLibrary` creatureCard to battlefield, `whose` target (R-143) | Real (Mercadian Masques #62, Andrew Robinson; Scryfall-verified 2026-12-31). Book 217. |
| nightmare | Nightmare | tested | Creature — Nightmare Horse {5}{B}, flying, T2; `static` `modifyPT` by a `count` of Swamps you control, on a printed 0/0 (Dungrove Elder's shape) | Real (Alpha #118, Melissa A. Benson; Scryfall-verified 2026-12-31). No new word, no pilot rule. As with the Elder, its size is read on the battlefield only: in a graveyard or library the engine sees 0/0 (CR 604.3 would count there too). |
| molten_tide | Molten Tide | tested | Instant {R}, T1; `tapManaBonus` Mountain {R} until end of turn (R-145) | The prepared spell of Pyre Rhymer (FRA; text Scryfall-verified 2026-12-31) as a card of its own; encoded custom, with Chris's art and printed face. Paid by a Mountain it leaves what Highland Ritual leaves. Book 214. |
| gaeas_touch | Gaea's Touch | tested | Enchantment {G}{G}, T1; activated {0}, sorcery timing, `oncePerTurn`: `putLandFromHand` a basic Forest (R-144); activated, `sacrifice` self: `addMana` {G}{G} | Real (The Dark #77, Mark Poole; Scryfall-verified 2026-12-31). Chosen over Overgrowth: it rewards Forests in hand, where Overgrowth needs one land of any kind. Book 215. |
