import json,glob,math,sys,collections
def m(v): a=sum(v)/len(v); return 100*a,196*math.sqrt(sum((x-a)**2 for x in v)/max(1,len(v)-1)/len(v))
SEED=sys.argv[1]; ALL=[]
for p in sys.argv[2:]:
  R=[r for f in glob.glob(f'analysis/s78/ordersnakes/f/ft3_{p}_{SEED}_*.json') for r in json.load(open(f))]
  if not R: print(p,'none'); continue
  T=list(R[0]['r']); D=collections.Counter(r['dflt'] for r in R).most_common(1)[0][0]
  print(f"\n{p}: {len(R)} positions, median turn {sorted(r['turn'] for r in R)[len(R)//2]}, AI picks {D}")
  for t in sorted(T,key=lambda t:-sum(r['r'][t][0] for r in R)):
    a=m([r['r'][t][0] for r in R]); d=m([r['r'][t][0]-r['r'][D][0] for r in R]); L=[r for r in R if r['lands']]; N=[r for r in R if not r['lands']]
    print(f"  {t:20} {a[0]:5.1f}  vs AI's {d[0]:+5.1f} ± {d[1]:.1f}   land in hand {m([r['r'][t][0] for r in L])[0] if L else 0:.0f} ({len(L)}) / none {m([r['r'][t][0] for r in N])[0] if N else 0:.0f} ({len(N)})")
  g=[(r['r']['rampaging_baloths'][0] if r['lands'] else r['r'][D][0])-r['r'][D][0] for r in R]; ALL+=g; print("  THE RULE vs AI's %+.1f ± %.1f"%m(g))
print("\nTHE RULE, all lists: %+.1f ± %.1f"%m(ALL), len(ALL))
