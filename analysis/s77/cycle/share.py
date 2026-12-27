"""What the longer ability is worth in real lists: the card against itself without it, paired by deal. share.py full-folder plain-folder tags…"""
import json,glob,math,sys,os
D=os.path.dirname(os.path.abspath(__file__)); a,b=sys.argv[1:3]
for t in sys.argv[3:]:
    d=[]
    for i in range(8):
        x=json.load(open(f'{D}/{a}/{t}_{i}.json'))['new']['wins']; y=json.load(open(f'{D}/{b}/{t}_{i}.json'))['new']['wins']; d+=[p-q for p,q in zip(x,y)]
    n=len(d); m=sum(d)/n; se=math.sqrt(sum((v-m)**2 for v in d)/(n-1)/n); print(f"{t:10} the ability adds {100*m:+.1f} ± {196*se:.1f} (n {n})")
