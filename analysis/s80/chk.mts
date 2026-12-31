import { readFileSync } from "node:fs"; import { loadCardPool } from "../../packages/cards/src/loader.ts"; import { fieldFormat } from "../../packages/world/src/formats.ts"; import { checkDeck, sideboardProblem } from "../../packages/world/src/legality.ts";
const [g, ...fs] = process.argv.slice(2), pool = loadCardPool("data/cards").cards, r = fieldFormat(g!)!.rule, J = (p: string) => JSON.parse(readFileSync(p, "utf8"));
for (const f of fs) console.log(f, checkDeck(J(f + ".json"), null, r, pool).ok, sideboardProblem(J(f + ".json"), J(f + ".side.json"), r, pool) || "fifteen ok");
