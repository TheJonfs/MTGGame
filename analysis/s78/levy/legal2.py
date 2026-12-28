import sys; sys.path.insert(0,'analysis/s78/levy')
from s3 import *
import collections
W=A3['cap_wilds']; p=save('cap_wilds',W); L=ch(SIDE,{'swords_to_plowshares':-1,'shadow_summoning':-1,'diabolic_edict':2})
def boarded(a,o='collapse'):
    n=0;C=collections.Counter()
    for s in(307,411):
        seen=set()
        for g in games(a,o,s,300):
            if g['match'] not in seen: seen.add(g['match']); continue
            n+=1
            for c in g['log'+me(g).upper()]['cast']:
                if c not in W: C[c]+=1
    return {c:f'{100*x/n:.0f}%' for c,x in C.items()}
print('now boarded and cast:',boarded('legal_edict'),'| illegal:',boarded('cap_wilds'))
nw=ch(L,{'wrath_of_god':-2,'daunting_terror':-2,'youthful_valkyrie':-1,'vampire_nighthawk':3,'diabolic_edict':2})
nb=ch(nw,{'doom_blade':-2,'dread_presence':2})
X={'l_pat':(L,['--unboarded','levy']),'l_nowrath':(nw,[]),'l_noblade':(nb,[])}
run([(a,'collapse',s,300,p,save('side_'+a,sd,15),x) for a,(sd,x) in X.items() for s in(307,411)])
B=matches('legal_edict','collapse',(307,411),300)
for a in X: v=matches(a,'collapse',(307,411),300); print(a,'%.1f±%.1f'%ms(v.values()),'(%+.1f±%.1f)'%ms([v[k]-B[k] for k in B]),boarded(a))
