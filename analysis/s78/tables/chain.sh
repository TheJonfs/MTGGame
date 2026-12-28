#!/bin/zsh
# S78: tables of record re-run only for the formats whose lists changed (ADR-213), pilot 210, card-rating v1.8
# (100 game ones, 60 matches a pairing, seed 91), then open:gen. Not re-run: the Open, Mardu, Bant, Bodies, Nothing Dear.
set -u
cd ${0:A:h}/../../..
S=analysis/s78/tables; export OPEN_SCRATCH=$S
run() { f=$1
  zsh scripts/open/rr.sh $f-g1 100 --format $f --seed 91 > $S/$f-g1.log 2>&1
  zsh scripts/open/rr.sh $f-m 100 --format $f --matches 60 --seed 91 > $S/$f-m.log 2>&1
  pnpm -s open:rr --format $f --merge $S/rr/$f-g1_?.json --record --out $S/$f-rr.json > $S/$f-rr.txt 2>&1 || echo "$f MERGE FAILED"
  pnpm -s open:rr --format $f --matches-report $S/rr/$f-m_?.json --record --out $S/$f-matches.md > $S/$f-matches.txt 2>&1 || echo "$f REPORT FAILED"
  echo "$(date +%T) $f done"
}
for f in hearthspire burnfallow grixis nightbower volmaw nothing-sudden peasant temur jund naya jeskai sultai esper abzan; do run $f; done
pnpm -s open:gen > $S/open-gen-final.txt 2>&1 || echo "GEN FAILED"
echo "$(date +%T) CHAIN-DONE"
