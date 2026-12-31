"""read.py <format:list> <arm> [<against arm, default unb>] : arm less the other in match points, seeds pooled and apart, by opponent."""
import json,glob,sys,math,os
f,l=sys.argv[1].split(':'); D='analysis/s80/side/rr'
def load(tag):
    out={}
    for s in ('91','173'):
        fs=sorted(glob.glob(f'{D}/{tag}-{s}_[0-9].json')); assert len(fs)==5,(tag,s,len(fs))
        ms={}
        for p in fs:
            for g in json.load(open(p))['results']:
                if g.get('match') is None or l not in(g['a'],g['b']): continue
                ms.setdefault((g['b'] if g['a']==l else g['a'],s,g['match']),[]).append(g)
        for k,gs in ms.items():
            w=sum(1 if g['winner']==('a' if g['a']==l else 'b') else .5 if g['winner']=='draw' else 0 for g in gs); n=len(gs)-w
            out[k]=1. if w>n else .5 if w==n else 0.
    return out
def P(v):
    n=len(v); m=sum(v)/n; sd=math.sqrt(sum((x-m)**2 for x in v)/(n-1)); return 100*m,196*sd/math.sqrt(n)
A=load(f'{f}-{l}-{sys.argv[2]}'); B=load(f'{f}-{l}-{sys.argv[3] if len(sys.argv)>3 else "unb"}'); assert set(A)==set(B)
d={k:A[k]-B[k] for k in A}; m,e=P(list(d.values()))
r=lambda X:100*sum(X.values())/len(X)
print(f"{f}:{l} {sys.argv[2:]}  {r(B):.1f} -> {r(A):.1f}  {m:+.1f} ± {e:.1f}  | "+'  '.join('s%s %+.1f ± %.1f'%((s,)+P([v for k,v in d.items() if k[1]==s])) for s in('91','173')))
if os.environ.get('OPP'): print('   ',', '.join(f"{o} {x:+.0f}±{y:.0f}" for (x,y),o in sorted((P([v for k,v in d.items() if k[0]==o]),o) for o in {k[0] for k in d})))
