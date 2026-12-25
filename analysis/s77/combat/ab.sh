#!/bin/zsh
# ab.sh tag deals-per-shard off-for-old [off-for-both] [weights a,m,c] — eight shards; run from the repo root
D=analysis/s77/combat; cp $D/ab.mts.txt packages/world/src/_ab.mts
for i in 0 1 2 3 4 5 6 7; do npx tsx packages/world/src/_ab.mts $i/8 $2 $3 ${4:--} ${5:--} $D/ab-$1_$i.json > $D/ab-$1_$i.log 2>&1 & done; wait
rm packages/world/src/_ab.mts; cat $D/ab-$1_?.log; python3 $D/ab.py $1
