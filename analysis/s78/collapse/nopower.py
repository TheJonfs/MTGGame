"""Corona's own seat in the Open without the Power: Corona as registered beside Corona Collapse (seed 307, 100 matches a pairing)."""
import subprocess,json,collections,math,time
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/collapse/f'; K=[l['key'] for l in json.load(open('data/convocation/formats/open-no-power/lists.json'))['lists'] if l['key']!='corona']
R='analysis/s78/rwland/decks/'
def go(j):
    a,o=j; x=[] if a=='corona' else ['--deck',f'corona:{R}cf3.json','--deck-side',R+'side2.json','--no-guide']
    r=subprocess.run(['pnpm','-s','open:rr','--format','open-no-power','--only','corona','--vs',o,*x,'--matches','100','--seed','307','--out',f'{D}/np-{a}_{o}.json'],capture_output=True,text=True)
    if r.returncode: print(j,r.stderr[-300:])
    return r.returncode
t=time.time()
with ThreadPoolExecutor(9) as ex: print('failed',sum(map(bool,ex.map(go,[(a,o) for o in K for a in('corona','collapse')]))),round(time.time()-t),'s')
def M(a,o):
    G=collections.defaultdict(list)
    for g in json.load(open(f'{D}/np-{a}_{o}.json'))['results']: G[g['match']].append(1. if g['winner']==('a' if g['a']=='corona' else 'b') else .5 if g['winner']=='draw' else 0.)
    return {k:1. if 2*sum(v)>len(v) else .5 if 2*sum(v)==len(v) else 0. for k,v in G.items()}
T=[0,0];V=0
for o in K:
    c,l=M('corona',o),M('collapse',o); d=[l[k]-c[k] for k in c]; m=sum(d)/len(d); V+=sum((x-m)**2 for x in d)/(len(d)-1)/len(d)
    a,b=sum(c.values())/len(c),sum(l.values())/len(l); T[0]+=a;T[1]+=b; print(f'{o:16} corona {100*a:.0f} collapse {100*b:.0f} ({100*m:+.0f})')
n=len(K); print(f'mean corona {100*T[0]/n:.1f} collapse {100*T[1]/n:.1f} ({100*(T[1]-T[0])/n:+.1f}±{196*math.sqrt(V)/n:.1f})')
