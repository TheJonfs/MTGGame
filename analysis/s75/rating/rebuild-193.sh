#!/bin/zsh
# S75 (after the brief; Chris, 2026-12-11): the card rating's four runs on pilot 193, built as a CANDIDATE
# (data/convocation/card-rating-p193.json and its report). Nothing live is written: no Peasant --write, no adoption.
# The post-S72 shapes and seeds, renamed for the pilot (analysis/s73/rating/rebuild-177.sh is the pattern).
cd /Users/christopherjones/MTGGame
LOG=analysis/s75/rating/rebuild-193.log; : > $LOG
job() { local name=$1 n=$2; shift 2; local pids=()
  for i in $(seq 0 $((n-1))); do "$@" --shard $i/$n --out analysis/runs/${name}_shard$i.json > analysis/runs/${name}_shard$i.log 2>&1 & pids+=($!); done
  wait $pids; echo "$(date +%T) $name done ($(ls analysis/runs/${name}_shard*.json 2>/dev/null | wc -l | tr -d ' ')/$n shards)" >> $LOG }
job authored193 9 pnpm -s rating:run --offsets 20 --games 6 --seed 47
job sealed193 6 pnpm -s sealed-sim --pools 200 --games 10 --opponents 20 --seed 176 --set plane --recipe classic
job noise193 6 pnpm -s sealed-sim --pools 200 --games 10 --opponents 20 --seed 17601 --set plane --recipe classic --noise 0.4
job draft193 9 pnpm -s draft-cards --pods 300 --games 4 --seed 176 --set plane --recipe classic
pnpm -s rating:build analysis/runs/authored193_shard?.json --prefixes sealed193,noise193 --limited sealed193,noise193,draft193 --candidate p193 > analysis/s75/rating/build-193.log 2>&1
echo "$(date +%T) build exit $?" >> $LOG
echo "$(date +%T) ALLDONE" >> $LOG
