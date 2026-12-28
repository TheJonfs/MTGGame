#!/bin/zsh
# S78 (v1.8): forced inclusion for the 42 two-colour-or-less cards the pilot-210 Limited runs saw under 100 times, and the fourteen newest cards.
# v1.7's evidence per card: 620 pools with ten decks a card seeded, 1090 pods with seat 0 seeded. The eight three-colour legends are left at their tier's mean.
cd /Users/christopherjones/MTGGame
SKIP='the_bailiff|the_dredger|the_fordkeeper|the_reaper|the_reeve|the_stoker|the_unwinder|the_usher'
OWED=$(pnpm -s rating:forced --list | sed -n 's/^--force //p' | tr ',' '\n' | grep -vE "^($SKIP)$")
NEW="alpha_of_the_forests brainsurge clique_caller cloudshift frontier_outpost king_of_the_plains lord_of_the_swamps master_of_the_islands merfolk_looter phyrexian_reclamation primal_of_the_mountains snap undead_gargantuan wash_out"
F=$(printf '%s\n' ${=OWED} ${=NEW} | sort -u | paste -sd, -)
LOG=analysis/s78/rating/forced-run-210.log; echo "$F" > $LOG
job() { local name=$1 n=$2; shift 2; local pids=()
  for i in $(seq 0 $((n-1))); do "$@" --shard $i/$n --out analysis/runs/${name}_shard$i.json > analysis/runs/${name}_shard$i.log 2>&1 & pids+=($!); done
  wait $pids; echo "$(date +%T) $name done ($(ls analysis/runs/${name}_shard*.json 2>/dev/null | wc -l | tr -d ' ')/$n shards)" >> $LOG }
job forced210 9 pnpm -s sealed-sim --pools 620 --games 10 --opponents 20 --seed 21073 --set plane --recipe classic --force $F --force-decks 10
job fdraft210 9 pnpm -s draft-cards --pods 1090 --games 4 --seed 21073 --set plane --recipe classic --force $F
echo "$(date +%T) ALLDONE" >> $LOG
