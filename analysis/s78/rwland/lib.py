"""RW land destruction (Chris's build): arms of a sixty + a boarding plan, played in AltCorona's seat; paired by seed."""
import subprocess,json,math,collections,os,time
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/rwland'; KEY='altcorona'
K=[l['key'] for l in json.load(open('data/convocation/formats/nothing-weak/lists.json'))['lists'] if l['key']!=KEY]
SHAPES=["creatureDeck","fewLarge","control","plan","counters","graveyard","relics","small","someGraveyard","large","hexproof","killers","sweepers","shrinks","wide","landdeck"]
MAIN={e['cardId']:e['count'] for e in json.load(open(f'{D}/decks/main.json'))}; SIDE={e['cardId']:e['count'] for e in json.load(open(f'{D}/decks/side.json'))}
def deck(name,changes={},base=None,side=False):
    m=dict(base or (SIDE if side else MAIN))
    for k,v in changes.items(): m[k]=m.get(k,0)+v
    assert all(v>=0 for v in m.values()) and sum(m.values())==(15 if side else 60),(name,m,sum(m.values()))
    assert all(v<=4 or k in('plains','mountain') for k,v in m.items()),(name,m)
    json.dump([{'cardId':k,'count':v} for k,v in m.items() if v],open(f'{D}/decks/{name}.json','w')); return f'{D}/decks/{name}.json'
def guide(name,swaps,when=SHAPES,only=True):  # swaps: (in,n,out); applied in every matchup of `when`
    json.dump({'rows':[{'in':i,'n':n,'out':[o],'when':when} for i,n,o in swaps],**({'only':True} if only else {})},open(f'{D}/decks/{name}.guide.json','w')); return f'{D}/decks/{name}.guide.json'
def run(jobs):  # (arm, opponent, seed, matches, main, side, guide|None, extra)
    def go(j):
        a,o,s,n,m,sd,g,x=j; out=f'{D}/f/{a}_{o}_{s}_{n}.json'
        if os.path.exists(out): return 0
        c=['pnpm','-s','open:rr','--format','nothing-weak','--only',KEY,'--vs',o,'--deck',f'{KEY}:{m}','--deck-side',sd,*(['--deck-guide',g] if g else ['--no-guide']),*x,'--matches',str(n),'--seed',str(s),'--out',out]
        r=subprocess.run(c,capture_output=True,text=True)
        if r.returncode: print('FAILED',a,o,s,r.stderr[-300:],flush=True)
        return r.returncode
    t=time.time()
    with ThreadPoolExecutor(9) as ex: bad=sum(map(bool,ex.map(go,jobs)))
    print(len(jobs),'jobs, failed',bad,round(time.time()-t),'s',flush=True)
def games(a,o,s,n): return json.load(open(f'{D}/f/{a}_{o}_{s}_{n}.json'))['results']
def me(g): return 'a' if g['a']==KEY else 'b'
def val(g): return 1. if g['winner']==me(g) else .5 if g['winner']=='draw' else 0.
def matches(a,o,s,n):
    G=collections.defaultdict(list)
    for g in games(a,o,s,n): G[g['match']].append(val(g))
    return {(s,k):1. if 2*sum(v)>len(v) else .5 if 2*sum(v)==len(v) else 0. for k,v in G.items()}
def gsplit(a,o,ss,n):  # game one %, later games %
    one=[];rest=[]
    for s in ss:
        seen=set()
        for g in games(a,o,s,n):
            (rest if g['match'] in seen else one).append(val(g)); seen.add(g['match'])
    return 100*sum(one)/len(one),100*sum(rest)/max(1,len(rest))
def ms(v): v=list(v); m=sum(v)/len(v); return 100*m,196*math.sqrt(sum((x-m)**2 for x in v)/(len(v)-1)/len(v))
