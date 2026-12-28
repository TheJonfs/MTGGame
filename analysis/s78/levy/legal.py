"""The wide Levy with a legal fifteen (the fifth Swords and fifth Shadow Summoning out), fresh seeds against Collapse and Mardu."""
import sys; sys.path.insert(0,'analysis/s78/levy')
from s3 import *
W=A3['cap_wilds']; p=save('cap_wilds',W); O={'swords_to_plowshares':-1,'shadow_summoning':-1}
X={'nighthawk':ch(SIDE,{**O,'vampire_nighthawk':2}),'edict':ch(SIDE,{**O,'diabolic_edict':2})}
for a,sd in X.items(): assert all(W.get(k,0)+v<=4 for k,v in sd.items() if k not in('plains','swamp')),a
run([(f'legal_{a}',o,s,300 if o=='collapse' else 150,p,save(f'side_{a}',sd,15),[]) for a,sd in X.items() for o in('collapse','marducontrol') for s in(307,411)])
print('illegal fifteen: Collapse %.1f±%.1f'%ms(matches('cap_wilds','collapse',(307,411),300).values()))
for a in X: print(a,'Collapse %.1f±%.1f'%ms(matches(f'legal_{a}','collapse',(307,411),300).values()),'Mardu %.1f±%.1f'%ms(matches(f'legal_{a}','marducontrol',(307,411),150).values()))
