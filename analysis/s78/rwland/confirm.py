"""Fresh seeds (307, 411), the whole field: the build as given beside the shortlist. No boarding in any arm."""
import sys; sys.path.insert(0,'analysis/s78/rwland')
from combo import *
N={R:-4,L:1,C:1,'foxglove_dose':2}
FN={'given':{},'no Rituals, Valakuts kept':N,'no Rituals, Mountains':plus(N,Z),'no Rituals, Mountains, 4 Foxglove for 2 Angels':plus(N,Z,F)}
S=(307,411); q='marducontrol'
def val_all(i): return {o:(matches(f'cf{i}',o,307,100) if o!=q else {**matches(f'cf{i}',o,307,300),**matches(f'cf{i}',o,411,300)}) for o in K}
if __name__=='__main__':
    J=[]
    for i,(n,c) in enumerate(FN.items()):
        a=f'cf{i}'; m=deck(a,c); J+=[(a,q,s,300,m,sd,g,[]) for s in S]+[(a,o,307,100,m,sd,g,[]) for o in K if o!=q]
    run(J); B=val_all(0)
    def field(v): # each opponent weighs the same
        ms_=[ms(x.values())[0] for x in v.values()]; return sum(ms_)/len(ms_)
    def dif(v,os_):
        e=[ms([v[o][k]-B[o][k] for k in B[o]]) for o in os_]; return sum(x[0] for x in e)/len(e),math.sqrt(sum(x[1]**2 for x in e))/len(e)
    for i,n in enumerate(FN):
        v=val_all(i); r=ms(v[q].values()); a,b=dif(v,[q]),dif(v,K)
        print(f"{n:48s} Mardu {r[0]:.1f}±{r[1]:.1f} ({a[0]:+.1f}±{a[1]:.1f}) | field {field(v):.1f} ({b[0]:+.1f}±{b[1]:.1f})\n    ",' '.join(f'{o} {ms(v[o].values())[0]:.0f}' for o in K))
