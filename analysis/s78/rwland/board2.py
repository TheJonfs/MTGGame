"""The Crypt plans again with the pilot's Crypts answering a return from our own graveyard (--trial ownyard)."""
import sys; sys.path.insert(0,'analysis/s78/rwland')
from lib import *
m=f'{D}/decks/main.json'; sd=f'{D}/decks/side.json'; X=['--trial','ownyard','--trial-for',KEY]
P={'his':'his','crypt-4angel':'b_crypt-4angel','crypt-4keeper':'b_crypt-4keeper','crypt-2angel':'b_crypt2-2angel'}
guide('b_c2h',[('tormods_crypt',2,'sacred_helix')]); P['crypt-2helix']='b_c2h'
run([('t_'+a,'marducontrol',s,200,m,sd,f'{D}/decks/{g}.guide.json',X) for a,g in P.items() for s in(91,173)])
def al(a): return {**matches(a,'marducontrol',91,200),**matches(a,'marducontrol',173,200)}
B=al('b_none')
for a in P:
    v=al('t_'+a); d=ms([v[k]-B[k] for k in B]); r=ms(v.values()); print(f"{a:16s} {r[0]:.1f}±{r[1]:.1f}  vs no boarding {d[0]:+.1f}±{d[1]:.1f}  boarded games {gsplit('t_'+a,'marducontrol',(91,173),200)[1]:.1f}")
    W=collections.defaultdict(list)
    for s in(91,173):
        seen=set()
        for g in games('t_'+a,'marducontrol',s,200):
            if g['match'] not in seen: seen.add(g['match']); continue
            L=g['log'+me(g).upper()]['cast']; O=g['log'+('B' if me(g)=='a' else 'A')]['cast']
            W[('Crypt' if 'tormods_crypt' in L else 'no Crypt')+(', Usher' if 'the_usher' in O else ', no Usher')].append(val(g))
    print('    ',{k:f'{len(v)} games, won {100*sum(v)/len(v):.0f}' for k,v in sorted(W.items())})
