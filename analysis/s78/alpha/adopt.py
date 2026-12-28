"""Alpha Blue as tuned (Chris, 2026-12-28): the sixty, the fifteen and the guide that analysis/s78/alpha measured."""
import json
P='data/convocation/formats/grixis/lists.json'; raw=open(P).read(); d=json.loads(raw); D='analysis/s78/alpha/decks/'
l=next(x for x in d['lists'] if x['key']=='monoblue'); assert any(e['cardId']=='notion_flayer' for e in l['decklist'])
dk=json.load(open(D+'tide.json')); sd=json.load(open(D+'tide.side.json')); rows=json.load(open(D+'tide-silt.guide.json'))['rows']
assert sum(e['count'] for e in dk)==60 and sum(e['count'] for e in sd)==15
l['decklist'],l['sideboard']=dk,sd; d['guides']['monoblue']=rows
a='The sixty from the recorded games, the fifteen as he registered it; the guide read from his swaps.'; assert l['source'].count(a)==1
l['source']=l['source'].replace(a,'**Tuned on his word, 2026-12-28** (160 matches a pairing, two seeds: +3.7 ± 0.8): the Looter, Notion Flayer and Brainsurge out for two Commands of the Depths and a Tidewall; in the fifteen two Tidewalls for the two Arcane Collectors. As he played it: `analysis/s78/alpha/decks/main-base.json`, and git before this change. The guide is read from his swaps.')
open(P,'w').write(json.dumps(d,indent=1,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
