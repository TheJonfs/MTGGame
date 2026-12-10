# Post-S74: Corona Midrange's two studies. Game ones paired against the plain run on the same seed; matches by arm.
import json,glob,math,collections
R='analysis/s74/corona/study/rr/'
def load(tag):
    out={}
    for f in sorted(glob.glob(R+tag+'_?.json')):
        n=collections.Counter()
        for g in json.load(open(f))['results']:
            k=(g['a'],g['b']); i=n[k]; n[k]+=1
            me='a' if g['a']=='corona' else 'b'; out[(f[-6],k,i)]=(1 if g['winner']==me else 0, g['b'] if me=='a' else g['a'], g['logA'] if me=='a' else g['logB'])
    return out
def st(xs): n=len(xs); m=sum(xs)/n; sd=math.sqrt(sum((x-m)**2 for x in xs)/(n-1)); return 100*m,196*sd/math.sqrt(n)
print('## Game ones, paired (200 a pairing)\n\n| arm | seed 91 | seed 56 | pooled |\n|---|---|---|---|')
for tag,name in (('walls','3 Wall of Reverence main for 3 Powerstone Minefield'),('earth','1 Earthrise for 1 Swords to Plowshares')):
    pool=[]; cells=[]; by=collections.defaultdict(list)
    for s in ('91','56'):
        p=load('plain-'+s); a=load(tag+'-'+s); assert p.keys()==a.keys(), (len(p),len(a))
        d=[a[k][0]-p[k][0] for k in p]; pool+=d; m,e=st(d); cells.append(f"{m:+.1f} ± {e:.1f}")
        for k in p: by[p[k][1]].append(a[k][0]-p[k][0])
    m,e=st(pool); print(f"| {name} | {cells[0]} | {cells[1]} | **{m:+.1f} ± {e:.1f}** ({len(pool)}) |")
    print('|  by opponent | '+' · '.join(f"{o} {st(v)[0]:+.1f}" for o,v in sorted(by.items(),key=lambda x:st(x[1])[0]))+' | | |')
p={**{('91',)+k:v for k,v in load('plain-91').items()},**{('56',)+k:v for k,v in load('plain-56').items()}}
print(f"\nplain game one: {100*sum(v[0] for v in p.values())/len(p):.1f} over {len(p)}")
bo=collections.defaultdict(list)
for v in p.values(): bo[v[1]].append(v[0])
print('by opponent: '+' · '.join(f"{o} {100*sum(v)/len(v):.0f}" for o,v in sorted(bo.items(),key=lambda x:-sum(x[1])/len(x[1]))))
for c in ('corontzasol','sacred_helix','lumen_the_hearth_fire','powerstone_minefield','highland_ritual','storm_shaman','banishing_cleric','burnfallow_exuberant','pyroclasm'):
    w=[v[0] for v in p.values() if v[2]['cast'].get(c)]; o=[v[0] for v in p.values() if not v[2]['cast'].get(c)]
    print(f"- {c}: cast in {100*len(w)/len(p):.0f}% · {100*sum(w)/len(w):.0f} / {100*sum(o)/len(o):.0f}")
e={**{('91',)+k:v for k,v in load('earth-91').items()},**{('56',)+k:v for k,v in load('earth-56').items()}}
w=[v[0] for v in e.values() if v[2]['cast'].get('earthrise')]; print(f"- earthrise (its arm): cast in {100*len(w)/len(e):.0f}% of games, {100*sum(w)/max(1,len(w)):.0f} when cast")
print('\n## Matches, each seventy-five through --deck (120 a pairing, seed 91)\n')
def matches(tag):
    M=collections.defaultdict(lambda:collections.defaultdict(list))
    for f in glob.glob(R+tag+'_?.json'):
        for g in json.load(open(f))['results']:
            me='a' if g['a']=='corona' else 'b'; M[g['b'] if me=='a' else g['a']][(f,g['match'])].append((g['gameNo'],g['winner']==me))
    return M
res={}
for arm in ('base','walls'):
    M=matches('m-'+arm); mt=[];g1=[];lt=[];byo={}
    for o,ms in M.items():
        x=[]
        for gs in ms.values():
            w=sum(v for _,v in gs); v=1.0 if w*2>len(gs) else 0.5 if w*2==len(gs) else 0.0; mt.append(v); x.append(v)
            g1+=[float(v2) for n,v2 in gs if n==0]; lt+=[float(v2) for n,v2 in gs if n>=1]
        byo[o]=100*sum(x)/len(x)
    res[arm]=(mt,g1,lt,byo)
    print(f"- {arm}: matches {st(mt)[0]:.1f} ± {st(mt)[1]:.1f} ({len(mt)}) · game one {st(g1)[0]:.1f} · later games {st(lt)[0]:.1f} ± {st(lt)[1]:.1f}")
a,b=res['walls'],res['base']; ma,ea=st(a[0]); mb,eb=st(b[0]); print(f"- Walls main − as registered: matches {ma-mb:+.1f} ± {math.hypot(ea,eb):.1f}")
print('- by opponent (as registered → Walls main): '+' · '.join(f"{o} {b[3][o]:.0f} → {a[3][o]:.0f}" for o in sorted(b[3],key=lambda o:a[3][o]-b[3][o])))
