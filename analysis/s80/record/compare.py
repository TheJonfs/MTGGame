import json
F=json.load(open('analysis/s80/record/fields.json')); al=[]
for f in F:
    a=json.load(open(f'analysis/s80/record/{f}-matches-before.json'))['byList']; b=json.load(open(f'data/convocation/formats/{f}/matches.json'))['byList']
    assert set(b)==set(F[f]); v=lambda T,k:T.get(k,{}).get('matches'); o=sorted(b,key=lambda k:-v(b,k)); oa=sorted((k for k in a if k in b),key=lambda k:-v(a,k))
    mv=sorted([(v(b,k)-v(a,k),k) for k in b if k in a],key=lambda x:-abs(x[0])); al+=[(abs(d),f,k,d) for d,k in mv]
    print(f"{f:15} "+', '.join(f"{k} {v(b,k)} ({v(a,k)})" for k in o[:4])+f" | last {o[-1]} {v(b,o[-1])} | led by {oa[0]}{'' if oa[0]==o[0] else '  ** NEW LEADER'} | moved 3+: "+', '.join(f'{k} {d:+.1f}' for d,k in mv if abs(d)>=3))
    over=[k for k in o if v(b,k)>65]; gap=v(b,o[0])-v(b,o[1]); print('   over 65:',over,' gap',round(gap,1))
al.sort(reverse=True); print(len(al),'mean |move|',round(sum(x[0] for x in al)/len(al),2),'top',[(f,k,round(d,1)) for _,f,k,d in al[:12]])
