import json,glob,sys,collections
for f in sys.argv[1:]:
    rs=[]
    for p in sorted(glob.glob(f'rr/{f}-g1_[0-9].json')):
        rs+=json.load(open(p))['results']
    n=len(rs)
    if not n: print(f,'no shards'); continue
    reasons=collections.Counter(r['reason'] for r in rs)
    t=sorted(r['turns'] for r in rs)
    print(f"{f}: games {n}, mean turns {sum(t)/n:.1f}, median {t[n//2]}, p90 {t[int(n*.9)]}, " + ", ".join(f"{k} {100*v/n:.1f}%" for k,v in reasons.most_common()))
