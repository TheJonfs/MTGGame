import json,glob,sys
R=[json.load(open(f)) for f in sorted(glob.glob(sys.argv[1] if len(sys.argv)>1 else 'analysis/s79/cal_*.json'))]
pc=lambda x:f"{100*x:.0f}"
def line(n,v): m=len(v); print(f"{n:24} n {m:5} said {pc(sum(r['p'] for r in v)/m):>3}  held {pc(sum(r['held'] for r in v)/m):>3}  came {pc(sum(r['came'] for r in v)/m):>3}  came of held {pc(sum(r['came'] and r['held'] for r in v)/max(1,sum(r['held'] for r in v))):>3} | flash said {pc(sum(r['pf'] for r in v)/m)} held {pc(sum(r['flash'] for r in v)/m)}")
A=[r for x in R for r in x['rows']]; print('own-turn casts',sum(x['own'] for x in R),'into counter mana',len(A))
for x in R: line(x['holder'],x['rows'])
line('ALL',A)
print('by what it said')
for lo in range(0,100,10):
    v=[r for r in A if lo<=100*r['p']<lo+10 or (lo==90 and r['p']==1)]
    if len(v)>30: line(f'{lo}-{lo+10}',v)
print('by hand')
for h in range(0,9):
    v=[r for r in A if r['hand']==h]
    if len(v)>30: line(f'hand {h}',v)
print('creature / not'); line('creature',[r for r in A if r['creature']]); line('other',[r for r in A if not r['creature']])
print('by turn')
for a,b in((1,6),(7,10),(11,16),(17,99)): line(f'turns {a}-{b}',[r for r in A if a<=r['turn']<=b])
