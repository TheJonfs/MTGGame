#!/bin/zsh
# S74, the first batch (run alone; no source edits or tests while it runs):
#   1. the ladder re-baselined on pilot 187, with the two ADR-204 lists (report only);
#   2. the cast census on pilots 176, 177 and 187 (the 18 fixed lists, 40 game ones a pairing, eight shards);
#   3. Part 4's rows: the ten swaps the eight-card threshold flags, ground in (the list as registered) against ground
#      out (160 matches a pairing, paired, seed 91; trial.sh caches the base arm per list).
# The both-against-neither rows for the two-ground lists reuse the same base arms and run after these are read.
set -u
cd ${0:A:h}/../..
S=analysis/s74; mkdir -p $S/census
echo "$(date +%T) ladder"; pnpm ladder > $S/ladder-187.log 2>&1
for p in 176 177 187; do
  echo "$(date +%T) census $p"
  dir=$([[ $p == 187 ]] && echo packages/agents/src || echo analysis/runs/pilots/pilot$p/packages/agents/src)
  for i in 0 1 2 3 4 5 6 7; do pnpm -s cast-census --pilot $dir --label pilot$p --shard $i/8 --out $S/census/p${p}_$i.json > $S/census/p${p}_$i.log 2>&1 & done; wait
done
pnpm -s cast-census --report $S/census/p177_?.json --against $S/census/p176_?.json --out $S/census/proof-177-to-176.md
pnpm -s cast-census --report $S/census/p177_?.json --against $S/census/p187_?.json --out $S/census/177-to-187.md
export AUDIT_SUFFIX=-s74
for row in "mardu chancel hearthspire plains" "esper tempo volmaw island" "grixis tempo volmaw island" "sultai tempo volmaw island" "sultai mill nightbower swamp" "sultai mill wrackroot island" "abzan abzantokens nightbower swamp" "jeskai warband hearthspire mountain" "mardu warband hearthspire mountain" "naya warband hearthspire mountain"; do
  (( SECONDS > ${BATCH_STOP_AFTER:-4500} )) && { echo "$(date +%T) out of time before ${row}"; continue; }
  set -- ${=row}; echo "$(date +%T) row $1:$2 without $3"
  zsh analysis/s73/trial.sh $1 $2 no-$3 "$3:1:$4" 91 > $S/row-$1-$2-no-$3.txt 2>&1
done
echo "$(date +%T) BATCH1-DONE"
