#!/bin/zsh
# Post-S74 (pilot 191): Corona Midrange in Naya — the tables with thirteen lists (seed 91, 100 game ones, 60 matches), then Chris's two studies.
#   A. Walls and Minefields flipped: three Walls of Reverence main, three Powerstone Minefields in the fifteen.
#      Game ones paired (--swap, 200 a pairing, seeds 91 and 56); matches for both seventy-fives through --deck/--deck-side (120 a pairing, seed 91).
#   B. One Earthrise for one Swords to Plowshares: game ones paired (--swap, 200 a pairing, seeds 91 and 56).
export OPEN_SCRATCH=analysis/s74/corona/study
D=analysis/s74/corona/study
zsh scripts/open/rr.sh n13-g1 100 --format naya --seed 91
zsh scripts/open/rr.sh n13-m 100 --format naya --matches 60 --seed 91
echo "$(date +%T) tables done"
for s in 91 56; do
  zsh scripts/open/rr.sh plain-$s 200 --format naya --only corona --seed $s
  zsh scripts/open/rr.sh walls-$s 200 --format naya --only corona --seed $s --swap corona:powerstone_minefield:3:wall_of_reverence
  zsh scripts/open/rr.sh earth-$s 200 --format naya --only corona --seed $s --swap corona:swords_to_plowshares:1:earthrise
done
echo "$(date +%T) game ones done"
for arm in base walls; do
  zsh scripts/open/rr.sh m-$arm 100 --format naya --only corona --matches 120 --seed 91 --deck corona:$D/deck-$arm.json:midrange --deck-side $D/side-$arm.json
done
echo STUDY-DONE
