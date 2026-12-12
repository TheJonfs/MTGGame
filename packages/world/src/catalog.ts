import { validateFloodDef, floodDeck } from "./flood.js";
import { DECKS, DECK_ARCHETYPES, type DeckKey } from "@shandalar/sim/decks";
import { EXPANSION_DECKS } from "@shandalar/sim/expansion-decks";
import { MAGE_DECKS, mageListFor } from "@shandalar/sim/mage-decks";
import { assertKnobSource, type KnobSource, type RegionTier, type EnemyTier } from "./knobs.js";
import { validateCorollaDef } from "./corolla.js";
import { DECK_RULE_FIELDS, validateDeckRule, type DeckRule } from "./legality.js";
import { validateSalvagePack, type SalvagePack } from "./salvage.js";

/**
 * Authored catalog v0 (overworld manifest §2 "authored inventory, procedural
 * placement"; brief Part 2). Lives in `data/world/*.json`; validated here in a
 * browser-safe way (the fs loader is the `./loader` subpath, like cards).
 * A world is `(catalogVersion, seed)`: any catalog change that would alter
 * generation bumps the version.
 */
export const CATALOG_VERSION = "v1"; // S16 (ADR-072): radial world content — 15 regions (colour × tier) + 5 strongholds

export type Color = "W" | "U" | "B" | "R" | "G" | "C";

export interface RegionTemplate {
  id: string;
  name: string;
  /** S42b (Part 5, the planner's fifteen): this region's name in a PHASE-TWO world — the flood renames the country
   * (inner / approach / wild by colour); phase one's `name` stands at phase one. Read through `regionName`. */
  namePhaseTwo?: string;
  tier: RegionTier;
  /** Wash colour on the map + shop stock colour (S13). "C" = wild/colourless. */
  color: Color;
  /** Preferred town names for this region (falls back to the shared pool). */
  townNames: string[];
}

export type Difficulty = "apprentice" | "journeyman" | "master";
/** ADR-066: mages parley; beasts are distracted (buyable flag + multiplier knob) or not bought at all. */
export type OpponentKind = "mage" | "beast";

/** S16: an opponent's deck is a slice key (A–E) or a catalog starter ("starter:green") —
 * the measurement behind the tier-1 enemy-deck question lives on this.
 * S18: or a beast deck ("beast:warband") from packages/sim/src/expansion-decks.ts (ADR-074/077). */
export type OpponentDeckRef = DeckKey | `starter:${StarterId}` | `beast:${string}` | `mage:${string}` | `lord:${string}` | `court:${string}`; // S41: the flood's seats (catalog lists) // S37: the mage arm the loader always accepted, on the type at last

/** S18 (ADR-066 reflavored parley): how this opponent's parley reads. All optional; defaults by kind. */
export interface ParleyVoice {
  /** Button label for the buy-off/distraction option ("Distract", "Tithe", "Bribe"). */
  verb?: string;
  /** One line under the name in the parley dialog (the opponent's voice or the field-guide note). */
  line?: string;
  /** S42b (the mage inversion): one more line in a PHASE-TWO world, after `line` — "the water changed me, too",
   * in each mage's own words. Read through `parleyLines`. */
  linePhaseTwo?: string;
  /** Replaces the "cannot be bought" explanation when buyable is false. */
  refusal?: string;
}

export interface OpponentTemplate {
  id: string;
  name: string;
  /** Slice opponents play the existing slice decks; `starter:<id>` plays that catalog starter. */
  deck: OpponentDeckRef;
  tier: EnemyTier;
  difficulty: Difficulty;
  /** Portrait subject slug (docs/art/subjects/<slug>.md → /portraits/<slug>.png). */
  portrait: string;
  /** Enemy world life = their duel starting life (manifest §2a: per-opponent data). S34: for MAGES this is
   * documentation of the Standard cell of `mageTierLife` (regenerated, sync-tested); the resolver reads the
   * table. For BEASTS it is the base the tier delta adds to. */
  worldLife: number;
  /** S34 (ADR-117): a per-row offset applied after the tier table/delta (the Serra Angel −4: past the band at +0). */
  worldLifeOffset?: number;
  /** S29 (Chris): the mage's epithet ("the Almoner"), shown beside the name on the encounter line. */
  epithet?: string;
  /** Colour identity string for UI washes, e.g. "R", "WU". */
  colors: string;
  /** S42b (the mage inversion): a tier-2/3 mage's colours in a PHASE-TWO world (kept colour first) — the parley/rail
   * wash and the renown its fall pays; sync-tested against the flood list. Read through `opponentColors`. */
  colorsPhaseTwo?: string;
  /** Knob overrides at the `opponent` layer (e.g. a tier-3 carries anteCount 2). */
  knobs?: KnobSource;
  /** ADR-066 (S14 PoC): default "mage". */
  kind?: OpponentKind;
  /** ADR-066: can this opponent be bought off / distracted? Default true. Beasts may say no. */
  buyable?: boolean;
  /** ADR-066: silhouette chip crop slug for the map marker (beasts); falls back to `portrait`. */
  portraitChip?: string;
  /** S18 (ADR-072 region-bound roamers + the bestiary): the colour spoke this opponent roams. Beasts are
   * spoke-bound (the Warband roams the red ring); absent = anywhere (mages). */
  spoke?: Exclude<Color, "C">;
  /** S18: parley voice (verb/line/refusal). */
  parley?: ParleyVoice;
  /** S37 (ADR-123): a door's deckbuilding rule — the editor validates against it, the parley refuses a deck
   * that fails it (naming the rule). Phase two's gates; no existing template carries one. */
  deckRule?: DeckRule;
}

/** S16 (ADR-069/070): authored starter decks per colour — the world's new-game
 * choice. Slice decks A–E are enemy/ladder infrastructure only. */
export type StarterId = "white" | "blue" | "black" | "red" | "green";
export type StarterArchetype = "aggro" | "midrange" | "control";
export type StarterDecklist = { cardId: string; count: number }[];
export interface StarterTemplate {
  id: StarterId;
  color: Exclude<Color, "C">;
  name: string;
  archetype: StarterArchetype;
  /** The deck's basic land (ante-refill card; spares pool). */
  basicLand: string;
  decklist: StarterDecklist;
  /** Difficulty adjustments (manifest §2b; design round 1 §2): applied at new game. */
  easy?: { add?: StarterDecklist; remove?: StarterDecklist };
  hard?: { add?: StarterDecklist; remove?: StarterDecklist };
}

/** S16 (ADR-072): the colour castles — fixed points at the end of each spoke; residents are S19+ content. */
export interface StrongholdTemplate {
  id: string;
  name: string;
  color: Exclude<Color, "C">;
}

/** S21 Parts 3–4: the quest & rumor text pack (docs/quest-text-pack-v1.md) as catalog data.
 * Planner-owned content — the implementer wires, never rewrites (edits escalate). */
export interface QuestTextPack {
  offers: { courier: string[]; cardCourier: string[]; bounty: string[]; retrieval: string[] };
  rumors: {
    chainLinks: string[];
    guardians: Record<string, string>;
    lords: Record<string, string>;
    moxPointer: string;
    moxPointerDeep: string;
    vaultTease: string;
    nighthawkLegend: string;
    warp: string[];
    texture: string[];
    /** S22 r4 (Chris, item 1): the tavern points at a town whose CURRENT board posts a
     * manalink-paying contract ({town} substituted). Optional — a fallback line covers packs
     * that predate it. */
    manalinkPointer?: string;
  };
  /** S26/S27 (quest-text-pack-v3): the Corolla's voice — every S26 placeholder replaced by data. Optional. */
  corolla?: CorollaTextPack;
  /** S27 (quest-text-pack-v4): the Heart's voice and the Chronicle of Cuttings. Optional. */
  heart?: HeartTextPack;
  /** S37 (ADR-123): the door's voice — the refusal when the deck fails a template's deckRule. Optional. */
  door?: DoorTextPack;
  /** S39 (ADR-126): the flood's voice — the scene, the picks, the pair, the chronicle's line, the deep water. Optional. */
  flood?: FloodTextPack;
}
/** S43 (ADR-136): the flood's three lairs per territory — a basic-land link guarded by the territory's tier-3 mage
 * (the Landing), a life link guarded by its tier-3 beast (the Wellhouse), a life link guarded by its tier-2 mage (the
 * Hearthstead). */
export type FloodLairKind = "landing" | "wellhouse" | "hearthstead";
export const FLOOD_LAIR_KINDS: readonly FloodLairKind[] = ["landing", "wellhouse", "hearthstead"];

export interface FloodTextPack {
  /** The scene's lines (the planner's text, Part 6), one paragraph each. */
  scene: string[];
  picks: string;
  pair: string;
  /** The Chronicle's line at the flood ("The plane turns over."). */
  chronicle: string;
  /** The map's centre in the flood — the placeholder site's line. */
  deep: string;
  /** The offer on the start screen and the fifth cutting ("Enter the Flood"). */
  offer: string;
  /** S41 (docs/flood-seats-text.md): the ten seats' voices by site id — the approach, the greeting at the door, the
   * Chronicle's line at the fall, the treasure line. */
  seats?: Record<string, { telegraph: string; parley: string; fall: string; prize: string }>;
  /** S41: a ford's line on first crossing; the fifth lord's fall (the Heart opens) and its Chronicle line. */
  fords?: string;
  /** S42a (ADR-131): the Cinquefont's voice — the approach, the water's speech, the Chronicle's line at its fall, Time Walk's prize line. */
  fount?: { telegraph: string; parley: string; fall: string; prize: string };
  /** S43 (ADR-136; the planner's Part 5): the flood's three LAIR kinds by prize — the map name (the region's name is
   * prefixed), the threshold's line, the prize line. */
  lairs?: Record<FloodLairKind, { name: string; line: string; prize: string; fall?: string }>; // S45: fall — the Chronicle line (S44 Deviation 2)
  /** Post-S43 (Chris's first flood): the flood's tavern LORE — what a phase-two mill pours instead of phase one's
   * (the Spire, the Bastion, the Mox doors, the Vault are not on this map). Planner's lines; absent = only the
   * phase-neutral texture and the Nighthawk's legend pour. */
  rumors?: string[];
  heartOpens?: string;
  chronicleFifth?: string;
}
export interface DoorTextPack {
  /** The archaic line above the rule and its problems ({label} substituted). Planner's line; refine per rule later. */
  refused: string;
  /** S40 (ADR-128): a line per rule FIELD — the door speaks the first failed field's line when it has one
   * (the courts' shape gates); the colour gate and any field without a line keep `refused`. */
  /** S41: a line per SITE id (the five courts' own words, numbers included) — preferred over the field's fallback. */
  bySite?: Record<string, string>;
  byRule?: Partial<Record<"minCreatures" | "minCreaturePower" | "bannedTypes" | "minLandFraction" | "maxManaValue" | "maxLands" | "singleton" | "minCards" | "maxCards" | "colorsWithin", string>>;
}
export interface CorollaTextPack {
  doorOpen: string; doorLocked: string; vaultOpen: string; vaultLocked: string;
  petals: Record<string, string>;
  townStrip: string; inn: string; shelf: string; heartLocked: string;
  petalFalls: string; mirrorYields: string; petalLost: string;
}
export interface HeartTextPack {
  doorOpen: string; telegraph: string; stakes: string; flavor: string;
  victory: string; victoryCard: string; loss: string; offer: string;
  chronicle: Record<string, string>; fifthCutting: string;
  newRoad: string; newRoadAll: string; withheld: string; chronicleHeader: string;
}

export interface Catalog {
  version: string;
  regions: RegionTemplate[];
  townNames: string[];
  opponents: OpponentTemplate[];
  starters: StarterTemplate[];
  strongholds: StrongholdTemplate[];
  /** S20 (ADR-079): the five Mox dungeons (dungeon-design §5–§8). */
  dungeons: import("./dungeon.js").MoxDungeonDef[];
  /** S25 (ADR-088): the five power-dungeons (approach rings; absent in minimal test catalogs). */
  powerDungeons?: import("./dungeon.js").PowerDungeonDef[];
  /** S22b: the five lords' seats (stronghold-bosses.md; ids match regions.json's fixed points).
   * Absent in minimal test catalogs → []. */
  strongholdContent?: import("./stronghold.js").StrongholdContentDef[];
  /** S26 (ADR-091): the Corolla — the flower's names and its five petal bosses (absent in minimal test catalogs). */
  corolla?: import("./corolla.js").CorollaDef;
  /** S21: the quest & rumor text pack (absent in minimal test catalogs → built-in fallback). */
  questText?: QuestTextPack;
  /** S39 (ADR-126): the salvage pack — phase two's prescribed start (data/world/salvage-pack.json). */
  salvagePack?: SalvagePack;
  /** S39 Part 5: the flood's town names (towns.json `namesPhaseTwo`; placeholders until the content rounds). */
  townNamesPhaseTwo?: string[];
  /** S41 (ADR-128/130): the flood's ten seats and their lists (data/world/flood.json). */
  flood?: import("./flood.js").FloodDef;
}

/** S42b: a region template's name in a world of this phase (the one reader of `namePhaseTwo`). */
export function regionName(tmpl: Pick<RegionTemplate, "name" | "namePhaseTwo">, phase: number | undefined): string {
  return (phase ?? 1) >= 2 && tmpl.namePhaseTwo ? tmpl.namePhaseTwo : tmpl.name;
}

/** S42b: the parley's voice lines in a world of this phase (the one reader of `linePhaseTwo`). */
export function parleyLines(op: Pick<OpponentTemplate, "parley">, phase: number | undefined): string[] {
  return [op.parley?.line, (phase ?? 1) >= 2 ? op.parley?.linePhaseTwo : undefined].filter((l): l is string => !!l);
}

/** S42b: an opponent's colours in a world of this phase (the one reader of `colorsPhaseTwo`). */
export function opponentColors(op: Pick<OpponentTemplate, "colors" | "colorsPhaseTwo">, phase: number | undefined): string {
  return (phase ?? 1) >= 2 && op.colorsPhaseTwo ? op.colorsPhaseTwo : op.colors;
}

/** Resolve an opponent's deck reference to a decklist + archetype (slice deck or catalog starter). */
/** S42b: `phase` is REQUIRED (pass `world.phase`; `undefined` = phase one) — in a phase-two world a tier-2/3 mage
 * plays its flood list (`mageListFor`, the one switch), and a caller that forgets the phase would silently field
 * phase one's deck. */
export function enemyDeck(catalog: Catalog, ref: OpponentDeckRef, phase: number | undefined): { decklist: StarterDecklist; archetype: StarterArchetype } {
  if (ref in DECKS) {
    const k = ref as DeckKey;
    return { decklist: DECKS[k].decklist.map((e) => ({ ...e })), archetype: DECK_ARCHETYPES[k] };
  }
  if (ref.startsWith("beast:")) {
    const b = EXPANSION_DECKS[ref.slice("beast:".length)];
    if (!b) throw new Error(`unknown beast deck ${ref}`);
    return { decklist: b.decklist.map((e) => ({ ...e })), archetype: b.archetype };
  }
  // S29 (ADR-099): the mage cleansheet — one deck per named mage.
  if (ref.startsWith("mage:")) {
    const m = mageListFor(ref.slice("mage:".length), phase);
    if (!m) throw new Error(`unknown mage deck ${ref}`);
    return { decklist: m.decklist.map((e) => ({ ...e })), archetype: m.archetype };
  }
  // S41: the flood's seats — the lists live in the CATALOG (data/world/flood.json), synced to the working document.
  if (ref.startsWith("lord:") || ref.startsWith("court:")) {
    const d = floodDeck(catalog, ref.slice(ref.indexOf(":") + 1));
    return { decklist: d.decklist, archetype: d.archetype };
  }
  const id = ref.slice("starter:".length);
  const s = catalog.starters.find((x) => x.id === id);
  if (!s) throw new Error(`unknown opponent deck ${ref}`);
  return { decklist: s.decklist.map((e) => ({ ...e })), archetype: s.archetype };
}

/** Assemble + validate a catalog from already-parsed JSON objects (browser-safe). */
export function catalogFrom(parts: { regions: unknown; towns: unknown; opponents: unknown; starters: unknown; dungeons?: unknown; quests?: unknown; salvage?: unknown; flood?: unknown }): Catalog {
  const r = parts.regions as { catalogVersion: string; regions: RegionTemplate[]; strongholds?: StrongholdTemplate[] };
  const t = parts.towns as { catalogVersion: string; names: string[]; namesPhaseTwo?: string[] };
  const o = parts.opponents as { catalogVersion: string; opponents: OpponentTemplate[] };
  const st = parts.starters as { catalogVersion: string; starters: StarterTemplate[] };
  const du = (parts.dungeons ?? { catalogVersion: CATALOG_VERSION, mox: [] }) as { catalogVersion: string; mox: import("./dungeon.js").MoxDungeonDef[]; strongholds?: import("./stronghold.js").StrongholdContentDef[]; powerDungeons?: import("./dungeon.js").PowerDungeonDef[]; corolla?: import("./corolla.js").CorollaDef };
  const errors: string[] = [];
  if (parts.dungeons) {
    if (du.catalogVersion !== CATALOG_VERSION) errors.push(`dungeons: catalogVersion ${du.catalogVersion} != ${CATALOG_VERSION}`);
    if (du.mox.length !== 5 || new Set(du.mox.map((m) => m.color)).size !== 5) errors.push("dungeons: need exactly five mox dungeons covering the five colours");
    for (const m of du.mox) if (!m.id || !m.name || !m.guardian?.key || !m.law?.both?.length || !m.prize?.mox) errors.push(`dungeon ${m.id ?? "?"}: missing fields`);
    // S22b: stronghold content — names in the validator (the S21 pack lesson): five entries, five
    // colours, ids matching the regions file's fixed points, every field the seat needs.
    if (du.strongholds) {
      if (du.strongholds.length !== 5 || new Set(du.strongholds.map((s) => s.color)).size !== 5) errors.push("dungeons: strongholds must be five entries covering the five colours");
      for (const s of du.strongholds) {
        if (!s.id || !s.name || !s.lord?.key || !s.lord?.cardId || !s.lord?.baseLife || !s.law?.cardId) errors.push(`stronghold ${s.id ?? "?"}: missing fields`);
        if (!(r.strongholds ?? []).some((x) => x.id === s.id)) errors.push(`stronghold ${s.id}: no matching fixed point in regions.json`);
        if (s.deckRule !== undefined) errors.push(...validateDeckRule(s.deckRule, `stronghold ${s.id}`)); // S38 (ADR-125)
      }
    }
    // S26: the Corolla's content — five petals, five colours, every field the tip needs.
    errors.push(...validateCorollaDef(du.corolla));
    // S25: the power-dungeons — five, five colours, every field the site needs.
    if (du.powerDungeons) {
      if (du.powerDungeons.length !== 5 || new Set(du.powerDungeons.map((d) => d.color)).size !== 5) errors.push("dungeons: powerDungeons must be five entries covering the five colours");
      for (const d of du.powerDungeons) if (!d.id || !d.name || !d.guardian?.key || !d.guardian?.life || !d.teaches || !d.prize?.guardianCard) errors.push(`powerDungeon ${d.id ?? "?"}: missing fields`);
    }
  }
  for (const [what, v] of [["regions", r.catalogVersion], ["towns", t.catalogVersion], ["opponents", o.catalogVersion], ["starters", st.catalogVersion]] as const) {
    if (v !== CATALOG_VERSION) errors.push(`${what}: catalogVersion ${v} != ${CATALOG_VERSION}`);
  }
  const tiers = new Set<string>(["civilized", "approach", "wild"]);
  for (const reg of r.regions) {
    if (!reg.id || !reg.name) errors.push(`region missing id/name: ${JSON.stringify(reg)}`);
    if (reg.namePhaseTwo !== undefined && (typeof reg.namePhaseTwo !== "string" || !reg.namePhaseTwo.trim())) errors.push(`region ${reg.id}: namePhaseTwo must be a non-empty string (S42b)`);
    if (!tiers.has(reg.tier)) errors.push(`region ${reg.id}: bad tier ${reg.tier}`);
    if (!Array.isArray(reg.townNames)) errors.push(`region ${reg.id}: townNames must be an array`);
  }
  if (!r.regions.some((x) => x.tier === "civilized")) errors.push("catalog needs at least one civilized region");
  // ADR-072: the radial generator needs every colour × tier, and a stronghold per colour.
  for (const c of ["W", "U", "B", "R", "G"] as const) {
    for (const t of ["civilized", "approach", "wild"] as const) {
      if (!r.regions.some((x) => x.color === c && x.tier === t)) errors.push(`catalog needs a ${t} region of colour ${c} (ADR-072)`);
    }
    if (!(r.strongholds ?? []).some((x) => x.color === c)) errors.push(`catalog needs a stronghold of colour ${c} (ADR-072)`);
  }
  const shIds = new Set<string>();
  for (const sh of r.strongholds ?? []) {
    if (!sh.id || !sh.name) errors.push(`stronghold missing id/name: ${JSON.stringify(sh)}`);
    if (shIds.has(sh.id)) errors.push(`duplicate stronghold id ${sh.id}`);
    shIds.add(sh.id);
  }
  const ids = new Set<string>();
  for (const op of o.opponents) {
    if (ids.has(op.id)) errors.push(`duplicate opponent id ${op.id}`);
    ids.add(op.id);
    const deckOk = op.deck in DECKS
      || (typeof op.deck === "string" && op.deck.startsWith("starter:") && (st.starters ?? []).some((s) => `starter:${s.id}` === op.deck))
      || (typeof op.deck === "string" && op.deck.startsWith("beast:") && op.deck.slice("beast:".length) in EXPANSION_DECKS)
      || (typeof op.deck === "string" && op.deck.startsWith("mage:") && op.deck.slice("mage:".length) in MAGE_DECKS);
    if (!deckOk) errors.push(`opponent ${op.id}: unknown deck ${op.deck}`);
    // S42b: a mage row's phase-two colours ARE its flood list's (kept colour first); no flood list, no field.
    if (typeof op.deck === "string" && op.deck.startsWith("mage:")) {
      const flood = mageListFor(op.deck.slice(5), 2), base = MAGE_DECKS[op.deck.slice(5)];
      const want = flood && flood !== base ? flood.colors : undefined;
      if (op.colorsPhaseTwo !== want) errors.push(`opponent ${op.id}: colorsPhaseTwo ${op.colorsPhaseTwo ?? "(none)"} ≠ the flood list's ${want ?? "(none)"} (S42b)`);
    } else if (op.colorsPhaseTwo) errors.push(`opponent ${op.id}: colorsPhaseTwo is a mage's field (S42b)`);
    if (op.spoke && !["W", "U", "B", "R", "G"].includes(op.spoke)) errors.push(`opponent ${op.id}: bad spoke ${op.spoke}`);
    if (op.kind === "beast" && !op.spoke) errors.push(`opponent ${op.id}: beasts need a spoke (S18 region binding)`);
    if (![1, 2, 3].includes(op.tier)) errors.push(`opponent ${op.id}: bad tier ${op.tier}`);
    if (!["apprentice", "journeyman", "master"].includes(op.difficulty)) errors.push(`opponent ${op.id}: bad difficulty ${op.difficulty}`);
    if (!Number.isInteger(op.worldLife) || op.worldLife < 1) errors.push(`opponent ${op.id}: bad worldLife`);
    if (op.worldLifeOffset !== undefined && !Number.isInteger(op.worldLifeOffset)) errors.push(`opponent ${op.id}: bad worldLifeOffset (S34)`);
    if (op.kind && !["mage", "beast"].includes(op.kind)) errors.push(`opponent ${op.id}: bad kind ${op.kind}`);
    if (op.epithet !== undefined && (typeof op.epithet !== "string" || !op.epithet.trim())) errors.push(`opponent ${op.id}: epithet must be a non-empty string (S29)`);
    if (op.deckRule !== undefined) errors.push(...validateDeckRule(op.deckRule, `opponent ${op.id}`));
    if (op.knobs) {
      try {
        assertKnobSource(op.knobs as Record<string, unknown>, `opponent ${op.id}`);
      } catch (e) {
        errors.push((e as Error).message);
      }
    }
  }
  const starterIds = new Set<string>();
  const size = (d: StarterDecklist | undefined) => (d ?? []).reduce((n, e) => n + e.count, 0);
  for (const s of st.starters ?? []) {
    if (!["white", "blue", "black", "red", "green"].includes(s.id)) errors.push(`starter ${s.id}: bad id`);
    if (starterIds.has(s.id)) errors.push(`duplicate starter ${s.id}`);
    starterIds.add(s.id);
    if (!["W", "U", "B", "R", "G"].includes(s.color)) errors.push(`starter ${s.id}: bad color ${s.color}`);
    if (!["aggro", "midrange", "control"].includes(s.archetype)) errors.push(`starter ${s.id}: bad archetype ${s.archetype}`);
    if (!Array.isArray(s.decklist) || size(s.decklist) !== 30) errors.push(`starter ${s.id}: decklist must total 30 cards (got ${size(s.decklist)})`);
    if (!s.basicLand || !s.decklist?.some((e) => e.cardId === s.basicLand)) errors.push(`starter ${s.id}: basicLand must appear in the decklist`);
    for (const v of ["easy", "hard"] as const) {
      const adj = s[v];
      if (!adj) continue;
      if (size(s.decklist) + size(adj.add) - size(adj.remove) < 30) errors.push(`starter ${s.id}: ${v} variant falls below the 30 floor`);
      for (const e of adj.remove ?? []) {
        const have = s.decklist.find((d) => d.cardId === e.cardId)?.count ?? 0;
        if (have < e.count) errors.push(`starter ${s.id}: ${v} removes ${e.cardId} ×${e.count} but the deck has ${have}`);
      }
    }
  }
  for (const id of ["white", "blue", "black", "red", "green"]) if (!starterIds.has(id)) errors.push(`missing starter ${id} (every colour needs one — manifest §2b)`);
  // S21: the quest & rumor text pack (planner content, wired as data).
  let questText: QuestTextPack | undefined;
  if (parts.quests) {
    const qp = parts.quests as { catalogVersion: string; offers: QuestTextPack["offers"]; rumors: QuestTextPack["rumors"]; corolla?: CorollaTextPack; heart?: HeartTextPack; door?: DoorTextPack; flood?: FloodTextPack };
    if (qp.catalogVersion !== CATALOG_VERSION) errors.push(`quests: catalogVersion ${qp.catalogVersion} != ${CATALOG_VERSION}`);
    for (const k of ["courier", "cardCourier", "bounty", "retrieval"] as const) {
      if (!Array.isArray(qp.offers?.[k]) || qp.offers[k].length === 0) errors.push(`quests: offers.${k} must be a nonempty array`);
    }
    // S22 playtest r3 (Chris: a courier offer with no destination in its text — "third time pays
    // for all", but for WHERE?): every courier-class template must name its {town}.
    for (const k of ["courier", "cardCourier"] as const) {
      for (const t of qp.offers?.[k] ?? []) if (!t.includes("{town}")) errors.push(`quests: offers.${k} template lacks {town}: "${t}"`);
    }
    if (!Array.isArray(qp.rumors?.chainLinks) || qp.rumors.chainLinks.length === 0) errors.push("quests: rumors.chainLinks must be nonempty");
    for (const g of ["reya", "arcanis", "drana", "drakuseth", "titania"]) if (!qp.rumors?.guardians?.[g]) errors.push(`quests: rumors.guardians.${g} missing`);
    for (const l of ["unwinder", "usher", "warden", "stoker", "sower"]) if (!qp.rumors?.lords?.[l]) errors.push(`quests: rumors.lords.${l} missing`);
    for (const k of ["moxPointer", "moxPointerDeep", "vaultTease", "nighthawkLegend"] as const) if (!qp.rumors?.[k]) errors.push(`quests: rumors.${k} missing`);
    if (!Array.isArray(qp.rumors?.warp) || !Array.isArray(qp.rumors?.texture)) errors.push("quests: rumors.warp/texture must be arrays");
    // S27: the Corolla's and the Heart's packs — every line the screens read, named in the validator.
    if (qp.corolla) for (const k of ["doorOpen", "doorLocked", "vaultOpen", "vaultLocked", "townStrip", "inn", "shelf", "heartLocked", "petalFalls", "mirrorYields", "petalLost"] as const) if (!qp.corolla[k]) errors.push(`quests: corolla.${k} missing`);
    if (qp.corolla) for (const c of ["W", "U", "B", "R", "G"]) if (!qp.corolla.petals?.[c]) errors.push(`quests: corolla.petals.${c} missing`);
    if (qp.heart) for (const k of ["doorOpen", "telegraph", "stakes", "victory", "victoryCard", "loss", "offer", "fifthCutting", "newRoad", "newRoadAll", "withheld", "chronicleHeader"] as const) if (!qp.heart[k]) errors.push(`quests: heart.${k} missing`);
    if (qp.heart) for (const c of ["W", "U", "B", "R", "G"]) if (!qp.heart.chronicle?.[c]) errors.push(`quests: heart.chronicle.${c} missing`);
    if (qp.door && (typeof qp.door.refused !== "string" || !qp.door.refused.trim())) errors.push("quests: door.refused missing (S37)");
    if (qp.door?.bySite) for (const [k, v] of Object.entries(qp.door.bySite)) if (typeof v !== "string" || !v.trim()) errors.push(`quests: door.bySite.${k} must be a non-empty line (S41)`);
    if (qp.door?.byRule) for (const [k, v] of Object.entries(qp.door.byRule)) { if (!(DECK_RULE_FIELDS as readonly string[]).includes(k) || k === "label") errors.push(`quests: door.byRule has an unknown rule field "${k}" (S40)`); if (typeof v !== "string" || !v.trim()) errors.push(`quests: door.byRule.${k} must be a non-empty line (S40)`); }
    // S39: the flood's pack — every line the screens read, named.
    if (qp.flood) {
      if (!Array.isArray(qp.flood.scene) || qp.flood.scene.length === 0) errors.push("quests: flood.scene must be a nonempty array (S39)");
      for (const k of ["picks", "pair", "chronicle", "deep", "offer"] as const) if (typeof qp.flood[k] !== "string" || !qp.flood[k].trim()) errors.push(`quests: flood.${k} missing (S39)`);
      for (const [sid, s] of Object.entries(qp.flood.seats ?? {})) for (const k of ["telegraph", "parley", "fall", "prize"] as const) if (typeof s?.[k] !== "string" || !s[k].trim()) errors.push(`quests: flood.seats.${sid}.${k} missing (S41)`);
      if (qp.flood.rumors !== undefined && (!Array.isArray(qp.flood.rumors) || qp.flood.rumors.some((l) => typeof l !== "string" || !l.trim()))) errors.push("quests: flood.rumors must be non-empty strings (post-S43)");
      if (qp.flood.lairs !== undefined) for (const kind of FLOOD_LAIR_KINDS) for (const k of ["name", "line", "prize"] as const) if (typeof qp.flood.lairs[kind]?.[k] !== "string" || !qp.flood.lairs[kind][k].trim()) errors.push(`quests: flood.lairs.${kind}.${k} missing (S43)`);
    }
    questText = { offers: qp.offers, rumors: qp.rumors, ...(qp.corolla ? { corolla: qp.corolla } : {}), ...(qp.heart ? { heart: qp.heart } : {}), ...(qp.door ? { door: qp.door } : {}), ...(qp.flood ? { flood: qp.flood } : {}) };
  }
  // S39 (ADR-126): the salvage pack (structure here; the pool check is salvagePackProblems, run by the test and the reference).
  let salvagePack: SalvagePack | undefined;
  if (parts.salvage) {
    const sp = parts.salvage as { catalogVersion: string } & SalvagePack;
    if (sp.catalogVersion !== CATALOG_VERSION) errors.push(`salvage: catalogVersion ${sp.catalogVersion} != ${CATALOG_VERSION}`);
    errors.push(...validateSalvagePack(sp));
    salvagePack = { colors: sp.colors, colorless: sp.colorless };
  }
  if (t.namesPhaseTwo !== undefined && (!Array.isArray(t.namesPhaseTwo) || t.namesPhaseTwo.some((n) => typeof n !== "string" || !n.trim()))) errors.push("towns: namesPhaseTwo must be an array of names (S39)");
  errors.push(...validateFloodDef(parts.flood));
  if (parts.flood && questText?.flood?.seats) {
    const fl0 = parts.flood as import("./flood.js").FloodDef;
    for (const id of [...(fl0.strongholds ?? []).map((s) => s.id), ...(fl0.courts ?? []).map((c) => c.id)]) if (!questText.flood.seats[id]) errors.push(`quests: flood.seats has no entry for ${id} (S41)`);
    for (const id of Object.keys(questText.door?.bySite ?? {})) if (![...(fl0.strongholds ?? []), ...(fl0.courts ?? [])].some((x) => x.id === id)) errors.push(`quests: door.bySite names an unknown site "${id}" (S41)`);
  }
  if (errors.length) throw new Error(`Catalog validation failed:\n${errors.join("\n")}`);
  const fl = parts.flood as (import("./flood.js").FloodDef & { catalogVersion?: string }) | undefined;
  return { ...(fl ? { flood: { decks: fl.decks, strongholds: fl.strongholds, courts: fl.courts } } : {}), version: CATALOG_VERSION, regions: r.regions, townNames: t.names, opponents: o.opponents, starters: st.starters, strongholds: r.strongholds ?? [], dungeons: du.mox, ...(du.powerDungeons ? { powerDungeons: du.powerDungeons } : {}), ...(du.strongholds ? { strongholdContent: du.strongholds } : {}), ...(du.corolla ? { corolla: du.corolla } : {}), ...(questText ? { questText } : {}), ...(salvagePack ? { salvagePack } : {}), ...(t.namesPhaseTwo ? { townNamesPhaseTwo: t.namesPhaseTwo } : {}) };
}
