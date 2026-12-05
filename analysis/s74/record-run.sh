#!/bin/zsh
# S74 Part 7: the run of record on pilot 190 — every format with a field, 100 game ones and 60 matches a pairing, seed 91,
# card-rating v1.7 (not rebuilt this session), books 188–190 on, Mono-Black Midrange in Bodies' field.
export OPEN_SCRATCH=analysis/s74/record
mkdir -p analysis/s74/record
for f in bodies nothing-dear peasant naya esper mardu grixis jund jeskai sultai abzan temur bant open; do
  zsh scripts/open/rr.sh $f-g1 100 --format $f --seed 91
  zsh scripts/open/rr.sh $f-m 100 --format $f --matches 60 --seed 91
  pnpm -s open:rr --format $f --merge analysis/s74/record/rr/$f-g1_?.json --record --out analysis/s74/record/$f-rr.json > analysis/s74/record/$f-rr.txt 2>&1
  pnpm -s open:rr --format $f --matches-report analysis/s74/record/rr/$f-m_?.json --record --out analysis/s74/record/$f-matches.md > analysis/s74/record/$f-matches.txt 2>&1
  echo "$(date +%T) $f done"
done
echo RECORD-DONE
