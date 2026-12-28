"""Hearthspire's five rebuilt lists (Chris's word, 2026-12-28) into its field."""
import json
P='data/convocation/formats/hearthspire/lists.json'; raw=open(P).read(); d=json.loads(raw)
W={'marducontrol':('red added in earnest: three each of Flametongue Kavu, Nekrataal and Lightning Bolt, two Seasoned Pyromancer and two Siege-Gang Commander for Soul Wardens, Blood Artists and one-of filler; nine shock lands and three duals','40.2','72.4'),
 'pall':('white and the reanimation out: a black-red midrange deck on twenty basics, with three each of Nekrataal, Lord of the Swamps, Flametongue Kavu and Lightning Bolt','30.9','64.9'),
 'countersnake':('white out: black, green and blue on nine shock lands, with Manaba, Reaper\u2019s Forerunner, Walls of Blossoms and two Rampaging Baloths','25.1','65.3'),
 'silt':('the Crabs and the one-of legends out: Walls of Blossoms and Reverence, three Restoration Angel, three Protocol, three Swords and three Counterspell on six shock lands','29.5','45.7'),
 'mill':('the Crabs out for Reaper\u2019s Forerunner: Walls of Blossoms, three Silt Spirit, three Traumatizer, three Protocol, nine shock lands','30.9','55.0')}
for l in d['lists']:
    if l['key'] in W:
        k=l['key']; what,a,b=W[k]; l['decklist']=json.load(open(f'analysis/s78/hearth/decks/new_{k}.json')); l['sideboard']=json.load(open(f'analysis/s78/hearth/decks/new_{k}.side.json')); l['poolAt']=340
        l['source']=f"S78 (rebuilt for the gate, 2026-12-28): {what}. {a} to {b} in matches against the registered field (seed 173, 40 a pairing; seed 91 chose it); the fifteen is hand-made. Before it: "+l.get('source','')
        l.pop('portOf',None) if False else None
        d['guides'].pop(k,None)
open(P,'w').write(json.dumps(d,indent=1,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
