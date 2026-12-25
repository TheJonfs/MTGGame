#!/bin/zsh
# Books 208 and 209's gate: the ladder with nothing else running (its two baselines side by side: every cell is seeded,
# so the numbers are the single run's), then the cast census in eight shards against pilot 207.
cd /Users/christopherjones/MTGGame; L=analysis/s77; C=$L/census
pnpm -s ladder --baselines sane > $L/ladder-209-sane.log 2>&1 & a=$!
pnpm -s ladder --baselines random > $L/ladder-209-random.log 2>&1 & b=$!
wait $a; x=$?; wait $b; echo "LADDER exit $x $?"; cat $L/ladder-209-sane.log $L/ladder-209-random.log > $L/ladder-209.log
f() { grep -vE "^\s*\(|total$|^$|: [0-9]+/[0-9]+$" $1; }
diff <(f $L/ladder-207.log) <(f $L/ladder-209.log); echo LADDER-DIFF-END; grep -E 'gate' $L/ladder-209.log
pids=(); for i in 0 1 2 3 4 5 6 7; do pnpm -s cast-census --out $C/p209_$i.json --shard $i/8 > $C/p209_$i.log 2>&1 & pids+=($!); done
for p in $pids; do wait $p || echo "CENSUS shard failed"; done
pnpm -s cast-census --report $C/p207_?.json --against $C/p209_?.json > $C/report-209.log 2>&1
head -14 $C/report-209.log; echo GATE-DONE
