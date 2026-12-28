"""The five rebuilds against the registered field, best of three with their fifteens, seed 173 (seed 91 chose them)."""
import sys; sys.path.insert(0,'analysis/s78/hearth')
from r2 import *
from sides import SB
WIN={'marducontrol':deck(B['marducontrol']['M1']),'pall':deck(B['pall']['P1']),'countersnake':deck(B['countersnake']['C1']),'silt':V['silt']['S3'],'mill':V['mill']['Mi5']}
if __name__=='__main__':
    J=[]
    for k,m in WIN.items():
        p=save('new_'+k,m); json.dump(rows(deck(SB[k])),open(f'{D}/decks/new_{k}.side.json','w'))
    legal(['new_'+k for k in WIN]); ks=sys.argv[1].split(',')
    for k in ks:
        J+=[('cb_'+k,k,o,'--matches',40,173,None,[]) for o in K if o!=k]+[('cn_'+k,k,o,'--matches',40,173,f'{D}/decks/new_{k}.json',['--deck-side',f'{D}/decks/new_{k}.side.json','--no-guide']) for o in K if o!=k]
    run(J)
    for k in ks: field('cb_'+k,k,'--matches',40,(173,)); field('cn_'+k,k,'--matches',40,(173,),'cb_'+k)
