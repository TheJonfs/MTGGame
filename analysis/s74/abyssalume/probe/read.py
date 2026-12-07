# Post-S74: the Abyssalume row of Grixis Abyss's guide — matches and later games, by arm, seed and opponent.
import json,glob,math,collections
R='analysis/s74/abyssalume/probe/rr/'
def load(tag):
    M=collections.defaultdict(lambda:collections.defaultdict(list))  # opp -> match -> [(gameNo, win)]
    for f in glob.glob(R+tag+'_?.json'):
        for g in json.load(open(f))['results']:
            me='a' if g['a']=='abyssalume' else 'b'; opp=g['b'] if me=='a' else g['a']
            M[opp][(f,g['match'])].append((g['gameNo'],g['winner']==me))
    return M
def pm(xs): n=len(xs); m=sum(xs)/n; return f"{100*m:.1f} ± {196*math.sqrt(m*(1-m)/n):.1f}", m, n
def summ(M,opps=None):
    mt=[];lt=[]
    for o,ms in M.items():
        if opps and o not in opps: continue
        for gs in ms.values():
            w=sum(x for _,x in gs); mt.append(1.0 if w*2>len(gs) else 0.5 if w*2==len(gs) else 0.0)
            lt+= [float(x) for n,x in gs if n>=1]
    return mt,lt
print('| arm | seed | matches | later games |'); print('|---|---|---|---|')
tot={}
for arm in ('full','keep-abyss'):
    am=[];al=[]
    for s in ('91','56'):
        M=load(f'{arm}-{s}'); mt,lt=summ(M); am+=mt; al+=lt
        mm=sum(mt)/len(mt); print(f"| {arm} | {s} | {100*mm:.1f} ({len(mt)}) | {pm(lt)[0]} ({len(lt)}) |")
    mm=sum(am)/len(am); se=math.sqrt(sum((x-mm)**2 for x in am)/(len(am)-1)/len(am)); tot[arm]=(mm,se,sum(al)/len(al),len(al))
    print(f"| **{arm}** | pooled | **{100*mm:.1f} ± {196*se:.1f}** ({len(am)}) | {pm(al)[0]} ({len(al)}) |")
a,b=tot['keep-abyss'],tot['full']
print(f"\nkeeping Abyssalume − the guide as written: matches {100*(a[0]-b[0]):+.1f} ± {196*math.sqrt(a[1]**2+b[1]**2):.1f}; later games {100*(a[2]-b[2]):+.1f} ± {196*math.sqrt(a[2]*(1-a[2])/a[3]+b[2]*(1-b[2])/b[3]):.1f}")
print('\nby opponent, pooled (matches · later games):')
for o in ('rabble','kindling','ashen','br'):
    r=[]
    for arm in ('full','keep-abyss'):
        am=[];al=[]
        for s in ('91','56'): mt,lt=summ(load(f'{arm}-{s}'),{o}); am+=mt; al+=lt
        r.append(f"{arm} {100*sum(am)/len(am):.1f} · {100*sum(al)/len(al):.1f}")
    print(f"- {o}: "+' | '.join(r))
