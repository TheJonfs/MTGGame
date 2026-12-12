#!/bin/zsh
# S76 Part 5, Sultai's run of record after Part 3's two adopted swaps (pilot 195, seed 91).
set -u
cd ${0:A:h}/../..
S=analysis/s76/record; export OPEN_SCRATCH=$S
f=sultai
zsh scripts/open/rr.sh $f-g1 100 --format $f --seed 91
zsh scripts/open/rr.sh $f-m 100 --format $f --matches 60 --seed 91
pnpm -s open:rr --format $f --merge $S/rr/$f-g1_?.json --record --out $S/$f-rr.json > $S/$f-rr.txt 2>&1
pnpm -s open:rr --format $f --matches-report $S/rr/$f-m_?.json --record --out $S/$f-matches.md > $S/$f-matches.txt 2>&1
pnpm -s open:gen > $S/open-gen-final.txt 2>&1
echo "$(date +%T) BATCH3-DONE"
pnpm test > analysis/s76/test-6.log 2>&1; echo "exit $?" >> analysis/s76/test-6.log
