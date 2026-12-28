import sys; sys.path.insert(0,'analysis/s78/rwland')
from lib import *
A,H,V,X,L,C,TC,MR,R='restoration_angel','sacred_helix','vigil_keeper','daunting_terror','lumen_the_hearth_fire','corontzasol','terrain_collapse','molten_rain','highland_ritual'
T,VK='the_ruby_tyrant','valakut_the_molten_pinnacle'
ARMS={
 'as given':{},
 # mana
 'Valakut 4>2, +2 Mountain':{VK:-2,'mountain':2}, 'Valakut 4>0, +4 Mountain':{VK:-4,'mountain':4},
 'Badlands 4>0, +4 Mountain':{'badlands':-4,'mountain':4}, 'one Plains for a Mountain':{'plains':-1,'mountain':1},
 '25th land (Mountain) for a Ritual':{R:-1,'mountain':1},
 # counts
 'Rituals 4>2, +2 Tyrant':{R:-2,T:2}, 'Rituals 4>2, +4th Lumen +4th Corontzasol':{R:-2,L:1,C:1}, 'Lumen 4 for a Ritual':{R:-1,L:1},
 'Lumen 4 for an Angel':{A:-1,L:1}, 'Angels 4>2, +2 Tyrant':{A:-2,T:2}, 'Angels 4>2, +2 Correspondence':{A:-2,'correspondence':2},
 'Angels 4>0, +4 Correspondence':{A:-4,'correspondence':4}, 'Angels 4>2, +2 Foxglove':{A:-2,'foxglove_dose':2},
 # concept
 'Terrain Collapse 4>0, +4 Correspondence':{TC:-4,'correspondence':4}, 'Molten Rain 4>0, +4 Correspondence':{MR:-4,'correspondence':4},
 'both 8>0, +4 Correspondence +2 Cloudshift +2 Tyrant':{TC:-4,MR:-4,'correspondence':4,'cloudshift':2,T:2}}
OPP=['lumenclio','reeve','hydrorock','rabble','levy','corona']
sd=f'{D}/decks/side.json'; g=guide('b_none',[])
if __name__=='__main__':
    J=[]; ids={}
    for i,(n,c) in enumerate(ARMS.items()):
        a=f'arm{i}'; m=deck(a,c)
        J+=[(a,'marducontrol',s,200,m,sd,g,[]) for s in(91,173)]+[(a,o,91,100,m,sd,g,[]) for o in OPP]
    run(J)
    def al(i): return {o:(matches(f'arm{i}',o,91,100) if o!='marducontrol' else {**matches(f'arm{i}',o,91,200),**matches(f'arm{i}',o,173,200)}) for o in ['marducontrol']+OPP}
    B=al(0)
    for i,n in enumerate(ARMS):
        v=al(i); md=ms([v['marducontrol'][k]-B['marducontrol'][k] for k in B['marducontrol']]); od=ms([v[o][k]-B[o][k] for o in OPP for k in B[o]])
        print(f"{n:52s} Mardu {ms(v['marducontrol'].values())[0]:.1f} ({md[0]:+.1f}±{md[1]:.1f}) | other six {ms([x for o in OPP for x in v[o].values()])[0]:.1f} ({od[0]:+.1f}±{od[1]:.1f}) |",' '.join(f'{o} {ms(v[o].values())[0]:.0f}' for o in OPP))
