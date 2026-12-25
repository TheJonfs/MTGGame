import json,glob,sys,math,collections
for t in sys.argv[1:]:
    X=[x for f in sorted(glob.glob(f'analysis/s77/combat/ab-{t}_?.json')) for x in json.load(open(f))]
    d=[sum(x['win'])/2-.5 for x in X]; n=len(d); m=sum(d)/n; sd=math.sqrt(sum((v-m)**2 for v in d)/(n-1))
    A=collections.defaultdict(list)
    for x in X:
        for w,a in zip(x['win'],x['arch']): A[a].append(w)
    print(f"{t}: rule wins {50+100*m:.2f}% +/- {196*sd/math.sqrt(n):.2f} over {n} deals; deals the rule changed {100*sum(v!=0 for v in d)/n:.1f}% |", ' '.join(f"{a} {100*sum(v)/len(v):.1f} (n{len(v)})" for a,v in sorted(A.items())))
