#!/bin/zsh
# arm.sh <seeds> <row>… ; a row is format:list:tag:side(or -):protect(or -) ; one arm = 80 matches a pairing a seed. Nine at once.
cd /Users/christopherjones/MTGGame; D=analysis/s80/side/rr; seeds=$1; shift; jobs=()
for r in $@; do IFS=: read f l t sd pr gd <<< "$r"; x=""
  [[ $sd != - ]] && x="--deck ${l}:analysis/s80/side/f/$f-$l.json --deck-side analysis/s80/side/f/$f-$l-$sd.side.json"
  [[ $pr != - ]] && x="$x --protect ${l}:$pr"
  [[ -n $gd ]] && x="$x --deck-guide analysis/s80/side/f/$gd.json"
  for s in ${=seeds}; do for i in 0 1 2 3 4; do jobs+=("pnpm -s open:rr --format $f --only $l --matches 80 --seed $s --shard $i/5 $x --out $D/$f-$l-$t-${s}_$i.json > $D/$f-$l-$t-${s}_$i.log 2>&1 || echo FAILED $f-$l-$t-${s}_$i"); done; done; done
Q=$(mktemp); printf '%s\n' $jobs > $Q; seq 1 $#jobs | xargs -n1 -P 9 sh -c 'eval "$(sed -n "$1p" "$0")"' $Q; rm $Q; echo "$(date +%T) arms done"
