import sys; sys.path.insert(0,'analysis/s78/levy')
from lib import *
L=dict(plains=11,swamp=5,scrubland=4,godless_shrine=4); LB=dict(plains=11,swamp=9,evolving_wilds=4)
W=dict(isaura_the_levy=4,emeria_angel=4,bitterblossom=4,raise_the_alarm=4,shadow_summoning=4,glorious_anthem=4,swords_to_plowshares=4,vindicate=4,vampire_nighthawk=4)
w=lambda c,l=L:{**ch(W,c),**l}
ARMS={'wide':w({}),'wide_basics':w({},LB),'wide_captain':w({'vampire_nighthawk':-4,'captain_of_the_watch':4}),'wide_hammer':w({'vampire_nighthawk':-2,'loxodon_warhammer':2}),
 'wide_outpost':w({'vampire_nighthawk':-4,'frontier_outpost':4}),'wide_edict':w({'vindicate':-4,'diabolic_edict':4}),'wide_terror':w({'vampire_nighthawk':-4,'daunting_terror':4}),
 'wide_dread':w({'emeria_angel':-4,'dread_presence':4}),'wide_wrathless_blade':w({'vindicate':-4,'doom_blade':4})}
BL={
 'blue_his':dict(master_of_the_islands=4,silt_spirit=4,faerie_formation=2,tidewall=2,wash_out=2,control_magic=3,protocol=3,counterspell=4,essence_scatter=2,correspondence=2,command_of_the_depths=4,snap=1,brainstorm=2,island=25),
 'blue_spells':dict(master_of_the_islands=4,faerie_formation=1,tidewall=2,control_magic=3,protocol=3,counterspell=4,essence_scatter=3,correspondence=4,command_of_the_depths=4,snap=2,brainstorm=2,wash_out=2,island=26),
 'blue_thefts':dict(master_of_the_islands=4,silt_spirit=4,faerie_formation=2,wash_out=3,control_magic=4,protocol=4,counterspell=4,essence_scatter=4,correspondence=2,command_of_the_depths=4,island=25),
 'blue_fliers':dict(master_of_the_islands=4,traumatizer=4,faerie_formation=3,control_magic=4,protocol=4,counterspell=4,essence_scatter=4,command_of_the_depths=4,correspondence=4,island=25)}
BLUE_SIDE=dict(wall_of_air=4,gravitational_shift=3,tormods_crypt=4,boomerang=4)
if __name__=='__main__':
    import threading
    if sys.argv[1]=='levy': screen(ARMS); print(cards('wide','collapse',(91,173),150)); print('theirs',cards('wide','collapse',(91,173),150,False))
    else: screen(BL,side=BLUE_SIDE,arch=':control',sname='side_blue'); print(cards('blue_his','collapse',(91,173),150)); print('theirs',cards('blue_his','collapse',(91,173),150,False))
