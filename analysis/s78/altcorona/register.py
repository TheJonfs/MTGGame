# -*- coding: utf-8 -*-
"""AltCorona (Chris, 2026-12-28) into Nothing Weak's field as he played it (ADR-156), its guide read from his swaps."""
import json,glob
P='data/convocation/formats/nothing-weak/lists.json'; raw=open(P).read(); d=json.loads(raw)
assert not any(l['key']=='altcorona' for l in d['lists'])
r=json.load(open(glob.glob('docs/debug_logs/*AltCorona.json')[0])); dk,sd=r['deck'],r['sideboard']
assert sum(e['count'] for e in dk)==60 and sum(e['count'] for e in sd)==15
d['lists'].append(dict(key='altcorona',name='AltCorona',title='Red-White Angels (R W)',archetype='midrange',poolAt=340,
 source="S78 (Chris's, 2026-12-28; the name is a working one): 5\u20130 in the Swiss of a Nothing Weak event and through the bracket, 16\u20133 in games (event 779161: Abzan Tokens twice, Bant Silt, Corona, the Reeve; then Lumen Clio, the Fun Police and Lumen Clio). Built against the Usher: Vigil Keeper and Swords exile it, Lumen and Correspondence take it. Lumen with Restoration Angel and Cloudshift, two Corontzasol, one of each legendary Dragon, thirteen Mountains for Valakut as the second plan. As he played it; the guide is read from his swaps.",
 decklist=dk,sideboard=sd))
rest=["creatureDeck","large","small","counters","killers","shrinks","landdeck","fewLarge"]
row=lambda i,n,out,when,unless=None: dict({'in':i,'n':n,'out':out,'when':when},**({'unless':unless} if unless else {}))
d['guides']['altcorona']=[
 row('powerstone_minefield',4,['correspondence'],['wide']),
 row('wave_of_reckoning',2,['vigil_keeper'],['wide']),
 row('corontzasol',1,['vigil_keeper'],['wide']), row('the_ruby_tyrant',1,['vigil_keeper'],['wide']),
 row('corontzasol',1,['correspondence'],rest,['wide']), row('the_ruby_tyrant',1,['correspondence'],rest,['wide']), row('drakuseth_maw_of_flames',1,['correspondence'],rest,['wide']),
 row('foxglove_dose',2,['wave_of_reckoning','vigil_keeper'],rest,['wide'])]
open(P,'w').write(json.dumps(d,indent=1,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
D='analysis/s78/altcorona/decks/'
json.dump(dk,open(D+'main.json','w')); json.dump(sd,open(D+'side.json','w'))
rows=d['guides']['altcorona']
json.dump({'rows':[row('tormods_crypt',4,['correspondence'],['someGraveyard'],['wide'])]+[dict(x,out=['wave_of_reckoning','vigil_keeper'] if x.get('unless') else x['out']) for x in rows]},open(D+'crypt.guide.json','w'))
