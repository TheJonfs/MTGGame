"""How often the Usher lists beat AltCorona and Corona by the chain (as analysis/s78/usher classifies it): 150 matches a pairing, seed 173."""
import subprocess,json,os,tempfile
T=tempfile.mkdtemp(); jobs=[(u,m) for u in ('marducontrol','lumenclio') for m in ('altcorona','corona')]
def sh(j):
    u,m=j; f=f'{T}/{u}-{m}.json'
    return subprocess.Popen(f'pnpm -s open:rr --format nothing-weak --only {m} --vs {u} --matches 150 --seed 173 --save-games {f} --out {T}/o-{u}-{m}.json >/dev/null 2>&1 && npx tsx analysis/s78/usher/read.mts {u} {f} > {T}/{u}-{m}.jsonl',shell=True)
P=[sh(j) for j in jobs]; assert not any(p.wait() for p in P)
for u,m in jobs:
    R=[json.loads(l) for l in open(f'{T}/{u}-{m}.jsonl')]; W=[r for r in R if r['won']]; assert all(r['ok'] for r in R)
    ch=[r for r in W if r['fin']['ret']>=1 and r['fin']['drain']>0]; print(f"{u:13} v {m:10} games {len(R)} won {len(W)} ({100*len(W)/len(R):.0f}%)  by chain {len(ch)} ({100*len(ch)/len(W):.0f}% of wins)  Usher cast in {sum(r['ushers']>0 for r in R)}, won {100*sum(r['ushers']>0 and r['won'] for r in R)/max(1,sum(r['ushers']>0 for r in R)):.0f}% of those  a return in {sum(r['ret']>0 for r in R)}")
