#!/bin/zsh
# S78 Part 1 — S74's seven-list sideboard worklist re-read on card-rating v1.8 (pilot 210, seed 91, 60 matches a pairing):
# each list boarding as it does (base) and never boarding (--unboarded). Read by SIDE_DIR=analysis/s78/side python3 analysis/s78/side-read.py
cd /Users/christopherjones/MTGGame; D=analysis/s78/side/rr; mkdir -p $D
for r in abzan:abzantokens naya:warband jund:ashen nothing-dear:tally jund:wurmspeaker mardu:brremoval peasant:naya; do
  f=${r%%:*}; l=${r#*:}; pids=()
  for i in 0 1 2 3 4; do pnpm -s open:rr --format $f --only $l --matches 60 --seed 91 --shard $i/5 --out $D/$f-$l-base_$i.json > $D/$f-$l-base_$i.log 2>&1 & pids+=($!)
    pnpm -s open:rr --format $f --only $l --matches 60 --seed 91 --unboarded $l --shard $i/5 --out $D/$f-$l-unb_$i.json > $D/$f-$l-unb_$i.log 2>&1 & pids+=($!); done
  wait $pids; echo "$(date +%T) $f $l done"
done
echo SIDE-DONE
