"""Rows of every registered list playing Young Pyromancer or Guttersnipe, pilot 199 -> 209."""
import json,subprocess,re
fmt='open'; ids=[]
for l in open('packages/sim/src/open-decks.ts'):
    m=re.match(r'^  "?([a-z-]+)"?: \{\s*$',l)
    if m: fmt=m[1]
    k=re.match(r'^\s+"?(\w+)"?: \{ key: "(\w+)", name: "([^"]*)"',l)
    if k and re.search(r'"(young_pyromancer|guttersnipe)", (\d)',l):
        ids.append((fmt,k[2],k[3],re.findall(r'"(young_pyromancer|guttersnipe)", (\d)',l)))
t=[]
for f,k,n,c in ids:
    p=f'data/convocation/formats/{f}/matches.json'
    try: b=json.load(open(p))['byList'].get(k); a=json.loads(subprocess.check_output(['git','show','0458722d:'+p],stderr=subprocess.DEVNULL))['byList'].get(k)
    except Exception as e: print(f,k,'no table'); continue
    if not a or not b: print(f,k,n,'not in table'); continue
    d=b['matches']-a['matches']; t.append(d); print(f"{f:14}{k:14}{n:26}{a['matches']} -> {b['matches']} ({d:+.1f}) g1 {a['gameOne']} -> {b['gameOne']} n={b['n']} {c}")
print(len(t),'lists, mean %+.2f'%(sum(t)/len(t)))
