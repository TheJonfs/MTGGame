"""Chris's OrderSnakes and one-change variants, in Bant Silt's seat against the other eleven Hearthspire lists (game ones, paired by seed)."""
import sys,json,glob; sys.path.insert(0,'analysis/s78/hearth'); import lib
from lib import *
lib.D='analysis/s78/ordersnakes'
def legal(names):
    r=subprocess.run(['npx','tsx','analysis/s78/hearth/check.mts','hearthspire',*[f'{lib.D}/decks/{n}.json' for n in names]],capture_output=True,text=True); print(r.stdout.strip(),r.stderr[-300:],flush=True); assert not r.returncode
e=json.load(open(glob.glob('docs/debug_logs/recorded_games/convocation-hearthspire*OrderSnakes.json')[0]))
base={x['cardId']:x['count'] for x in e['deck']}; json.dump(e['sideboard'],open(f'{lib.D}/decks/base.side.json','w'))
V={'base':'', 'baloths':'the_cinquefont:1:rampaging_baloths','terror':'glory_hound:1:daunting_terror','putrefy':'the_emerald_keeper:1:putrefy',
 'bolt':'foxglove_dose:3:lightning_bolt','noshoot':'shocking_sharpshooter:3:burnfallow_exuberant;shocking_sharpshooter:1:daunting_terror',
 'walls':'seasoned_pyromancer:2:wall_of_blossoms','crash':'foxglove_dose:2:airship_crash','land':'pelakka_wurm:1:forest','seraphina':'pelakka_wurm:1:seraphina_the_initiative'}
V.update({'both':V['baloths']+';'+V['terror'],
 # his Orrin boarding (+3 Crash, -Guard -Wurm -1 Pyromancer) and others, played against the lists with Control Magic
 'orrin':'clutch_guard:1:airship_crash;pelakka_wurm:1:airship_crash;seasoned_pyromancer:1:airship_crash',
 'orrin2':'clutch_guard:1:airship_crash;the_cinquefont:1:airship_crash;the_emerald_keeper:1:airship_crash'})
V.update({'siege':'the_emerald_keeper:1:siege_gang_commander;pelakka_wurm:1:siege_gang_commander','exub':'seasoned_pyromancer:2:burnfallow_exuberant',
 'siegepyro':'seasoned_pyromancer:2:siege_gang_commander'})
V.update({'fleur':'the_cinquefont:1:the_manafleur'})
def go(names,n,s,K=None):
    K=K or [k for k in lib.K if k!='silt']
    for a in names: json.dump(rows(ch(base,V[a]) if V[a] else base),open(f'{lib.D}/decks/{a}.json','w'))
    legal(names); lib.run([(a,'silt',o,'--games',n,s,f'{lib.D}/decks/{a}.json',[]) for a in names for o in K])
if __name__=='__main__':
    n,s=int(sys.argv[1]),int(sys.argv[2]); names=sys.argv[3].split(',') if len(sys.argv)>3 else list(V); go(names,n,s)
    for a in names: lib.field(a,'silt','--games',n,(s,),None if a=='base' else 'base')
