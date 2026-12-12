#!/bin/zsh
# S76, the second batch (run alone). Pilot 195, card-rating v1.7, seed 91.
#   1. Ranksmere, its control (the same seeds under the Open without the Power — not recorded) and Volmaw:
#      100 game ones and 60 matches a pairing; Ranksmere and Volmaw recorded.
#   2. Hearthspire, Burnfallow, Nightbower: a smoke run, 20 game ones a pairing (no table of record).
#   3. The run of record for every format with a door but Sultai (its lists wait on Part 3).
set -u
cd ${0:A:h}/../..
S=analysis/s76/record; mkdir -p $S
export OPEN_SCRATCH=$S
table() { f=$1; rec=$2
  zsh scripts/open/rr.sh $f-g1 100 --format $f --seed 91
  zsh scripts/open/rr.sh $f-m 100 --format $f --matches 60 --seed 91
  pnpm -s open:rr --format $f --merge $S/rr/$f-g1_?.json ${=rec} --out $S/$f-rr.json > $S/$f-rr.txt 2>&1
  pnpm -s open:rr --format $f --matches-report $S/rr/$f-m_?.json ${=rec} --out $S/$f-matches.md > $S/$f-matches.txt 2>&1
  echo "$(date +%T) $f done"; }
table ranksmere --record
table open-no-power ""
table volmaw --record
for f in hearthspire burnfallow nightbower; do
  zsh scripts/open/rr.sh $f-smoke 20 --format $f --seed 91
  pnpm -s open:rr --format $f --merge $S/rr/$f-smoke_?.json --out $S/$f-smoke.json > $S/$f-smoke.txt 2>&1
  echo "$(date +%T) $f smoke"
done
echo "$(date +%T) GATES-DONE"
for f in bodies nothing-dear peasant naya esper mardu grixis jund jeskai abzan temur bant open; do table $f --record; done
echo "$(date +%T) BATCH2-DONE"
