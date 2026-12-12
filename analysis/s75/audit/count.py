# -*- coding: utf-8 -*-
"""S75 Part 4: the Druid audit's count. Every card below was classified by hand from its def's text (data/cards) —
no rule derives it. Run: python3 analysis/s75/audit/count.py > analysis/s75/audit/count.md"""
import json
d=json.load(open('data/convocation/formats/sultai/lists.json'))
lists=[l for l in d['lists'] if l['key'] not in d.get('archived',{})]
# (a) answers to Order Druid (a green 2/2) at three mana or less
A_INSTANT={'doom_blade':'Doom Blade {1}{B}','putrefy':'Putrefy {1}{B}{G}','diabolic_edict':'Diabolic Edict {1}{B}','boomerang':'Boomerang {U}{U}','reapers_forerunner':"Reaper's Forerunner {1}{G}{G} (flash; fights with deathtouch)"}
A_SORCERY={'prey_upon':'Prey Upon {G} (needs a creature of its own)','man_o_war':"Man-o'-War {2}{U} (bounce)",'aether_channeler':'Aether Channeler {2}{U} (bounce)','temporal_spring':'Temporal Spring {1}{G}{U} (top of library)','protocol':'Protocol {U}{U} (−2/−0: a 2/2 changes sides)'}
A_COUNTER={'counterspell':'Counterspell {U}{U}','essence_scatter':'Essence Scatter {1}{U}','undermine':'Undermine {U}{U}{B}'}
# (b) counterspells that can take Time Walk (a sorcery): not Essence Scatter
B={'counterspell':'Counterspell','undermine':'Undermine','mystic_snake':'Mystic Snake {1}{G}{U}{U}'}
# (c) graveyard exile
C={'tormods_crypt':"Tormod's Crypt",'faerie_macabre':'Faerie Macabre','reapers_forerunner':"Reaper's Forerunner"}
# (d) answers to Hydroilaur in play (a 5/5 deathtouch, black AND green: Doom Blade and Nekrataal cannot target it)
D={'putrefy':'Putrefy','diabolic_edict':'Diabolic Edict (when it stands alone)','boomerang':'Boomerang','man_o_war':"Man-o'-War",'aether_channeler':'Aether Channeler','temporal_spring':'Temporal Spring','wrackroot':'Wrackroot ({3}{U}{G}, top of library)','control_magic':'Control Magic','seraphina_the_initiative':'Seraphina (once it has attacked)','reapers_forerunner':"Reaper's Forerunner (deathtouch fight)",'hydroilaur':'Hydroilaur (its own fight)','nightbower':'Nightbower (X=6: eight mana)','drana_kalastria_bloodchief':'Drana (X=5: seven mana)','the_meathook_massacre':'The Meathook Massacre (X=5: seven mana)','tendrils_of_corruption':'Tendrils (five Swamps)'}
D_CHEAP={'putrefy','diabolic_edict','boomerang','man_o_war','aether_channeler','temporal_spring','control_magic','seraphina_the_initiative','reapers_forerunner','wrackroot','hydroilaur'}
def cnt(lst,ids): return sum(e['count'] for e in lst if e['cardId'] in ids)
def which(lst,ids): return ', '.join(f"{e['count']} {e['cardId']}" for e in lst if e['cardId'] in ids) or '—'
print('| list | archetype | (a) instant | (a) sorcery speed | counters a Druid | (b) counters Time Walk | (c) graveyard exile | (d) Hydroilaur in play (cheap) |')
print('|---|---|---|---|---|---|---|---|')
rows=[]
for l in lists:
    m,s=l['decklist'],l.get('sideboard',[])
    cell=lambda ids:f"{cnt(m,ids)} + {cnt(s,ids)}"
    rows.append((l,m,s))
    print(f"| {l['name']} | {l['archetype']} | {cell(A_INSTANT)} | {cell(A_SORCERY)} | {cell(A_COUNTER)} | {cell(B)} | {cell(C)} | {cell(D_CHEAP)} |")
print()
print('Main + fifteen in each cell. What each list holds:')
print()
for l,m,s in rows:
    print(f"- **{l['name']}**: (a) main {which(m,{**A_INSTANT,**A_SORCERY})}; side {which(s,{**A_INSTANT,**A_SORCERY})}. Counters: main {which(m,{**A_COUNTER,**B})}; side {which(s,{**A_COUNTER,**B})}. (c) main {which(m,C)}; side {which(s,C)}. (d) main {which(m,D)}; side {which(s,D)}." + ('' if s else ' **No fifteen registered** (the field builds it).'))
print()
none=[l['name'] for l,m,s in rows if cnt(m+s,{**A_INSTANT,**A_SORCERY})==0 and cnt(m+s,B)==0 and cnt(m+s,C)==0]
print('**Nothing in (a) through (c), main or side**: '+(', '.join(none) or 'no list')+'.')
nomain=[l['name'] for l,m,s in rows if cnt(m,{**A_INSTANT,**A_SORCERY})==0 and cnt(m,B)==0 and cnt(m,C)==0]
print('**Nothing in (a) through (c) in the sixty**: '+(', '.join(nomain) or 'no list')+'.')
noinst=[l['name'] for l,m,s in rows if cnt(m,A_INSTANT)+cnt(m,A_COUNTER)==0]
print('**No instant-speed answer to a Druid in the sixty** (no instant removal, no counter): '+(', '.join(noinst) or 'no list')+'.')
