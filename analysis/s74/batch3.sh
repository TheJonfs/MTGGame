#!/bin/zsh
# S74 Part 5, book 188 (deckclock) — its gate and its measure (run alone):
#   1. the ladder on pilot 188; 2. the cast census on pilot 188 against 187 (ADR-204);
#   3. paired game ones, the rule on against off for the one list (200 a pairing, seed 91): the mill lists,
#      Jeskai Sweepers and the Locks.
set -u
cd ${0:A:h}/../..
S=analysis/s74; B=${BOOK:-188}; export OPEN_SCRATCH=$S/books
if [[ -z ${SKIP_GATE:-} ]]; then
echo "$(date +%T) ladder"; pnpm ladder > $S/ladder-$B.log 2>&1
echo "$(date +%T) census $B"
for i in 0 1 2 3 4 5 6 7; do pnpm -s cast-census --pilot packages/agents/src --label pilot$B --shard $i/8 --out $S/census/p${B}_$i.json > $S/census/p${B}_$i.log 2>&1 & done; wait
pnpm -s cast-census --report $S/census/p${PREV:-187}_?.json --against $S/census/p${B}_?.json --out $S/census/${PREV:-187}-to-$B.md; echo "census exit $?"
fi
for row in ${(s:;:)ROWS}; do
  set -- ${=row}; echo "$(date +%T) measure $1:$2"
  [[ -f $S/books/rr/b$B-$1-$2-on_0.json ]] || zsh scripts/open/rr.sh b$B-$1-$2-on 200 --format $1 --only $2 --seed 91
  [[ -f $S/books/rr/b$B-$1-$2-off_0.json ]] || zsh scripts/open/rr.sh b$B-$1-$2-off 200 --format $1 --only $2 --seed 91 --off $RULE --off-for $2
done
echo "$(date +%T) BATCH3-DONE"
