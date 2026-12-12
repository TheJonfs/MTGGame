#!/bin/zsh
# S76 Part 3 — the four Sultai swaps, each a paired trial in matches against the whole Sultai field (160 a pairing, seed 91, pilot 195).
cd ${0:A:h}/../..
export AUDIT_SUFFIX=-s76
zsh analysis/s73/trial.sh sultai undertow command 'control_magic:3:command_of_the_depths;vampire_nighthawk:1:command_of_the_depths'
zsh analysis/s73/trial.sh sultai mill command 'control_magic:3:command_of_the_depths'
zsh analysis/s73/trial.sh sultai depths command 'boomerang:1:command_of_the_depths;temporal_spring:2:command_of_the_depths'
zsh analysis/s73/trial.sh sultai wurmspeaker forerunner 'treetop_snarespinner:2:reapers_forerunner;prey_upon:2:reapers_forerunner'
echo "$(date +%T) PART3-DONE"
