#!/bin/zsh
# Post-S74: Gr Drakonyx in Temur — the format's tables re-run with twelve lists (pilot 190, seed 91, 100 game ones, 60 matches),
# then the list's own questions as paired game ones (--only drakonyx, 200 a pairing, seeds 91 and 56).
export OPEN_SCRATCH=analysis/s74/drakonyx/run
zsh scripts/open/rr.sh t12-g1 100 --format temur --seed 91
zsh scripts/open/rr.sh t12-m 100 --format temur --matches 60 --seed 91
echo "$(date +%T) tables done"
for s in 91 56; do
  zsh scripts/open/rr.sh plain-$s 200 --format temur --only drakonyx --seed $s
  zsh scripts/open/rr.sh d3b2-$s 200 --format temur --only drakonyx --seed $s --swap drakonyx:drakonyx:1:rampaging_baloths
  zsh scripts/open/rr.sh f5m5-$s 200 --format temur --only drakonyx --seed $s --swap drakonyx:mountain:1:forest
  zsh scripts/open/rr.sh wurm-$s 200 --format temur --only drakonyx --seed $s --swap drakonyx:pelakka_wurm:1:rampaging_baloths
  echo "$(date +%T) seed $s done"
done
zsh scripts/open/rr.sh noguide-m 100 --format temur --only drakonyx --matches 60 --seed 91 --no-guide
echo DRAK-DONE
