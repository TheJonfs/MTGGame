/** Concern 118: do the general rules (no guide) still side Order Druid out of Hydro Rock? v1.8 against v1.9. */
import { readFileSync } from "node:fs";
import { loadCardPool } from "../../../packages/cards/src/loader.js";
import { FORMAT_DECKS, FORMAT_FIELD } from "../../../packages/sim/src/open-decks.js";
import { aiSideboard, sideboardTermsFor } from "../../../packages/world/src/sideboard-ai.js";
import { formatView } from "../../../packages/world/src/rating.js";
const R="/Users/christopherjones/MTGGame/", pool=loadCardPool(R+"data/cards").cards;
for (const [f,k] of [["sultai","hydrorock"],["hearthspire","ordersnakes"]]) for (const t of ["analysis/s80/rating/v1.8.json","data/convocation/card-rating.json"]) {
  const rating=formatView(JSON.parse(readFileSync(R+t,"utf8")),f!), D=FORMAT_DECKS[f!]!, me=D[k!]!, terms:any={...sideboardTermsFor(f!),noGuide:true}; let out:string[]=[];
  for (const o of Object.keys(FORMAT_FIELD[f!]!)) if (o!==k) { const sw=aiSideboard(me.decklist,[...me.sideboard!],D[o]!.decklist,pool,rating,terms).swaps; const n=sw.filter((s:any)=>s.out==="order_druid").length; out.push(`${o} ${n}/${sw.length}`); }
  console.log(f,k,t.slice(-9),"Druids out / swaps:",out.join(", "));
}
