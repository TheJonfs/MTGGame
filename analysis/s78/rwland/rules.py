"""The tuned sixty with the notional fifteen (2 Wave, 2 Cloudshift): boarded by the pilot's general rules, beside standing pat (seed 307, 100 a pairing)."""
import sys; sys.path.insert(0,'analysis/s78/rwland')
from lib import *
m=f'{D}/decks/cf3.json'; s2=f'{D}/decks/side2.json'
run([(a,o,307,100,m,s2,gg,[]) for o in K for a,gg in (('pat2',f'{D}/decks/b_none.guide.json'),('rules2',None))])
E=[]
for o in K:
    A,B=matches('rules2',o,307,100),matches('pat2',o,307,100); d=ms([A[k]-B[k] for k in B]); E.append(d); print(f'{o:16s} pat {ms(B.values())[0]:.0f} rules {ms(A.values())[0]:.0f} ({d[0]:+.0f}±{d[1]:.0f})')
print('field: rules minus pat %+.1f±%.1f'%(sum(d[0] for d in E)/16,math.sqrt(sum(d[1]**2 for d in E))/16))
