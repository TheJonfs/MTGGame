#!/bin/zsh
# S80 Part 3: card-rating v1.9 — the whole rebuild on pilot 213, the four gates on built lists. The S78 runs, same shapes and seeds, renamed.
cd /Users/christopherjones/MTGGame
LOG=analysis/s80/rating/rebuild-213.log; : > $LOG
pnpm -s rating:format --format peasant --write > analysis/s80/rating/peasant-213.log 2>&1
grep -q "^written:" analysis/s80/rating/peasant-213.log || { echo "peasant failed" >> $LOG; exit 1; }
echo "$(date +%T) peasant written" >> $LOG
job() { local name=$1 n=$2; shift 2; local pids=()
  for i in $(seq 0 $((n-1))); do "$@" --shard $i/$n --out analysis/runs/${name}_shard$i.json > analysis/runs/${name}_shard$i.log 2>&1 & pids+=($!); done
  wait $pids; echo "$(date +%T) $name done ($(ls analysis/runs/${name}_shard*.json 2>/dev/null | wc -l | tr -d ' ')/$n shards)" >> $LOG }
job authored213 9 pnpm -s rating:run --offsets 20 --games 6 --seed 47
job sealed213 9 pnpm -s sealed-sim --pools 200 --games 10 --opponents 20 --seed 176 --set plane --recipe classic
job noise213 9 pnpm -s sealed-sim --pools 200 --games 10 --opponents 20 --seed 17601 --set plane --recipe classic --noise 0.4
job draft213 9 pnpm -s draft-cards --pods 300 --games 4 --seed 176 --set plane --recipe classic
pnpm -s rating:build analysis/runs/authored213_shard?.json --prefixes sealed213,noise213 --limited sealed213,noise213,draft213 --candidate p213 > analysis/s80/rating/build-213.log 2>&1
echo "$(date +%T) build exit $?" >> $LOG
echo "$(date +%T) ALLDONE" >> $LOG
