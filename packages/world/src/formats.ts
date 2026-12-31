/**
 * S46 (ADR-142): the Convocation's formats as data — a Constructed format is a `deckRule` set (the door-rule engine's
 * vocabulary, S37/S40, plus S46's restricted and banned lists) that the editor, the Lab and later the builder all
 * read. The first is the Open (formats doc §1.1): 60 minimum, 4-of, basics uncapped, the restricted list at one, the
 * laws banned, the legends at four, prizeOnly legal for the player, the Manafleur and the Cinquefont legal and watched.
 */
import type { DeckRule } from "./legality.js";

export interface ConstructedFormat {
  id: string;
  name: string;
  kind: "constructed";
  rule: DeckRule;
  /** A line for the editor's picker and the reference. */
  note: string;
}
/** S48 (ADR-145): a Limited format — a set and a recipe from data/convocation, a pool shape, and the build rule
 * (the pool is the collection and the copy cap; basics unlimited). */
export interface LimitedFormat {
  id: string;
  name: string;
  kind: "limited";
  shape: "sealed" | "draft";
  set: string;
  recipe: string;
  packs: number;
  rule: DeckRule;
  note: string;
}
export type Format = ConstructedFormat | LimitedFormat;

/** The High Grounds — legendary lands, restricted for consistency (formats doc §1.1). S70 (ADR-192): the still pairs'
 * five join the flowing pairs' five — the restricted list's first growth. */
export const HIGH_GROUNDS = ["tallyflame_court", "wrackroot", "shevelport", "obsidian_observatory", "cairnbrand", "hearthspire", "volmaw", "nightbower", "ranksmere", "burnfallow"] as const;
/** The five laws — not player cards until phase three; banned in every Convocation format. */
export const LAW_IDS = ["law_intake", "law_tithe", "law_toll", "law_risen_tide", "law_season"] as const;
/** Post-S71a (Chris, the Bodies field): THE POWER — the Open's restricted spells, every restricted card but the High
 * Grounds. A gate format that bans these plays its own plan in the slots the Power took (every Open and triad list spent
 * five to nine on them). The High Grounds stay restricted: lands, mostly deck-specific, and the fixing a three-colour
 * deck needs without the Moxen. One list, so every format that bans the Power bans the same cards. */
export const POWER_IDS = ["black_lotus", "mox_pearl", "mox_sapphire", "mox_jet", "mox_ruby", "mox_emerald", "time_walk", "demonic_tutor", "library_of_alexandria", "balance", "wheel_of_fortune", "earthrise"] as const;

export const OPEN_FORMAT: ConstructedFormat = {
  id: "open",
  name: "The Open",
  kind: "constructed",
  note: "the Vintage of the plane — every card legal, power restricted to one",
  rule: {
    label: "the Open",
    minCards: 60,
    restricted: ["black_lotus", "mox_pearl", "mox_sapphire", "mox_jet", "mox_ruby", "mox_emerald", "time_walk", ...HIGH_GROUNDS, "demonic_tutor", "library_of_alexandria", "balance", "wheel_of_fortune", "earthrise"], // post-S70 (Chris): Balance, Wheel of Fortune and Earthrise — the restricted cycle's other three
    banned: [...LAW_IDS],
  },
};

/** S52 (formats doc §1.2–1.3): Pauper, and the courts' five gates as tournaments. The gate formats are the Open
 * (its pool, its restricted list) with the court's rule on top; sixty cards. */
const OPEN_BASE = { minCards: 60, restricted: OPEN_FORMAT.rule.restricted!, banned: OPEN_FORMAT.rule.banned! };
const constructed = (id: string, name: string, note: string, rule: Omit<DeckRule, "label">): ConstructedFormat => ({ id, name, kind: "constructed", note, rule: { label: name.replace(/^The /, "the "), ...rule } });
/** S62 (ADR-176): Peasant — the second Constructed format with a field of its own. Tier two and below; no restricted
 * list (nothing restrictable is in it); the laws banned as everywhere. (Pauper, tier one alone, stays as data: 75
 * cards, no dual land, one counterspell — too small a pool to build a field in.) */
export const PEASANT_FORMAT = constructed("peasant", "Peasant", "tier two and below — no power, no legends; sixty cards, four of a kind. Tiers are the shop's, not rarity", { minCards: 60, maxTier: 2, banned: OPEN_FORMAT.rule.banned! });
/** S64 (ADR-181): Naya — the first triad. Red, green and white; a land or a mana artifact makes only those colours
 * (Chris: the off-colour Moxen are out, Black Lotus in, as Birds of Paradise); the Open's restricted list; sixty, four of a kind. */
export const NAYA_FORMAT = constructed("naya", "Naya", "red, green and white. No counterspell lives here; the creatures decide it", { ...OPEN_BASE, colorsWithin: ["R", "G", "W"], manaWithin: true });
/** S65: Esper — the second triad. White, blue and black; the land rule (ADR-181); the Open's restricted list where it
 * applies; sixty, four of a kind. The Usher is Mardu's and not here: no loop. */
export const ESPER_FORMAT = constructed("esper", "Esper", "white, blue and black. Counters, sweepers and the long game; the finishers are few", { ...OPEN_BASE, colorsWithin: ["W", "U", "B"], manaWithin: true });
/** S66: Mardu — the third triad. Red, white and black; the land rule (ADR-181); the Open's restricted list where it
 * applies (the Lotus; Mox Pearl, Ruby and Jet; the Observatory and Cairnbrand; Demonic Tutor; the Library); the laws
 * banned. The Usher's home: the loop lives here. */
export const MARDU_FORMAT = constructed("mardu", "Mardu", "red, white and black. The Usher's loop lives here, and the race that beats it", { ...OPEN_BASE, colorsWithin: ["R", "W", "B"], manaWithin: true });
/** S67: the deep triads as a batch — each the land rule (ADR-181), the Open's restricted list where it applies, the
 * laws banned. Grixis: no Swords and no Vindicate; Jund: no counterspell; Jeskai: counters and sweepers both. */
export const GRIXIS_FORMAT = constructed("grixis", "Grixis", "blue, black and red. Counters, burn and the dead — and nothing white to undo them", { ...OPEN_BASE, colorsWithin: ["U", "B", "R"], manaWithin: true });
export const JUND_FORMAT = constructed("jund", "Jund", "black, red and green. The Reaper sows a snake each dawn, and nothing here can counter it", { ...OPEN_BASE, colorsWithin: ["B", "R", "G"], manaWithin: true });
export const JESKAI_FORMAT = constructed("jeskai", "Jeskai", "blue, red and white. Counters and sweepers both — every answer, and the Bailiff to serve them", { ...OPEN_BASE, colorsWithin: ["U", "R", "W"], manaWithin: true });
/** S69: the shallow batch — the land rule (ADR-181), the Open's restricted list, the laws banned. Sultai has no sweeper
 * in the pool (every sweeper is white or red); Sultai, Abzan and Bant have no Rabble. */
export const SULTAI_FORMAT = constructed("sultai", "Sultai", "black, green and blue. No sweeper reaches here — the creatures own it, or the counters hold it", { ...OPEN_BASE, colorsWithin: ["B", "G", "U"], manaWithin: true });
export const ABZAN_FORMAT = constructed("abzan", "Abzan", "white, black and green. The Warden keeps the gate, and life is the coin", { ...OPEN_BASE, colorsWithin: ["W", "B", "G"], manaWithin: true });
export const TEMUR_FORMAT = constructed("temur", "Temur", "green, blue and red. Great bodies, bounce and burn — the Unwinder sends it all home", { ...OPEN_BASE, colorsWithin: ["G", "U", "R"], manaWithin: true });
export const BANT_FORMAT = constructed("bant", "Bant", "green, white and blue. Angels and auras, and the Sower plants a forest for every land", { ...OPEN_BASE, colorsWithin: ["G", "W", "U"], manaWithin: true });
/** The formats that have a field of their own lists (data/convocation/formats/<id>/), a table of record and a door. */
export const FIELD_FORMAT_IDS = ["open", "peasant", "naya", "esper", "mardu", "grixis", "jund", "jeskai", "sultai", "abzan", "temur", "bant", "bodies", "nothing-dear", "nothing-sudden", "nothing-weak", "hearthspire", "burnfallow"] as const; // post-S76 (Chris): Nothing Sudden, the third gate with a field; post-S78 (Chris): Nothing Weak, Ranksmere's, and Hearthspire, the fifth gate; S80 (Chris): Burnfallow, the sixth
export const PAUPER_FORMAT = constructed("pauper", "Pauper", "tier 1 only — honest creatures and spells", { minCards: 60, maxTier: 1, banned: OPEN_FORMAT.rule.banned! });
/** Post-S71a (Chris): Bodies bans the Power (POWER_IDS); the High Grounds stay restricted to one. */
/** The gates' base (Bodies and Nothing Dear first; post-S76, Chris: every gate): the Open's rule with the Power banned — the
 * High Grounds stay, one each, and the legends stay legal as they are in Bodies. */
const NO_POWER = { ...OPEN_BASE, banned: [...OPEN_BASE.banned, ...POWER_IDS] };
export const BODIES_FORMAT = constructed("bodies", "Bodies", "Odile's gate: twenty-four creatures in sixty, and no Power — the High Grounds one each", { ...OPEN_BASE, banned: [...OPEN_BASE.banned, ...POWER_IDS], minCreatures: 24 });
export const NOTHING_SMALL_FORMAT = constructed("nothing-small", "Nothing Small", "Zinnia's gate: every creature's power two or more, and no Power — the High Grounds one each", { ...NO_POWER, minCreaturePower: 2 });
export const NOTHING_SUDDEN_FORMAT = constructed("nothing-sudden", "Nothing Sudden", "Ovna's gate: no instants, and no Power — the High Grounds one each", { ...NO_POWER, bannedTypes: ["Instant"] });
export const HALF_GROUND_FORMAT = constructed("half-ground", "Half Ground", "Isaura's gate: half the deck is land, and no Power — the High Grounds one each", { ...NO_POWER, minLandFraction: 0.5 });
/** S72 Part 4 (Chris, 2026-11-14): Nothing Dear bans the Power as Bodies does (the Lotus and the Moxen are mana value
 * zero and would otherwise be the format); the High Grounds stay restricted to one. The door is the brief's line. */
export const NOTHING_DEAR_FORMAT = constructed("nothing-dear", "Nothing Dear", "Meliyan's gate: nothing that costs more than four. The curve is the deck — and no Power, the High Grounds one each", { ...OPEN_BASE, banned: [...OPEN_BASE.banned, ...POWER_IDS], maxManaValue: 4 });
/** Burnfallow's gate (the rule S75, ruled S76 and kept S80: the Rabble 60 against ten built lists). **On the door since
 * 2026-12-30 (Chris)**, eleven lists of sixteen built for it, the basic-land cycle's own format. */
export const BURNFALLOW_FORMAT = constructed("burnfallow", "Burnfallow", "Drakonyx's gate: basic lands and the High Grounds, and no other land. No Power", { ...NO_POWER, landsWithin: [...HIGH_GROUNDS] });
/** Hearthspire's gate (the rule S75, ruled S76). **On the door since 2026-12-28 (Chris)**, its twelve lists built for it. */
export const HEARTHSPIRE_FORMAT = constructed("hearthspire", "Hearthspire", "Corontzasol's gate: four of a tier-one card, three of a tier-two, two of a tier-three, one of the rest — lands included, basics free, and no Power", { ...NO_POWER, copiesByTier: { 1: 4, 2: 3, 3: 2, R: 1 } });
/** S77 (Part 3): the survey for Ranksmere's second rule — "Nothing Weak": every creature's printed toughness three or
 * more. Two readings of a star, for the census. **On the door since 2026-12-28 (Chris), the star illegal; kept that day, after he
 * played it** (the fourth High Ground with a field). The other reading stays a study format. **S79: it is Ranksmere's draft** (PHASE_THREE_DRAFTS); the
 * first rule ("no creature whose power is greater than its toughness"), its seeds and table are in data/convocation/archive. */
export const NOTHING_WEAK_FORMAT = constructed("nothing-weak", "Nothing Weak", "Whelkin's gate: every creature's printed toughness three or more (a star is not a number), and no Power — the High Grounds one each", { ...NO_POWER, creatureShape: "toughnessAtLeast3" });
/** S75 (Part 3): the five still-pair High Grounds' gates — drafts then; **ruled by Chris, 2026-12-11 (S76)**: Hearthspire's
 * tier caps include lands; Volmaw is exactly forty (the Journey: forty at most over its own floor); Burnfallow is basics
 * and the High Grounds with no land exempted; Nightbower is one of each; Ranksmere is Nothing Weak (S79). Each has a field
 * (data/convocation/formats/<id>/) and Hearthspire, Nothing Weak and Burnfallow are on the Convocation's door (the others are not in CONSTRUCTED_FORMATS, which
 * the door and the builder's tests read; `fieldFormat` finds them for the tools). The Convocation's reading: the Open's
 * pool and restricted list, the Power banned as in Bodies and Nothing Dear (the High Grounds one each), and the gate's
 * own rule on top. The Journey's reading (the Power legal at the gate) is `phaseThreeJourneyRule`. */
export const PHASE_THREE_DRAFTS: readonly (ConstructedFormat & { ground: string; guardian: string })[] = [
  { ...BURNFALLOW_FORMAT, ground: "burnfallow", guardian: "drakonyx" },
  { ...NOTHING_WEAK_FORMAT, ground: "ranksmere", guardian: "whelkin" },
  { ...constructed("nightbower", "Nightbower", "Hydroilaur's gate: one copy of each card", { ...NO_POWER, copiesByTier: { 1: 1, 2: 1, 3: 1, R: 1 } }), ground: "nightbower", guardian: "hydroilaur" },
  { ...HEARTHSPIRE_FORMAT, ground: "hearthspire", guardian: "corontzasol" },
  { ...constructed("volmaw", "Volmaw", "Abyssalume's gate: exactly forty cards", { ...NO_POWER, minCards: 40, maxCards: 40 }), ground: "volmaw", guardian: "abyssalume" },
];
/** S75: the Journey's reading of a draft gate — the Power legal (restricted to one, as in the Open), the gate's rule the same. */
export const phaseThreeJourneyRule = (f: ConstructedFormat): DeckRule => {
  const { minCards, ...rest } = f.rule;
  // S76 (Chris): a gate with a ceiling keeps the ceiling and gives up its floor — Volmaw in the Journey is forty at most
  // over the Journey's own minimum ("if the player wants to live dangerously, we'll let them")
  return { ...rest, ...(f.rule.maxCards === undefined && minCards !== undefined ? { minCards } : {}), banned: (f.rule.banned ?? []).filter((id) => !(POWER_IDS as readonly string[]).includes(id)) };
};
/** S76: the gates' CONTROL — the Open with the Power banned and nothing else. A gate's table is read against the same
 * seeds repaired under this rule (what the gate's own rule does, apart from the ban). A study format: no door, ever. */
export const NO_POWER_CONTROL = constructed("open-no-power", "The Open without the Power", "a study format: the gates' control — the Open's rule with the Power banned", NO_POWER);
/** S76: the gates that have a field of lists and no door yet, and their control. */
export const NOTHING_WEAK_STAR_STUDY = constructed("nothing-weak-star", "Nothing Weak (a star is legal)", "Whelkin's gate (survey): every creature's printed toughness three or more — a star is legal", { ...NO_POWER, creatureShape: "toughnessAtLeast3StarLegal" });
export const GATE_FIELD_IDS = ["volmaw", "nightbower", "open-no-power"] as const;

/** Every Constructed format the builder passes its tests for (S52); the door offers the Open, the rest are data. */
export const CONSTRUCTED_FORMATS: readonly ConstructedFormat[] = [OPEN_FORMAT, PEASANT_FORMAT, NAYA_FORMAT, ESPER_FORMAT, MARDU_FORMAT, GRIXIS_FORMAT, JUND_FORMAT, JESKAI_FORMAT, SULTAI_FORMAT, ABZAN_FORMAT, TEMUR_FORMAT, BANT_FORMAT, PAUPER_FORMAT, BODIES_FORMAT, NOTHING_SMALL_FORMAT, NOTHING_SUDDEN_FORMAT, HALF_GROUND_FORMAT, NOTHING_DEAR_FORMAT, NOTHING_WEAK_FORMAT, HEARTHSPIRE_FORMAT, BURNFALLOW_FORMAT];

/** S76: a format that has (or may have) a field — a door format or a gate. What the table tools look a format up by. */
export const fieldFormat = (id: string): ConstructedFormat | undefined => CONSTRUCTED_FORMATS.find((f) => f.id === id) ?? PHASE_THREE_DRAFTS.find((f) => f.id === id) ?? [NO_POWER_CONTROL, NOTHING_WEAK_STAR_STUDY].find((f) => f.id === id);

/** Sealed from the Plane: six Classic packs, forty cards (formats doc §2.3). */
export const SEALED_PLANE: LimitedFormat = {
  id: "sealed-plane",
  name: "Sealed — the Plane",
  kind: "limited",
  shape: "sealed",
  set: "plane",
  recipe: "classic",
  packs: 6,
  note: "six Classic packs from the Plane; forty cards from the pool and any basics",
  rule: { label: "Sealed", minCards: 40, poolIsCap: true },
};

/** S51: a draft from the Plane — three Classic packs a seat, forty cards from the picks and any basics. */
export const DRAFT_PLANE: LimitedFormat = {
  id: "draft-plane",
  name: "Draft — the Plane",
  kind: "limited",
  shape: "draft",
  set: "plane",
  recipe: "classic",
  packs: 3,
  note: "three Classic packs from the Plane, picked and passed; forty cards from the picks and any basics",
  rule: { label: "Draft", minCards: 40, poolIsCap: true },
};

/** The Constructed formats (the editor's doors read these). */
export const FORMATS: readonly ConstructedFormat[] = [OPEN_FORMAT];
export const LIMITED_FORMATS: readonly LimitedFormat[] = [SEALED_PLANE, DRAFT_PLANE];
