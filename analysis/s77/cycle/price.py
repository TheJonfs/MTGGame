"""Win share of each arm against the plain body of its size; 50 is even. Usage: price.py [folder]"""
import json,glob,math,collections,sys,os
X=collections.defaultdict(list)
for f in sorted(glob.glob(os.path.dirname(os.path.abspath(__file__))+'/'+(sys.argv[1] if len(sys.argv)>1 else 'price')+'/*_?.json')):
    s,a,_=os.path.basename(f).rsplit('_',1)[0].split('_',1)+['']; X[(s.replace('-','/'),a)]+=json.load(open(f))
R=[]
for (s,a),v in X.items():
    n=len(v); m=sum(v)/n; sd=math.sqrt(sum((x-m)**2 for x in v)/(n-1)); R.append((s,100*m-50,196*sd/math.sqrt(n),a,n))
for s,m,e,a,n in sorted(R,key=lambda r:(r[0],-r[1])): print(f"{s} {a:28}{m:+6.2f} ± {e:.2f}  ({n} deals)")
