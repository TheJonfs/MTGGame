import re,glob,sys
exec(open('analysis/s79/holders.py').read().split("for t in sys.argv[1:]:")[0])
A=rd(base)
for t in sys.argv[1:]:
    c=[0]*8
    for f in sorted(glob.glob(f'analysis/s79/g/{t}/*.md')):
        s=open(f).read(); x=re.search(r'\| \*\*all\*\* \| \d+ \| (\d+) \| (\d+) \([^|]*\| \d+ \([^|]*\| (\d+)',s); y=re.search(r'\| \*\*all\*\* \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+)',s.split('## The countered casts')[1])
        for i,v in enumerate([int(x[1]),int(x[2]),int(x[3]),int(y[3]),int(y[4]),int(y[5]),int(y[6])]): c[i]+=v
    B=rd(t); D=[B[k][m]-A[k][m] for k in A for m in A[k]]; m=sum(D)/len(D)
    print(f"{t:8} own-turn casts {c[0]} into counter mana {c[1]} ({100*c[1]/c[0]:.0f}%) countered {c[2]} ({100*c[2]/c[1]:.1f}%) | lesser first {100*c[3]/c[1]:.1f} bait {100*c[4]/c[1]:.1f} wait {100*c[5]/c[1]:.1f} none {100*c[6]/c[1]:.1f} | the holders' matches {100*m:+.1f} ± {196*math.sqrt(sum((z-m)**2 for z in D)/len(D)/len(D)):.1f}",{k:f"{100*sum(A[k].values())/len(A[k]):.0f}->{100*sum(B[k].values())/len(B[k]):.0f}" for k in A})
