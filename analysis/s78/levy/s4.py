import sys; sys.path.insert(0,'analysis/s78/levy')
from s2 import *
F=BL['blue_fliers']
B4={'bf_same':F,'bf_shift':ch(F,{'correspondence':-3,'gravitational_shift':3}),'bf_shift_scatter':ch(F,{'essence_scatter':-3,'gravitational_shift':3}),
 'bf_silt':ch(F,{'essence_scatter':-4,'silt_spirit':4}),'bf_airwall':ch(F,{'correspondence':-4,'wall_of_air':4}),'bf_tide':ch(F,{'correspondence':-4,'tidewall':4}),
 'bf_elem':ch(F,{'correspondence':-4,'air_elemental':3,'faerie_formation':1}),'bf_shift_silt':ch(F,{'correspondence':-3,'gravitational_shift':3,'essence_scatter':-4,'silt_spirit':4})}
S={'wall_of_air':4,'tidewall':4,'tormods_crypt':4,'boomerang':3}
if __name__=='__main__': screen(B4,side=S,arch=':control',sname='side_blue4',n=120)
