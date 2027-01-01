import subprocess,tempfile,os,io
import numpy as np
from PIL import Image
H=os.path.dirname(os.path.abspath(__file__))
def ramp():
  t=np.arange(256)/255; return np.stack([np.where(t<.5,8+t*80,48+(t-.5)*2*207),16+t*222,np.where(t<.5,10+t*60,40-(t-.5)*2*12)],1).round().astype(np.uint8)
RAMP=ramp(); RAMP[0]=0; LUM=(RAMP.astype(float)@[.299,.587,.114])
def press(im,label):
  im=im.convert('RGB').resize((512,512),Image.LANCZOS); a,b=tempfile.mktemp(),tempfile.mktemp(); open(a,'wb').write(im.tobytes()); subprocess.run([H+'/plate','press',a,b,label],check=True); g=np.fromfile(b,np.uint8).reshape(1024,1024); os.unlink(a); os.unlink(b)
  p=Image.fromarray(g,'P'); p.putpalette(RAMP.tobytes()); return p
def greys(im):
  if im.size!=(1024,1024): im=im.resize((1024,1024),Image.BICUBIC)
  L=np.asarray(im.convert('RGB')).astype(float)@[.299,.587,.114]; v=np.interp(L,LUM[1:],np.arange(1,256)).round().astype(np.uint8); v[L<LUM[1]*.55]=0; return v
def read(im,rounds=8):
  a,b=tempfile.mktemp(),tempfile.mktemp(); greys(im).tofile(a); r=subprocess.run([H+'/plate','read',a,b,str(rounds)],capture_output=True,text=True); 
  out=None
  if r.returncode==0: out=Image.frombytes('RGB',(512,512),open(b,'rb').read()); os.unlink(b)
  os.unlink(a); return out,r.stdout.strip()
def psnr(a,b): e=((np.asarray(a).astype(float)-np.asarray(b))**2).mean(); return 10*np.log10(65025/e)
