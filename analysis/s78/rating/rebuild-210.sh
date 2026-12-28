#!/bin/zsh
# S78 Part 1: card-rating v1.8 — the whole rebuild on pilot 210, Mono-Blue registered in Grixis. Peasant first, then the four runs (the post-S72 shapes and seeds, renamed).
cd /Users/christopherjones/MTGGame
LOG=analysis/s78/rating/rebuild-210.log; : > $LOG
pnpm -s rating:format --format peasant --write > analysis/s78/rating/peasant-210.log 2>&1
grep -q "^written:" analysis/s78/rating/peasant-210.log || { echo "peasant failed" >> $LOG; exit 1; }
echo "$(date +%T) peasant written" >> $LOG
job() { local name=$1 n=$2; shift 2; local pids=()
  for i in $(seq 0 $((n-1))); do "$@" --shard $i/$n --out analysis/runs/${name}_shard$i.json > analysis/runs/${name}_shard$i.log 2>&1 & pids+=($!); done
  wait $pids; echo "$(date +%T) $name done ($(ls analysis/runs/${name}_shard*.json 2>/dev/null | wc -l | tr -d ' ')/$n shards)" >> $LOG }
job authored210 9 pnpm -s rating:run --offsets 20 --games 6 --seed 47
job sealed210 6 pnpm -s sealed-sim --pools 200 --games 10 --opponents 20 --seed 176 --set plane --recipe classic
job noise210 6 pnpm -s sealed-sim --pools 200 --games 10 --opponents 20 --seed 17601 --set plane --recipe classic --noise 0.4
job draft210 9 pnpm -s draft-cards --pods 300 --games 4 --seed 176 --set plane --recipe classic
pnpm -s rating:build analysis/runs/authored210_shard?.json --prefixes sealed210,noise210 --limited sealed210,noise210,draft210 --candidate p210 > analysis/s78/rating/build-210.log 2>&1
echo "$(date +%T) build exit $?" >> $LOG
echo "$(date +%T) ALLDONE" >> $LOG
