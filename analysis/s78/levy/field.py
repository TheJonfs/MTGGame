"""Fresh seeds: the blue list against Collapse (307, 411), and either deck against the rest of the field (307, 80 a pairing)."""
import sys; sys.path.insert(0,'analysis/s78/levy')
from s4 import *
from s3 import A3
if __name__=='__main__':
    if sys.argv[1]=='blue': arm,m,sd,x='bluef',F,save('side_blue4',S,15),':control'
    else: arm,m,sd,x='levyw',A3['cap_wilds'],save('side',SIDE,15),''
    p=save(arm,m)+x
    J=[(arm,o,307,80,p,sd,[]) for o in K if o!='collapse']+([(arm,'collapse',s,300,p,sd,[]) for s in(307,411)] if arm=='bluef' else [])
    run(J); R={o:ms(matches(arm,o,(307,),80).values()) for o in K if o!='collapse'}
    R['collapse']=ms(matches(arm if arm=='bluef' else 'cap_wilds','collapse',(307,411),300).values())
    print(arm,'mean of 17: %.1f'%(sum(r[0] for r in R.values())/len(R))); print(' '.join(f'{o} {r[0]:.0f}' for o,r in sorted(R.items(),key=lambda x:-x[1][0]))); print('v Collapse %.1f±%.1f'%R['collapse'])
