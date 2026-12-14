#!/bin/zsh
# Post-S76: books 196-198 — the tests, the ladder alone, the cast census, then Nothing Sudden's table on pilot 198 with Bant Flash Snakes (15 lists).
set -u
cd ${0:A:h}/../../..
S=analysis/s76
pnpm test > $S/test-14.log 2>&1; echo "exit $?" >> $S/test-14.log
grep -E "Test Files|Tests |Errors|^exit" $S/test-14.log
grep -q "^exit 0" $S/test-14.log || { echo "TESTS FAILED — stopping"; exit 1; }
(time pnpm -s ladder) > $S/ladder-198.log 2>&1; echo "$(date +%T) ladder done: $(grep -c 'gate/mirror.*PASS' $S/ladder-198.log) gates PASS"
for i in 0 1 2 3 4 5 6 7; do pnpm -s cast-census --pilot packages/agents/src --label pilot198 --shard $i/8 --out $S/census/p198_$i.json > $S/census/p198_$i.log 2>&1 & done; wait
pnpm -s cast-census --report $S/census/p195_?.json --against $S/census/p198_?.json --out $S/census/195-to-198.md > $S/census/report-198.log 2>&1; echo "$(date +%T) census exit $?"; sed -n 5,12p $S/census/195-to-198.md
R=$S/record; export OPEN_SCRATCH=$R; f=nothing-sudden
zsh scripts/open/rr.sh $f-p198-g1 100 --format $f --seed 91
zsh scripts/open/rr.sh $f-p198-m 100 --format $f --matches 60 --seed 91
pnpm -s open:rr --format $f --merge $R/rr/$f-p198-g1_?.json --record --out $R/$f-rr.json > $R/$f-rr.txt 2>&1
pnpm -s open:rr --format $f --matches-report $R/rr/$f-p198-m_?.json --record --out $R/$f-matches.md > $R/$f-matches.txt 2>&1
pnpm -s open:gen > $R/open-gen-sudden.txt 2>&1
echo "$(date +%T) SUDDEN-DONE"
