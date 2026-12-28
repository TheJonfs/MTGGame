"""The rest of the fifteen on the tuned sixty, by matchup (seed 307, 200 matches), and the sixty against AltCorona (in the Mill's seat)."""
import sys; sys.path.insert(0,'analysis/s78/rwland')
from combo import *
m=f'{D}/decks/cf3.json'; s2=deck('side2',{'foxglove_dose':-4,'wave_of_reckoning':2,'cloudshift':2},side=True)
P={'none':[], 'Minefield for Collapse':[('powerstone_minefield',4,TC)],'Minefield for Keeper':[('powerstone_minefield',4,V)],'Tyrant for Angel, Keeper':[(T,2,A),(T,1,V)],'Crypt for Angel, Helix':[('tormods_crypt',2,A),('tormods_crypt',2,H)]}
W={'rabble':[0,1,2,3],'abzantokens':[0,1,2,3],'levy':[0,1,2,3],'reeve':[0,3,4],'marducontrol':[0,3,4]}
if __name__=='__main__':
    n=list(P); J=[(f's{i}',o,307,200,m,s2,guide(f's{i}',P[n[i]]),['--trial','ownyard','--trial-for',KEY]) for o,x in W.items() for i in x]
    run(J)
    for o,x in W.items():
        B=matches('s0',o,307,200)
        print(o,' | '.join(f"{n[i]} {ms(v.values())[0]:.0f} ({ms([v[k]-B[k] for k in B])[0]:+.1f}±{ms([v[k]-B[k] for k in B])[1]:.1f})" for i in x for v in [matches(f's{i}',o,307,200)]))
    out=f'{D}/f/altcorona.json'
    r=subprocess.run(['pnpm','-s','open:rr','--format','nothing-weak','--only','mill','--vs','altcorona','--deck',f'mill:{m}','--deck-side',s2,'--deck-guide',f'{D}/decks/s0.guide.json','--matches','300','--seed','307','--out',out],capture_output=True,text=True); assert not r.returncode,r.stderr[-300:]
    G=collections.defaultdict(list)
    for x in json.load(open(out))['results']: G[x['match']].append(1. if x['winner']==('a' if x['a']=='mill' else 'b') else 0.)
    print('against AltCorona %.0f±%.0f'%ms([1. if 2*sum(v)>len(v) else 0. for v in G.values()]))
