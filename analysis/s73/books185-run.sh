#!/bin/zsh
# Books 185–187 (burstcast, fightaim, taptrick): Bodies' two Manaba lists against the Bodies field, the books on and off
# for that list (160 game ones a pairing, seed 91, the same seeds both arms).
export OPEN_SCRATCH=analysis/s73/books185
for l in reaperclio emeraldsnakes; do
  zsh scripts/open/rr.sh $l-on 160 --format bodies --only $l --seed 91
  zsh scripts/open/rr.sh $l-off 160 --format bodies --only $l --seed 91 --off burstcast,fightaim,taptrick --off-for $l
done
echo "$(date +%T) BOOKS185-DONE"
