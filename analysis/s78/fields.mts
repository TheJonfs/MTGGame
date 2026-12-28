import { FORMAT_FIELD } from "../../packages/sim/src/open-decks.js"; import { writeFileSync } from "node:fs";
writeFileSync("analysis/s78/fields.json", JSON.stringify(Object.fromEntries(Object.entries(FORMAT_FIELD).map(([f, l]) => [f, Object.keys(l as object)]))));
