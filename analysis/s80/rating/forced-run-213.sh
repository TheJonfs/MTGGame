#!/bin/zsh
# S80 (v1.9): forced inclusion for every card the pilot-213 Limited runs saw under 500 times, less the ten three-colour legends
# (the builder cannot cast them; the Sower and the Warden were tried in S78 and stayed under 500). Ten Sealed decks and ten pods a card.
cd /Users/christopherjones/MTGGame
SKIP='the_bailiff|the_dredger|the_fordkeeper|the_reaper|the_reeve|the_stoker|the_unwinder|the_usher|the_sower|the_warden'
F=$(sed -n 's/^--force //p' analysis/s80/rating/owed.txt | tr ',' '\n' | grep -vE "^($SKIP)$" | sort -u | paste -sd, -)
N=$(echo $F | tr ',' '\n' | wc -l | tr -d ' ')
LOG=analysis/s80/rating/forced-run-213.log; echo "$N $F" > $LOG
job() { local name=$1 n=$2; shift 2; local pids=()
  for i in $(seq 0 $((n-1))); do "$@" --shard $i/$n --out analysis/runs/${name}_shard$i.json > analysis/runs/${name}_shard$i.log 2>&1 & pids+=($!); done
  wait $pids; echo "$(date +%T) $name done ($(ls analysis/runs/${name}_shard*.json 2>/dev/null | wc -l | tr -d ' ')/$n shards)" >> $LOG }
job forced213 9 pnpm -s sealed-sim --pools $((N*10+60)) --games 10 --opponents 20 --seed 21073 --set plane --recipe classic --force $F --force-decks 10
job fdraft213 9 pnpm -s draft-cards --pods $((N*10)) --games 4 --seed 21073 --set plane --recipe classic --force $F
echo "$(date +%T) ALLDONE" >> $LOG
