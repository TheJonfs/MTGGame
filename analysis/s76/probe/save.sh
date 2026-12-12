#!/bin/zsh
# S76 Part 1: saved games for the probes — each guardian list and the Reeve list against its format's field,
# 20 matches a pairing, seed 91, pilot 193 (Hydro Rock's are S75's: analysis/s75/audit/rr/games_?.json).
cd ${0:A:h}/../../..
A=analysis/s76/probe/rr
for pair in bant:silt grixis:abyssalume naya:corona temur:drakonyx sultai:reeve; do
  f=${pair%%:*}; k=${pair##*:}
  for i in 0 1 2 3 4 5 6 7; do pnpm -s open:rr --format $f --only $k --matches 20 --seed 91 --shard $i/8 --save-games $A/${k}_$i.json --out $A/${k}_m_$i.json > $A/${k}_$i.log 2>&1 & done
  wait
  echo DONE $pair
done
echo SAVE-DONE
