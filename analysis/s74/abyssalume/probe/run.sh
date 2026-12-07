#!/bin/zsh
# Post-S74: Grixis Abyss's small-or-wide plan with and without the row that takes Abyssalume out (2 Protocol for Correspondence, then Abyssalume).
# Both arms through --deck/--deck-side/--deck-guide so they differ in the one row; 200 matches a pairing against the four small or wide lists, seeds 91 and 56.
export OPEN_SCRATCH=analysis/s74/abyssalume/probe
D=analysis/s74/abyssalume/probe
for s in 91 56; do for arm in full keep-abyss; do
  zsh scripts/open/rr.sh $arm-$s 100 --format grixis --only abyssalume --vs rabble,kindling,ashen,br --matches 200 --seed $s --deck abyssalume:$D/deck.json:midrange --deck-side $D/side.json --deck-guide $D/guide-$arm.json
done; done
echo PROBE-DONE
