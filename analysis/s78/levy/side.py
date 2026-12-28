import sys; sys.path.insert(0,'analysis/s78/levy')
from s3 import *
W=A3['cap_wilds']; p=save('cap_wilds',W); SS=(307,411)
def split(a):
    one,rest=[],[]
    for s in SS:
        seen=set()
        for g in games(a,'collapse',s,300): (rest if g['match'] in seen else one).append(val(g)); seen.add(g['match'])
    return ms(one),ms(rest)
S2=ch(SIDE,{'wrath_of_god':-2,'daunting_terror':-2,'youthful_valkyrie':-1,'shadow_summoning':-1,'swords_to_plowshares':-1,'diabolic_edict':4,'vampire_nighthawk':3})
run([('pat','collapse',s,300,p,save('side',SIDE,15),['--unboarded','levy']) for s in SS]+[('sideB','collapse',s,300,p,save('sideB',S2,15),[]) for s in SS])
B=matches('pat','collapse',SS,300)
for a in('pat','cap_wilds','sideB'):
    v=matches(a,'collapse',SS,300); d=ms([v[k]-B[k] for k in B]); o,r=split(a); print(a,'match %.1f (%+.1f±%.1f) game one %.1f±%.1f later %.1f±%.1f'%(ms(v.values())[0],*d,*o,*r))
for a in('pat','cap_wilds'): print(a,'theirs',cards(a,'collapse',SS,300,False)); 
print(cards('cap_wilds','collapse',SS,300)); print(W)
