import sys; sys.path.insert(0,'analysis/s78/rwland')
from lib import *
m=deck('main'); sd=deck('side',side=True)
his=[('tormods_crypt',2,'restoration_angel'),('tormods_crypt',2,'sacred_helix')]
hg=guide('his',his); fg=guide('hisfield',his,['someGraveyard'],False)
J=[('base',o,91,60,m,sd,fg,[]) for o in K if o!='marducontrol']+[('his','marducontrol',s,200,m,sd,hg,[]) for s in (91,173)]
run(J)
T=[]
for o in K:
    a,ss,n=('his',(91,173),200) if o=='marducontrol' else ('base',(91,),60)
    v={}; [v.update(matches(a,o,s,n)) for s in ss]; r=ms(v.values()); T.append(r[0]); g=gsplit(a,o,ss,n)
    print(f'{o:16s} {r[0]:5.1f} ±{r[1]:4.1f}  game one {g[0]:.0f}, boarded {g[1]:.0f}')
print('mean of 16: %.1f'%(sum(T)/len(T)))
C=collections.defaultdict(lambda:[0,0]);t=w=0
for s in(91,173):
    for g in games('his','marducontrol',s,200):
        t+=1;w+=val(g)
        for c in g['log'+me(g).upper()]['cast']: C[c][0]+=1;C[c][1]+=val(g)
print('vs Mardu: games',t,'won %.0f'%(100*w/t)); [print(f'  {c} cast in {100*n/t:.0f}%, won {100*x/n:.0f}') for c,(n,x) in sorted(C.items(),key=lambda k:-k[1][0])]
