# -*- coding: utf-8 -*-
import json
p='data/convocation/formats/sultai/lists.json'; d=json.load(open(p))
assert 'hydrorock' not in d['guides'] and 'hydrorock' not in d['guidesOnly']
d['guides']['hydrorock']=[
 {"in":"putrefy","n":2,"out":["seedborn_muse","mystic_snake"],"when":["creatureDeck","relics"]},
 {"in":"tendrils_of_corruption","n":1,"out":["unearth"],"when":["creatureDeck"]}]
d['guidesOnly'].append('hydrorock')
json.dump(d,open(p,'w'),indent=1,ensure_ascii=False); open(p,'a').write('\n')
