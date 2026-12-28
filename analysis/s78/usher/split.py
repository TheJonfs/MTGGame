import json,math
from collections import Counter,defaultdict
for m in ('marducontrol','lumenclio'):
    R=[json.loads(l) for l in open(f'analysis/s78/usher/rows-{m}.jsonl')]; W=[r for r in R if r['won']]; n=len(W)
    def k(r):
        f=r['fin']
        if r['reason']=='DECKED': return 'decked'
        if f['ret']>=1 and f['drain']>0: return 'chain'
        if f['drain']>0: return 'usher drain finishes, no chain'
        if r['ushers'] or r['ret']: return 'usher seen, combat/burn finish'
        return 'no usher'
    C=Counter(map(k,W)); print(m,'games',len(R),'wins',n,f'{100*n/len(R):.1f}%')
    for a,b in C.most_common(): p=b/n; x=[r for r in W if k(r)==a]; print(f'  {a}: {b} {100*p:.1f}% ±{196*math.sqrt(p*(1-p)/n):.1f} mean turn {sum(r["turn"] for r in x)/b:.1f}, opp life at start of last turn {sum(r["fin"]["start"] for r in x)/b:.1f}, >=10 life: {sum(r["fin"]["start"]>=10 for r in x)}, never damaged:{sum(r["dmg"]==0 for r in x)}')
    ch=[r for r in R if any((r['maxRet']>=1,))]; print('  games with any Usher returned',len(ch),'won',sum(r['won'] for r in ch)); print('  chain lengths',sorted(Counter(r['fin']['ret'] for r in W if k(r)=='chain').items()))
    g1=[r for r in W if r['game']==0]; l=[r for r in W if r['game']>0]; print('  chain share g1 %.1f later %.1f'%(100*sum(k(r)=='chain' for r in g1)/len(g1),100*sum(k(r)=='chain' for r in l)/len(l)))
    noc=[r for r in R if not(r['won'] and k(r)=='chain')]; print('  win rate of games without a chain finish %.1f'%(100*sum(r['won'] for r in noc)/len(noc)))
    cast=[r for r in R if r['ushers']]; print('  usher cast in',len(cast),'win pct then %.1f'%(100*sum(r['won'] for r in cast)/len(cast)),'; ushers 2+ cast',sum(r['ushers']>1 for r in R), '; chain|cast %.1f'%(100*sum(r['won'] and k(r)=='chain' for r in cast)/len(cast)))
    o=defaultdict(lambda:[0,0]); 
    for r in W: o[r['opp']][0]+=1; o[r['opp']][1]+=k(r)=='chain'
    print('  by opp',', '.join(f'{a} {b[1]}/{b[0]}={100*b[1]/b[0]:.0f}%' for a,b in sorted(o.items(),key=lambda x:-x[1][1]/x[1][0])))
