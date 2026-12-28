"""The seven Nothing Weak lists over 60%: the pairings not yet at 160 matches, 100 more on seed 173 (split in halves by seed for speed)."""
import subprocess,itertools,time
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/top7/f'; O=['marducontrol','lumenclio','reeve','hydrorock','funpolice']
J=[(a,b) for a,b in itertools.combinations(O,2)]+[('altcorona','corona')]
def go(j): return subprocess.run(['pnpm','-s','open:rr','--format','nothing-weak','--only',j[0],'--vs',j[1],'--matches','100','--seed','173','--out',f'{D}/{j[0]}_{j[1]}.json'],capture_output=True).returncode
t=time.time()
with ThreadPoolExecutor(9) as ex: print('failed',sum(map(bool,ex.map(go,J))),round(time.time()-t),'s')
