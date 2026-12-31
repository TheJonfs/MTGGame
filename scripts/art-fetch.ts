/**
 * Scryfall art fetch (S6 brief Part 2, ADR-008, docs/art/printings.md).
 *
 * For every real card in the pool: resolve a printing (default = oldest
 * English paper printing with a highres scan; overrides per printings.md),
 * download art_crop and normal into data/art/real/ (gitignored), record
 * oracle data in data/art/real/oracle.json, and rewrite the pool registry's
 * "Scryfall printings" section. Idempotent: existing images are not
 * re-downloaded; resolution is re-checked cheaply from oracle.json.
 *
 * Etiquette per Scryfall docs: identified client, >=150ms between requests,
 * everything cached locally, nothing fetched at runtime.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardPool } from "../packages/cards/src/loader.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data/art/real");
const ORACLE = join(OUT, "oracle.json");
const HEADERS = { "User-Agent": "ShandalarLike/0.1 (personal project)", Accept: "application/json" };
const DELAY_MS = 220;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastCall = 0;
async function api(url: string): Promise<Record<string, unknown>> {
  const wait = lastCall + DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  let resp = await fetch(url, { headers: HEADERS });
  // S20: exponential backoff on 429 (the override batch made bursts bigger).
  for (let backoff = 4000; resp.status === 429 && backoff <= 64_000; backoff *= 2) {
    await sleep(backoff);
    lastCall = Date.now();
    resp = await fetch(url, { headers: HEADERS });
  }
  if (!resp.ok) throw new Error(`Scryfall ${resp.status} for ${url}: ${(await resp.text()).slice(0, 200)}`);
  return (await resp.json()) as Record<string, unknown>;
}

interface Printing {
  id: string;
  set: string;
  set_name: string;
  collector_number: string;
  artist: string;
  image_status: string;
  name: string;
  mana_cost?: string;
  type_line: string;
  oracle_text?: string;
  image_uris?: { art_crop?: string; normal?: string };
}

/** printings.md overrides. Everything else takes the default rule. */
const OVERRIDES: Record<string, { set: string; collector?: string }> = {
  hymn_to_tourach: { set: "fem", collector: "38b" },
  molten_rain: { set: "tsr", collector: "348" }, // post-S70 (Chris): Time Spiral Remastered #348 — the old-frame bonus sheet (1997 frame), Hugh Jamieson
  the_meathook_massacre: { set: "inr", collector: "387" }, // post-S68 (Chris): Innistrad Remastered #387 — the retro (1997) frame
  abrade: { set: "brc", collector: "111" }, // S22 brief: Brothers War Commander printing per Chris (BRC Evolving Wilds precedent)
  angel_of_the_ruins: { set: "brc", collector: "68" }, // S36 (Chris): the Brothers' War Commander printing — the old (1997) frame, Chris's default aesthetic pending specific choices
  // S8 feedback round: Beta over Unlimited — black borders like the new frame.
  rampaging_baloths: { set: "fdn", collector: "645" }, // S46 (Chris): a printing whose text matches the Oracle (landfall is mandatory; ZEN's said "you may")
  guttersnipe: { set: "rvr", collector: "332" }, // S45 (Chris): Ravnica Remastered — the old frame (first printing RTR is modern)
  dragon_mage: { set: "scg", collector: "87" }, // S45 (Chris): the first printing, old frame
  seedborn_muse: { set: "lgn", collector: "138" }, // S45 (Chris): the first printing, old frame
  emeria_angel: { set: "zen", collector: "11" }, // S45: modern frame only — the first printing
  dread_presence: { set: "m20", collector: "96" }, // S45: modern frame only — the first printing
  bribery: { set: "mmq" }, // post-S80 (Chris): Mercadian Masques
  nightmare: { set: "lea" }, // post-S80 (Chris): Alpha
  gaeas_touch: { set: "drk" }, // post-S80 (Chris): The Dark
  brainsurge: { set: "mh3", collector: "399" }, // post-S77 (Chris): the old-frame printing
  balance: { set: "leb", collector: "3" }, // post-S70 (Chris): the Beta printings — Mark Poole
  wheel_of_fortune: { set: "leb", collector: "184" }, // post-S70 (Chris): the Beta printing — Daniel Gelon
  mountain: { set: "leb" },
  plains: { set: "leb" },
  island: { set: "leb" },
  swamp: { set: "leb" },
  forest: { set: "leb" },
  mind_rot: { set: "por", collector: "101" }, // S22 r2 (Chris): 7ED scan is white-bordered; Portal = the black-bordered Luke original
  phyrexian_rager: { set: "apc" }, // ADR-044: oldest-highres resolved to PMEI (magazine promo)
  time_walk: { set: "lea" }, // S42a (ADR-133): Alpha, Amy Weber — the brief names the printing
  black_lotus: { set: "lea" }, // S15 (ADR-068): Christopher Rush — the point of the exercise
  demonic_tutor: { set: "lea" }, // S15: Douglas Shuler (planner suggestion; default rule agrees)
  cathartic_adept: { set: "ala" }, // S16 (brief): Shards of Alara, Carl Critchlow — its only original
  restoration_angel: { set: "avr" }, // S17: oldest-highres resolves to the PAVR prerelease promo (Wesley Burt alt art); Avacyn Restored (Johannes Voss) is the original — the Rager precedent
  tundra: { set: "olgc", collector: "2015" }, // S20 ADR-079: Legacy Championship, earlier of two
  underground_sea: { set: "olgc", collector: "2016EU" }, // S20 ADR-079: Legacy Championship, earlier of two
  badlands: { set: "olgc", collector: "2016NA" }, // S20 ADR-079: Legacy Championship, earlier of two
  taiga: { set: "olgc", collector: "2017EU" }, // S20 ADR-079: Legacy Championship, earlier of two
  savannah: { set: "olgc", collector: "2017NA" }, // S20 ADR-079: Legacy Championship, earlier of two
  scrubland: { set: "olgc", collector: "2018" }, // S20 ADR-079: Legacy Championship, earlier of two
  plateau: { set: "olgc", collector: "2018A" }, // S20 ADR-079: Legacy Championship, earlier of two
  volcanic_island: { set: "olgc", collector: "2018NA" }, // S20 ADR-079: Legacy Championship, earlier of two
  tropical_island: { set: "olgc", collector: "2019" }, // S20 ADR-079: Legacy Championship, earlier of two
  bayou: { set: "olgc", collector: "2019A" }, // S20 ADR-079: Legacy Championship, earlier of two
  hallowed_fountain: { set: "rvr", collector: "404" }, // S20 ADR-079: Ravnica Remastered retro frame
  steam_vents: { set: "rvr", collector: "412" }, // S20 ADR-079: Ravnica Remastered retro frame
  watery_grave: { set: "rvr", collector: "415" }, // S20 ADR-079: Ravnica Remastered retro frame
  blood_crypt: { set: "rvr", collector: "397" }, // S20 ADR-079: Ravnica Remastered retro frame
  stomping_ground: { set: "rvr", collector: "413" }, // S20 ADR-079: Ravnica Remastered retro frame
  temple_garden: { set: "rvr", collector: "414" }, // S20 ADR-079: Ravnica Remastered retro frame
  godless_shrine: { set: "rvr", collector: "401" }, // S20 ADR-079: Ravnica Remastered retro frame
  breeding_pool: { set: "rvr", collector: "399" }, // S20 ADR-079: Ravnica Remastered retro frame
  overgrown_tomb: { set: "rvr", collector: "407" }, // S20 ADR-079: Ravnica Remastered retro frame
  sacred_foundry: { set: "rvr", collector: "409" }, // S20 ADR-079: Ravnica Remastered retro frame
  reya_dawnbringer: { set: "inv", collector: "33" }, // S20 ADR-079
  arcanis_the_omnipotent: { set: "ons", collector: "66" }, // S20 ADR-079
  drakuseth_maw_of_flames: { set: "cmm", collector: "535" }, // S20 ADR-079 (Chris corrected from #515)
  titania_protector_of_argoth: { set: "mh2", collector: "416" }, // S20 ADR-079
  evolving_wilds: { set: "brc", collector: "184" }, // S20 ADR-079: old frame
};

async function search(q: string): Promise<Printing[]> {
  const out: Printing[] = [];
  let url: string | null = `https://api.scryfall.com/cards/search?unique=prints&order=released&dir=asc&q=${encodeURIComponent(q)}`;
  while (url) {
    const page = await api(url);
    out.push(...((page.data as Printing[]) ?? []));
    url = page.has_more ? (page.next_page as string) : null;
  }
  return out;
}

function numericCollector(c: string): number {
  const n = parseInt(c, 10);
  return Number.isFinite(n) ? n : Infinity;
}

async function resolve(cardId: string, name: string, textOnly = false): Promise<{ printing: Printing; via: string } | { flag: string }> {
  const override = OVERRIDES[cardId];
  if (override) {
    const prints = await search(`!"${name}" set:${override.set}`);
    if (prints.length === 0) return { flag: `override set ${override.set} has no "${name}" — not guessing (printings.md)` };
    if (override.collector) {
      const exact = prints.find((p) => p.collector_number === override.collector);
      if (!exact) return { flag: `override ${override.set} #${override.collector} not found for "${name}"` };
      return { printing: exact, via: `override ${override.set} #${override.collector}` };
    }
    const lowest = [...prints].sort((a, b) => numericCollector(a.collector_number) - numericCollector(b.collector_number))[0]!;
    return { printing: lowest, via: `override ${override.set} lowest collector` };
  }
  const prints = await search(`!"${name}" lang:en game:paper`);
  const pick = prints.find((p) => p.image_status === "highres_scan" && p.image_uris?.art_crop);
  // Post-S77 (Shocking Sharpshooter): a card that wears our own art and printed face needs no scan — only its Oracle text,
  // without which its rules-text frame showed the keyword line alone.
  if (!pick && textOnly && prints[0]) return { printing: { ...prints[0], image_uris: {} }, via: "text only (our art)" };
  if (!pick) return { flag: `no highres English printing found for "${name}"` };
  return { printing: pick, via: "default oldest-highres" };
}

async function download(url: string, dest: string): Promise<void> {
  if (existsSync(dest)) return;
  const wait = lastCall + DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  const resp = await fetch(url, { headers: { "User-Agent": HEADERS["User-Agent"] } });
  if (!resp.ok) throw new Error(`image ${resp.status} for ${url}`);
  writeFileSync(dest, Buffer.from(await resp.arrayBuffer()));
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const oracle: Record<string, unknown> = existsSync(ORACLE) ? JSON.parse(readFileSync(ORACLE, "utf8")) : {};
  const pool = loadCardPool(join(ROOT, "data/cards"));
  const flags: string[] = [];
  const rows: string[] = [];

  for (const [cardId, def] of [...pool.cards].sort(([a], [b]) => a.localeCompare(b))) {
    if (def.source !== "real" || def.isTokenDef) continue;
    const artPath = join(OUT, `${cardId}.art.jpg`);
    const fullPath = join(OUT, `${cardId}.full.jpg`);

    let entry = oracle[cardId] as Record<string, string> | undefined;
    if (!entry) {
      const resolved = await resolve(cardId, def.name, !!def.art?.asset && !!def.printedAsset);
      if ("flag" in resolved) {
        flags.push(`${cardId}: ${resolved.flag}`);
        continue;
      }
      const p = resolved.printing;
      entry = {
        scryfallId: p.id,
        set: p.set,
        set_name: p.set_name,
        collector_number: p.collector_number,
        artist: p.artist,
        name: p.name,
        mana_cost: p.mana_cost ?? "",
        type_line: p.type_line,
        oracle_text: p.oracle_text ?? "",
        art_crop: p.image_uris?.art_crop ?? "",
        normal: p.image_uris?.normal ?? "",
        via: resolved.via,
      };
      oracle[cardId] = entry;
      console.log(`${cardId}: ${p.set.toUpperCase()} #${p.collector_number} (${p.artist}) [${resolved.via}]`);
    }
    if (entry.art_crop) await download(entry.art_crop, artPath);
    if (entry.normal) await download(entry.normal, fullPath);
    rows.push(`| ${cardId} | ${entry.set} | ${entry.collector_number} | ${entry.artist} | ${entry.scryfallId} |`);
  }

  writeFileSync(ORACLE, JSON.stringify(oracle, null, 2) + "\n");

  // Rewrite the registry's printings section (repo-canonical record of ids/artists).
  const regPath = join(ROOT, "docs/registries/pool-registry.md");
  let reg = readFileSync(regPath, "utf8");
  const section = `## Scryfall printings (art:fetch)

Resolved per \`docs/art/printings.md\`; regenerate with \`pnpm art:fetch\`. Flagged rows appear in the session handoff, not here.

| cardId | set | collector | artist | scryfallId |
|---|---|---|---|---|
${rows.join("\n")}
`;
  reg = reg.includes("## Scryfall printings")
    ? reg.replace(/## Scryfall printings[\s\S]*?(?=\n## |$)/, section + "\n")
    : reg + "\n" + section;
  writeFileSync(regPath, reg);

  console.log(`\n${rows.length} cards resolved; oracle.json written; registry section updated.`);
  if (flags.length) {
    console.log(`FLAGGED (${flags.length}):`);
    for (const f of flags) console.log("  " + f);
  }
}

await main();
