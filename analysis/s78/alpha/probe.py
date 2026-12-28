#!/usr/bin/env python3
"""Alpha Blue (Chris's mono-blue): what the five easy slots should be against fast red. Game ones, the pilot on both sides.
 main: his registered sixty with looter, flayer, brainsurge replaced, against registered sixties.
 board: the sixty he boarded into against the Rabble, against the Rabble's own sideboarded sixty.
 python3 probe.py run | read"""
import json, subprocess, sys, os, math
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
D='analysis/s78/alpha'; L={x['key']:x for x in json.load(open('data/convocation/formats/grixis/lists.json'))['lists']}['monoblue']
base=Counter({e['cardId']:e['count'] for e in L['decklist']})
def ed(b,out,inn):
    c=b.copy(); c.subtract(out); c.update(inn); assert min(c.values())>=0 and sum(c.values())==60,(out,inn,sum(c.values())); return c
E3=dict(merfolk_looter=1,notion_flayer=1,brainsurge=1)
main={'base':base}
for t,i in dict(tide=dict(tidewall=3),wall=dict(wall_of_air=3),man=dict(man_o_war=3),shackle=dict(tidal_shackle=3),myr=dict(darksteel_myr=3),bouncer=dict(waterfront_bouncer=3),
  command=dict(command_of_the_depths=2,snap=1),snap=dict(snap=2,command_of_the_depths=1),cmdtide=dict(command_of_the_depths=2,tidewall=1),cmdwall=dict(command_of_the_depths=2,wall_of_air=1),cmdisland=dict(command_of_the_depths=2,island=1)).items(): main[t]=ed(base,E3,i)
hb=ed(base,dict(control_magic=2,clique_caller=2,protocol=2,notion_flayer=1,merfolk_looter=1,correspondence=2),dict(wall_of_air=4,traumatizer=3,gravitational_shift=3))
board={'his':hb}
for t,o,i in [('tide2',dict(brainsurge=1,clique_caller=1),dict(tidewall=2)),('cmd2',dict(brainsurge=1,clique_caller=1),dict(command_of_the_depths=2)),('snap2',dict(brainsurge=1,clique_caller=1),dict(snap=2)),('man2',dict(brainsurge=1,clique_caller=1),dict(man_o_war=2)),
  ('tide5',dict(brainsurge=1,clique_caller=1,gravitational_shift=3),dict(tidewall=5-1,command_of_the_depths=1)),('noshift',dict(gravitational_shift=3),dict(tidewall=3))]: board[t]=ed(hb,o,i)
fast=['rabble','br','kindling','kiln']; jobs=[]; SEEDS=[91,173,501,777]
for t,c in main.items():
    json.dump([dict(cardId=k,count=n) for k,n in c.items() if n],open(f'{D}/decks/main-{t}.json','w'))
    for o in fast: jobs+=[(f'main-{t}',o,s,[]) for s in (SEEDS if o=='rabble' else SEEDS[:2])]
for t,c in board.items():
    json.dump([dict(cardId=k,count=n) for k,n in c.items() if n],open(f'{D}/decks/board-{t}.json','w'))
    jobs+=[(f'board-{t}','rabble',s,['--sideboarded-only','rabble']) for s in SEEDS]
def go(j):
    a,o,s,x=j; out=f'{D}/out/{a}-{o}-{s}.json'
    if os.path.exists(out): return 0
    r=subprocess.run(['pnpm','-s','open:rr','--format','grixis','--only','monoblue','--vs',o,'--deck',f'monoblue:{D}/decks/{a}.json','--games','600','--seed',str(s),*x,'--out',out],capture_output=True,text=True)
    if r.returncode: print('FAILED',j,r.stderr[-500:],flush=True)
    return r.returncode
if sys.argv[1]=='one': print(go(('main-tide','rabble',91,[])))
if sys.argv[1]=='run':
    with ThreadPoolExecutor(9) as ex: print('PROBE DONE',sum(map(bool,ex.map(go,jobs))),'failed of',len(jobs))
if sys.argv[1]=='read':
    def load(a,o):
        r=[];casts=Counter()
        for s in SEEDS:
            p=f'{D}/out/{a}-{o}-{s}.json'
            if os.path.exists(p):
                for g in json.load(open(p))['results']:
                    me='a' if g['a']=='monoblue' else 'b'; r.append(1 if g['winner']==me else .5 if g['winner']=='draw' else 0); casts.update(g['logA' if me=='a' else 'logB']['cast'])
        return r,casts
    for kind,ref in (('main','base'),('board','his')):
        arms=main if kind=='main' else board; ops=fast if kind=='main' else ['rabble']; B={o:load(f'{kind}-{ref}',o)[0] for o in ops}
        for t in arms:
            cells=[]
            for o in ops:
                r,_=load(f'{kind}-{t}',o); b=B[o]; n=min(len(r),len(b)); d=[r[i]-b[i] for i in range(n)]; m=sum(d)/n; se=math.sqrt(sum((x-m)**2 for x in d)/n/n)
                cells.append(f'{o} {100*sum(r)/len(r):.1f} ({100*m:+.1f}±{100*se:.1f})')
            print(kind,t,' | '.join(cells))
