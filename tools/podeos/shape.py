# pode's own body, small enough for one plate: made from the skin his room, his game and his videos use. python3 shape.py skin.json shape.h
# the bytes: how many corners (1 byte), triangles (2 bytes, low first), spots (1), line points (1), then corners x y z, triangles a b c colour, spots x y z nx ny nz size, lines x y z pen
import json, sys, numpy as np, fast_simplification as fs
d=json.load(open(sys.argv[1])); K=1/1.4; C=np.array([0,165,0]); q=lambda p:np.clip(np.round((np.asarray(p,float)-C)*K),-127,127).astype(int)
v,t=fs.simplify(np.array(d['pos'],np.float32).reshape(-1,3),np.array(d['idx'],np.int32).reshape(-1,3),target_count=int(sys.argv[3]) if len(sys.argv)>3 else 270,agg=7)
V=[tuple(x) for x in q(v)]; T=[(a,b,c,0) for a,b,c in t.tolist()]
def ring(e,r,n,off,col):
    w=np.array(e['fwd']); u=np.cross([0,1,0],w); u/=np.linalg.norm(u); h=np.cross(w,u); o=np.array(e['at'])+w*off; b=len(V)
    for i in range(n): a=2*np.pi*i/n; V.append(tuple(q(o+u*np.cos(a)*r[0]+h*np.sin(a)*r[1])))
    for i in range(1,n-1): T.append((b,b+i,b+i+1,col))
for e in d['eyes']: ring(e,(25,25),8,16,1); ring(e,(12,8.5),6,27,2)
S=sorted(d['spots'],key=lambda s:-s[3])[:34]; P=[]
for l in d['lines']+[{'path':[n['at']]} for n in []]:
    p=l['path']; k=max(1,len(p)//7); p=p[::k]+([p[-1]] if (len(p)-1)%k else [])
    for i,x in enumerate(p): P.append((*q(np.array(x)+[0,0,3]),int(i>0)))
for n in d['nostrils']: a=np.array(n['at']); P.append((*q(a+[-3,0,4]),0)); P.append((*q(a+[3,0,4]),1))
n8=lambda x:int(round(x*127))&255; b=[len(V),len(T)&255,len(T)>>8,len(S),len(P)]
for x in V: b+=[int(c)&255 for c in x]
for x in T: b+=list(x)
for s in S: b+=[int(c)&255 for c in q(s[:3])]+[n8(c) for c in s[4:7]]+[max(2,round(s[3]*K/2))]
for x in P: b+=[int(c)&255 for c in x]
print(len(V),len(T),len(S),len(P),len(b),'bytes'); assert len(V)<256 and len(b)<=2041
open(sys.argv[2],'w').write('static const unsigned char shape_[]={'+','.join(map(str,b))+'};\n')
if len(sys.argv)>4: open(sys.argv[4],'wb').write(bytes(b))
