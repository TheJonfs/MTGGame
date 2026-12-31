import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadCardPool } from "@shandalar/cards/loader";
import { batchOrder, parseRegistry } from "./registry-batches.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../..");

describe("the Card Gallery's session batches", () => {
  const rows = parseRegistry(readFileSync(join(ROOT, "docs/registries/pool-registry.md"), "utf8"));

  it("every card in the pool has a session batch — none falls into the gallery's \"unregistered\" bin (add its row under a session heading of pool-registry.md)", () => {
    const pool = loadCardPool(join(ROOT, "data/cards")).cards;
    const missing = [...pool.values()].filter((d) => !d.isTokenDef && !rows.has(d.id)).map((d) => d.id);
    expect(missing).toEqual([]);
  });

  it("reads session and post-session headings, and a row that names several cards", () => {
    expect(rows.get("grizzly_bears")?.batch ?? rows.get("lightning_bolt")?.batch).toMatch(/^S\d+$/);
    expect(rows.get("tundra")?.batch).toBe("S20");
    expect(rows.get("mox_jet")?.batch).toBe("S20");
    expect(rows.get("law_toll")?.batch).toBe("S22");
    expect(rows.get("manaba")?.batch).toBe("S59+");
    expect(rows.get("tidal_shackle")?.batch).toBe("S65+");
    expect(rows.get("whelkin")?.batch).toBe("S73+");
    expect(rows.get("silt_spirit")?.batch).toBe("S72+");
    // Chris, 2026-12-30: the basic-land cycle is Session 78's, the nine cards before it Session 77's
    const of = (b: string) => [...rows].filter(([, r]) => r.batch === b).map(([id]) => id).sort();
    expect(of("S78")).toEqual(["alpha_of_the_forests", "king_of_the_plains", "lord_of_the_swamps", "master_of_the_islands", "primal_of_the_mountains"]);
    expect(of("S77+")).toEqual(["brainsurge", "cloudshift", "clique_caller", "frontier_outpost", "merfolk_looter", "phyrexian_reclamation", "snap", "undead_gargantuan", "wash_out"].sort());
  });

  it("orders batches by session, a post-session batch after its session", () => {
    expect(["S10", "S2", "tokens", "S2+", "S1"].sort((a, b) => batchOrder(a) - batchOrder(b))).toEqual(["S1", "S2", "S2+", "S10", "tokens"]);
  });
});
