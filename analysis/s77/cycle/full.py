"""The full cards in real lists. Usage: full.py [folder] — the change is paired by deal."""
import json,glob,math,collections,sys,os
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),sys.argv[1] if len(sys.argv)>1 else 'full')
for tag in ["W-mono","W-two","B-mono","B-two","U-mono","U-two","R-goblins","R-spells","R-two","G-auras","G-wurms","G-two"]:
    fs=sorted(glob.glob(f'{D}/{tag}_?.json'))
    if not fs: continue
    o,n,c,t=[],[],collections.Counter(),collections.Counter()
    for f in fs: x=json.load(open(f)); o+=x['old']['wins']; n+=x['new']['wins']; c.update(x['new']['c']); t.update(x['new']['thrown'])
    d=[b-a for a,b in zip(o,n)]; N=len(d); m=sum(d)/N; se=math.sqrt(sum((v-m)**2 for v in d)/(N-1)/N); g=lambda k:c[k]/max(1,c['cast'])
    print(f"{tag:10} {100*sum(o)/N:5.1f} -> {100*sum(n)/N:5.1f}  {100*m:+5.1f} ± {196*se:.1f} (n {N}) | cast {c['cast']/N:.2f}/game, turn {g('castTurn'):.1f}, at 4+ basics {100*g('castFull'):.0f}%, 2+ {100*g('castTwo'):.0f}% | its turns at full size {100*c['turnsFull']/max(1,c['turnsOut']):.0f}% | per cast: attacks {g('attacks'):.2f} blocks {g('blocks'):.2f} triggers {g('triggers'):.2f} pumps {g('pumps'):.2f} | won when cast {100*c['castGameWins']/max(1,c['castGames']):.0f}%")
    if tag[0]=='R': print('           ',{k:v for k,v in c.items() if 'pump@' in k or 'swing' in k or 'Left' in k or 'left' in k or 'LETHAL' in k})
    if t: print('           ',dict(t.most_common(16)))
