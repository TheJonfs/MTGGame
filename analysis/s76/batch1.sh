#!/bin/zsh
# S76, the first batch (run alone; no source edits or tests while it runs). Pilot 195 = books 194 (attacktrigger) and
# 195 (heldanswer), with Hydro Rock's opponent-facing plan (ADR-209).
#   1. the ladder;  2. the cast census against pilot 193;
#   3. Sultai against Hydro Rock in matches (60 a pairing, seed 91, games saved), four arms:
#        base  — both books off, no fair plans (pilot 193's play);  held — book 195 alone;
#        plan  — book 195 and the plan;  all — everything on;
#   4. Sultai's whole table in game ones (100 a pairing), book 195 off against on, paired;
#   5. book 194 on against off for the six lists (200 game ones a pairing, seed 91, paired).
set -u
cd ${0:A:h}/../..
S=analysis/s76
echo "$(date +%T) ladder"; pnpm ladder > $S/ladder-195.log 2>&1
echo "$(date +%T) census"
for i in 0 1 2 3 4 5 6 7; do pnpm -s cast-census --pilot packages/agents/src --label pilot195 --shard $i/8 --out $S/census/p195_$i.json > $S/census/p195_$i.log 2>&1 & done; wait
pnpm -s cast-census --report analysis/s74/census/p193_?.json --against $S/census/p195_?.json --out $S/census/193-to-195.md > $S/census/report.log 2>&1
echo "$(date +%T) hydro rock arms"
arm() { tag=$1; shift; for i in 0 1 2 3 4 5 6 7; do pnpm -s open:rr --format sultai --only hydrorock --matches 60 --seed 91 --shard $i/8 --save-games $S/hr/${tag}_games_$i.json --out $S/hr/${tag}_$i.json "$@" > $S/hr/${tag}_$i.log 2>&1 & done; wait; pnpm -s open:rr --format sultai --matches-report $S/hr/${tag}_?.json --out $S/hr/${tag}-matches.md > $S/hr/${tag}-matches.txt 2>&1; echo "$(date +%T) arm $tag"; }
arm base --off heldanswer,attacktrigger --no-fair-plans
arm held --off attacktrigger --no-fair-plans
arm plan --off attacktrigger
arm all
echo "$(date +%T) sultai game ones"
export OPEN_SCRATCH=$S/books
zsh scripts/open/rr.sh b195-sultai-off 100 --format sultai --seed 91 --off heldanswer
zsh scripts/open/rr.sh b195-sultai-on 100 --format sultai --seed 91
echo "$(date +%T) book 194"
for fl in bant:silt grixis:abyssalume naya:corona temur:drakonyx sultai:hydrorock sultai:reeve; do
  f=${fl%%:*}; l=${fl##*:}
  zsh scripts/open/rr.sh b194-$f-$l-off 200 --format $f --only $l --seed 91 --off attacktrigger --off-for $l
  zsh scripts/open/rr.sh b194-$f-$l-on 200 --format $f --only $l --seed 91
  echo "$(date +%T) $fl"
done
python3 $S/onoff-read.py 194 bant:silt grixis:abyssalume naya:corona temur:drakonyx sultai:hydrorock sultai:reeve > $S/book-194.md 2>&1
echo "$(date +%T) BATCH1-DONE"
