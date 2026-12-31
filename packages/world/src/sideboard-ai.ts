/**
 * S49 (Part 2; the S47 plan's shape-keyed rules): the AI's sideboarding between games — from the seat's unused
 * playables, keyed on the SHAPE of the opponent's registered list, never a card:
 *  1. against three or more noncreature artifacts and enchantments (auras, equipment — what such removal hits):
 *     artifact/enchantment removal comes in;
 *  2. against fifteen or more creatures: creature removal comes in;
 *  3. against fifteen or more creatures: counterspells go out for the best playables left.
 *  4. (S55, ADR-162) against a list that works from the graveyard — eight or more copies of cards that return a
 *     creature card to the battlefield or search one into a graveyard (Zombify, Unearth, Buried Alive, Entomb, the
 *     Reeve, Cairnbrand, the Usher) — graveyard exile comes in (Tormod's Crypt, Faerie Macabre). These cost no mana
 *     to use, so the deck's colours do not matter; they come in whatever they rate (they are sideboard cards by
 *     nature and no game has rated them).
 *  S56 (Part 2 — "the AI sideboards by three narrow shapes": a hand-built fifteen went mostly unused), four more, after
 *  the first four and in this order, each keyed on the opponent's registered list:
 *  5. SWEEPERS against a wide board — fifteen or more creatures of power two or less, and at least twice our own
 *     count of creatures a sweeper would take — mass damage or destruction comes in (Pyroclasm, Savage Twister, Wrath);
 *  6. CREATURE COUNTERS against a creature deck — twenty or more creatures: a counter that hits only creature spells
 *     comes in for a general one, never the reverse (Essence Scatter for Counterspell); rule 3 leaves them in;
 *  7. A STEAL against prizes — three or more copies of creatures rated 2.5 or better: an Aura that takes control of
 *     a creature comes in (Control Magic);
 *  8. BLOCKERS — against eight or more fliers, creatures with reach or flying built to block (toughness at least
 *     two over power); against an aggressive list (twelve or more creatures of mana value two or less), defenders.
 * Each swap is one nonland card for one, inside the deck's colours, so the lands and the count stand. The card that
 * leaves is the lowest-rated one that is not itself an answer of the kind coming in. At most two cards per rule.
 * Deterministic (ties by card id). Stateless: it is computed from the REGISTERED deck each game, so it follows the
 * opponent's current list (a human who sideboards) and never drifts.
 */
import { castingColours, castableWith, isManaAbility, manaValue, parseManaCost, type CardDef } from "@shandalar/cards";
import type { Decklist } from "./state.js";
import { isBasic } from "./legality.js";
import { cardRating, type CardRatingTable } from "./rating.js";
import { PLANS, matchPlan, planPieces } from "@shandalar/agents";
import { LIST_GUIDES, SHAPE_SCALES, SIDEBOARD_GUIDES, SIDEBOARD_OUT_RULES, SIDEBOARD_PROTECT } from "./sideboard-guides.generated.js";

export const AI_SIDEBOARD = { relicsSeen: 3, creaturesSeen: 15, perRule: 2 } as const;
/** `betterOnly`: an answer comes in only for a card it out-rates. A Limited deck's last cards are filler, and any
 * answer beats them; a tuned sixty's lowest-rated card is often what the deck runs on (measured: without it the
 * Levy, the Sweep, the Wurmspeaker and the Warband each lost about three points by sideboarding). */
export type AiSideboardTerms = { /** S80 (ADR-208): cards that never leave the sixty, whatever the rule; set (even empty), it stands in for the list's own entry */ protect?: readonly string[]; /** S80: the format whose `protect` entries are read (one sixty may be registered in several) */ formatId?: string; relicsSeen: number; creaturesSeen: number; perRule: number; betterOnly?: boolean; /** S55, rule 4: the opponent's copies of graveyard cards that bring it on, and how many answers come in */ graveyardSeen?: number; graveyardIn?: number; /** S56: rule 3 off, and rules 1–2 never take a counterspell out (measured for Constructed) */ countersStay?: boolean; /** S56, rules 5–8: each present only where the rule runs */ shapes?: SideboardShapes; /** S57 (Part 4): WHAT LEAVES */ outRule?: SideboardOutRule; /** S58: sideboard by the rules even where the fifteen has a guide (the measure beside it) */ noGuide?: boolean; /** S58 (measuring): the guide without the rows that bring these cards in */ guideDrop?: string[]; /** post-S59 (measuring): a whole-plan guide followed by the rules after all */ guideRulesToo?: boolean; /** S59 (a build under test with its own guide): the guides to match a fifteen against, in place of the generated ones */ guides?: readonly SideboardGuide[]; /** S67 (ADR-188): THE guide, named by the caller (by list, not by fifteen); null — none */ guide?: SideboardGuide | null; /** S61 (Part 2): what leaves, by the opponent's shape — `small`: against fifteen or more creatures of toughness two or less, a defensive card (a creature with more toughness than power; anything that makes tokens) never leaves, and a spell leaves before a creature; `graveyard`: against a graveyard deck, rule 4's answers come in for spot removal before anything else */ /** S62 (ADR-176): the `small` and `large` shapes' thresholds, a format's own (sideboardTermsFor); absent: the Open's */ scale?: { small: number; large: number }; /** S61 (measuring): the adopted out-rules off */ noOutRules?: boolean; /** S76 (measuring ADR-209): opponent-facing plans are not read */ noFairPlans?: boolean; out61?: { small?: boolean; /** with `small`: a spell leaves before a creature (the brief's second half; measured apart) */ spells?: boolean; graveyard?: boolean }; };
/** S57 (Part 4 — "what moved a matchup seventeen points was which card left"): `deadFirst` — a card that is dead
 * against this opponent leaves before the lowest-rated one (removal that hits only creatures, sweepers, creature
 * counters, a steal and walls against a list with fewer than `fewCreatures` creatures; walls against any plan);
 * `keepFourOfs` — a card the deck registers four of is what the deck is (the tinker's rule, post-S52) and does not
 * leave unless it is dead (the counterspells that rules 3 and 6 take out are those rules' own business);
 * `deadOut` — rule 9: up to that many dead cards still in the deck leave for the best cards left in the fifteen.
 * MEASURED AND LEFT OFF (S57, the revised sixteen, 450 games a list, one seat sideboarding): the mean gain from
 * sideboarding is +2.06 without it; dead-first +2.08 (it almost never fires: one list holds fewer than eight
 * creatures); keeping four-ofs +1.01 (the Coin −6, the Ford −6, the Sweep −3 against the rules as they are — a
 * four-of is often exactly the card a matchup does not want); all three +1.08. Nothing here is on by default. */
export interface SideboardOutRule { deadFirst?: boolean; keepFourOfs?: boolean; deadOut?: number; fewCreatures?: number }
/** S56 (rules 5–8): what the opponent's list must show for each shape, and how many cards a shape brings in. */
export interface SideboardShapes { sweepers?: { wide: number; power: number }; creatureCounters?: { creatures: number }; steal?: { prizes: number; rating: number }; blockers?: { fliers: number; cheap: number; cheapMv: number }; perShape: number }
export const SIDEBOARD_SHAPES: SideboardShapes = { sweepers: { wide: 15, power: 2 }, creatureCounters: { creatures: 20 }, steal: { prizes: 3, rating: 2.5 }, blockers: { fliers: 8, cheap: 12, cheapMv: 2 }, perShape: 2 };
/** Post-S54 (Chris: Constructed sideboards): the same three rules over sixty cards and a registered fifteen — a deck
 * that wins with creatures holds sixteen or more, one that leans on artifacts and enchantments four or more, and
 * three cards a rule come in (the fifteen is built to hold them: constructed-builder.buildSideboard). */
// (post-S55, the Kiln's tuning: graveyardSeen was 4, which brought the exile in against the Coin, the Loop and the
// Hearth — four or five Ushers each, but fair decks that do not need their graveyards; there it cost the Kiln two to
// ten points. Eight separates the decks built on the graveyard — the Pall 13, the Larder 16 — from those.)
/** S62 (ADR-176): the `small` and `large` shapes are RELATIVE to a format's field. The Open's thresholds are the ones
 * every measure since S59 was taken at — fifteen creatures of toughness two or less, eight of toughness three or more —
 * which in its field are the 5th-highest count of 14 and the 11th: the top 36% and the top 79%. Another format's are
 * the counts at those same ranks in ITS field (`pnpm open:gen` writes them to SHAPE_SCALES), so `small` is not true
 * of every Peasant deck. */
export const OPEN_SHAPE_SCALE = { small: 15, large: 8 } as const;
export const SHAPE_RANKS = { small: 0.36, large: 0.79 } as const;
/** A Constructed format's sideboarding terms: the Open's rules at that format's scale. */
export const sideboardTermsFor = (formatId: string): AiSideboardTerms => ({ ...AI_SIDEBOARD_CONSTRUCTED, formatId, scale: SHAPE_SCALES[formatId] ?? OPEN_SHAPE_SCALE });
export const AI_SIDEBOARD_CONSTRUCTED: AiSideboardTerms = { relicsSeen: 4, creaturesSeen: 16, perRule: 3, betterOnly: true, graveyardSeen: 8, graveyardIn: 4, shapes: SIDEBOARD_SHAPES };
type Spec = { predicate?: string; anyOf?: { predicate?: string }[] };
/** What a spell may target: a slot's `anyOf` kinds when it has them (Disenchant: artifact or enchantment), else its predicate. */
const predicates = (d: CardDef): string[] => ((d.targets ?? []) as Spec[]).flatMap((t) => (t.anyOf?.length ? t.anyOf.map((x) => x.predicate ?? "") : [t.predicate ?? ""]));
const removes = (d: CardDef) => (d.spellEffect ?? []).some((e) => e.type === "destroy" || e.type === "exile" || e.type === "damage");
/** S64 (the `killers` shape): a card that destroys or exiles a target creature — as a spell or a mode, or by an enters trigger (Nekrataal). Damage is not counted. */
export const killsCreatures = (d: CardDef): boolean => {
  const kills = (targets: { predicate: string }[] | undefined, effects: { type: string; target?: number }[]) => (targets ?? []).some((t) => /creature/i.test(t.predicate)) && effects.some((e) => (e.type === "destroy" || e.type === "exile") && e.target !== undefined);
  if (kills(d.targets as never, (d.spellEffect ?? []) as never) || (d.modes ?? []).some((m) => kills(m.targets as never, m.effects as never))) return true;
  return (d.abilities ?? []).some((a) => a.kind === "triggered" && a.event === "ENTERS_BATTLEFIELD" && kills(a.targets as never, a.effects as never));
};
/** Removal that can hit an artifact or an enchantment (Disenchant's shape; a destroy-any-permanent counts). */
export const answersRelics = (d: CardDef) => (d.spellEffect ?? []).some((e) => e.type === "destroy" || e.type === "exile") && predicates(d).some((p) => /^(artifact|enchantment|permanent|nonlandPermanent|artifactOrEnchantment)$/.test(p));
/** Removal that can hit a creature (destroy, exile or damage at a creature or at any target). */
export const answersCreatures = (d: CardDef) => removes(d) && predicates(d).some((p) => /creature$/i.test(p) || p === "anyTarget" || p === "permanent");
/** Post-S65 (the `shrinks` shape): a static that lowers the power of the creatures its controller's opponents control
 * (Clio: -1/-0 per depth counter) — a negative number, or a ref with a negative multiplier. */
export const shrinksTheirs = (d: CardDef) => (d.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "modifyPT" && (e as { scope?: string }).scope === "creaturesYouDontControl" && (typeof e.power === "number" ? e.power < 0 : typeof e.power === "object" && ((e.power as { times?: number }).times ?? 1) < 0)));
export const isCounter = (d: CardDef) => (d.spellEffect ?? []).some((e) => e.type === "counter");
/** S56 (rule 5): mass damage or destruction of creatures (Pyroclasm, Savage Twister, Wrath of God). */
export const isSweeper = (d: CardDef) => !d.types.includes("Creature") && ((d.spellEffect ?? []) as { type: string; scope?: string; powerAtLeast?: number }[]).some((e) => (e.type === "damageAll" || e.type === "destroyAll") && e.scope === "allCreatures" && e.powerAtLeast === undefined); // R-109: a sweeper of the large (Retribution of the Meek) is no answer to the wide
/** S56 (rule 6): a counter that can hit only a creature spell (Essence Scatter). */
export const isCreatureCounter = (d: CardDef) => isCounter(d) && predicates(d).length > 0 && predicates(d).every((p) => p === "creatureSpell");
/** S56 (rule 7): a noncreature permanent that takes control of what it is attached to (Control Magic). */
export const stealsCreatures = (d: CardDef) => !d.types.includes("Creature") && (d.abilities ?? []).some((a) => a.kind === "static" && (a.effects as { type: string; scope?: string }[]).some((e) => e.type === "gainControl" && e.scope === "attached")) && predicates(d).some((p) => p === "creature");
/** S56 (rule 8): a creature built to block in the air — reach, or flying with toughness at least two over power — at four mana or less (a nine-mana Angel is not a sideboard blocker). */
export const blocksFliers = (d: CardDef) => d.types.includes("Creature") && manaValue(parseManaCost(d.manaCost)) <= 4 && ((d.keywords ?? []).includes("reach") || ((d.keywords ?? []).includes("flying") && (d.toughness ?? 0) >= (d.power ?? 0) + 2));
/** S56 (rule 8): a defender (Wall of Air, Wall of Blossoms, Tidewall). */
export const isWall = (d: CardDef) => d.types.includes("Creature") && (d.keywords ?? []).includes("defender");
type AnyEffect = { type: string; to?: string; scope?: string };
const everyEffect = (d: CardDef): AnyEffect[] => [...((d.spellEffect ?? []) as AnyEffect[]), ...(d.abilities ?? []).flatMap((a) => ("effects" in a ? (a.effects as AnyEffect[]) : []))];
/** S55 (rule 4): graveyard exile — a player's whole graveyard, or cards targeted in one (Tormod's Crypt, Faerie Macabre). */
/** S73 (the `landdeck` shape; the brief's ruling on concern 13): a land that does more than make mana — it has an ability
 * that is not a mana ability and that the land stays on the battlefield to use. Valakut's trigger, a High Ground's
 * corner and the Library count. A land that sacrifices or discards ITSELF for its ability does not (Evolving Wilds, the
 * cycling lands: once used they are not a land to destroy) — the implementer's reading of "do more", logged in s73.md. */
export const landDoesMore = (d: CardDef) => d.types.includes("Land") && (d.abilities ?? []).some((a) => !isManaAbility(a) && !(a.kind === "activated" && ((a.cost as { discardSelf?: boolean }).discardSelf || (a.cost as { sacrifice?: { predicate?: string } }).sacrifice?.predicate === "self")));
/** S73a (the planner's ruling): six, not the first four — with the High Grounds in the lists by rule (ADR-201) four
 * names half the field; six names the land decks, the Fun Police and Lumen Clio. */
export const LANDDECK_AT = 6;
export const answersGraveyards = (d: CardDef) => everyEffect(d).some((e) => e.type === "exileGraveyard") || (d.abilities ?? []).some((a) => a.kind === "activated" && a.effects.some((e) => e.type === "exile") && (a.targets ?? []).some((t) => t.zone === "graveyard"));
/** S55 (rule 4): a card that works from the graveyard — it returns a creature card (not itself) to the battlefield, or searches a card into a graveyard. */
export const usesGraveyard = (d: CardDef) => everyEffect(d).some((e) => (e.type === "returnFromGraveyard" && e.to === "battlefield" && e.scope !== "self") || (e.type === "searchLibrary" && e.to === "graveyard"));
/** An answer usable by any deck: it is used for no mana (a zero-cost artifact; an ability from the hand that costs no mana). */
export const usableByAnyDeck = (d: CardDef) => d.manaCost === "{0}" || (d.abilities ?? []).some((a) => a.kind === "activated" && a.zone === "hand" && !a.cost.mana);

/** S58 (Part 1): a REGISTERED fifteen may come with its author's GUIDE — the swaps a person would make, as data: what
 * comes in, how many, for which cards (in that order; none named, or none left: the lowest-rated card the rules would
 * let go), against which shape of opponent. A seat whose registered fifteen is a guided list's fifteen makes the
 * guide's swaps FIRST; the rules then run on what is left. Authored beside the fifteen in
 * data/convocation/formats/open/contributed.json; generated by `pnpm open:gen`. */
/** Post-S59 (Reaper Control's guide): `small` — fifteen or more creatures of toughness two or less (what a Pyroclasm
 * answers; the rules' own sweeper shape counts power); `someGraveyard` — four or more cards that work from a graveyard
 * (the Coin and the Hearth, which `graveyard` at eight does not reach). */
export type GuideShape = "creatureDeck" | "fewLarge" | "control" | "plan" | "counters" | "graveyard" | "relics" | "small" | "someGraveyard" | /** post-S60: eight or more creatures of toughness three or more — a sweeper's deck, not a Pyroclasm's */ "large" | /** S63: four or more hexproof or shroud creatures that are threats — printed power two or more, or a size the card sets for itself (Dungrove Elder's `*`) */ "hexproof" | /** S64 (Chris: the Mentor against the black lists): eight or more cards that destroy or exile a creature — spells and enters triggers aimed at a creature (the kill decks, not the burn decks) */ "killers" | /** post-S65 (Chris, the Snake Keeper's guide): two or more board sweepers (`isSweeper`: Wrath, Pyroclasm, Savage Twister — not Retribution's large-only) */ "sweepers" | /** post-S65 (the same): two or more cards with a static that lowers the power of creatures their opponent controls (Clio's depth) */ "shrinks" | /** S66 (Chris, Esper's sweeper round: `small` counts creature cards and misses a deck that goes wide through token makers — the Roll): eight or more cards that create tokens */ "wide" | /** S73 (the brief's ruling; concern 13; S73a: six): six or more LANDS that do more than make mana (`landDoesMore`) — Valakut, the High Grounds, the Library. A dual makes mana and nothing else. */ "landdeck";
/** S67 (ADR-188): every shape a guide may name — the one list (open:gen validates against it; the table in aiSideboard is typed by it). */
export const GUIDE_SHAPES = ["creatureDeck", "fewLarge", "control", "plan", "counters", "graveyard", "relics", "small", "someGraveyard", "large", "hexproof", "killers", "sweepers", "shrinks", "wide", "landdeck"] as const satisfies readonly GuideShape[];
const _everyShape: Exclude<GuideShape, (typeof GUIDE_SHAPES)[number]> extends never ? true : never = true; void _everyShape;
export interface GuideRow { in: string; n: number; out?: string[]; when: GuideShape[]; /** not against these, whatever `when` says */ unless?: GuideShape[] }
export interface SideboardGuide { key: string; fifteen: Decklist; rows: GuideRow[]; /** post-S59: the guide is the whole plan — the rules do not run after it (they took Reaper Control's Walls out for removal in every matchup) */ only?: true }
const sameCards = (a: Decklist, b: Decklist) => { const k = (l: Decklist) => l.filter((e) => !isBasic(e.cardId) && e.count > 0).map((e) => `${e.cardId}:${e.count}`).sort().join(","); return k(a) === k(b); };
export const guideFor = (sideboard: Decklist, guides: readonly SideboardGuide[] = SIDEBOARD_GUIDES): SideboardGuide | undefined => guides.find((g) => sameCards(g.fifteen, sideboard));
/** S67 (ADR-188): a guide belongs to its LIST — `<format>:<key>` → the guide its registered fifteen had (open:gen
 * resolves it), so a measuring tool can vary the fifteen and keep the guide. Events and the play screen still match by
 * fifteen: a seat there holds its list's authored fifteen or a built one, and the two readings agree. */
export const guideOfList = (listId: string): SideboardGuide | undefined => { const k = LIST_GUIDES[listId]; return k ? SIDEBOARD_GUIDES.find((g) => g.key === k) : undefined; };

export interface AiSideboarding { deck: Decklist; sideboard: Decklist; swaps: { out: string; in: string; rule: "relics" | "creatures" | "counters" | "graveyards" | "sweepers" | "creatureCounters" | "steal" | "blockers" | "dead" | "guide" }[] }

/** Book 199 (S77, the discard): what each card of a list is worth against this opponent — its rating, lowered by one
 * for a card the list's guide or the shape rules would take out against them, raised by a half for one they bring in.
 * The agent's `profile.cardWorth`. */
export function matchupWorth(deck: Decklist, sideboard: Decklist, opponentDeck: Decklist, cards: Map<string, CardDef>, rating: CardRatingTable, terms: AiSideboardTerms = AI_SIDEBOARD): Record<string, number> {
  const w: Record<string, number> = {};
  for (const e of [...deck, ...sideboard]) { const d = cards.get(e.cardId); if (d) w[e.cardId] = cardRating(d, rating); }
  if (sideboard.length === 0) return w;
  const outs = new Set<string>(), ins = new Set<string>();
  try { for (const s of aiSideboard(deck, sideboard, opponentDeck, cards, rating, terms).swaps) { outs.add(s.out); ins.add(s.in); } } catch { /* a list the rules cannot sideboard: its ratings alone */ }
  for (const id of outs) if (id in w) w[id] = w[id]! - 1;
  for (const id of ins) if (id in w && !outs.has(id)) w[id] = w[id]! + 0.5;
  return w;
}

export function aiSideboard(deck: Decklist, sideboard: Decklist, opponentDeck: Decklist, cards: Map<string, CardDef>, rating: CardRatingTable, terms: AiSideboardTerms = AI_SIDEBOARD): AiSideboarding {
  const def = (id: string) => cards.get(id)!;
  const rate = (id: string) => cardRating(def(id), rating);
  // S61 (Part 2): a list that adopted the out-rule brings it by its sixty (`noOutRules`: the measure beside it)
  if (!terms.out61 && !terms.noOutRules) { const adopted = SIDEBOARD_OUT_RULES.find((r) => sameCards(r.sixty, deck)); if (adopted) terms = { ...terms, out61: adopted.out61 }; }
  // S80 (ADR-208): the cards this list never sides out, by its format and its sixty; authored in lists.json, no rule derives it
  const protect = new Set(terms.protect ?? (terms.formatId === undefined ? undefined : SIDEBOARD_PROTECT.find((r) => r.format === terms.formatId && sameCards(r.sixty, deck))?.protect) ?? []);
  const expand = (l: Decklist) => l.flatMap((e) => Array.from({ length: e.count }, () => e.cardId));
  const main = expand(deck), side = expand(sideboard).filter((id) => !isBasic(id));
  // S73 (concern 59): the colours the sixty casts with — a hybrid card in it does not make its other colour castable
  const colors = castingColours(main.filter((id) => !def(id).types.includes("Land")).map(def));
  const castable = (id: string) => !def(id).types.includes("Land") && castableWith(def(id), colors);
  const opp = expand(opponentDeck).map(def);
  const oppCreatures = opp.filter((d) => d.types.includes("Creature")).length;
  // post-S54: a permanent whose every ability only makes mana (a Mox, the Lotus) is not what such removal is brought
  // in for — the Open's lists nearly all hold four or five, and the rule fired against everything
  const manaOnly = (d: CardDef) => (d.abilities ?? []).length > 0 && (d.abilities ?? []).every((a) => a.kind === "activated" && a.effects.every((e) => e.type === "addMana"));
  const oppRelics = opp.filter((d) => !d.types.includes("Creature") && !d.types.includes("Land") && (d.types.includes("Artifact") || d.types.includes("Enchantment")) && !manaOnly(d)).length;
  const oppGraveyard = opp.filter(usesGraveyard).length;
  // Post-S55 (Chris's matchup study: the Pall's own sideboarding cut two Buried Alives for two Tendrils, and the Locks
  // took their Counterspells out against it): the rules read PLANS. A deck never sideboards out a card of its own plan
  // (its lowest-RATED cards are the plan's — a card that only fills a graveyard rates badly); and against a plan whose
  // answers name counterspells, the counters stay in.
  const myPlan = matchPlan(deck, PLANS, true), theirPlan0 = matchPlan(opponentDeck, PLANS), theirPlan = terms.noFairPlans && theirPlan0?.for === "opponents" ? undefined : theirPlan0;
  // S76 (ADR-209): an opponent-facing plan (a fair deck's — Hydro Rock) is read for its ANSWERS (rule 4 fires, the
  // counters stay); what is true only of a combination — walls are dead, spot removal leaves first — is not read from it
  const theirCombo = theirPlan && theirPlan.for !== "opponents" ? theirPlan : undefined;
  const planCards = new Set(myPlan ? [...planPieces(myPlan), ...myPlan.setup.map((x) => x.card), ...myPlan.start.map((x) => x.card), ...myPlan.dig, ...myPlan.fuel] : []);
  const swaps: AiSideboarding["swaps"] = [];
  // S57 (Part 4): what leaves
  const o = terms.outRule, fourOf = new Set(deck.filter((e) => e.count >= 4).map((e) => e.cardId));
  const fewCreatures = oppCreatures < (o?.fewCreatures ?? 8);
  const creatureOnly = (d: CardDef) => !d.types.includes("Creature") && removes(d) && predicates(d).length > 0 && predicates(d).every((p) => /creature$/i.test(p));
  const dead = (d: CardDef) => !!o?.deadFirst && ((fewCreatures && (creatureOnly(d) || isSweeper(d) || isCreatureCounter(d) || stealsCreatures(d) || isWall(d))) || (!!theirCombo && isWall(d)));
  const kept = (id: string) => !!o?.keepFourOfs && fourOf.has(id) && !dead(def(id));
  // S61 (Part 2; the probe: against the Rabble, the Muster and the Warband the rules took out Walls of Blossoms, Typhoid
  // Rats and Sharpshooters for removal — the cards those matchups are held with)
  const smallOpp = !!terms.out61?.small && opp.filter((d) => d.types.includes("Creature") && (d.toughness ?? 0) <= 2).length >= (terms.scale?.small ?? OPEN_SHAPE_SCALE.small);
  const makesTokens = (d: CardDef) => everyEffect(d).some((e) => e.type === "createToken");
  const defensive = (d: CardDef) => makesTokens(d) || (d.types.includes("Creature") && (d.toughness ?? 0) > (d.power ?? 0));
  /** The card that leaves: a dead one first, then the lowest-rated of those the rule lets go (never a kept four-of, unless the rule names its own). */
  // (S58: what a guide brought in does not leave again, and what it took out sits on the bench, out of the rules' reach)
  const guideIn = new Set<string>(), bench: string[] = [];
  const pickOut = (mayLeave: (d: CardDef) => boolean, opts: { own?: boolean; wallsFirst?: boolean } = {}): string | undefined =>
    main.filter((id) => !def(id).types.includes("Land") && !protect.has(id) && !planCards.has(id) && !guideIn.has(id) && !manaOnly(def(id)) && !answersGraveyards(def(id)) && (dead(def(id)) || (mayLeave(def(id)) && (opts.own || !kept(id)) && !(smallOpp && defensive(def(id))))))
      .sort((a, b) => Number(dead(def(b))) - Number(dead(def(a))) || (smallOpp && terms.out61?.spells ? Number(def(a).types.includes("Creature")) - Number(def(b).types.includes("Creature")) : 0) || (opts.wallsFirst ? Number(isWall(def(b))) - Number(isWall(def(a))) : 0) || rate(a) - rate(b) || b.localeCompare(a))[0];
  // S58 (Part 1): an authored fifteen is sideboarded by its author's guide, not by the rules
  const guide = terms.noGuide ? undefined : terms.guide !== undefined ? terms.guide ?? undefined : guideFor(sideboard, terms.guides ?? SIDEBOARD_GUIDES);
  if (guide) {
    const oppCr = opp.filter((d) => d.types.includes("Creature")), oppCounters = opp.filter(isCounter).length;
    const shapes: Record<GuideShape, boolean> = {
      creatureDeck: oppCr.length >= terms.creaturesSeen,
      fewLarge: oppCr.length > 0 && oppCr.length <= 10 && oppCr.filter((d) => (d.power ?? 0) >= 3).length * 2 >= oppCr.length,
      control: oppCounters >= 6 || (oppCounters >= 3 && oppCr.length <= 12),
      plan: !!theirCombo,
      counters: oppCounters >= 4,
      graveyard: terms.graveyardSeen !== undefined && oppGraveyard >= terms.graveyardSeen,
      relics: oppRelics >= terms.relicsSeen,
      small: oppCr.filter((d) => (d.toughness ?? 0) <= 2).length >= (terms.scale?.small ?? OPEN_SHAPE_SCALE.small),
      someGraveyard: oppGraveyard >= 4,
      large: oppCr.filter((d) => (d.toughness ?? 0) >= 3).length >= (terms.scale?.large ?? OPEN_SHAPE_SCALE.large),
      killers: opp.filter(killsCreatures).length >= 8,
      sweepers: opp.filter(isSweeper).length >= 2,
      shrinks: opp.filter(shrinksTheirs).length >= 2,
      wide: opp.filter(makesTokens).length >= 8,
      landdeck: opp.filter(landDoesMore).length >= LANDDECK_AT,
      hexproof: oppCr.filter((d) => ((d.keywords ?? []).includes("hexproof") || (d.keywords ?? []).includes("shroud")) && ((d.power ?? 0) >= 2 || (d.abilities ?? []).some((a) => a.kind === "static" && a.effects.some((e) => e.type === "modifyPT" && e.scope === "self" && typeof e.power === "object")))).length >= 4,
    };
    for (const row of guide.rows) {
      if (terms.guideDrop?.includes(row.in)) continue;
      if (!row.when.some((w) => shapes[w]) || (row.unless ?? []).some((w) => shapes[w])) continue;
      for (let n = 0; n < row.n; n++) {
        if (!side.includes(row.in)) break;
        const named = (row.out ?? []).find((id) => main.includes(id)); // (a row's own named out is the author's word, over `protect`)
        const outId = named ?? main.filter((id) => !def(id).types.includes("Land") && !protect.has(id) && !planCards.has(id) && !manaOnly(def(id)) && !answersGraveyards(def(id)) && !isCounter(def(id)) && !answersCreatures(def(id)) && !answersRelics(def(id)) && !isSweeper(def(id)) && !stealsCreatures(def(id)) && id !== row.in && !guide.rows.some((r) => r.in === id)).sort((a, b) => rate(a) - rate(b) || b.localeCompare(a))[0];
        if (!outId) break;
        main.splice(main.indexOf(outId), 1, row.in); side.splice(side.indexOf(row.in), 1); bench.push(outId); guideIn.add(row.in);
        swaps.push({ out: outId, in: row.in, rule: "guide" });
      }
    }
    // …and then the rules run on what is left (measured for the Locks: the guide alone +1.3 ± 1.0, the rules alone
    // +2.3 ± 2.4, the guide and then the rules +3.7 ± 2.4)    // (post-S59: unless the guide is marked the whole plan)
    if (guide.only && !terms.guideRulesToo) { const packed = (ids: string[]): Decklist => { const out: Decklist = []; for (const id of ids) { const e = out.find((x) => x.cardId === id); if (e) e.count += 1; else out.push({ cardId: id, count: 1 }); } return out; }; return { deck: packed(main), sideboard: [...packed([...side, ...bench]), ...sideboard.filter((e) => isBasic(e.cardId))], swaps }; }
  }
  const gyOut = new Set<string>();
  // S55 (rule 4), first: its answers come in whatever the deck's colours, for the lowest-rated cards that answer nothing
  if (terms.graveyardSeen !== undefined && (oppGraveyard >= terms.graveyardSeen || (theirPlan?.for === "opponents" && theirPlan.answers.graveyardExile))) {
    // S56 (the Kiln's hand-tested plan against the Pall: 37% → 60% with four for its Tidewalls; the rule's four for
    // its lowest-rated cards, the Pyromancers, reached 42%): against a PLAN that graveyard exile answers, what leaves
    // first is what only blocks — a wall does not stop a combination. Measured: 35% → 59% (seven in, the three more
    // for the next-lowest cards, measured no better: 55%).
    const vsPlan = !!theirCombo?.answers.graveyardExile && !!terms.shapes;
    // S76 (ADR-209): against a fair deck's plan two answers come in (one of each kind) — the full four took every out
    // the creature rule had (the Reeve list's Walls), and its Doom Blades, the answer to the setup, stayed in the fifteen
    for (let n = 0; n < (theirPlan?.for === "opponents" ? Math.min(2, terms.graveyardIn ?? terms.perRule) : terms.graveyardIn ?? terms.perRule); n++) {
      const ins = side.filter((id) => answersGraveyards(def(id)) && (usableByAnyDeck(def(id)) || castable(id))).sort((a, b) => a.localeCompare(b));
      const inId = n % 2 === 0 ? ins[0] : ins[ins.length - 1]; // one of each kind in turn (the Crypt on the board, the Macabre in hand)
      // S61 (Part 2, `graveyard`): spot removal first — a combination is not answered one creature at a time
      const spot = terms.out61?.graveyard && theirPlan?.for !== "opponents" ? main.filter((id) => !protect.has(id) && !planCards.has(id) && !def(id).types.includes("Creature") && answersCreatures(def(id)) && !isSweeper(def(id)) && !answersGraveyards(def(id))).sort((a, b) => rate(a) - rate(b) || b.localeCompare(a))[0] : undefined;
      const outId = spot ?? pickOut((d) => !answersCreatures(d) && !answersRelics(d) && !isCounter(d), { wallsFirst: vsPlan });
      if (spot && outId === spot) gyOut.add(spot); // (what left for the hate is not what the creature rule brings back)
      if (!inId || !outId) break;
      main.splice(main.indexOf(outId), 1, inId); side.splice(side.indexOf(inId), 1, outId);
      swaps.push({ out: outId, in: inId, rule: "graveyards" });
    }
  }
  const swap = (rule: "relics" | "creatures" | "counters", wantIn: (d: CardDef) => boolean, mayLeave: (d: CardDef) => boolean, onlyIfBetter = false, own = false) => {
    for (let n = 0; n < terms.perRule; n++) {
      const inId = side.filter((id) => castable(id) && wantIn(def(id)) && !gyOut.has(id)).sort((a, b) => rate(b) - rate(a) || a.localeCompare(b))[0];
      // (post-S55: never a graveyard answer rule 4 has just brought in — unrated, they read as the deck's worst cards,
      // and the black lists' creature answers were swapping three of the four straight back out)
      const outId = pickOut((d) => mayLeave(d) && !wantIn(d), { own });
      if (!inId || !outId || (onlyIfBetter && !dead(def(outId)) && rate(inId) <= rate(outId))) return;
      main.splice(main.indexOf(outId), 1, inId); side.splice(side.indexOf(inId), 1, outId);
      swaps.push({ out: outId, in: inId, rule });
    }
  };
  const keepCounters = (d: CardDef) => !(theirPlan?.answers.counter.length && isCounter(d));
  if (oppRelics >= terms.relicsSeen) swap("relics", (d) => answersRelics(d) && !d.types.includes("Creature"), (d) => !answersRelics(d) && keepCounters(d) && !(terms.countersStay && isCounter(d)), !!terms.betterOnly);
  if (oppCreatures >= terms.creaturesSeen) {
    swap("creatures", (d) => answersCreatures(d) && !d.types.includes("Creature"), (d) => !answersCreatures(d) && !answersRelics(d) && keepCounters(d) && !(terms.shapes && isSweeper(d)) && !(terms.countersStay && isCounter(d)), !!terms.betterOnly);
    // (S56: a creature counter is what a creature deck is answered with — it is not among the counters that leave)
    // (S56: nor is graveyard exile "the best playable left" — the Kiln was bringing a Tormod's Crypt in for a Counterspell against the Coin)
    if (!theirPlan?.answers.counter.length && !terms.countersStay) swap("counters", (d) => !isCounter(d) && !answersGraveyards(d), (d) => isCounter(d) && !(terms.shapes?.creatureCounters && isCreatureCounter(d)), false, true);
  }
  // S56 (rules 5–8): the shapes a person sideboards by. Each brings in up to `perShape` cards; what leaves is the
  // lowest-rated card that is no answer of any kind (removal, counters, sweepers, graveyard exile) and no plan card.
  const sh = terms.shapes;
  if (sh) {
    const mvOf = (d: CardDef) => manaValue(parseManaCost(d.manaCost));
    const isAnswer = (d: CardDef) => answersGraveyards(d) || answersCreatures(d) || answersRelics(d) || isCounter(d) || isSweeper(d) || stealsCreatures(d);
    const shape = (rule: "sweepers" | "creatureCounters" | "steal" | "blockers", wantIn: (d: CardDef) => boolean, mayLeave: (d: CardDef) => boolean = (d) => !isAnswer(d), own = false) => {
      for (let n = 0; n < sh.perShape; n++) {
        const inId = side.filter((id) => castable(id) && wantIn(def(id))).sort((a, b) => rate(b) - rate(a) || a.localeCompare(b))[0];
        const outId = pickOut((d) => mayLeave(d) && !wantIn(d), { own });
        if (!inId || !outId) return;
        main.splice(main.indexOf(outId), 1, inId); side.splice(side.indexOf(inId), 1, outId);
        swaps.push({ out: outId, in: inId, rule });
      }
    };
    const oppCr = opp.filter((d) => d.types.includes("Creature"));
    if (sh.sweepers) {
      const small = (d: CardDef) => d.types.includes("Creature") && (d.power ?? 0) <= sh.sweepers!.power;
      const theirs = oppCr.filter(small).length, ours = main.map(def).filter((d) => small(d) && (d.toughness ?? 0) <= 2).length;
      if (theirs >= sh.sweepers.wide && theirs >= 2 * ours) shape("sweepers", isSweeper);
    }
    // (not against a plan that counterspells answer: its setup and its start are sorceries)
    if (sh.creatureCounters && oppCr.length >= sh.creatureCounters.creatures && !theirPlan?.answers.counter.length) shape("creatureCounters", isCreatureCounter, (d) => isCounter(d) && !isCreatureCounter(d), true);
    if (sh.steal && oppCr.filter((d) => cardRating(d, rating) >= sh.steal!.rating).length >= sh.steal.prizes) shape("steal", stealsCreatures);
    if (sh.blockers) {
      if (oppCr.filter((d) => (d.keywords ?? []).includes("flying")).length >= sh.blockers.fliers) shape("blockers", blocksFliers);
      else if (oppCr.filter((d) => mvOf(d) <= sh.blockers!.cheapMv).length >= sh.blockers.cheap) shape("blockers", isWall);
    }
  }
  // S57 (rule 9): what is still dead leaves for the best of what the fifteen has left
  for (let n = 0; n < (o?.deadOut ?? 0); n++) {
    const outId = main.filter((id) => !def(id).types.includes("Land") && !protect.has(id) && !planCards.has(id) && dead(def(id))).sort((a, b) => rate(a) - rate(b) || b.localeCompare(a))[0];
    const inId = side.filter((id) => castable(id) && !dead(def(id)) && !answersGraveyards(def(id))).sort((a, b) => rate(b) - rate(a) || a.localeCompare(b))[0];
    if (!inId || !outId) break;
    main.splice(main.indexOf(outId), 1, inId); side.splice(side.indexOf(inId), 1, outId);
    swaps.push({ out: outId, in: inId, rule: "dead" });
  }
  const pack = (ids: string[]): Decklist => { const out: Decklist = []; for (const id of ids) { const e = out.find((x) => x.cardId === id); if (e) e.count += 1; else out.push({ cardId: id, count: 1 }); } return out; };
  // keep the registered deck's order and its basics; only the swapped cards change
  const basics = sideboard.filter((e) => isBasic(e.cardId));
  return { deck: pack(main), sideboard: [...pack([...side, ...bench]), ...basics], swaps };
}
