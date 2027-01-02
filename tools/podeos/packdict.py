# the 155 bits of pode mode that show up most, for packing the book. python3 packdict.py lib.json > pack.h
import json,sys,collections
S=[p['source'] for p in json.load(open(sys.argv[1]))['lib']]; codes=[3,4,5,6,7,8,9]+list(range(11,32))+list(range(128,256))
seqs=[[c for c in s] for s in S]
# byte pair merging, then drop the ones that stop earning their place
def train(k):
    sq=[s[:] for s in seqs]; voc=[]
    for _ in range(k):
        C=collections.Counter()
        for s in sq:
            for a,b in zip(s,s[1:]):
                if len(a+b)<=16: C[a+b]+=1
        # what a merge saves, less what it costs in the kernel
        w=max(C,key=lambda x:(C[x],x)); 
        if C[w]<4: break
        voc.append(w)
        for i,s in enumerate(sq):
            o=[];j=0
            while j<len(s):
                if j+1<len(s) and s[j]+s[j+1]==w: o.append(w);j+=2
                else: o.append(s[j]);j+=1
            sq[i]=o
    return voc
def enc(s,V):
    o=[];i=0
    while i<len(s):
        for l in range(16,1,-1):
            if s[i:i+l] in V: o.append(s[i:i+l]); break
        else: o.append(s[i])
        i+=len(o[-1])
    return o
V=train(420)
while len(V)>len(codes):
    U=collections.Counter(x for s in S for x in enc(s,set(V))); g={v:U[v]*(len(v)-1)-len(v) for v in V}; V=sorted(V,key=lambda v:-g[v])[:max(len(codes),int(len(V)*.93))]
n=sum(len(enc(s,set(V))) for s in S); t=sum(map(len,S)); d=sum(len(v)+1 for v in V); print(t,n,d,file=sys.stderr)
V.sort(key=lambda v:(v[0],-len(v))); q=lambda v:v.replace('\\','\\\\').replace('"','\\"').replace('\n','\\n')
print('// written by packdict.py: what each packed byte stands for, sorted by first letter, longest first\nstatic const u8 PC[]={'+','.join(map(str,codes[:len(V)]))+'};\nstatic const char*const PD[]={'+','.join(f'"{q(v)}"' for v in V)+'};\n#define PKN %d'%len(V))
