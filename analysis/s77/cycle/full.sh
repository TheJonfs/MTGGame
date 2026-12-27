#!/bin/zsh
# full.sh games-per-shard-per-arm [config filter] [out folder] — eight shards, from the repo root
cd ${0:A:h}/../../..; D=analysis/s77/cycle/${3:-full}; mkdir -p $D; M=packages/world/src/_full.mts; cp analysis/s77/cycle/full.mts.txt $M
for i in 0 1 2 3 4 5 6 7; do npx tsx $M $i $1 $D "$2" > $D/$i.log 2>&1 & done; wait
rm -f $M; cat $D/?.log
