import sys; sys.path.insert(0,'analysis/s78/hearth')
from r1 import *
S1,Mi2=deck(B['silt']['S1']),deck(B['mill']['Mi2'])
V={'silt':{'S3':ch(S1,'hedron_crab:3:restoration_angel;hedron_crab:1:clutch_guard'),'S4':ch(S1,'protocol:3:restoration_angel'),
 'S5':ch(S1,'hedron_crab:4:manaba') if 0 else ch(S1,'hedron_crab:3:manaba;hedron_crab:1:clutch_guard;protocol:3:restoration_angel;absorb:1:the_sower'),
 'S6':ch(S1,'hedron_crab:3:restoration_angel;hedron_crab:1:the_sower;protocol:2:emeria_angel;protocol:1:clutch_guard')},
'mill':{'Mi3':ch(Mi2,'protocol:3:vampire_nighthawk;island:2:swamp'),'Mi4':ch(Mi2,'protocol:3:doom_blade'),
 'Mi5':ch(Mi2,'hedron_crab:3:reapers_forerunner;hedron_crab:1:the_meathook_massacre'),'Mi6':ch(Mi2,'traumatizer:3:reapers_forerunner;glimpse_the_unthinkable:1:the_meathook_massacre')}}
if __name__=='__main__':
    names=[]; J=[]
    for k,bs in V.items():
        for n,m in bs.items(): p=save(n,m); names.append(n); J+=[(n,k,o,'--games',50,91,p,[]) for o in K if o!=k]
    legal(names); run(J)
    for k,bs in V.items():
        for n in bs: field(n,k,'--games',50,(91,),'base_'+k)
