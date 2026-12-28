"""AltCorona's pairings for the table (seed 91), a second seed beside Corona, and the Crypt guide against the Usher lists."""
import subprocess,os,sys,json,time
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/altcorona'; F=[l['key'] for l in json.load(open('data/convocation/formats/nothing-weak/lists.json'))['lists'] if l['key']!='altcorona']
J=[]
for o in F:
    J+=[('m',f'rec-m_{o}','altcorona',o,['--matches','60','--seed','91']),('g',f'rec-g1_{o}','altcorona',o,['--games','100','--seed','91'])]
    if o!='corona': J+=[('m',f'alt-s173_{o}','altcorona',o,['--matches','100','--seed','173']),('m',f'cor-s173_{o}','corona',o,['--matches','100','--seed','173'])]
X=['--deck',f'altcorona:{D}/decks/main.json','--deck-side',f'{D}/decks/side.json','--deck-guide',f'{D}/decks/crypt.guide.json']
for o in ('marducontrol','lumenclio','funpolice'):
    for s in ('91','173'):
        J+=[('m',f'his-s{s}_{o}','altcorona',o,['--matches','200','--seed',s]),('m',f'crypt-s{s}_{o}','altcorona',o,X+['--matches','200','--seed',s])]
def go(j):
    out=f'{D}/f/{j[1]}.json'
    if os.path.exists(out): return 0
    r=subprocess.run(['pnpm','-s','open:rr','--format','nothing-weak','--only',j[2],'--vs',j[3],*j[4],'--out',out],capture_output=True,text=True)
    if r.returncode: print('FAILED',j[1],r.stderr[-300:],flush=True)
    return r.returncode
t=time.time()
with ThreadPoolExecutor(9) as ex: print('DONE',len(J),'jobs',sum(map(bool,ex.map(go,J))),'failed',round(time.time()-t),'s')
