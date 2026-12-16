#!/bin/zsh
# Book 201's gates: the ladder alone, then the cast census (eight shards) and its report against pilot 199.
cd /Users/christopherjones/MTGGame
(time pnpm -s ladder) > analysis/s77/ladder-201.log 2>&1; echo "LADDER exit $?"
diff <(grep -vE "^\s*\(|total$|^$" analysis/s77/ladder-199.log) <(grep -vE "^\s*\(|total$|^$" analysis/s77/ladder-201.log) | head -30; echo LADDER-DIFF-END
pids=(); for i in 0 1 2 3 4 5 6 7; do pnpm -s cast-census --out analysis/s77/census/p201_$i.json --shard $i/8 > analysis/s77/census/p201_$i.log 2>&1 & pids+=($!); done
for p in $pids; do wait $p; done
pnpm -s cast-census --report analysis/s77/census/p199_?.json --against analysis/s77/census/p201_?.json > analysis/s77/census/report-201.log 2>&1
head -12 analysis/s77/census/report-201.log
