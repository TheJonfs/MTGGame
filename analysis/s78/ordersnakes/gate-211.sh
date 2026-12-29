#!/bin/zsh
# Book 211's gate: the ladder with nothing else running (its two baselines side by side: every cell is seeded,
# so the numbers are the single run's), then the cast census in eight shards against pilot 210.
cd /Users/christopherjones/MTGGame; L=analysis/s77; C=$L/census
pnpm -s ladder --baselines sane > $L/ladder-211-sane.log 2>&1 & a=$!
pnpm -s ladder --baselines random > $L/ladder-211-random.log 2>&1 & b=$!
wait $a; x=$?; wait $b; echo "LADDER exit $x $?"; cat $L/ladder-211-sane.log $L/ladder-211-random.log > $L/ladder-211.log
f() { grep -vE "^\s*\(|total$|^$|: [0-9]+/[0-9]+$" $1; }
diff <(f $L/ladder-210.log) <(f $L/ladder-211.log); echo LADDER-DIFF-END; grep -E 'gate' $L/ladder-211.log
pids=(); for i in 0 1 2 3 4 5 6 7; do pnpm -s cast-census --out $C/p211_$i.json --shard $i/8 > $C/p211_$i.log 2>&1 & pids+=($!); done
for p in $pids; do wait $p || echo "CENSUS shard failed"; done
pnpm -s cast-census --report $C/p210_?.json --against $C/p211_?.json > $C/report-211.log 2>&1
head -14 $C/report-211.log; echo GATE-DONE
