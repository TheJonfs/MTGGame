cd /Users/christopherjones/MTGGame; W=analysis/s80/volm; export BUILT=reeve,stompy,drakonyx,mill,undertow,abyssalume
P() { python3 analysis/s80/seat.py volmaw $1 $W/d m 40 91,173 ${@:2} 2>&1 | cut -c1-90 | head -4; }
P stompy stompy-base:aggro stom3:aggro; P drakonyx drakonyx-base:midrange drak4:midrange; P reeve reeve-base:control reev2:control; P mill mill-base:control mill1:control; P undertow undertow-base:control undt2:control; P abyssalume abyssalume-base:midrange abys2:midrange
python3 analysis/s80/register.py volmaw $W m40 $W/picks.json || exit 1
pnpm -s open:gen > /dev/null || exit 1
python3 analysis/s80/table.py volmaw $W/t && pnpm -s open:gen > /dev/null
mkdir -p analysis/s80/rr; python3 -c "
import json,glob
json.dump({'results':[g for p in sorted(glob.glob('$W/t/g1_*.json')) for g in json.load(open(p))['results']]},open('analysis/s80/rr/volmaw-g1_0.json','w'))
json.dump({'results':[g for p in sorted(glob.glob('analysis/s79/rec/bodies_g1_*.json')) if 'table' not in p for g in json.load(open(p))['results']]},open('analysis/s80/rr/bodies-g1_0.json','w'))"
sed "s#analysis/s76/record/rr#analysis/s80/rr#" analysis/s76/gates/volmaw-test.py > analysis/s80/volm/test.py; python3 analysis/s80/volm/test.py volmaw mill,undertow,undertowg,ubmill bodies
