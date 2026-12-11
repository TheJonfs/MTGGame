#!/bin/zsh
# Hydro Rock's guide on trial (keeps the Druids): base row on seed 56, then the guide registered, then its row on seeds 91 and 56.
export OPEN_SCRATCH=analysis/s74/hydro/run
R=analysis/s74/hydro/run
zsh scripts/open/rr.sh h-base56 100 --format sultai --matches 60 --seed 56 --only hydrorock
python3 analysis/s74/hydro/guide-reg.py && pnpm -s open:gen > $R/gen-guide.txt 2>&1 || { echo GUIDE-REG-FAILED; exit 1 }
pnpm -s sideboard:show --format sultai --list hydrorock > $R/guide-show.txt 2>&1
zsh scripts/open/rr.sh h-guide91 100 --format sultai --matches 60 --seed 91 --only hydrorock
zsh scripts/open/rr.sh h-guide56 100 --format sultai --matches 60 --seed 56 --only hydrorock
for t in h-base56 h-guide91 h-guide56; do pnpm -s open:rr --format sultai --matches-report $R/rr/${t}_?.json --out $R/$t.md > $R/$t.txt 2>&1; done
echo GUIDE-DONE
