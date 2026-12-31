"""S80: put the built lists that clear the bar into a gate's field: register.py <format> <dir with d/ and r/> <kind+n> <picks.json> ; picks: key -> [tag, what changed]"""
import json,math,sys
f,W,kind,pk=sys.argv[1:5]; P=f'data/convocation/formats/{f}/lists.json'; raw=open(P).read(); d=json.loads(raw); act=[l['key'] for l in d['lists'] if l['key'] not in (d.get('archived') or {})]
def m(t,k,o,s):
    M={}
    for g in json.load(open(f'{W}/r/{t}_{o}_{kind}_{s}.json'))['results']: M.setdefault(g['match'],[]).append(0 if g['winner']=='draw' else 1 if g['winner']==('a' if g['a']==k else 'b') else -1)
    return {i:(1. if sum(v)>0 else .5 if sum(v)==0 else 0.) for i,v in M.items()}
for k,(t,what) in json.load(open(pk)).items():
    D=[];a=[];b=[]
    for o in act:
        if o==k: continue
        for s in('91','173'):
            x,y=m(k+'-base',k,o,s),m(t,k,o,s); D+=[y[i]-x[i] for i in x]; a+=x.values(); b+=y.values()
    u=100*sum(D)/len(D); c=196*math.sqrt(sum((z-u/100)**2 for z in D))/len(D); A,B=100*sum(a)/len(a),100*sum(b)/len(b); ok=u>=2 and u-c>0
    print(f"{k}: {t} {A:.1f} to {B:.1f}, {u:+.1f} ± {c:.1f} (n {len(D)}) {'ADOPTED' if ok else 'below the bar: the list stays'}",flush=True)
    if not ok: continue
    l=[x for x in d['lists'] if x['key']==k][0]; l['decklist']=json.load(open(f'{W}/d/{t}.json')); l['sideboard']=json.load(open(f'{W}/d/{t}.side.json')); l['poolAt']=340
    l['source']=f"S80 (rebuilt for the gate, 2026-12-30): {what}. {A:.1f} to {B:.1f} in matches against the seeded field ({u:+.1f} ± {c:.1f}, two seeds). The fifteen is the field builder's. Before it: "+l['source']
    if d['guides'].pop(k,None) is not None: print('  its old guide dropped')
    if k in d['guidesOnly']: d['guidesOnly'].remove(k)
open(P,'w').write(json.dumps(d,indent=1,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
