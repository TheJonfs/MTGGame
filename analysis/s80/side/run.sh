#!/bin/zsh
# S80 Part 4 (concern 75): each worklist list boarding as it does (base) and never boarding (unb), on card-rating v1.9, pilot 213, seeds 91 and 173, 80 matches a pairing each.
cd /Users/christopherjones/MTGGame; D=analysis/s80/side/rr
for r in ${=1}; do f=${r%%:*}; l=${r#*:}; jobs=()
  for s in 91 173; do for i in 0 1 2 3 4; do
    jobs+=("pnpm -s open:rr --format $f --only $l --matches 80 --seed $s --shard $i/5 --out $D/$f-$l-base-${s}_$i.json > $D/$f-$l-base-${s}_$i.log 2>&1")
    jobs+=("pnpm -s open:rr --format $f --only $l --matches 80 --seed $s --unboarded $l --shard $i/5 --out $D/$f-$l-unb-${s}_$i.json > $D/$f-$l-unb-${s}_$i.log 2>&1"); done; done
  printf '%s\n' $jobs | tr '\n' '\0' | xargs -0 -P 9 -I{} sh -c '{}'; echo "$(date +%T) $f $l done"
done
