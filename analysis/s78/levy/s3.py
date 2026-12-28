import sys; sys.path.insert(0,'analysis/s78/levy')
from s2 import *
C=ch(ARMS['wide'],{'vampire_nighthawk':-4,'captain_of_the_watch':4})
A3={'wide_captain':C,'cap_25land':ch(C,{'captain_of_the_watch':-1,'plains':1}),'cap_23land':ch(C,{'plains':-1,'vampire_nighthawk':1}),
 'cap_wilds':ch(C,{'godless_shrine':-4,'plains':2,'swamp':2}),
 'cap2_night2':ch(C,{'captain_of_the_watch':-2,'vampire_nighthawk':2}),'cap_edict2':ch(C,{'vindicate':-2,'diabolic_edict':2}),
 'cap_obs':ch(C,{'plains':-1,'obsidian_observatory':1}),'cap_keeper':ch(C,{'vindicate':-4,'vigil_keeper':4}),'cap_reveren':ch(C,{'captain_of_the_watch':-2,'wall_of_reverence':2})}
if __name__=='__main__': screen(A3)
