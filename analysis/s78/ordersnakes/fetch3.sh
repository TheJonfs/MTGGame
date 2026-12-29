G=$1; S=$2
for spec in "hearthspire analysis/s78/ordersnakes/decks/baloths.json rampaging_baloths,drakonyx,hydroilaur,the_reaper,pelakka_wurm snakes" "hearthspire drakonyx rampaging_baloths,drakonyx,pelakka_wurm hdrak" "hearthspire hydrorock rampaging_baloths,hydroilaur,the_reeve,seedborn_muse hydro" "nothing-sudden flashsnakes rampaging_baloths,drakonyx,hydroilaur,the_sower,the_reeve flash" "jund wurmspeaker rampaging_baloths,pelakka_wurm,baru_wurmspeaker,seedborn_muse wurm"; do
  set -- ${=spec}
  for i in 0 1 2; do echo "$i 3 $G $S analysis/s78/ordersnakes/f/ft3_$4_${S}_$i.json $1 $2 $3"; done
done | xargs -P 9 -L 1 npx tsx analysis/s78/ordersnakes/fetch3.mts
