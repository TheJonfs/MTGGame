import sys; sys.path.insert(0,'analysis/s78/ordersnakes')
import sim; from sim import *
B=['countersnake','mill','reeve','hydrorock','abyssalume']; N=['base','orrin','orrin2']
sim.go(N,100,173,B); lib.K=['silt']+B
for a in N: lib.field(a,'silt','--games',100,(173,),None if a=='base' else 'base')
