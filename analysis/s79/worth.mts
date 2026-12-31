/** What was countered, by mana value: worth.mts <dir tag> — over the saved games of analysis/s79/g/<tag>. Reads the log alone. */
import { readdirSync, readFileSync } from "node:fs";
import { loadCardPool } from "../../packages/cards/src/loader.ts";
const pool = loadCardPool(process.cwd() + "/data/cards").cards; void pool;
const f = readdirSync(`analysis/s79/g/${process.argv[2]}`).filter((x) => /^[a-z-]+-[a-z]+\.json$/.test(x) && !x.startsWith("rr_"));
const g = JSON.parse(readFileSync(`analysis/s79/g/${process.argv[2]}/${f[0]}`, "utf8")).games[0];
const kinds: Record<string, unknown> = {}; for (const e of g.log) kinds[e.t] ??= e; console.log(f, JSON.stringify(kinds).slice(0, 1500));
