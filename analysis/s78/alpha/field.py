#!/usr/bin/env python3
"""Alpha Blue over Grixis's field in matches: his seventy-five against the two builds. 160 matches a pairing, a seed at a time."""
import subprocess,os,sys
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/alpha'; F='rabble br kindling kiln tally abyssalume mbclio clio massacrats tempo writ ashen mbc undertow'.split()
def go(j):
    t,o,s=j; out=f'{D}/f/{t}-s{s}_{o}.json'
    if os.path.exists(out): return 0
    x=[] if t=='base' else ['--deck',f'monoblue:{D}/decks/{t}.json','--deck-side',f'{D}/decks/{t}.side.json','--deck-guide',f'{D}/decks/{t}.guide.json']
    r=subprocess.run(['pnpm','-s','open:rr','--format','grixis','--only','monoblue','--vs',o,*x,'--matches','160','--seed',s,'--out',out],capture_output=True,text=True)
    if r.returncode: print('FAILED',j,r.stderr[-400:],flush=True)
    return r.returncode
with ThreadPoolExecutor(9) as ex: print('FIELD DONE',sum(map(bool,ex.map(go,[(t,o,s) for s in ('91','173') for o in F for t in ('base','wall','tide')]))),'failed')
for s in ('91','173'):
    for t in ('wall','tide'): print(subprocess.run(['python3','analysis/s78/swap-read.py','monoblue',f'grixis:monoblue {t} seed {s}',f'{D}/f/base-s{s}',f'{D}/f/{t}-s{s}'],capture_output=True,text=True).stdout)
