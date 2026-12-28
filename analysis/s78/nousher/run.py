"""Nothing Weak's two Usher leaders with the Ushers replaced (Chris): paired with the registered lists on the same seeds."""
import subprocess,json,math,collections,os,time
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/nousher/f'; K=[l['key'] for l in json.load(open('data/convocation/formats/nothing-weak/lists.json'))['lists']]
TOP={'marducontrol','lumenclio','reeve','altcorona','corona','hydrorock','funpolice'}
ARMS={'marducontrol':{'tyrant':'the_usher:4:the_ruby_tyrant','coro':'the_usher:4:corontzasol'},'lumenclio':{'drana-abyss':'the_usher:1:drana_kalastria_bloodchief;the_usher:3:abyssalume','tyrant':'the_usher:4:the_ruby_tyrant'}}
J=[(m,a,o,s,n) for m,x in ARMS.items() for a in ('base',*x) for o in K if o!=m for s,n in ((91,60),(173,100)) if s==91 or o in TOP]
J+=[('marducontrol','both-tyrant-abyss','lumenclio',s,100) for s in (91,173)]
def go(j):
    m,a,o,s,n=j; out=f'{D}/{m}_{a}_{o}_{s}.json'
    if os.path.exists(out): return 0
    sw=[] if a=='base' else ['--swap',f"marducontrol:{ARMS['marducontrol']['tyrant']}|lumenclio:{ARMS['lumenclio']['drana-abyss']}" if a.startswith('both') else f'{m}:{ARMS[m][a]}']
    r=subprocess.run(['pnpm','-s','open:rr','--format','nothing-weak','--only',m,'--vs',o,*sw,'--matches',str(n),'--seed',str(s),'--out',out],capture_output=True,text=True)
    if r.returncode: print('FAILED',j,r.stderr[-300:])
    return r.returncode
t=time.time()
with ThreadPoolExecutor(9) as ex: print(len(J),'jobs, failed',sum(map(bool,ex.map(go,J))),round(time.time()-t),'s')
def load(m,a,o,s):
    G=collections.defaultdict(list)
    for g in json.load(open(f'{D}/{m}_{a}_{o}_{s}.json'))['results']: G[g['match']].append(1. if g['winner']==('a' if g['a']==m else 'b') else .5 if g['winner']=='draw' else 0.)
    return {k:1. if 2*sum(v)>len(v) else .5 if 2*sum(v)==len(v) else 0. for k,v in G.items()}
def est(cells):  # mean over opponents of each opponent's mean; stratified error
    ms=[sum(c)/len(c) for c in cells]; v=sum((sum((x-m)**2 for x in c)/(len(c)-1))/len(c) for c,m in zip(cells,ms)); return 100*sum(ms)/len(ms),196*math.sqrt(v)/len(ms)
for m,x in ARMS.items():
    B={o:{(s,k):v for s in ((91,173) if o in TOP else (91,)) for k,v in load(m,'base',o,s).items()} for o in K if o!=m}
    for a in ('base',*x):
        A=B if a=='base' else {o:{(s,k):v for s in ((91,173) if o in TOP else (91,)) for k,v in load(m,a,o,s).items()} for o in B}
        out=[]
        for name,os_ in (('field',list(B)),('top six',[o for o in B if o in TOP])):
            e=est([list(A[o].values()) for o in os_]); d=est([[A[o][k]-B[o][k] for k in B[o]] for o in os_]); out.append(f'{name} {e[0]:.1f}±{e[1]:.1f} (change {d[0]:+.1f}±{d[1]:.1f})')
        print(m,a,'|',' | '.join(out)); print('    ',', '.join(f'{o} {100*sum(A[o].values())/len(A[o]):.0f}' for o in sorted(B,key=lambda o:o not in TOP)))
v=[x for s in (91,173) for x in load('marducontrol','both-tyrant-abyss','lumenclio',s).values()]; print('Mardu (Tyrant) v Clio (Drana, Abyssalume): %.0f±%.0f'%(100*sum(v)/len(v),98/math.sqrt(len(v))))
for m,x in ARMS.items():
    for a in x:
        c=[a.split('-')[0]]; n=w=t=0; ids={'tyrant':'the_ruby_tyrant','coro':'corontzasol','drana-abyss':'abyssalume'}[a]
        for o in K:
            if o!=m:
                for g in json.load(open(f'{D}/{m}_{a}_{o}_91.json'))['results']:
                    s='a' if g['a']==m else 'b'; t+=1; h=ids in g['log'+s.upper()]['cast']; n+=h; w+=h and g['winner']==s
        print(m,a,ids,'cast in %.0f%% of games, won %.0f'%(100*n/t,100*w/max(n,1)))
