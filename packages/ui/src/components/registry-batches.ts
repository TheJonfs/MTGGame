/**
 * The Card Gallery's session batches, read from docs/registries/pool-registry.md (served by the dev endpoint
 * /__registry). A card's batch is the session heading its row sits under:
 *   "## Session 20 additions …"        → "S20"
 *   "## Post-Session 70 addition — …"  → "S70+"   (also "## Post-S65 addition — …")
 * A row's first cell may name several cards, separated by "/" (the ten duals, the five Moxen, the five laws).
 * Any other "## " heading (ceiling anchors, decklists, printings, shop tiers) ends the batch.
 */
export interface RegistryRow {
  batch: string;
  status: string; // planned | implemented | tested | cut
}

export function parseRegistry(md: string): Map<string, RegistryRow> {
  const rows = new Map<string, RegistryRow>();
  let batch: string | null = null;
  for (const line of md.split("\n")) {
    const h = line.match(/^## (Post-)?S(?:ession )?(\d+)/);
    if (h) {
      batch = `S${h[2]}${h[1] ? "+" : ""}`;
      continue;
    }
    if (line.startsWith("## ")) {
      batch = null;
      continue;
    }
    if (!batch || !line.startsWith("|")) continue;
    const cells = line.split("|").map((c) => c.trim());
    // | cardId | name | status | vocabulary | notes | -> ["", cardId, name, status, ...]
    const status = cells[3] ?? "";
    for (const cardId of (cells[1] ?? "").split("/").map((c) => c.trim())) {
      if (!cardId || cardId === "cardId" || cardId === "id" || /^-+$/.test(cardId)) continue;
      if (!rows.has(cardId)) rows.set(cardId, { batch, status }); // a card's first row is the session it was added in
    }
  }
  return rows;
}

/** Sort key for a batch label: session number, a post-session batch after its session, the named bins last. */
export function batchOrder(batch: string): number {
  const m = batch.match(/^S(\d+)(\+)?$/);
  return m ? Number(m[1]) * 2 + (m[2] ? 1 : 0) : Number.MAX_SAFE_INTEGER;
}
