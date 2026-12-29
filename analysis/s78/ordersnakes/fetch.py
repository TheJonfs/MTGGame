import json,glob,math,sys,collections
R=[r for f in glob.glob('analysis/s78/ordersnakes/f/ft2_*_*.json') for r in json.load(open(f))]
print(len(R),'positions; AI default',collections.Counter(r['dflt'] for r in R).most_common(4),'turns',sorted(collections.Counter(r['turn'] for r in R).items()))
T=list(R[0]['r']); CM={'countersnake','mill','reeve','hydrorock','abyssalume','silt'}
def m(v): a=sum(v)/len(v); return 100*a,196*math.sqrt(sum((x-a)**2 for x in v)/max(1,len(v)-1)/len(v))
for n,S in (('all',R),('turn<=6',[r for r in R if r['turn']<=6]),('Control Magic lists',[r for r in R if r['o'] in CM]),('other lists',[r for r in R if r['o'] not in CM]),('foe 0-1 creatures',[r for r in R if r['foe']<=1]),('foe 2+ creatures',[r for r in R if r['foe']>1])):
  print(f'\n{n}: {len(S)}')
  if len(S)<20: continue
  for t in T:
    a=m([r['r'][t][0] for r in S]); d=m([r['r'][t][0]-r['r']['rampaging_baloths'][0] for r in S]); w=[r['r'][t][1] for r in S if r['r'][t][0]==1]
    print(f'  {t:20} {a[0]:5.1f}  vs Baloths {d[0]:+5.1f} ± {d[1]:.1f}   winning turn {sum(w)/max(1,len(w)):.1f}')
