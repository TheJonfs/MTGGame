import re,glob
G=[open(f).read() for f in sorted(glob.glob('games2/g*.txt'))]+[open(f).read() for f in sorted(glob.glob('games3/g*.txt'))[2:]]
R=[]
for t in G:
    h=t.split('\n')[0]; m=re.search(r'(round|bracket) r(\d+) g(\d) vs (.*?) \(hearthspire:(\w+)\).*"winner":(\d).*start P(\d)',h)
    cast=re.findall(r'P0 castSpell ([A-Z][^,\n]*?)(?:,|\s\s|$)',t,re.M); crack=len(re.findall(r'P0 activateAbility Order Druid',t)); fetch=[]
    for x in re.finditer(r'P0 activateAbility Order Druid.*?P0 searchPick ([^\n]*)',t,re.S): fetch.append(x[1].strip())
    # most lands in play at the start of our turn 6 (turn 11/12) ; stuck count
    lands=[]
    for x in re.finditer(r'== TURN (\d+) \(active P(\d)\).*?\n   P0: (.*)\n',t):
        if x[2]=='0':
            n=0
            for c in x[3].split(', '):
                k=int((re.match(r'(\d+)x ',c) or [0,1])[1]); c=re.sub(r'^\d+x |\(T\)|\[.*','',c)
                if c in('Swamp','Mountain','Forest','Badlands','Bayou','Taiga','Blood Crypt','Overgrown Tomb','Stomping Ground','Burnfallow','Cairnbrand','Nightbower'): n+=k
            lands.append(n)
    R.append(dict(ph=m[1][0],r=int(m[2]),g=int(m[3])+1,opp=m[5],win=m[6]=='0',play=m[7]=='0',cast=set(cast),n=cast,crack=crack,fetch=fetch,lands=lands,mull=len(re.findall('P0 mulligan',t))))
wl=lambda v:f"{sum(x['win'] for x in v)}-{sum(not x['win'] for x in v)}"
print(len(R),'games',wl(R)); print('on the play',wl([x for x in R if x['play']]),'on the draw',wl([x for x in R if not x['play']]))
print('game one',wl([x for x in R if x['g']==1]),'later',wl([x for x in R if x['g']>1]))
for g1 in(1,0): print('  g1' if g1 else '  later',{p:wl([x for x in R if (x['g']==1)==bool(g1) and x['play']==p]) for p in(True,False)})
for o in sorted({x['opp'] for x in R}): print(o,wl([x for x in R if x['opp']==o]),end='; ')
print('\nlosses:',[(x['ph'],x['r'],x['g'],x['opp'],'lands by our turn 5,6,7,8',x['lands'][5:9],'mull',x['mull']) for x in R if not x['win']])
lt=lambda x:len(x['lands'])>6 and x['lands'][6]<=4
print('4 lands or fewer starting our 7th turn:',wl([x for x in R if lt(x)]),' more:',wl([x for x in R if len(x['lands'])>6 and not lt(x)]))
print('mulligans',wl([x for x in R if x['mull']]))
C=sorted({c for x in R for c in x['cast']},key=lambda c:-sum(c in x['cast'] for x in R))
print('; '.join(f"{c} {wl([x for x in R if c in x['cast']])}" for c in C))
print('druid games cast',sum('Order Druid' in x['cast'] for x in R),'cracks',sum(x['crack'] for x in R),'games cracked',wl([x for x in R if x['crack']]))
from collections import Counter; print(Counter(f for x in R for f in x['fetch'])); 
for f in {f for x in R for f in x['fetch']}: print(f,wl([x for x in R if f in x['fetch']]),end='; ')
