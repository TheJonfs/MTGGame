#!/bin/zsh
# S74, the second batch (run alone): the both-against-neither rows for the five two-ground lists (and the Reeve's three),
# then Part 3 (ADR-205) format by format while the time lasts: for a format, the matches as the field sideboards (base),
# then each built-fifteen list not sideboarding at all (--unboarded) and with the four-of floor (--keep-fours),
# 60 matches a pairing, seed 91, the same seeds as the base. BATCH_STOP_AFTER (seconds) stops new work starting.
set -u
cd ${0:A:h}/../..
S=analysis/s74; export AUDIT_SUFFIX=-s74
late() { (( SECONDS > ${BATCH_STOP_AFTER:-3600} )) }
[[ -n ${SKIP_ROWS:-} ]] || for row in "abzan warden nightbower:1:forest;obsidian_observatory:1:plains" "grixis clio volmaw:1:island;tallyflame_court:1:island" "mardu chancel hearthspire:1:plains;cairnbrand:1:swamp" "sultai reeve volmaw:1:island;nightbower:1:forest" "sultai mill wrackroot:1:island;nightbower:1:swamp"; do
  late && { echo "$(date +%T) out of time before ${row}"; continue; }
  set -- ${=row}; echo "$(date +%T) row $1:$2 neither ($3)"
  zsh analysis/s73/trial.sh $1 $2 neither "$3" 91 > $S/row-$1-$2-neither.txt 2>&1
done
export OPEN_SCRATCH=$S/${SIDE_DIR:-side}
D=$OPEN_SCRATCH
for f in ${=BATCH_FORMATS:-sultai peasant bodies nothing-dear}; do
  late && { echo "$(date +%T) out of time before format $f"; continue; }
  echo "$(date +%T) side $f base"; [[ -f $D/rr/$f-base_0.json ]] || zsh scripts/open/rr.sh $f-base 100 --format $f --matches 60 --seed 91
  for l in $(npx tsx -e "import { FORMAT_FIELD } from './packages/sim/src/open-decks.ts'; console.log(Object.values(FORMAT_FIELD['$f']).filter((l) => !l.sideboard).map((l) => l.key).join(' '))" 2>/dev/null); do
    late && { echo "$(date +%T) out of time before $f:$l"; continue; }
    [[ " ${SKIP_LISTS:-} " == *" $f:$l "* ]] && continue
    echo "$(date +%T) side $f:$l"
    [[ -f $D/rr/$f-$l-unb_0.json ]] || zsh scripts/open/rr.sh $f-$l-unb 100 --format $f --only $l --matches 60 --seed 91 --unboarded $l
    [[ -f $D/rr/$f-$l-four_0.json ]] || zsh scripts/open/rr.sh $f-$l-four 100 --format $f --only $l --matches 60 --seed 91 --keep-fours $l
  done
done
echo "$(date +%T) BATCH2-DONE"
