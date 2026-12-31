import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "./loader.js";
import { parseManaCost, manaValue } from "./mana.js";
import { validateCard } from "./validate.js";
import { EFFECT_TYPES, isManaAbility } from "./types.js";
import { IMPLEMENTED_EFFECT_TYPES } from "./resolvers.js";

const CARDS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../data/cards");

describe("card pool loading", () => {
  it("loads the full pool (S1–S5 additions + tokens) with no errors or warnings", () => {
    const pool = loadCardPool(CARDS_DIR);
    expect(pool.cards.size).toBe(345) // post-S80: +5 (Chris's one-colour five — Marshal of the Pure, Molten Tide, custom; Bribery, Nightmare, Gaea's Touch, real); post-S77: +5 (Chris's basic-land cycle — King of the Plains, Master of the Islands, Lord of the Swamps, Primal of the Mountains, Alpha of the Forests; every colour to forty); post-S77: +1 (Phyrexian Reclamation — Chris; black to thirty-nine: every colour is there); post-S77: +1 (Chris's Undead Gargantuan, black's top end); post-S77: +1 (Cloudshift — Chris, white to thirty-nine); post-S77: +3 (Snap, Merfolk Looter, Brainsurge — Chris, blue to thirty-nine); post-S77: +1 (Chris's spells creature, working name Clique Caller); post-S77: +1 (Wash Out — Chris, for a blue slot); post-S77: +1 (Chris's Frontier Outpost); post-S73a: +2 (Chris: Corontzasol and Abyssalume — the last two of the five High Ground legends; all five taken as printed, 2026-11-19); post-S73a: +2 (Chris: Whelkin, the third High Ground legend, in its second text — two 0/3 Snails or untap each creature you control — and its Snail token; encoded for study); post-S73a: +2 (Chris: Hydroilaur and Drakonyx — custom, prizeOnly, the first two of the five High Ground legends, encoded for study; text not final); post-S72: +1 (Chris: Silt Spirit — custom, T2, working name); post-S72: +1 (Chris: Storm Shaman — custom, T2, working name); post-S72: +1 (Chris: Order Druid — custom, T2, working name); post-S72: +2 (Chris: Nyxathid — real, CON #49, T2; Banishing Cleric — custom, T2, name pending); post-S71a: +1 (Chris: Glory Hound {B/G}{B/G}, R — custom; the cycle complete); post-S71a: +1 (Chris: Command of the Depths {U/B}{U/B}, R — custom); post-S71a: +1 (Chris: Intuitive Mastery {R/W}{R/W}, R — custom); post-S71a: +1 (Chris: Discontinuous Flash {W/U}{W/U}, R — custom); post-S71a: +1 (Chris: Daunting Terror {B/R}{B/R}, R — custom); post-S71a: +1 (Chris: Revivalist {W/B}{W/B}, R — custom); post-S71a: +1 (Chris: Clutch Guard {G/U}{G/U}, R — custom); post-S71a: +2 (Chris: Domain Pouncer {G/W}{G/W} and Terrain Collapse {R/G}{R/G}, R — custom); post-S71a: +1 (Chris: Correspondence, R — custom, {U/R}{U/R}); post-S70: +1 (Chris: Confession, T2 — custom); post-S70: +1 (Chris: Molten Rain, T2 — real, TSR #348); post-S70: +1 (Chris: Highland Ritual, custom); post-S70: post-S70: +5 (Chris's tier-2 five: Shevelport Quartermaster, Burnfallow Exuberant, Notion Flayer, Den of Vipers, Sapwell Dryad — custom); post-S70: +1 (Chris: Earthrise, R — custom, the green restricted card); post-S70: +2 (Chris: Balance LEB #3 and Wheel of Fortune LEB #184, R — real); post-S70: +2 (Chris: Thought Replacement, T2 — custom; Valakut, the Molten Pinnacle, T2 — real, ZEN #228); S70: +5 (ADR-192, the still-pair High Grounds — Hearthspire, Volmaw, Nightbower, Ranksmere, Burnfallow; custom, prizeOnly); post-S68: +1 (The Meathook Massacre, T3 — real, INR #387; Chris); post-S66: +1 (Chris's Vigil Keeper, T2 interim — custom); post-S65: +1 (Chris's Tidal Shackle, T1 — custom); // post-S65: +1 (Chris's Foxglove Dose, T2 — custom); // S64: +1 (Chris's Karmic Mentor, T2 — custom); // S64: +1 (ADR-180: Mentor of the Meek, T2 — real); // post-S62: +1 (Chris: Retribution of the Meek, T2 — real); // post-S62: +1 (Chris: Wall of Razors, T2 — real); // post-S62: +1 (Chris: Basilisk Collar, T2 — real); // post-S62: +2 (Chris, for the Elder round: Dazzling Angel T1, Wall of Reverence T2 — real; Chris's tiers); // S62: +11 (ADR-177, ten for Peasant — Penumbra Wurm T2, Wave of Reckoning T2, Harmonize T2, Sign in Blood T1, Dungrove Elder T2, Moaning Wall T1, Dawnwing Marshal T2, Longbow Archer T1, Captain of the Watch T2, Tome Scour T1 — real; + the black 6/6 Wurm token); // post-S59: +1 (Manaba — Chris's custom Snake, T2 interim); post-S58: +1 (Reaper's Forerunner — Chris's custom Snake, T2); S56: +1 (Protocol — Chris's custom Aura, T2); S55: +2 (ADR-162, graveyard hate for sideboards: Tormod's Crypt T2, Faerie Macabre T2 — real); // S50: +6 (ADR-149, red for Limited: Flametongue Kavu T2, Furnace Whelp T2, Shocking Sharpshooter T1, Dragon Fodder T1, Seasoned Pyromancer T3 — real; Rage Cobra T2 — custom); // S46: +6 (ADR-143: Entomb T2, Rampaging Baloths T3, Ponder T1, Angelic Destiny T3 — real; Vitalist T2 — custom; + the Beast 4/4 token); // S45: +6 (ADR-140, the tier-3 round: Dragon Mage, Guttersnipe, Dread Presence, Emeria Angel, Seedborn Muse — real, T3; Tidewall — custom, T3); // S42a: +2 (ADR-131/133: the Cinquefont — custom, prizeOnly; Time Walk — LEA, prizeOnly, the flood's only Power); // S40: +27 (ADR-128, the flood's cards: ten legends + five High Grounds prizeOnly; Static Sphere, Sacred Helix and eight real golds at R; Char and Shadow Summoning T2) + 2 tokens (Snake, Spirit); // S36: +4 (ADR-121: Thawing Glaciers T2, Library of Alexandria R, Arcane Collector T2, Angel of the Ruins T3); // S28: +5 one-drops (ADR-098); S29: +6 (ADR-101) + the Elemental token; S30: +6 (ADR-104); S31: +2 (ADR-108: Artisan of Kozilek R, Grazing Gladehart T1); S32: +2 (ADR-109: Plumecreed Escort T1, Diabolic Edict T2); // 20 S1 + 11 S2 + 11 S3 + 16 S4 + 6 S5 + 2 tokens + 1 S8 (Cunning Tactician) + 3 S15 (Growth, Tutor, Lotus) + 2 S16 (Elves, Adept) + 32 S17 (Expansion 1) + 5 tokens (Bear, Bird, Wurm, Zombie, Faerie Rogue) + 2 S19 (Faerie Formation + blue Faerie token, ADR-078; manalinks are plain basics via permanentOnBattlefield — round 2 cut the bespoke defs) + 36 S20 (20 duals — ABU at R/OLGC, RVR retro shocks at T2/45g with entersChoice; 6 enabler lands; Reya/Arcanis/Drakuseth/Titania — prizeOnly since ADR-081, as is Drana; 5 Moxen prizeOnly; elemental token) + 19 S22a (A10 batch: five lords prizeOnly + Aetherbolt + Tainted Phoenix at R; eight real gold→R adds; Abrade T1/12g; saproling/sphinx/weird tokens) + 5 S22b (the stronghold laws — uncastable prizeOnly Artifact Enchantments in data/cards/laws/) + 3 S23 (the fun batch: Thundersnake, Gallows Djinn, Traumatizer — all custom, tier 2) + 5 S25 (the Mox court — Pearl Cleric, Sapphire Sage, Jet Witch, Ruby Tyrant, Emerald Keeper; all custom prizeOnly, ADR-088)
    // Slice cards use only implemented vocabulary, so no warnings expected.
    expect(pool.warnings).toEqual([]);
  });

  it("basic lands carry a mana ability", () => {
    const pool = loadCardPool(CARDS_DIR);
    const mountain = pool.cards.get("mountain")!;
    expect(mountain.abilities).toHaveLength(1);
    expect(isManaAbility(mountain.abilities![0]!)).toBe(true);
  });

  it("man_o_war ETB trigger targets a creature", () => {
    const pool = loadCardPool(CARDS_DIR);
    const mow = pool.cards.get("man_o_war")!;
    const trigger = mow.abilities![0]!;
    expect(trigger.kind).toBe("triggered");
    if (trigger.kind === "triggered") {
      expect(trigger.event).toBe("ENTERS_BATTLEFIELD");
      expect(trigger.targets![0]!.predicate).toBe("creature");
      expect(trigger.optional).toBe(false);
    }
  });
});

describe("validateCard rejections", () => {
  const base = {
    id: "test",
    name: "Test",
    source: "custom",
    text: "",
    shopTier: 1, // ADR-078: non-token/basic/prizeOnly defs need a tier
    manaCost: "{1}",
    types: ["Instant"],
    spellEffect: [{ type: "draw", count: 1, who: "you" }],
  };

  it("rejects unknown effect types", () => {
    const { errors } = validateCard({ ...base, spellEffect: [{ type: "transmogrify" }] });
    expect(errors.some((e) => e.includes('unknown effect type "transmogrify"'))).toBe(true);
  });

  it("rejects unknown keywords", () => {
    const { errors } = validateCard({
      ...base,
      types: ["Creature"],
      power: 1,
      toughness: 1,
      keywords: ["banding"],
      spellEffect: undefined,
    });
    expect(errors.some((e) => e.includes('unknown keyword "banding"'))).toBe(true);
  });

  it("rejects missing fields", () => {
    const { errors } = validateCard({ id: "x", source: "real" });
    expect(errors.length).toBeGreaterThan(0);
  });

  it("rejects out-of-bounds target indices", () => {
    const { errors } = validateCard({
      ...base,
      targets: [],
      spellEffect: [{ type: "damage", amount: 3, target: 0 }],
    });
    expect(errors.some((e) => e.includes("out of bounds"))).toBe(true);
  });

  it("every vocabulary word has a resolver as of S17 (untapTarget was the last — Little Bear); the no-resolver warning path stays for future words", () => {
    const staticOnly = new Set(["grantKeyword", "gainControl", "grantAbility", "extraLandDrops", "untapDuringOthersUntap", "grantSubtype", "imposeEntersTapped", "exileOpponentsDying"]); // S66: + the exile-instead replacement (read by the zone move) // S46: + the type grant // S45: + the Seedborn untap (read by the untap step) // interpreted live by characteristics()/abilitiesOf()/maxLandDrops()/imposedEntersTapped(); no resolver by design
    for (const t of EFFECT_TYPES) if (!staticOnly.has(t)) expect(IMPLEMENTED_EFFECT_TYPES.has(t), t).toBe(true);
    const { errors, warnings } = validateCard({
      ...base,
      types: ["Sorcery"],
      targets: [{ count: 1, predicate: "creature", zone: "battlefield" }],
      spellEffect: [{ type: "untapTarget", target: 0 }],
    });
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });
});

describe("mana parsing", () => {
  it("parses X, generic, and colored", () => {
    const cost = parseManaCost("{X}{2}{W}{W}");
    expect(cost.xCount).toBe(1);
    expect(cost.generic).toBe(2);
    expect(cost.colored.W).toBe(2);
    expect(manaValue(cost, 5)).toBe(9);
  });

  it("parses the empty (land) cost", () => {
    expect(manaValue(parseManaCost(""))).toBe(0);
  });

  it("rejects malformed costs", () => {
    expect(() => parseManaCost("{Q}")).toThrow();
    expect(() => parseManaCost("2WW")).toThrow();
  });
});
