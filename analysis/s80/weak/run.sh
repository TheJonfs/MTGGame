cd /Users/christopherjones/MTGGame; W=analysis/s80/weak; export BUILT=collapse,marducontrol,lumenclio,reeve,levy,hydrorock,rabble,drakonyx
P() { python3 analysis/s80/seat.py nothing-weak $1 $W/d m 80 91,173 ${@:2} 2>&1 | head -5; }
P lumenclio lumenclio-base:control lum3:control; P hydrorock hydrorock-base:midrange hyd4:midrange; P rabble rabble-base:aggro rab1:aggro rab4:aggro; P drakonyx drakonyx-base:midrange dra3:midrange
python3 analysis/s80/register.py nothing-weak $W m80 $W/picks.json || exit 1
pnpm -s open:gen > /dev/null || exit 1
python3 analysis/s80/table.py nothing-weak $W/t && pnpm -s open:gen > /dev/null
mkdir -p analysis/s80/weaklead/d; python3 -c "
import json
for l in json.load(open('data/convocation/formats/nothing-weak/lists.json'))['lists']:
    if l['key'] in('collapse','marducontrol','rabble'):
        json.dump(l['decklist'],open(f\"analysis/s80/weaklead/d/{l['key']}-now.json\",'w')); json.dump(l['sideboard'],open(f\"analysis/s80/weaklead/d/{l['key']}-now.side.json\",'w'))"
export BUILT=lumenclio,reeve,levy,hydrorock,rabble,drakonyx
for k in collapse:midrange marducontrol:midrange rabble:aggro; do python3 analysis/s80/seat.py nothing-weak ${k%:*} analysis/s80/weaklead/d m 80 91,173 ${k%:*}-now:${k#*:} 2>&1; done
