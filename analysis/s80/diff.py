"""Turn swaps on registered lists into mk.mts's drafts: diff.py <format> <swaps.txt> > drafts.txt ; a line: tag | list key or an earlier tag | -a -3 b … | +c +2 d …"""
import json,sys,re
J=json.load(open(f'data/convocation/formats/{sys.argv[1]}/lists.json')); B={l['key']:{c['cardId']:c['count'] for c in l['decklist']} for l in J['lists']}
def cards(s):
    r=[]; 
    for x in s.split(','):
        x=x.strip()
        if x: m=re.match(r'(\d+) (\w+)$',x); r.append((m[2],int(m[1])) if m else (x,1))
    return r
for line in open(sys.argv[2]):
    if not line.strip() or line[0]=='#': continue
    t,b,o,i=[x.strip() for x in line.split('|')]; d=dict(B[b]); O=cards(o);I=cards(i)
    for c,n in O:
        if d.get(c,0)<n: sys.exit(f'{t}: holds {d.get(c,0)} {c}')
        d[c]-=n
    for c,n in I: d[c]=d.get(c,0)+n
    B[t]=d; print(t,'|',', '.join(f'{n} {c}' for c,n in d.items() if n>0)); print(t,'out',sum(n for _,n in O),'in',sum(n for _,n in I),'total',sum(d.values()),file=sys.stderr)
