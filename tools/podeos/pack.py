# python3 pack.py k.bin wake.bin out.bin   the system, packed, behind the little program that unpacks it
import sys,lzma
d=bytearray(open(sys.argv[1],'rb').read()); n=len(d); i=0
while i+5<=n:
    if d[i] in(0xe8,0xe9): d[i+1:i+5]=((int.from_bytes(d[i+1:i+5],'little')+i)&0xffffffff).to_bytes(4,'little'); i+=5
    else: i+=1
z=lzma.compress(bytes(d),format=lzma.FORMAT_RAW,filters=[{'id':lzma.FILTER_LZMA1,'preset':9|lzma.PRESET_EXTREME,'lc':2,'lp':0,'pb':0,'nice_len':273,'depth':1000}])
w=open(sys.argv[2],'rb').read(); o=w+n.to_bytes(4,'little')+z; open(sys.argv[3],'wb').write(o); print(f'system {n} bytes, packed {len(z)}, with {len(w)} to unpack it')
