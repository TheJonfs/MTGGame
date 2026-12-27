#!/bin/zsh
# price.sh deals-per-shard size "arm,arm,…" — eight shards, from the repo root
cd ${0:A:h}/../../..; D=${PD:-analysis/s77/cycle/price}; M=packages/world/src/_price.mts; [[ -f $M ]] || cp analysis/s77/cycle/price.mts.txt $M
for i in 0 1 2 3 4 5 6 7; do npx tsx $M $i $1 $2 "$3" $D > $D/$i.log 2>&1 & done; wait
rm -f $M; cat $D/?.log
