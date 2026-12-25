"""Tables of record: 0458722d (pilot 199) against the working tree (pilot 209). Usage: python3 compare.py"""
import json,subprocess,math,os
root='data/convocation/formats'
F="hearthspire burnfallow nightbower volmaw open peasant naya esper mardu grixis jund jeskai sultai abzan temur bant bodies nothing-dear nothing-sudden".split()
rows=[]
for f in F:
    p=f'{root}/{f}/matches.json'
    new=json.load(open(p)); old=json.loads(subprocess.check_output(['git','show',f'0458722d:{p}']))
    a,b=old['byList'],new['byList']
    if set(a)!=set(b): print('LISTS DIFFER',f,set(a)^set(b))
    ra=sorted(a,key=lambda k:-a[k]['matches']); rb=sorted(b,key=lambda k:-b[k]['matches'])
    d=[]
    for k in b:
        if k not in a: continue
        se=math.sqrt(sum(x['matches']*(100-x['matches'])/x['n'] for x in (a[k],b[k])))
        dd=b[k]['matches']-a[k]['matches']; d.append(dd); rows.append((dd/se,dd,f,k,a[k]['matches'],b[k]['matches'],ra.index(k)+1,rb.index(k)+1,b[k]['n']))
    print(f"{f:15} n={len(b):2} meanabs={sum(map(abs,d))/len(d):.1f} top3 old:",', '.join(f"{k} {a[k]['matches']}" for k in ra[:3]),'| new:',', '.join(f"{k} {b[k]['matches']}" for k in rb[:3]), '' if ra[0]==rb[0] else '  *LEADER CHANGED*')
rows.sort(key=lambda r:-abs(r[0]))
zs=[r[0] for r in rows]
print(len(rows),'rows; |z|>2:',sum(abs(z)>2 for z in zs),' |z|>3:',sum(abs(z)>3 for z in zs))
for r in rows[:30]: print('z%+.1f %+.1f %s/%s %s -> %s rank %d->%d n=%d'%r)
