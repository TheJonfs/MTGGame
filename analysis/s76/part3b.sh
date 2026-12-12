#!/bin/zsh
# S76 Part 3, second pass — the second seed for the two rows that held (ADR-202), and one alternate cut for each mill list that keeps its Control Magics.
cd ${0:A:h}/../..
export AUDIT_SUFFIX=-s76
zsh analysis/s73/trial.sh sultai wurmspeaker forerunner 'treetop_snarespinner:2:reapers_forerunner;prey_upon:2:reapers_forerunner' 92
zsh analysis/s73/trial.sh sultai depths command 'boomerang:1:command_of_the_depths;temporal_spring:2:command_of_the_depths' 92
zsh analysis/s73/trial.sh sultai undertow command-nh 'vampire_nighthawk:3:command_of_the_depths;tidewall:1:command_of_the_depths'
zsh analysis/s73/trial.sh sultai mill command-tw 'tidewall:3:command_of_the_depths'
echo "$(date +%T) PART3B-DONE"
