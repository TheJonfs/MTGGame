cd /Users/christopherjones/MTGGame
zsh analysis/s80/side/arm.sh "91 173" abzan:abzantokens:final:final:soul_warden nothing-dear:tally:final:final:counterspell naya:warband:kavu:kavu:-:warband-kavu naya:warband:kavuswords:kavu:-:warband-kavuswords grixis:ashen:base:-:- grixis:ashen:nopurge:nopurge:- grixis:ashen:guide:same:-:ashen-guide
r(){ OPP=1 python3 analysis/s80/side/read.py $@ }
r abzan:abzantokens final; r abzan:abzantokens final base; r nothing-dear:tally final; r nothing-dear:tally final base; for t in kavu kavuswords; do r naya:warband $t; r naya:warband $t base; done; r jund:ashen guide base; r grixis:ashen nopurge base; r grixis:ashen guide base
