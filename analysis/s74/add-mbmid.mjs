import { readFileSync, writeFileSync } from "node:fs";
const p = "data/convocation/formats/bodies/lists.json";
const j = JSON.parse(readFileSync(p, "utf8"));
const run = JSON.parse(readFileSync("docs/debug_logs/convocation-open-4–1-MonoBlackMidrange.json", "utf8"));
if (j.lists.some((l) => l.key === "mbmid")) throw new Error("already registered");
const n = (l) => l.reduce((a, e) => a + e.count, 0);
if (n(run.deck) !== 60 || n(run.sideboard) !== 15 || run.result.format !== "bodies") throw new Error("not sixty and fifteen in Bodies");
j.lists.push({
  key: "mbmid", name: "Mono-Black Midrange", title: "Mono-Black Midrange (B)", archetype: "midrange",
  source: "S74 (Chris's, played 2026-11-30): first in a Bodies Convocation (event 414697) — 4–1 in the Swiss (Mardu Control, Bant Countersnake, Emerald Snakes and Reaper Clio beaten; Emerald Snakes lost 1–2 in round five), then Reaper Clio twice in the Umbel and the Stampede in a final that went draw, win, loss and was his on seeding (the rule since changed: a bracket match plays on). Daunting Terror, Nyxathid, Hypnotic Specter, the Jet Witch, Vampire Nighthawk, Revivalist and Glory Hound behind Dark Ritual; four each of four duals for the hybrid costs and the grounds. The sixty and fifteen as he registered them; no guide. Registered at his word to be read at Bodies' next table, and to be suppressed if it proves a list that plays far better in his hands (books 185–187 were read from this run).",
  poolAt: 326, decklist: run.deck, sideboard: run.sideboard,
});
writeFileSync(p, JSON.stringify(j, null, 1) + "\n");
if (JSON.parse(readFileSync(p, "utf8")).lists.at(-1).key !== "mbmid") throw new Error("edit did not land");
console.log("registered mbmid;", j.lists.length, "lists");
