import math, json, sys
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
# segments: ('S', len) or ('A', R, deg)  (+deg = left)
SEG = [
 ('S', 700, 'main'),          # main straight (east), downhill at the end
 ('A', 20, -95),              # T1 tight hairpin-ish right, heavy downhill braking
 ('S', 110),
 ('A', 65, -40),              # T2 right
 ('S', 70),
 ('A', 70, 50),               # T3 left (uphill)
 ('S', 120),
 ('A', 95, -65),              # T4 esses right, blind crest
 ('S', 15),
 ('A', 110, 35),              # T5 left, off-camber
 ('S', 150),
 ('A', 230, -30),             # T6 sweeper, tightening
 ('A', 120, -30),
 ('S', 220),
 ('A', 17, 50),               # T7/T8 tight chicane
 ('S', 8),
 ('A', 17, -50),
 ('S', 190),
 ('A', 28, -92),              # T9 right
 ('S', 50),
 ('A', 19, -88),              # T10 tight right
 ('S', 160),
 ('A', 38, 60),               # T11 left
 ('S', 30),
 ('A', 55, 30),               # T12 left (double apex)
 ('S', 300, 'adjB'),          # back straight (north)
 ('A', 75, -55),              # T13 final corner, two parts
 ('S', 25),
 ('A', 95, -35),
]
def run(seg):
    x=y=0; h=0; pts=[]; 
    for s in seg:
        if s[0]=='S':
            L=s[1]; n=max(1,int(L/2))
            for i in range(n):
                x+=math.cos(h)*L/n; y+=math.sin(h)*L/n; pts.append((x,y))
        else:
            R,deg=s[1],s[2]; a=math.radians(deg); L=R*abs(a); n=max(2,int(L/2))
            for i in range(n):
                h+=a/n; x+=math.cos(h)*L/n; y+=math.sin(h)*L/n; pts.append((x,y))
    return x,y,h,pts
tot=sum(s[2] for s in SEG if s[0]=='A')
print('heading sum',tot)
# fix heading: scale last arc
SEG[-1]=('A',SEG[-1][1],SEG[-1][2]-(tot+360))
x,y,h,_=run(SEG)
# solve closure by adjusting lengths of 'main' and 'adjB' straights
idx=[i for i,s in enumerate(SEG) if len(s)>2 and s[0]=='S']
def head_at(k):
    hh=0
    for s in SEG[:k]:
        if s[0]=='A': hh+=math.radians(s[2])
    return hh
h1,h2=head_at(idx[0]),head_at(idx[1])
# x + dL1*cos h1 + dL2*cos h2 = 0
a,b,c,d=math.cos(h1),math.cos(h2),math.sin(h1),math.sin(h2)
det=a*d-b*c
dL1=(-x*d+b*y)/det; dL2=(-a*y+c*x)/det
SEG[idx[0]]=('S',SEG[idx[0]][1]+dL1,'main'); SEG[idx[1]]=('S',SEG[idx[1]][1]+dL2,'adjB')
print('adjust',dL1,dL2)
x,y,h,pts=run(SEG)
print('closure err',x,y, 'len', sum(s[1] if s[0]=='S' else s[1]*abs(math.radians(s[2])) for s in SEG))
json.dump(SEG, open('tools/seg.json','w'))
xs=[p[0] for p in pts]; ys=[p[1] for p in pts]
plt.figure(figsize=(9,9)); plt.plot(xs,ys,'k-',lw=3); plt.plot([0],[0],'ro'); plt.axis('equal'); plt.grid(True)
for i in range(0,len(pts),100): plt.text(pts[i][0],pts[i][1],str(i*2),fontsize=7,color='b')
plt.savefig('tools/track.png',dpi=70)
