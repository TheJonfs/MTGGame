#!/bin/zsh
# Post-S77 — Frontier Outpost in Peasant's WB Basilisk, for the four Unearths: the card as designed and three second modes.
# Paired trials in matches (analysis/s73/trial.sh), two seeds. Never edit source or run tests while this runs.
export AUDIT_SUFFIX=-s77outpost
for seed in 91 92; do
  zsh analysis/s73/trial.sh peasant wbbasilisk counter 'unearth:4:frontier_outpost' $seed
  zsh analysis/s73/trial.sh peasant wbbasilisk tokenonly 'unearth:4:frontier_outpost~omode=none' $seed
  zsh analysis/s73/trial.sh peasant wbbasilisk life1 'unearth:4:frontier_outpost~omode=life1' $seed
  zsh analysis/s73/trial.sh peasant wbbasilisk life2 'unearth:4:frontier_outpost~omode=life2' $seed
done
echo CHAIN-DONE
