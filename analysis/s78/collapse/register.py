"""Corona Collapse (working name): Chris's red-white land destruction build as tuned on 2026-12-28, into Nothing Weak's field."""
import json
P='data/convocation/formats/nothing-weak/lists.json'; raw=open(P).read(); d=json.loads(raw); D='analysis/s78/rwland/decks/'
assert not any(l['key']=='collapse' for l in d['lists'])
dk,sd=json.load(open(D+'cf3.json')),json.load(open(D+'side2.json')); assert sum(e['count'] for e in dk)==60 and sum(e['count'] for e in sd)==15
d['lists'].append(dict(key='collapse',name='Corona Collapse (working name)',title='Red-White Land Destruction (R W)',archetype='midrange',poolAt=340,
 source="S78 (Chris's build, 2026-12-28, tuned with him; the name is a working one): AltCorona turned on the opponent's mana \u2014 four Terrain Collapse and four Molten Rain. From his list: out four Highland Ritual, four Valakut, two Restoration Angel; in the fourth Lumen, the fourth Corontzasol, four Foxglove Dose, four Mountain (seeds 91 and 173 chose it, 307 and 411 confirmed it). The two Waves and two Cloudshifts in the fifteen are placeholders (his word). No guide: the general rules' boarding and standing pat measure the same.",
 decklist=dk,sideboard=sd))
open(P,'w').write(json.dumps(d,indent=1,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
