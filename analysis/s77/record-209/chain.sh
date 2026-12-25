#!/bin/zsh
# Post-S77: every table re-recorded on pilot 209 (books 200 to 209) — the three gates and Volmaw, then the fifteen
# door formats (100 game ones, 60 matches a pairing, seed 91), then open:gen. Nothing Weak is not re-run.
set -u
cd ${0:A:h}/../../..
S=analysis/s77/record-209; export OPEN_SCRATCH=$S
run() { f=$1; rec=$2
  zsh scripts/open/rr.sh $f-g1 100 --format $f --seed 91 > /dev/null
  zsh scripts/open/rr.sh $f-m 100 --format $f --matches 60 --seed 91 > /dev/null
  pnpm -s open:rr --format $f --merge $S/rr/$f-g1_?.json ${=rec} --out $S/$f-rr.json > $S/$f-rr.txt 2>&1
  pnpm -s open:rr --format $f --matches-report $S/rr/$f-m_?.json ${=rec} --out $S/$f-matches.md > $S/$f-matches.txt 2>&1
  echo "$(date +%T) $f done"
}
for f in hearthspire burnfallow nightbower volmaw; do run $f --record; done
echo "$(date +%T) GATES-DONE"
for f in open peasant naya esper mardu grixis jund jeskai sultai abzan temur bant bodies nothing-dear nothing-sudden; do run $f --record; done
pnpm -s open:gen > $S/open-gen-final.txt 2>&1
echo "$(date +%T) CHAIN-DONE"
