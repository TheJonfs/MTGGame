"""One-card changes to the sixty Chris won with, in Bant Silt's seat, game ones paired by seed: lands.py <games> <seed,seed> tag=from:n:to[;…] …"""
import subprocess,json,sys,os,math,time
from concurrent.futures import ThreadPoolExecutor
n=sys.argv[1]; S=sys.argv[2].split(','); V={'base':''}|dict(a.split('=') for a in sys.argv[3:]); D='analysis/s78/ordersnakes/f'
J=json.load(open('data/convocation/formats/hearthspire/lists.json')); O=[l['key'] for l in J['lists'] if l['key']!='silt' and l['key'] not in (J.get('archived') or {})]
out=lambda t,o,s:f'{D}/ld_{t}_{o}_{n}_{s}.json'
def go(j):
    t,o,s=j; p=out(t,o,s)
    if os.path.exists(p): return 0
    r=subprocess.run(['pnpm','-s','open:rr','--format','hearthspire','--only','silt','--vs',o,'--deck','silt:analysis/s78/ordersnakes/decks/umbel.json',*(['--swap','silt:'+V[t]] if V[t] else []),'--games',n,'--seed',s,'--out',p],capture_output=True,text=True)
    if r.returncode: print(j,r.stderr[-300:],flush=True)
    return r.returncode
t0=time.time()
with ThreadPoolExecutor(9) as e: assert not sum(map(bool,e.map(go,[(t,o,s) for s in S for t in V for o in O])))
W={t:{(s,o):[1. if g['winner']==('a' if g['a']=='silt' else 'b') else .5 if g['winner']=='draw' else 0. for g in json.load(open(out(t,o,s)))['results']] for s in S for o in O} for t in V}
for t in V:
    v=[y-x for k in W[t] for x,y in zip(W['base'][k],W[t][k])]; w=sum(W[t].values(),[]); m=sum(v)/len(v)
    print(f"{t:10} {100*sum(w)/len(w):.1f}  {100*m:+.2f} ± {196*math.sqrt(sum((z-m)**2 for z in v)/len(v)/len(v)):.2f}  n {len(v)}  by seed {[round(100*sum(y-x for o in O for x,y in zip(W['base'][s,o],W[t][s,o]))/(len(O)*int(n)),1) for s in S]}")
print('base by opponent',{o:round(100*sum(sum(W['base'][s,o]) for s in S)/(len(S)*int(n))) for o in O}); print(round(time.time()-t0),'s')
