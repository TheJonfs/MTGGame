#!/bin/zsh
# S75 Part 3: the Volmaw deck-size study — 8 shards, 100 games a cell in table A, 200 in table B, seed 91, pilot 193.
cd ${0:A:h}/../../..
for i in 0 1 2 3 4 5 6 7; do pnpm -s volmaw:study --shard $i/8 --games 100 --seed 91 --out analysis/s75/volmaw/rr/s_$i.json > analysis/s75/volmaw/rr/s_$i.log 2>&1 & done
wait
pnpm -s volmaw:study --report analysis/s75/volmaw/rr/s_?.json --out analysis/s75/volmaw/study.md > /dev/null 2>&1
echo VOLMAW-DONE
