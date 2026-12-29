"""narrate.mts output, one short line an action: compact.py g02.txt …"""
import re,sys
for p in sys.argv[1:]:
    for l in open(p):
        l=l.rstrip()
        if re.search(r'tapCreature|activateAbility Manaba|Optional|keepHand|-- (MAIN1|CLEANUP|DECLARE)|^$|TURN 0 ',l): continue
        l=re.sub(r' \|\| P0:.*','',l); l=re.sub(r',?targets:\[\]','',l); l=l.replace('kind:object,id:','').replace('activateAbility','act').replace('castSpell','cast').replace('playLand','land').replace('declareAttacker','ATK').replace('declareBlocker blocker:','BLK ').replace(',attacker:',' x ').replace('chooseTriggerTargets targets:','->').replace('abilityIndex','ab').replace('searchPick','fetch')
        l=re.sub(r'chooseMode mode:(\d).*',r'mode\1',l); l=re.sub(r'== TURN (\d+) \(active (P\d)\) P0 life (\d+) lib \d+ hand (\d+) gy \d+ \| P1 life (\d+) lib \d+ hand (\d+).*',r'=T\1 \2 | life \3-\5 | hands \4-\6',l)
        l=re.sub(r'^     (P\d) orderTrigger.*','',l); l=re.sub(r'^\s+','  ',l)
        if l.strip(): print(l[:230])
    print()
