import sys; sys.path.insert(0,'analysis/s78/rwland')
from lib import *
m=f'{D}/decks/main.json'; sd=f'{D}/decks/side.json'
c,f,t,mf='tormods_crypt','foxglove_dose','the_ruby_tyrant','powerstone_minefield'
A,H,V,X,L,S='restoration_angel','sacred_helix','vigil_keeper','daunting_terror','lumen_the_hearth_fire','swords_to_plowshares'
P={'none':[],
 'crypt-4angel':[(c,4,A)],'crypt-4keeper':[(c,4,V)],'crypt-4terror':[(c,4,X)],'crypt-2angel2keeper':[(c,2,A),(c,2,V)],
 'crypt2-2angel':[(c,2,A)],
 'tyrant-3angel':[(t,3,A)],'tyrant-3keeper':[(t,3,V)],
 'fox-4angel':[(f,4,A)],'fox-4keeper':[(f,4,V)],
 'crypt4angel-tyrant3keeper':[(c,4,A),(t,3,V)],'fox4angel-tyrant3keeper':[(f,4,A),(t,3,V)]}
J=[]
for a,p in P.items():
    g=guide('b_'+a,p); J+=[('b_'+a,'marducontrol',s,200,m,sd,g,[]) for s in(91,173)]
run(J)
def al(a): return {**matches(a,'marducontrol',91,200),**matches(a,'marducontrol',173,200)}
B=al('b_none')
for a in ['his']+['b_'+x for x in P]:
    v=al(a); d=ms([v[k]-B[k] for k in B]); g=gsplit(a,'marducontrol',(91,173),200); r=ms(v.values())
    print(f'{a:28s} {r[0]:.1f}±{r[1]:.1f}  vs no boarding {d[0]:+.1f}±{d[1]:.1f}  game one {g[0]:.0f} boarded {g[1]:.1f}')
