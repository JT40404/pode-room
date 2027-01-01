// a whole colour picture in one holographic plate (1024 x 1024 greys). same idea as the 87 letter plates, made bigger:
//  1. the picture is split into waves (a cosine transform): big soft shapes first, fine detail last. colour takes fewer waves than light
//  2. the waves are laid on two sierpinski triangles, most important nearest the corner. the corner of the triangle is a smaller copy of
//     the whole triangle, and it holds a smaller copy of the whole picture, and so on down. shrink the plate and that is what's left
//  3. only the interference pattern (the fourier transform) is kept. every patch has a little of every wave, so a bite makes the whole
//     picture a bit rougher and takes no piece of it away
//  4. inside each size, the waves are scattered, and the ones that matter most are there three times, so one big bite can't take them all
//  5. dots scattered among them carry a label (title) the same way the small plates carry words
//  6. a longer message can ride along on waves of its own, in place of some of the finest detail
// runs in ring 0, four numbers at a time (sse2), and the same file is compiled for the nft tools. no library, no operating system under it.
#define PN 1024
#define PG_B 7
#define PG_D 6
#define PG_T (729*PG_B*PG_B)
#define PCELLS (2*PG_T)
#define PHEAD 2187
#define PALL PCELLS
#define PPIC (PCELLS-PHEAD) // cells that carry picture; the rest carry the label
#define PSLOT (2*PPIC)
#define PDUP 3000 // the waves that matter most are kept three times, far apart
#define PREAL (PSLOT-2*PDUP)
#define PTITLE 79
#define PMSG 300
#define MCELL 24000 // where the cells a message may use begin
typedef float v4 __attribute__((vector_size(16)));
#define AL __attribute__((aligned(16)))
static float P_re[PN*PN] AL,P_im[PN*PN] AL; static u32 P_cell[PALL]; static u8 P_rot[PALL]; static v4 T_re[PN],T_im[PN]; static float P_c[2*PN+1],P_s[2*PN+1]; static u16 P_rev[PN];
static u32 P_coef[PREAL]; static u32 P_w[PSLOT]; static u32 P_key[400000],P_val[400000],P_k2[400000],P_v2[400000];
static float X_[2*PALL] AL,R_[2*PALL] AL,D_[2*PALL] AL,Q_[2*PALL] AL; static float P_y[512*512] AL,P_ch[2][256*256] AL; static int P_soft[THIRD];
static void(*P_tick)(int,int);
static inline u32 uroot(u32 v){return (u32)isqrt(v);}
static inline float fsq(float v){__asm__("sqrtss %0,%0":"+x"(v));return v;}
static void sortkeys(int n){for(int sh=0;sh<24;sh+=8){static u32 c[257];for(int i=0;i<257;i++)c[i]=0;for(int i=0;i<n;i++)c[((P_key[i]>>sh)&255)+1]++;for(int i=0;i<256;i++)c[i+1]+=c[i];for(int i=0;i<n;i++){u32 j=c[(P_key[i]>>sh)&255]++;P_k2[j]=P_key[i];P_v2[j]=P_val[i];}for(int i=0;i<n;i++){P_key[i]=P_k2[i];P_val[i]=P_v2[i];}}}
static void pic_init(void){static int done;if(done)return;done=1;
  {i64 c=1073741824,s=0;const i64 C=1073736771,S=3294193;for(int i=0;i<=2*PN;i++){P_c[i]=(float)((double)c/1073741824.0);P_s[i]=(float)((double)s/1073741824.0);i64 n=(c*C-s*S+(1<<29))>>30;s=(c*S+s*C+(1<<29))>>30;c=n;}}
  for(int i=0;i<PN;i++){int r=0;for(int k=0;k<10;k++)r|=((i>>k)&1)<<(9-k);P_rev[i]=(u16)r;}
  int n=0;for(int g=0;g<2;g++)for(int i=0;i<729;i++){int t=i,bx=0,by=0;static const int w[6]={243,81,27,9,3,1};for(int k=0;k<6;k++){int d=t/w[k];t%=w[k];bx=bx*2+(d==1);by=by*2+(d==2);}
    for(int v=0;v<PG_B;v++)for(int u=0;u<PG_B;u++){int x=bx*PG_B+u,y=by*PG_B+v;P_key[n]=(u32)(x*x+y*y)*2+g;P_val[n]=(u32)((g?PN-8-y:8+y)*PN+8+x);n++;}}
  sortkeys(n);for(int i=0;i<PCELLS;i++)P_cell[i]=P_val[i];
  // one dot in nine near the corner is for the label (they move to the end of the list)
  {int a=0,b=PPIC;for(int i=0;i<PCELLS;i++){if(i<PHEAD*9&&i%9==4)P_cell[b++]=P_val[i];else P_cell[a++]=P_val[i];}}
  for(int i=0;i<PSLOT;i++)P_w[i]=i<3*PDUP?i%PDUP:i-2*PDUP;
  {static const int sh[4]={0,16000,48000,PSLOT};u32 z=0x70DE0777u;for(int k=0;k<3;k++)for(int i=sh[k+1]-1;i>sh[k];i--){z^=z<<13;z^=z>>17;z^=z<<5;int j=sh[k]+(int)(z%(u32)(i-sh[k]+1));u32 t=P_w[i];P_w[i]=P_w[j];P_w[j]=t;}}
  hseed=0x70DE1024u;for(int i=0;i<PALL;i++)P_rot[i]=(u8)hrand();
  n=0;for(int j=0;j<400;j++)for(int i=0;i<400;i++){u32 r=i*i+j*j;if(r<150000){P_key[n]=r*2;P_val[n++]=(u32)(j*512+i);}}
  for(int j=0;j<180;j++)for(int i=0;i<180;i++){u32 r=(i*i+j*j)*6;if(r<150000)for(int c=0;c<2;c++){P_key[n]=r*2+1;P_val[n++]=(u32)((c+1)<<20|(j*256+i));}}
  sortkeys(n);for(int i=0;i<PREAL;i++)P_coef[i]=P_val[i];}
static inline int pgain(u32 v){u32 i=v&(v>>20?255:511),j=(v&0xfffff)>>(v>>20?8:9);return (int)uroot((uroot((i*i+j*j)*16)+10)*64);}
static u16 P_g[PREAL]; static void gains(void){static int d;if(d)return;d=1;for(int i=0;i<PREAL;i++)P_g[i]=(u16)pgain(P_coef[i]);}
/* ---- the transform: four columns (or four pairs of rows) at once, 1024 long, two steps folded into one ---- */
static void fft4(float sg){ // T_re, T_im, already in bit-reversed order
  v4*r=T_re,*m=T_im;for(int i=0;i<PN;i+=4){v4 a=r[i]+r[i+1],b=r[i]-r[i+1],c=r[i+2]+r[i+3],d=r[i+2]-r[i+3],e=m[i]+m[i+1],f=m[i]-m[i+1],g=m[i+2]+m[i+3],h=m[i+2]-m[i+3];const v4 w=(v4){sg,sg,sg,sg};r[i]=a+c;m[i]=e+g;r[i+2]=a-c;m[i+2]=e-g;r[i+1]=b-w*h;m[i+1]=f+w*d;r[i+3]=b+w*h;m[i+3]=f-w*d;}
  for(int q=4;q<PN;q<<=2){int st=PN/(4*q);for(int k=0;k<q;k++){float c1=P_c[4*k*st],s1=sg*P_s[4*k*st],c2=P_c[2*k*st],s2=sg*P_s[2*k*st],c3=c1*c2-s1*s2,s3=s1*c2+c1*s2;
    const v4 C1=(v4){c1,c1,c1,c1},S1=(v4){s1,s1,s1,s1},C2=(v4){c2,c2,c2,c2},S2=(v4){s2,s2,s2,s2},C3=(v4){c3,c3,c3,c3},S3=(v4){s3,s3,s3,s3},w=(v4){sg,sg,sg,sg};
    for(int i=k;i<PN;i+=4*q){v4 a=r[i],e=m[i],x=r[i+q],y=m[i+q],b=x*C1-y*S1,f=x*S1+y*C1;x=r[i+2*q];y=m[i+2*q];v4 c=x*C2-y*S2,g=x*S2+y*C2;x=r[i+3*q];y=m[i+3*q];v4 d=x*C3-y*S3,h=x*S3+y*C3;
      v4 p=a+b,pp=e+f,n=a-b,nn=e-f,t=c+d,tt=g+h,u=c-d,uu=g-h;r[i]=p+t;m[i]=pp+tt;r[i+2*q]=p-t;m[i+2*q]=pp-tt;r[i+q]=n-w*uu;m[i+q]=nn+w*u;r[i+3*q]=n+w*uu;m[i+3*q]=nn-w*u;}}}}
static void cols(float sg){for(int x=8;x<8+448;x+=4){for(int y=0;y<PN;y++){int q=P_rev[y];T_re[q]=*(v4*)(P_re+y*PN+x);T_im[q]=*(v4*)(P_im+y*PN+x);}fft4(sg);for(int y=0;y<PN;y++){*(v4*)(P_re+y*PN+x)=T_re[y];*(v4*)(P_im+y*PN+x)=T_im[y];}}}
/** waves to plate: the real part lands in P_re */
static void toplate(const float*X){{v4*a=(v4*)P_re,*b=(v4*)P_im,z={0};for(int i=0;i<PN*PN/4;i++)a[i]=b[i]=z;}
  for(int i=0;i<PALL;i++){float a=X[2*i],b=X[2*i+1];int k=(int)P_cell[i];switch(P_rot[i]){case 0:P_re[k]=a;P_im[k]=b;break;case 1:P_re[k]=-b;P_im[k]=a;break;case 2:P_re[k]=-a;P_im[k]=-b;break;default:P_re[k]=b;P_im[k]=-a;}}
  cols(-1);
  // eight rows at a time: row a + i row b through one transform gives both real answers
  for(int y=0;y<PN;y+=8){for(int i=0;i<PN;i++)T_re[i]=T_im[i]=(v4){0};for(int l=0;l<4;l++){const float*r=P_re+(y+2*l)*PN,*m=P_im+(y+2*l)*PN,*r2=r+PN,*m2=m+PN;for(int x=8;x<456;x++){float ar=r[x],ai=m[x],br=r2[x],bi=m2[x];int p=P_rev[x],q=P_rev[PN-x];((float*)(T_re+p))[l]=ar-bi;((float*)(T_im+p))[l]=ai+br;((float*)(T_re+q))[l]=ar+bi;((float*)(T_im+q))[l]=br-ai;}}
    fft4(-1);for(int l=0;l<4;l++){float*r=P_re+(y+2*l)*PN,*r2=r+PN;const float*t=(float*)T_re+l,*u=(float*)T_im+l;for(int x=0;x<PN;x++){r[x]=t[4*x]*.5f;r2[x]=u[4*x]*.5f;}}}}
/** plate (in P_re) to waves */
static void towaves(float*X){for(int y=0;y<PN;y+=8){for(int l=0;l<4;l++){const float*r=P_re+(y+2*l)*PN,*r2=r+PN;float*t=(float*)T_re+l,*u=(float*)T_im+l;for(int x=0;x<PN;x++){int q=P_rev[x]*4;t[q]=r[x];u[q]=r2[x];}}
    fft4(1);for(int l=0;l<4;l++){float*r=P_re+(y+2*l)*PN,*m=P_im+(y+2*l)*PN,*r2=r+PN,*m2=m+PN;const float*t=(float*)T_re+l,*u=(float*)T_im+l;for(int x=8;x<456;x++){float a=t[4*x],b=u[4*x],c=t[4*(PN-x)],d=u[4*(PN-x)];r[x]=(a+c)*.5f;m[x]=(b-d)*.5f;r2[x]=(b+d)*.5f;m2[x]=(c-a)*.5f;}}}
  cols(1);const float k2=2.f/(PN*PN);
  for(int i=0;i<PALL;i++){int k=(int)P_cell[i];float a=P_re[k]*k2,b=P_im[k]*k2;switch(P_rot[i]){case 0:X[2*i]=a;X[2*i+1]=b;break;case 1:X[2*i]=b;X[2*i+1]=-a;break;case 2:X[2*i]=-a;X[2*i+1]=-b;break;default:X[2*i]=-b;X[2*i+1]=a;}}}
/* cosine transform of a picture, n = 512 or 256, k waves each way, through the same 1024 transform. st walks a line, nx goes to the next */
static void dct1(float*p,int n,int k,int st,int nx,int lines,int inv,float sc){int h=512/n; // h: 1 or 2
  for(int o=0;o<lines;o+=8){int L=lines-o<8?lines-o:8;for(int i=0;i<PN;i++)T_re[i]=T_im[i]=(v4){0};
    if(!inv){for(int l=0;l<L;l++){const float*q=p+(o+l)*nx;float*t=(float*)(l&1?T_im:T_re)+(l>>1);for(int i=0;i<n;i++)t[P_rev[i*h]*4]=q[i*st];}fft4(-1);
      for(int l=0;l<L;l+=2){float*q=p+(o+l)*nx,*q2=q+nx;const float*t=(float*)T_re+(l>>1),*u=(float*)T_im+(l>>1);for(int f=0;f<k;f++){int g=f?PN-f:0;float a=(t[4*f]+t[4*g])*.5f,b=(u[4*f]-u[4*g])*.5f,c=(u[4*f]+u[4*g])*.5f,d=(t[4*g]-t[4*f])*.5f,C=P_c[f*h]*sc,S=P_s[f*h]*sc;q[f*st]=a*C+b*S;if(l+1<L)q2[f*st]=c*C+d*S;}}}
    else{for(int l=0;l<L;l+=2){const float*q=p+(o+l)*nx,*q2=q+nx;float*t=(float*)T_re+(l>>1),*u=(float*)T_im+(l>>1);for(int f=0;f<k;f++){float a=q[f*st]*sc,b=l+1<L?q2[f*st]*sc:0,C=P_c[f*h]*.5f,S=P_s[f*h]*.5f;int e=P_rev[f]*4,g=f?P_rev[PN-f]*4:0; // both mirror halves, so each answer comes out real
          if(!f){t[e]=a;u[e]=b;}else{float x=a*C,y=a*S,z=b*C,w=b*S;t[e]=x-w;u[e]=y+z;t[g]=x+w;u[g]=z-y;}}}fft4(1);
      for(int l=0;l<L;l++){float*q=p+(o+l)*nx;const float*t=(float*)(l&1?T_im:T_re)+(l>>1);for(int i=0;i<n;i++)q[i*st]=t[4*i*h];}}}}
static void dct(float*p,int n,int k,int inv){float s=fsq(2.f/n);if(!inv){dct1(p,n,k,1,n,n,0,s);dct1(p,n,k,n,1,k,0,s);}else{dct1(p,n,k,n,1,k,1,s);dct1(p,n,k,1,n,n,1,s);}}
#define HALF(v) ((v)*.70710678f)
static inline int near_(float v){return (int)(v>=0?v+.5f:v-.5f);}
/* a run of bytes as +1 and -1 on a list of waves, every bit as often as there is room */
static int frame(u8*f,int n,u32 salt){u32 c=crc32(f,n)^(u32)n*0x9E3779B9u^salt;for(int i=0;i<4;i++)f[n+i]=(u8)(c>>(8*i));return (n+4)*8;}
static int unframe(u8*out,int n,u32 salt){u32 c=crc32(out,n)^(u32)n*0x9E3779B9u^salt;return out[n]==(u8)c&&out[n+1]==(u8)(c>>8)&&out[n+2]==(u8)(c>>16)&&out[n+3]==(u8)(c>>24);}
static inline int mcells(int n){return (n+4)*8*4;} // four cells, eight numbers, for every bit
/** rgb: 512 x 512 x 3. lab: the label. msg: a message that rides along (up to 300 bytes). plate: 1024 x 1024, greys 1..255 */
static void pic_press(const u8*rgb,const u8*lab,int ln,const u8*msg,int mn,u8*plate){pic_init();gains();if(mn>PMSG)mn=PMSG;
  for(int i=0;i<512*512;i++)P_y[i]=(float)(77*rgb[i*3]+150*rgb[i*3+1]+29*rgb[i*3+2]-128*256)*.25f;
  for(int y=0;y<256;y++)for(int x=0;x<256;x++){int r=0,g=0,b=0;for(int k=0;k<4;k++){const u8*q=rgb+((y*2+(k>>1))*512+x*2+(k&1))*3;r+=q[0];g+=q[1];b+=q[2];}P_ch[0][y*256+x]=(float)(-43*r-85*g+128*b)*.0625f;P_ch[1][y*256+x]=(float)(128*r-107*g-21*b)*.0625f;}
  dct(P_y,512,400,0);dct(P_ch[0],256,180,0);dct(P_ch[1],256,180,0);if(P_tick)P_tick(1,3);
  float pw=0;for(int q=0;q<PSLOT;q++){int i=(int)P_w[q];u32 v=P_coef[i],c=v>>20,k=v&0xfffff;float a=c?P_ch[c-1][k]*2:P_y[k];int n=c?256:512;if(!(k%n))a=HALF(a);if(k<(u32)n)a=HALF(a);a*=(float)P_g[i]*.03125f;X_[q]=a;pw+=a*a;}
  u8 f[OLDMSG+5];static u8 mf[PMSG+8];int n=0;float rms=fsq(pw/PPIC),la=rms*2;
  if(mn){memcpy(mf,msg,mn);int bits=frame(mf,mn,0x6d736721),C=mcells(mn);for(int i=0;i<C;i++){int k=2*(MCELL+i*3);for(int j=0;j<2;j++){int b=(i*2+j)%bits;pw-=X_[k+j]*X_[k+j];X_[k+j]=(mf[b>>3]>>(b&7))&1?la:-la;pw+=la*la;}}}
  pw+=la*la*PHEAD;u32 sc=(u32)(fsq(pw*.5f)/42)+1; // one grey = sc units; the plate's greys have a spread of 42
  f[n++]=mn?0x52:0x51;f[n++]=(u8)sc;f[n++]=(u8)(sc>>8);f[n++]=(u8)(sc>>16);if(mn){f[n++]=(u8)mn;f[n++]=(u8)(mn>>8);}for(int i=0;i<ln&&n<OLDMSG;i++)f[n++]=lab[i];
  int bits=frame(f,n,0);for(int i=0;i<PHEAD;i++){int b=(i%THIRD)%bits;X_[2*(PPIC+i)]=(f[b>>3]>>(b&7))&1?la:-la;X_[2*(PPIC+i)+1]=0;}
  toplate(X_);if(P_tick)P_tick(2,3);const float q=1.f/sc;
  for(int i=0;i<PN*PN;i++){int a=128+near_(P_re[i]*q);plate[i]=a<1?1:a>255?255:(u8)a;}if(P_tick)P_tick(3,3);}
/** read the label out of waves. returns its length, 0 if it can't be read */
static int pic_label(const float*X,u8*out){float top=0;for(int i=0;i<PHEAD;i++){float a=X[2*(PPIC+i)];if(a<0)a=-a;if(a>top)top=a;}float k=top>0?100000.f/top:0;for(int i=0;i<THIRD;i++)P_soft[i]=0;for(int i=0;i<PHEAD;i++)P_soft[i%THIRD]+=(int)(X[2*(PPIC+i)]*k);
  for(int n=4;n<=OLDMSG;n++){int bits=(n+4)*8;for(int i=0;i<n+4;i++)out[i]=0;for(int b=0;b<bits;b++){int s=0;for(int i=b;i<THIRD;i+=bits)s+=P_soft[i];if(s>0)out[b>>3]|=1<<(b&7);}if((out[0]==0x51||out[0]==0x52)&&unframe(out,n,0))return n;}return 0;}
/** read a plate back into rgb (512 x 512 x 3). rounds: how many times to go over what's missing. returns the label's length, 0 = nothing there.
 * msg gets the message that rode along (mlen: its length, 0 none, -1 there was one but too little of it is left) */
static int pic_read(const u8*plate,u8*rgb,u8*lab,int rounds,u8*msg,int*mlen){pic_init();gains();int left=0;*mlen=0;for(int i=0;i<PN*PN;i++)left+=plate[i]!=0;if(left<PN*PN/200)return 0;
  for(int i=0;i<PN*PN;i++)P_re[i]=plate[i]?(float)((int)plate[i]-128):0;towaves(R_);int ln=pic_label(R_,lab);if(!ln)return 0;float sc=(float)(lab[1]|(u32)lab[2]<<8|(u32)lab[3]<<16);if(P_tick)P_tick(1,rounds+2);
  // what's missing is worked out from what's left: find the waves that explain every grey that survived (conjugate gradients)
  float rr=0;for(int i=0;i<2*PALL;i++){X_[i]=0;D_[i]=R_[i];rr+=R_[i]*R_[i];}float rr0=rr;
  if(left>PN*PN-64)rounds=0;if(!rounds){float k=(float)(PN*PN)/left;for(int i=0;i<2*PALL;i++)X_[i]=R_[i]*k;}
  for(int k=0;k<rounds;k++){toplate(D_);for(int i=0;i<PN*PN;i++)if(!plate[i])P_re[i]=0;towaves(Q_);float dq=0;for(int i=0;i<2*PALL;i++)dq+=D_[i]*Q_[i];if(dq<=0)break;float al=rr/dq,r2=0;for(int i=0;i<2*PALL;i++){X_[i]+=D_[i]*al;R_[i]-=Q_[i]*al;r2+=R_[i]*R_[i];}
    float be=r2/rr;rr=r2;for(int i=0;i<2*PALL;i++)D_[i]=R_[i]+D_[i]*be;if(P_tick)P_tick(k+2,rounds+2);if(rr*40000<rr0)break;}
  if(lab[0]==0x52){int mn=lab[4]|lab[5]<<8;if(mn>PMSG)mn=PMSG;int bits=(mn+4)*8,C=mcells(mn);static float s[(PMSG+4)*8];for(int i=0;i<bits;i++)s[i]=0;for(int i=0;i<C;i++){int k=2*(MCELL+i*3);for(int j=0;j<2;j++){s[(i*2+j)%bits]+=X_[k+j];X_[k+j]=0;}}static u8 o[PMSG+8];for(int i=0;i<mn+4;i++)o[i]=0;for(int b=0;b<bits;b++)if(s[b]>0)o[b>>3]|=1<<(b&7);if(unframe(o,mn,0x6d736721)){memcpy(msg,o,mn);*mlen=mn;}else *mlen=-1;for(int i=4;i+2<ln;i++)lab[i]=lab[i+2];ln-=2;}
  {static float sum[PREAL];static u8 cnt[PREAL];for(int i=0;i<PREAL;i++)sum[i]=0,cnt[i]=0;for(int q=0;q<PSLOT;q++){sum[P_w[q]]+=X_[q];cnt[P_w[q]]++;}for(int i=0;i<PREAL;i++)R_[i]=sum[i]/cnt[i];
    // how rough did it come out? the three copies of a wave should agree, so their disagreement is the noise. then every group of waves
    // is turned down by as much of it as is only noise (soft beats grainy)
    float ns=0;for(int q=0;q<PSLOT;q++)if(P_w[q]<PDUP){float d=X_[q]-R_[P_w[q]];ns+=d*d;}ns/=2*PDUP;
    if(left<PN*PN-64){static float pw[2][80];static int pc[2][80];for(int c=0;c<2;c++)for(int i=0;i<80;i++)pw[c][i]=pc[c][i]=0;
      #define BAND(i) ((i)<4096?(i)>>9:8+((i)>>11))
      for(int i=0;i<PREAL;i++){int c=P_coef[i]>>20?1:0;pw[c][BAND(i)]+=R_[i]*R_[i];pc[c][BAND(i)]++;}
      for(int c=0;c<2;c++)for(int b=0;b<80;b++)if(pc[c][b]){float m=pw[c][b]/pc[c][b],n=(b<8?b*512+511:b<<11)<PDUP?ns/3:ns*.625f;pw[c][b]=m>n?(m-n)/m:0;}
      for(int i=0;i<PREAL;i++)R_[i]*=pw[P_coef[i]>>20?1:0][BAND(i)];}}
  {v4*a=(v4*)P_y,*b=(v4*)P_ch,z={0};for(int i=0;i<65536;i++)a[i]=z;for(int i=0;i<32768;i++)b[i]=z;}
  for(int i=0;i<PREAL;i++){u32 v=P_coef[i],c=v>>20,k=v&0xfffff;int n=c?256:512;float a=R_[i]*sc*32.f/P_g[i];if(c)a*=.5f;if(!(k%n))a=HALF(a);if(k<(u32)n)a=HALF(a);if(c)P_ch[c-1][k]=a;else P_y[k]=a;}
  dct(P_y,512,400,1);dct(P_ch[0],256,180,1);dct(P_ch[1],256,180,1);
  for(int y=0;y<512;y++){static float cb[2][256];int fy=y-1,y0=fy>>1;float ay=((fy&1)*2+1)*.25f;if(y0<0)y0=0,ay=0;int y1=y0<255?y0+1:y0;for(int c=0;c<2;c++){const float*p=P_ch[c]+y0*256,*q=P_ch[c]+y1*256;for(int x=0;x<256;x++)cb[c][x]=p[x]+(q[x]-p[x])*ay;}
    for(int x=0;x<512;x++){int fx=x-1,x0=fx>>1;float ax=((fx&1)*2+1)*.25f;if(x0<0)x0=0,ax=0;int x1=x0<255?x0+1:x0;float b=(cb[0][x0]+(cb[0][x1]-cb[0][x0])*ax)*.015625f,r=(cb[1][x0]+(cb[1][x1]-cb[1][x0])*ax)*.015625f,l=P_y[y*512+x]*.015625f+128.5f,v[3]={l+r*1.402f,l-b*.344f-r*.714f,l+b*1.772f};u8*q=rgb+(y*512+x)*3;for(int c=0;c<3;c++)q[c]=v[c]<0?0:v[c]>255?255:(u8)(int)v[c];}}
  if(P_tick)P_tick(rounds+2,rounds+2);return ln;}
/* ---- a message in a picture that still looks like itself. the picture's own waves are nudged, a hair each, so that added up in secret
 * pairs they spell the message. it lives on the same triangles as the plates, in the middle sizes, which shrinking and jpegs leave alone ---- */
#define HMSG 80
#ifndef HSTR
#define HSTR 2.5f
#endif
#define HC0 1500
#ifndef HC1
#define HC1 9000
#endif
#ifndef HHOST
#define HHOST .8f
#endif
static float H_w[HC1],H_s[(HMSG+4)*8],H_e[(HMSG+4)*8];
static void hsums(const float*X,int bits){static int d;if(!d){d=1;for(int i=HC0;i<HC1;i++){int k=(int)P_cell[i],x=k%PN,y=k/PN;if(y>512)y-=PN;H_w[i]=fsq((float)(x*x+y*y))*.01f;}}
  float m=0;for(int i=HC0;i<HC1;i++){float a=X[2*i]*H_w[i],b=X[2*i+1]*H_w[i];m+=(a<0?-a:a)+(b<0?-b:b);}float T=m/(2*(HC1-HC0))*2.5f;for(int b=0;b<bits;b++)H_s[b]=H_e[b]=0;
  u32 z=0x77686973;int b=0;for(int i=2*HC0;i<2*HC1;i++){z^=z<<13;z^=z>>17;z^=z<<5;float w=H_w[i>>1],v=X[i]*w;v=v>T?T:v<-T?-T:v;H_s[b]+=z&1?v:-v;H_e[b]+=w*w;if(++b==bits)b=0;}}
/** light: 1024 x 1024 greys. out: how much to add to each, 128 = nothing, 1/16 of a grey a step */
static float H_m[128*128];
static void hmask(const u8*l){float all=0;static float t[128*128];for(int y=0;y<128;y++)for(int x=0;x<128;x++){int a=0;for(int j=0;j<7;j++)for(int i=0;i<7;i++){const u8*p=l+(y*8+j)*PN+x*8+i;int d=p[0]-p[1],e=p[0]-p[PN];d=d<0?-d:d;e=e<0?-e:e;a+=(d>24?24:d)+(e>24?24:e);}t[y*128+x]=(float)a/49;} // how busy each patch is: changes go where there's already something going on
  for(int y=0;y<128;y++)for(int x=0;x<128;x++){float a=0;int n=0;for(int j=-1;j<2;j++)for(int i=-1;i<2;i++)if(x+i>=0&&x+i<128&&y+j>=0&&y+j<128){a+=t[(y+j)*128+x+i];n++;}a/=n;a=.35f+fsq(a)*.55f;if(a>2)a=2;H_m[y*128+x]=a;all+=a;}all=16384/all;for(int i=0;i<16384;i++)H_m[i]*=all;}
static void pic_hide(const u8*light,const u8*msg,int n,u8*out){pic_init();static u8 f[HMSG+8];if(n>HMSG)n=HMSG;memcpy(f,msg,n);int bits=frame(f,n,0x68696465);hmask(light);for(int i=0;i<PN*PN;i++)P_re[i]=(float)((int)light[i]-128);towaves(X_);for(int i=0;i<2*PALL;i++)D_[i]=0;float host=0;
  for(int go=0;go<4;go++){if(P_tick)P_tick(go+1,5);for(int it=0;it<3;it++){hsums(X_,bits);float m=0;if(!go&&!it){for(int b=0;b<bits;b++)host+=H_s[b]*H_s[b];host=fsq(host/bits)*HHOST;}for(int b=0;b<bits;b++)m+=fsq(H_e[b]);m=m/bits*.05f*HSTR+host; // how far every sum has to clear zero: what a jpeg can do to it, and what resizing does to a busy picture
      u32 z=0x77686973;int b=0;for(int i=2*HC0;i<2*HC1;i++){z^=z<<13;z^=z>>17;z^=z<<5;float s=(f[b>>3]>>(b&7))&1?1.f:-1.f,need=m-H_s[b]*s;if(need>0){float d=need/H_e[b]*H_w[i>>1]*(z&1?s:-s);X_[i]+=d;D_[i]+=d;}if(++b==bits)b=0;}}
    toplate(D_);for(int y=0;y<PN;y++){int fy=y-4,y0=fy<0?0:fy>>3,y1=y0<127?y0+1:y0;float ay=fy<0?0:(fy&7)*.125f;for(int x=0;x<PN;x++){int fx=x-4,x0=fx<0?0:fx>>3,x1=x0<127?x0+1:x0;float ax=fx<0?0:(fx&7)*.125f,a=H_m[y0*128+x0],b=H_m[y0*128+x1],c=H_m[y1*128+x0],d=H_m[y1*128+x1];a+=(b-a)*ax;c+=(d-c)*ax;float v=P_re[y*PN+x]*(a+(c-a)*ay)*16;int q=128+near_(v);q=q<0?0:q>255?255:q;out[y*PN+x]=(u8)q;int l=(int)light[y*PN+x]*16+q-128;l=l<0?0:l>4080?4080:l;P_re[y*PN+x]=(float)l*.0625f-128;}}
    if(go<3)towaves(X_);}
  if(P_tick)P_tick(5,5);}
/** is there something hidden in it? returns the message's length, 0 = nothing */
static int pic_listen(const u8*light,u8*out){pic_init();for(int i=0;i<PN*PN;i++)P_re[i]=(float)((int)light[i]-128);towaves(X_);for(int n=1;n<=HMSG;n++){int bits=(n+4)*8;hsums(X_,bits);for(int i=0;i<n+4;i++)out[i]=0;for(int b=0;b<bits;b++)if(H_s[b]>0)out[b>>3]|=1<<(b&7);if(unframe(out,n,0x68696465))return n;}return 0;}
