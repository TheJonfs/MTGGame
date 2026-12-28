import sys; sys.path.insert(0,'analysis/s78/rwland')
from arms import *
R2={R:-2,L:1,C:1}; Z={VK:-4,'mountain':4}
def plus(*d):
    o=collections.Counter()
    for x in d:
        for k,v in x.items(): o[k]+=v
    return dict(o)
F={A:-2,'foxglove_dose':2}; PM={'plains':-1,'mountain':1}
S2={**SIDE}
CB={'A: 2 Rituals out, 4th Lumen, 4th Corontzasol':R2,'A + Valakuts to Mountains':plus(R2,Z),'A + 2 Valakuts to Mountains':plus(R2,{VK:-2,'mountain':2}),
 'A + a Plains to a Mountain':plus(R2,PM),'A + 2 Angels to 2 Foxglove':plus(R2,F),'A + Valakuts to Mountains + 2 Foxglove':plus(R2,Z,F),
 'A + last 2 Rituals to 2 Tyrant':plus(R2,{R:-2,T:2}),'A + last 2 Rituals to land + Tyrant, Valakuts to Mountains':plus(R2,Z,{R:-2,T:1,'mountain':1}),'A + last 2 Rituals to 2 Foxglove, Valakuts to Mountains':plus(R2,Z,{R:-2,'foxglove_dose':2})}
if __name__=='__main__':
    J=[]
    for i,(n,c) in enumerate(CB.items()):
        a=f'cb{i}'; m=deck(a,c); J+=[(a,'marducontrol',s,200,m,sd,g,[]) for s in(91,173)]+[(a,o,91,100,m,sd,g,[]) for o in OPP]
    run(J)
    def al(a): return {o:(matches(a,o,91,100) if o!='marducontrol' else {**matches(a,o,91,200),**matches(a,o,173,200)}) for o in ['marducontrol']+OPP}
    B=al('arm0')
    for i,n in enumerate(CB):
        v=al(f'cb{i}'); q='marducontrol'; md=ms([v[q][k]-B[q][k] for k in B[q]]); od=ms([v[o][k]-B[o][k] for o in OPP for k in B[o]])
        print(f"{n:62s} Mardu {ms(v[q].values())[0]:.1f} ({md[0]:+.1f}±{md[1]:.1f}) | other six {ms([x for o in OPP for x in v[o].values()])[0]:.1f} ({od[0]:+.1f}±{od[1]:.1f}) |",' '.join(f'{o} {ms(v[o].values())[0]:.0f}' for o in OPP))
