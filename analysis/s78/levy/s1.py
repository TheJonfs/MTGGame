import sys; sys.path.insert(0,'analysis/s78/levy')
from lib import *
B=ch(BASE,{'godless_shrine':-4,'scrubland':-4,'plains':2,'swamp':6}); r=lambda c:ch(B,{'raise_the_alarm':-4,**c})
SW=dict(swamp=17,plains=5,evolving_wilds=4,obsidian_observatory=1,isaura_the_levy=3,dread_presence=4,vampire_nighthawk=4,drana_kalastria_bloodchief=3,lord_of_the_swamps=4,bitterblossom=3,command_of_the_depths=4,swords_to_plowshares=4,vindicate=4)
ARMS={'as_is':BASE,'basics':B,'drana':r({'drana_kalastria_bloodchief':4}),'lord':r({'lord_of_the_swamps':4}),'king':r({'king_of_the_plains':4}),
 'fours':r({'bitterblossom':1,'vampire_nighthawk':1,'swords_to_plowshares':1,'shadow_summoning':1}),'hymn':r({'hymn_to_tourach':4}),'tendrils':r({'tendrils_of_corruption':4}),
 'command':r({'command_of_the_depths':4}),'wrath':r({'wrath_of_god':4}),'swampy':SW}
if __name__=='__main__':
    screen(ARMS); print('as_is ours',cards('as_is','collapse',(91,173),150)); print('theirs (levy win% when cast)',cards('as_is','collapse',(91,173),150,False)); print('swampy',cards('swampy','collapse',(91,173),150))
