#!/bin/zsh
# After S76: Nothing Sudden's first table of record (14 seeds, no Power — the -np tags; pilot 195, seed 91), then open:gen and the tests.
set -u
cd ${0:A:h}/../../..
S=analysis/s76/record; export OPEN_SCRATCH=$S
f=nothing-sudden
zsh scripts/open/rr.sh $f-np-g1 100 --format $f --seed 91
zsh scripts/open/rr.sh $f-np-m 100 --format $f --matches 60 --seed 91
pnpm -s open:rr --format $f --merge $S/rr/$f-np-g1_?.json --record --out $S/$f-rr.json > $S/$f-rr.txt 2>&1
pnpm -s open:rr --format $f --matches-report $S/rr/$f-np-m_?.json --record --out $S/$f-matches.md > $S/$f-matches.txt 2>&1
pnpm -s open:gen > $S/open-gen-sudden.txt 2>&1
echo "$(date +%T) SUDDEN-DONE"
pnpm test > analysis/s76/test-9.log 2>&1; echo "exit $?" >> analysis/s76/test-9.log
grep -E "Test Files|Tests|Errors|^exit| FAIL " analysis/s76/test-9.log | cut -c1-260
