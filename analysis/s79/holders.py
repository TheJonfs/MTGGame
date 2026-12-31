import json,re,glob,math,sys
base=sys.argv[1]
def rd(t):
    R={}
    for f in sorted(glob.glob(f'analysis/s79/g/{t}/rr_*.json')):
        k=f.split('-')[-1][:-5]; M={}
        for g in json.load(open(f))['results']: M.setdefault((g['a'],g['b'],g['match']),[]).append(1 if g['winner']==('a' if g['a']==k else 'b') else -1 if g['winner']!='draw' else 0)
        R[k]={m:(1. if sum(v)>0 else .5 if sum(v)==0 else 0.) for m,v in M.items()}
    return R
for t in sys.argv[1:]:
    print('##',t); atk=[0]*5
    for f in sorted(glob.glob(f'analysis/s79/g/{t}/*.md')):
        s=open(f).read(); x=re.search(r'\| \*\*all\*\* \| (\d+) \| (\d+) \([^|]*\| (\d+) \([^|]*\| (\d+) \| (\d+) \| (\d+)',s.split('## Attacks into open flash')[1]); c=re.search(r'\| \*\*all\*\* \| \d+ \| \d+ \| (\d+) \([^|]*\| \d+ \([^|]*\| (\d+)',s)
        v=list(map(int,x.groups())); atk=[a+b for a,b in zip(atk,[v[0],v[1],v[2],v[4],v[5]])]; print(f"  {f.split('/')[-1][:-3]:28} attacks {v[0]} had it {v[1]} took {v[2]} lost in those {v[4]} to the new body {v[5]} | casts into counter mana {c[1]} countered {c[2]}")
    print('  ALL attacks, had, took, lost, to the body',atk)
    A,B=rd(base),rd(t); D=[]
    for k in B:
        d=[B[k][m]-A[k][m] for m in A[k]]; D+=d; print(f"  {k} {100*sum(A[k].values())/len(A[k]):.1f} -> {100*sum(B[k].values())/len(B[k]):.1f}",end=';')
    m=sum(D)/len(D); print(f"\n  matches {100*m:+.1f} ± {196*math.sqrt(sum((z-m)**2 for z in D)/len(D)/len(D)):.1f} over {len(D)}")
