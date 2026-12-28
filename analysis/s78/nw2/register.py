"""Chris, 2026-12-28: the wide Levy replaces the Levy in Nothing Weak; Corona and AltCorona retire for Corona Collapse."""
import json
P='data/convocation/formats/nothing-weak/lists.json'; raw=open(P).read(); d=json.loads(raw)
m=json.load(open('analysis/s78/levy/decks/cap_wilds.json')); sd=json.load(open('analysis/s78/levy/decks/side_edict.json'))
l=next(x for x in d['lists'] if x['key']=='levy'); json.dump({'decklist':l['decklist'],'sideboard':l['sideboard']},open('analysis/s78/nw2/levy-before.json','w'))
c={}
for e in m+sd: c[e['cardId']]=c.get(e['cardId'],0)+e['count']
assert all(v<=4 or k in('plains','swamp') for k,v in c.items()) and sum(e['count'] for e in m)==60 and sum(e['count'] for e in sd)==15
l.update(decklist=m,sideboard=sd,poolAt=340,source="S78 (Chris's word, 2026-12-28): the Levy rebuilt for this format, wide \u2014 four each of Isaura, Emeria Angel, Captain of the Watch, Bitterblossom, Raise the Alarm, Shadow Summoning, Glorious Anthem, Swords and Vindicate over twenty basics and four Scrubland. It replaces the S77 seed (the Open's Levy repaired), 24.8 against Corona Collapse where this makes 46.4 \u00b1 4.0 (seeds 307 and 411). The fifteen is the seed's, less a fifth Swords and a fifth Shadow Summoning, with two Diabolic Edict.")
w="S78 (Chris, 2026-12-28): retired for Corona Collapse, the better red-white Corontzasol build. Fifteen common opponents, seeds 91 and 173: Collapse 85.4 \u00b1 1.3, "
d.setdefault('archived',{}).update(corona=w+"Corona 64.8 \u00b1 1.7; 90 to 10 head to head.",altcorona=w+"AltCorona 66.3 \u00b1 1.8; 73 to 27 head to head. The list Chris won his Nothing Weak event with (8\u20130).")
open(P,'w').write(json.dumps(d,indent=1,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
