import { readFileSync } from "node:fs"; import { loadCardPool } from "../../../packages/cards/src/loader.ts"; import { Game, expandDecklist } from "../../../packages/engine/src/index.ts"; import { ArrayLog, ReplayRng } from "../../../packages/core/src/index.ts";
const pool = loadCardPool("data/cards").cards; const gs = JSON.parse(readFileSync("docs/debug_logs/recorded_games/convocation-games-30-Hearthspire-OrderSnakes.json","utf8")).games.filter((g:any)=>g.eventSeed===991022);
const cast:any={}, seen:any={}, tot:any={}; const bump=(o:any,k:string,w:number)=>{(o[k]??=[0,0])[w]++;};
console.log(JSON.stringify(Object.values(pool.get("the_meathook_massacre")!.abilities as any)).slice(0,900)); console.log(JSON.stringify(gs[0].log[0]).slice(0,100));
for (const [gi,g] of gs.entries()) { const acts=g.log.filter((e:any)=>e.t==="ACTION"), rngs=g.log.filter((e:any)=>e.t==="RNG").map((e:any)=>({purpose:e.purpose,value:e.value})); let c=0; let game:any; const drawn=new Map<string,string>(); const w=g.result.winner===0?0:1;
 const src:any=(req:any)=>{const e=acts[c++]; const s=game.state; if(s.turn>0) for(const id of s.players[0].hand) drawn.set(id,s.objects[id].cardId);
  // missed windows: my pass with a castable instant/flash card while something of theirs is on the stack
  if(e.player===0&&e.action.type==="castSpell"&&s.objects[e.action.objectId]) bump(cast,s.objects[e.action.objectId].cardId,w);
  if(e.player===0&&e.action.type==="pass"&&s.stack.length){const top=s.stack[s.stack.length-1]; const ob=s.objects[top.sourceId??top.objectId]; const legal=(req.options??req.actions??req.legal??[]).filter((a:any)=>a.type==="castSpell"); if(legal.length&&top.controller===1) console.log("  pass-window g"+gi,"T"+s.turn,s.step,"stack",ob?.cardId,"could cast",[...new Set(legal.map((a:any)=>s.objects[a.objectId]?.cardId))].join(","));}
  return Promise.resolve(e.action);};
 const dl=[expandDecklist(g.spec.players[0].decklist),expandDecklist(g.spec.players[1].decklist)]; const rl=new ArrayLog<any>(); game=new Game(pool,dl as any,new ReplayRng(rngs,rl),rl,src,g.spec.rules); await game.run([]);
 let L=0,N=0; for(const id of drawn.values()){ bump(seen,id,w); pool.get(id)!.types.includes("Land")?L++:N++; } console.log("g"+gi,w?"LOST":"won","cards seen in hand",L+N,"lands",L,"spells",N, "events", [...new Set(rl.entries.map((e:any)=>e.t))].join(","));
}
console.log("card: seen won/lost | cast won/lost"); for (const k of Object.keys(seen).sort()) if(!pool.get(k)!.types.includes("Land")) console.log(k.padEnd(24),seen[k].join("/"),"|",(cast[k]??[0,0]).join("/"));
