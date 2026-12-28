"""The Levy's shortlist against Collapse on fresh seeds."""
import sys; sys.path.insert(0,'analysis/s78/levy')
from s3 import *
FIN=dict(ch(C,{'godless_shrine':-4,'plains':1,'swamp':2,'obsidian_observatory':1}))
A={'as_is':BASE,'wide_captain':C,'cap_wilds':A3['cap_wilds'],'cap_final':FIN}
if __name__=='__main__':
    screen(A,ss=(307,411),n=300); print(FIN); print(cards('cap_final','collapse',(307,411),300))
