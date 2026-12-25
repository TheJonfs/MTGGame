import json,sys,collections
R=[];g=0
for f in sys.argv[1:]:
    d=json.load(open(f)); R+=d['rows']; g+=d['games']
print('games',g,'attacks',len(R))
f=[r for r in R if r['naiveKill'] and not r['realKill']]
print('attacks priced as a win that a chump stops:',len(f),'| of them the full attack would have won through any block the pilot makes:',sum(1 for r in f if r['allKill']))
print('   game over that turn:',sum(r['over'] and r['won'] for r in f),' won in the end:',sum(r['won'] for r in f), ' lost:',sum(not r['won'] for r in f))
m=[r for r in f if r['allKill']]; print('   missed certain wins: not over that turn',sum(not r['over'] for r in m),' and lost in the end',sum(not r['won'] for r in m))
o=[r for r in R if not r['naiveKill'] and not r['realKill'] and r['allKill']]; print('other attacks where all would have won:',len(o))
q=[r for r in R if not r['realKill']]
print('non-winning attacks',len(q))
for lo,hi in [(-99,1),(1,3),(3,5),(5,8),(8,99)]:
    s=[r for r in q if lo<=r['away']-r['home']<hi]
    if s: print(f"  extra return damage {lo}..{hi-1}: n {len(s)}, damage dealt {sum(r['dmg'] for r in s)/len(s):.1f}, win rate {100*sum(r['won'] for r in s)/len(s):.0f}%")
bad=[r for r in q if r['away']-r['home']>=3 and r['away']-r['home']>r['dmg'] and r['took']<=r['lost']]
print('exposes 3+ more than it deals, no creature gained:',len(bad),'by archetype',dict(collections.Counter(r['arch'] for r in bad)),'in games won',sum(r['won'] for r in bad))
