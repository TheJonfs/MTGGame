#!/bin/zsh
# The S77 probe's games on today's pilot: holders.sh <tag> <trial|-> ; each holder against its six, 20 matches, seed 91; then the probe.
cd ${0:A:h}/../..; D=analysis/s79/g/$1; mkdir -p $D; T=(); [[ $2 != - ]] && T=(--trial $2)
run() { pnpm -s open:rr --format $1 --only $2 --vs $3 --matches 20 --seed 91 ${T[@]} ${T[1]:+--trial-for} ${T[1]:+$2} --save-games $D/$1-$2.json --out $D/rr_$1-$2.json > $D/$1-$2.log 2>&1 && npx tsx packages/world/src/open-mana-probe-cli.ts $D/$1-$2.json --out $D/$1-$2.md 2>/dev/null & }
run nothing-sudden flashsnakes emeraldsnakes,reaperclio,elder,drakonyx,marducontrol,wurmspeaker
run bodies bantsnake emeraldsnakes,reaperclio,marducontrol,mbclio,stampede,muster
run open writ emeraldsnakes,marducontrol,reaperclio,pinnacle,rabble,lumenclio
run open countersnake emeraldsnakes,marducontrol,reaperclio,pinnacle,rabble,lumenclio
run sultai reeve hydrorock,writ,tempo,mill,auras,depths
wait
