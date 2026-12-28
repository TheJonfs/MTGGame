#!/bin/zsh
# S78: the sideboard worklist, the cycle's second seed, the pump's lever, then round two of both gates (both seeds)
cd /Users/christopherjones/MTGGame
zsh analysis/s78/side.sh
python3 analysis/s78/run.py analysis/s78/lever-91.txt 91
python3 analysis/s78/run.py analysis/s78/cycle-173.txt 173
python3 analysis/s78/run.py analysis/s78/gates/round2.txt 91,173 --decks analysis/s78/gates/r2
echo SECOND-DONE
