#!/bin/zsh
# Sultai re-recorded on pilot 193 with Hydro Rock registered (twelve lists, the guide on): 100 game ones and 60 matches a pairing, seed 91.
export OPEN_SCRATCH=analysis/s74/hydro/run
f=sultai
zsh scripts/open/rr.sh s12g-g1 100 --format $f --seed 91
zsh scripts/open/rr.sh s12g-m 100 --format $f --matches 60 --seed 91
pnpm -s open:rr --format $f --merge analysis/s74/hydro/run/rr/s12g-g1_?.json --record --out analysis/s74/hydro/run/$f-rr.json > analysis/s74/hydro/run/$f-rr.txt 2>&1
pnpm -s open:rr --format $f --matches-report analysis/s74/hydro/run/rr/s12g-m_?.json --record --out analysis/s74/hydro/run/$f-matches.md > analysis/s74/hydro/run/$f-matches.txt 2>&1
pnpm -s open:gen > analysis/s74/hydro/run/gen.txt 2>&1
echo SULTAI-DONE
