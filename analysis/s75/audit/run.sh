#!/bin/zsh
# S75 Part 4: (1) every Sultai list against Hydro Rock, 20 matches a pairing, seed 91, games saved (8 shards);
# (2) Hydro Rock, card for card, in the Open's field in the Wurmspeaker's seat: 100 game ones and 60 matches a pairing,
#     seed 91 — not recorded, not registered.
cd ${0:A:h}/../../..
A=analysis/s75/audit
mkdir -p $A/rr
for i in 0 1 2 3 4 5 6 7; do pnpm -s open:rr --format sultai --only hydrorock --matches 20 --seed 91 --shard $i/8 --save-games $A/rr/games_$i.json --out $A/rr/sm_$i.json > $A/rr/sm_$i.log 2>&1 & done
wait
echo SULTAI-GAMES-DONE
D="--only wurmspeaker --deck wurmspeaker:$A/hydro-sixty.json:midrange --deck-side $A/hydro-fifteen.json --deck-guide $A/hydro-guide.json"
for i in 0 1 2 3 4 5 6 7; do pnpm -s open:rr ${=D} --games 100 --seed 91 --shard $i/8 --out $A/rr/og_$i.json > $A/rr/og_$i.log 2>&1 & done
wait
for i in 0 1 2 3 4 5 6 7; do pnpm -s open:rr ${=D} --games 100 --matches 60 --seed 91 --shard $i/8 --save-games $A/rr/opengames_$i.json --out $A/rr/om_$i.json > $A/rr/om_$i.log 2>&1 & done
wait
pnpm -s open:rr --merge $A/rr/og_?.json --out $A/open-rr.json > $A/open-rr.txt 2>&1
pnpm -s open:rr --matches-report $A/rr/om_?.json --out $A/open-matches.md > $A/open-matches.txt 2>&1
echo AUDIT-DONE
