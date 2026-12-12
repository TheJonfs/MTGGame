#!/bin/zsh
# S75 Part 3: table B again with the SCALED cut (every card keeps its share) — the control beside the rating cut.
cd ${0:A:h}/../../..
for i in 0 1 2 3 4 5 6 7; do pnpm -s volmaw:study --shard $i/8 --games 100 --seed 91 --cut scaled --table B --out analysis/s75/volmaw/rr/sc_$i.json > analysis/s75/volmaw/rr/sc_$i.log 2>&1 & done
wait
pnpm -s volmaw:study --report analysis/s75/volmaw/rr/sc_?.json --cut scaled --out analysis/s75/volmaw/study-scaled.md > /dev/null 2>&1
echo SCALED-DONE
