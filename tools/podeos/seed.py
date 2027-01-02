# the token image becomes the disk. python3 seed.py pode.webp face.h            writes the colours the screen uses for it
#                               python3 seed.py pode.webp boot.bin k.bin out.bmp  puts the system in the lowest bit of its colours
import sys, zlib; import numpy as np; from PIL import Image
im=Image.open(sys.argv[1]).convert('RGB').resize((512,512),Image.LANCZOS)
if len(sys.argv)==3:
    p=im.resize((120,120),Image.BOX).quantize(31,method=Image.MEDIANCUT,kmeans=6,dither=Image.NONE).getpalette()[:93]
    open(sys.argv[2],'w').write(f'static const unsigned char face_pal[93]={{{",".join(map(str,p))}}};\n'); sys.exit()
boot=open(sys.argv[2],'rb').read(); k=open(sys.argv[3],'rb').read(); k+=zlib.crc32(k).to_bytes(4,'little'); bits=np.unpackbits(np.frombuffer(k,np.uint8),bitorder='little')
a=np.asarray(im)[::-1,:,::-1].copy().ravel(); assert len(boot)==512 and len(bits)<=len(a), 'too big for the picture'
a[:len(bits)]=(a[:len(bits)]&254)|bits; f=boot+a.tobytes(); open(sys.argv[4],'wb').write(f+bytes(1474560-len(f)))
print(f'kernel {len(k)-4} bytes with everything, in the lowest bit of the picture. room for {len(a)//8-len(k)} more')
