#!/bin/zsh
# S78 — a batch of trial rows, one after another: zsh analysis/s78/queue.sh <batch-file> [seed]
# Each line: <format> <list> <tag> <swap>. Results append to analysis/s78/trials/results-s<seed>.txt.
seed=${2:-91}
while read -r fmt list tag swap; do
  [[ -z "$fmt" || "$fmt" == \#* ]] && continue
  zsh analysis/s78/trial.sh $fmt $list $tag "$swap" $seed 160 > analysis/s78/trials/_last.log 2>&1
  if grep -q "TRIAL DONE" analysis/s78/trials/_last.log; then cat analysis/s78/trials/${fmt}-${list}${AUDIT_SUFFIX:-}/${tag}-s${seed}.txt >> analysis/s78/trials/results-s${seed}${AUDIT_SUFFIX:-}.txt; echo >> analysis/s78/trials/results-s${seed}${AUDIT_SUFFIX:-}.txt
  else echo "## FAILED ${fmt}:${list} ${tag} (${swap})" >> analysis/s78/trials/results-s${seed}${AUDIT_SUFFIX:-}.txt; tail -5 analysis/s78/trials/${fmt}-${list}${AUDIT_SUFFIX:-}/${tag}-s${seed}_0.log >> analysis/s78/trials/results-s${seed}${AUDIT_SUFFIX:-}.txt; fi
done < $1
echo "BATCH DONE $1"
