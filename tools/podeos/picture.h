// a whole colour picture in one holographic plate (1024 x 1024 greys). same idea as the 87 letter plates, made bigger:
//  1. the picture is split into waves (a cosine transform): big soft shapes first, fine detail last. colour takes fewer waves than light
//  2. the waves are laid on two sierpinski triangles, most important nearest the corner. the corner of the triangle is a smaller copy of
//     the whole triangle, and it holds a smaller copy of the whole picture, and so on down. shrink the plate and that is what's left
//  3. only the interference pattern (the fourier transform) is kept. every patch has a little of every wave, so a bite makes the whole
//     picture a bit rougher and takes no piece of it away
//  4. inside each size, the waves are scattered, and the ones that matter most are there three times, so one big bite can't take them all
//  5. dots scattered among them carry a label (title) the same way the small plates carry words
// whole numbers only: this runs in ring 0 with no maths chip, and the same file is compiled for the nft tools.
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
static int P_re[PN*PN],P_im[PN*PN]; static short P_cos[2048]; static u32 P_cell[PALL]; static u8 P_rot[PALL];
static u32 P_coef[PREAL]; static u32 P_w[PSLOT]; static u32 P_key[400000],P_val[400000],P_k2[400000],P_v2[400000];
static int X_[2*PALL],R_[2*PALL],D_[2*PALL],Q_[2*PALL]; static int P_y[512*512],P_c[2][256*256]; static int P_soft[THIRD];
static void(*P_tick)(int,int);
static u32 uroot(u32 v){return (u32)isqrt(v);}
static i64 udiv(i64 a,i64 b){int s=(a<0)^(b<0);unsigned long long x=a<0?-a:a,y=b<0?-b:b,q=0,r=0;if(!y)return 0;for(int i=63;i>=0;i--){r=(r<<1)|((x>>i)&1);q<<=1;if(r>=y){r-=y;q|=1;}}return s?-(i64)q:(i64)q;}
static void sortkeys(int n){for(int sh=0;sh<24;sh+=8){static u32 c[257];for(int i=0;i<257;i++)c[i]=0;for(int i=0;i<n;i++)c[((P_key[i]>>sh)&255)+1]++;for(int i=0;i<256;i++)c[i+1]+=c[i];for(int i=0;i<n;i++){u32 j=c[(P_key[i]>>sh)&255]++;P_k2[j]=P_key[i];P_v2[j]=P_val[i];}for(int i=0;i<n;i++){P_key[i]=P_k2[i];P_val[i]=P_v2[i];}}}
static void pic_init(void){static int done;if(done)return;done=1;
  {i64 c=1073741824,s=0;const i64 C=1073736771,S=3294194;for(int i=0;i<=512;i++){P_cos[i]=(short)((c+32768)>>16);i64 n=(c*C-s*S+(1<<29))>>30;s=(c*S+s*C+(1<<29))>>30;c=n;}for(int i=0;i<=512;i++)P_cos[1024-i]=(short)-P_cos[i];for(int i=1;i<1024;i++)P_cos[1024+i]=(short)-P_cos[i];}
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
/** how loud each wave is stored: fine detail is naturally faint, so it gets turned up before it goes in */
static inline int pgain(u32 v){u32 i=v&(v>>20?255:511),j=(v&0xfffff)>>(v>>20?8:9);return (int)uroot((uroot((i*i+j*j)*16)+10)*64);}
static u16 P_g[PREAL]; static void gains(void){static int d;if(d)return;d=1;for(int i=0;i<PREAL;i++)P_g[i]=(u16)pgain(P_coef[i]);}
static void pfft1(int*r,int*m,int st,int inv,int sh){ // sh: how many of the ten steps halve
  for(int i=1,j=0;i<PN;i++){int b=PN>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){int t=r[i*st];r[i*st]=r[j*st];r[j*st]=t;t=m[i*st];m[i*st]=m[j*st];m[j*st]=t;}}
  int s=0;for(int len=2;len<=PN;len<<=1,s++){int h=len>>1,q=2048/len,half=s<sh;for(int k=0;k<h;k++){int wr=P_cos[k*q],wi=-P_cos[(k*q+1536)&2047];if(inv)wi=-wi;
    for(int i=k;i<PN;i+=len){int u=i*st,v=(i+h)*st,a=r[v],b=m[v],xr=(int)(((i64)a*wr-(i64)b*wi+8192)>>14),xi=(int)(((i64)a*wi+(i64)b*wr+8192)>>14),c=r[u],d=m[u];if(half){r[v]=(c-xr)>>1;m[v]=(d-xi)>>1;r[u]=(c+xr)>>1;m[u]=(d+xi)>>1;}else{r[v]=c-xr;m[v]=d-xi;r[u]=c+xr;m[u]=d+xi;}}}}}
/** waves to plate: the real part lands in P_re. columns first (only the ones in use), rows two at a time */
static void toplate(const int*X){for(int i=0;i<PN*PN;i++)P_re[i]=P_im[i]=0;for(int i=0;i<PALL;i++){int a=X[2*i],b=X[2*i+1],k=(int)P_cell[i];switch(P_rot[i]){case 0:P_re[k]=a;P_im[k]=b;break;case 1:P_re[k]=-b;P_im[k]=a;break;case 2:P_re[k]=-a;P_im[k]=-b;break;default:P_re[k]=b;P_im[k]=-a;}}
  for(int x=8;x<8+448;x++)pfft1(P_re+x,P_im+x,PN,0,0);
  // row y and y+1 as one: the real part of each is the transform of its mirror-balanced half, so a + i b gives both at once
  for(int y=0;y<PN;y+=2){int*r=P_re+y*PN,*m=P_im+y*PN,*r2=r+PN,*m2=m+PN;for(int x=1;x<512;x++){int ar=r[x],ai=m[x],br=r2[x],bi=m2[x];r[x]=ar-bi;m[x]=ai+br;r[PN-x]=ar+bi;m[PN-x]=br-ai;}r[0]=m[0]=r[512]=m[512]=0;pfft1(r,m,1,0,0);for(int x=0;x<PN;x++)r2[x]=m[x]>>1,r[x]>>=1;}}
/** plate (in P_re, 14 bits up) to waves */
static void towaves(int*X){for(int y=0;y<PN;y+=2){int*r=P_re+y*PN,*m=P_im+y*PN,*r2=r+PN,*m2=m+PN;for(int x=0;x<PN;x++)m[x]=r2[x];pfft1(r,m,1,1,10);for(int x=1;x<512;x++){int a=r[x],b=m[x],c=r[PN-x],d=m[PN-x];r[x]=(a+c)>>1;m[x]=(b-d)>>1;r2[x]=(b+d)>>1;m2[x]=(c-a)>>1;}}
  for(int x=8;x<8+448;x++)pfft1(P_re+x,P_im+x,PN,1,9);
  for(int i=0;i<PALL;i++){int k=(int)P_cell[i],a=P_re[k],b=P_im[k];switch(P_rot[i]){case 0:X[2*i]=a;X[2*i+1]=b;break;case 1:X[2*i]=b;X[2*i+1]=-a;break;case 2:X[2*i]=-a;X[2*i+1]=-b;break;default:X[2*i]=-b;X[2*i+1]=a;}}}
/* cosine transform, n = 512 or 256, keeping the first k waves each way */
static void dct(int*p,int n,int k,int inv){int st=512/n,up=n==512?22:21;static int a[512];
  if(!inv){for(int y=0;y<n;y++){int*r=p+y*n;for(int i=0;i<n/2;i++){int u=r[i],v=r[n-1-i];a[i]=u+v;a[n/2+i]=u-v;}for(int f=0;f<k;f++){i64 s=0;const int*q=f&1?a+n/2:a;for(int i=0;i<n/2;i++)s+=(i64)q[i]*P_cos[((2*i+1)*f*st)&2047];r[f]=(int)(s>>14);}}
    for(int x=0;x<k;x++){for(int i=0;i<n/2;i++){int u=p[i*n+x],v=p[(n-1-i)*n+x];a[i]=u+v;a[n/2+i]=u-v;}for(int f=0;f<k;f++){i64 s=0;const int*q=f&1?a+n/2:a;for(int i=0;i<n/2;i++)s+=(i64)q[i]*P_cos[((2*i+1)*f*st)&2047];p[f*n+x]=(int)(s>>up);}}} // 2/n in all, so the same numbers work both ways. the first waves are handled by the caller
  else{for(int x=0;x<k;x++){for(int f=0;f<k;f++)a[f]=p[f*n+x];for(int i=0;i<n/2;i++){i64 e=0,o=0;for(int f=0;f<k;f+=2)e+=(i64)a[f]*P_cos[((2*i+1)*f*st)&2047];for(int f=1;f<k;f+=2)o+=(i64)a[f]*P_cos[((2*i+1)*f*st)&2047];p[i*n+x]=(int)((e+o)>>14);p[(n-1-i)*n+x]=(int)((e-o)>>14);}}
    for(int y=0;y<n;y++){int*r=p+y*n;for(int f=0;f<k;f++)a[f]=r[f];for(int i=0;i<n/2;i++){i64 e=0,o=0;for(int f=0;f<k;f+=2)e+=(i64)a[f]*P_cos[((2*i+1)*f*st)&2047];for(int f=1;f<k;f+=2)o+=(i64)a[f]*P_cos[((2*i+1)*f*st)&2047];r[i]=(int)((e+o)>>up);r[n-1-i]=(int)((e-o)>>up);}}}}
#define HALF(v) ((int)(((i64)(v)*11585+8192)>>14))
static int ilog(u32 v){int n=0;while(v>>n)n++;return n;}
/** rgb: 512 x 512 x 3. head: what goes in the label strip. plate: 1024 x 1024, greys 1..255 */
static void pic_press(const u8*rgb,const u8*lab,int ln,u8*plate){pic_init();gains();
  for(int i=0;i<512*512;i++){int r=rgb[i*3],g=rgb[i*3+1],b=rgb[i*3+2];P_y[i]=(77*r+150*g+29*b-128*256)>>2;} // 6 bits up
  for(int y=0;y<256;y++)for(int x=0;x<256;x++){int r=0,g=0,b=0;for(int k=0;k<4;k++){const u8*q=rgb+((y*2+(k>>1))*512+x*2+(k&1))*3;r+=q[0];g+=q[1];b+=q[2];}P_c[0][y*256+x]=(-43*r-85*g+128*b)>>4;P_c[1][y*256+x]=(128*r-107*g-21*b)>>4;}
  dct(P_y,512,400,0);dct(P_c[0],256,180,0);dct(P_c[1],256,180,0);if(P_tick)P_tick(1,3);
  i64 pw=0;for(int q=0;q<PSLOT;q++){int i=(int)P_w[q];u32 v=P_coef[i],c=v>>20,k=v&0xfffff;int a=c?P_c[c-1][k]:P_y[k],n=c?256:512;if(!(k%n))a=HALF(a);if(k<(u32)n)a=HALF(a);if(c)a*=2;a=(int)(((i64)a*P_g[i])>>5);X_[q]=a;pw+=(i64)a*a;}
  // label strip: twice as loud as an ordinary wave
  u8 f[MAXMSG+5];int n=0;int rms=(int)uroot((u32)(udiv(pw,PPIC)>>(ilog((u32)(udiv(pw,PPIC)>>20))?10:0)));if(udiv(pw,PPIC)>>20)rms<<=5;int la=rms*2;pw+=(i64)la*la*PHEAD;
  // how loud the whole thing is, so it can be undone: plate greys have a spread of 42
  i64 va=pw/1;va>>=1;u32 sd;{int sh=0;while((va>>sh)>0x3fffffff)sh+=2;sd=uroot((u32)(va>>sh))<<(sh/2);}if(sd<1)sd=1; // spread before scaling
  u32 sc=sd/42+1; // one grey = sc units
  f[n++]=0x51;f[n++]=(u8)sc;f[n++]=(u8)(sc>>8);f[n++]=(u8)(sc>>16);for(int i=0;i<ln&&n<MAXMSG;i++)f[n++]=lab[i];
  u32 c=crc32(f,n)^(u32)n*0x9E3779B9u;for(int i=0;i<4;i++)f[n+i]=(u8)(c>>(8*i));int bits=(n+4)*8;
  for(int i=0;i<PHEAD;i++){int b=(i%THIRD)%bits;X_[2*(PPIC+i)]=(f[b>>3]>>(b&7))&1?la:-la;X_[2*(PPIC+i)+1]=0;}
  toplate(X_);if(P_tick)P_tick(2,3);hseed=0x1234567;
  for(int i=0;i<PN*PN;i++){int v=P_re[i],a=128+(v>=0?(int)((v+sc/2)/sc):-(int)((-v+sc/2)/sc));plate[i]=a<1?1:a>255?255:(u8)a;}if(P_tick)P_tick(3,3);}
static void loadplate(const u8*plate){for(int i=0;i<PN*PN;i++){P_re[i]=plate[i]?((int)plate[i]-128)<<14:0;}}
/** read the label strip out of waves. returns its length, 0 if it can't be read */
static int pic_label(const int*X,u8*out){for(int i=0;i<THIRD;i++)P_soft[i]=0;for(int i=0;i<PHEAD;i++)P_soft[i%THIRD]+=X[2*(PPIC+i)]>>8;
  for(int n=4;n<=MAXMSG;n++){int bits=(n+4)*8;for(int i=0;i<n+4;i++)out[i]=0;for(int b=0;b<bits;b++){int s=0;for(int i=b;i<THIRD;i+=bits)s+=P_soft[i];if(s>0)out[b>>3]|=1<<(b&7);}u32 c=crc32(out,n)^(u32)n*0x9E3779B9u;if(out[0]==0x51&&out[n]==(u8)c&&out[n+1]==(u8)(c>>8)&&out[n+2]==(u8)(c>>16)&&out[n+3]==(u8)(c>>24))return n;}return 0;}
/** read a plate back into rgb (512 x 512 x 3). rounds: how many times to go over what's missing. returns the label's length, 0 = nothing there */
static int pic_read(const u8*plate,u8*rgb,u8*lab,int rounds){pic_init();gains();int left=0;for(int i=0;i<PN*PN;i++)left+=plate[i]!=0;if(left<PN*PN/200)return 0;
  loadplate(plate);towaves(R_);int ln=pic_label(R_,lab);if(!ln)return 0;u32 sc=lab[1]|(u32)lab[2]<<8|(u32)lab[3]<<16;if(P_tick)P_tick(1,rounds+2);
  // what's missing is worked out from what's left: find the waves that explain every grey that survived (conjugate gradients)
  for(int i=0;i<2*PALL;i++){X_[i]=0;D_[i]=R_[i];}i64 rr=0;for(int i=0;i<2*PALL;i++)rr+=((i64)R_[i]*R_[i])>>4;i64 rr0=rr;
  if(left>PN*PN-64)rounds=0;if(!rounds)for(int i=0;i<2*PALL;i++)X_[i]=(int)udiv((i64)R_[i]*PN*PN,left);
  for(int k=0;k<rounds;k++){toplate(D_);for(int i=0;i<PN*PN;i++)if(!plate[i])P_re[i]=0;
    towaves(Q_);i64 dq=0;for(int i=0;i<2*PALL;i++)dq+=((i64)D_[i]*Q_[i])>>4;if(dq<=0)break;i64 al=udiv(rr<<14,dq);i64 r2=0;for(int i=0;i<2*PALL;i++){X_[i]+=(int)(((i64)D_[i]*al)>>14);R_[i]-=(int)(((i64)Q_[i]*al)>>14);r2+=((i64)R_[i]*R_[i])>>4;}
    i64 be=udiv(r2<<14,rr);rr=r2;for(int i=0;i<2*PALL;i++)D_[i]=R_[i]+(int)(((i64)D_[i]*be)>>14);if(P_tick)P_tick(k+2,rounds+2);if(rr*40000<rr0)break;}
  for(int i=0;i<512*512;i++)P_y[i]=0;for(int i=0;i<65536;i++)P_c[0][i]=P_c[1][i]=0;
  {static int sum[PREAL];static u8 cnt[PREAL];for(int i=0;i<PREAL;i++)sum[i]=0,cnt[i]=0;for(int q=0;q<PSLOT;q++){sum[P_w[q]]+=X_[q]/4;cnt[P_w[q]]++;}for(int i=0;i<PREAL;i++)R_[i]=sum[i]/cnt[i]*4;
    // how rough did it come out? the three copies of a wave should agree, so their disagreement is the noise. then every group of waves
    // is turned down by as much of it as is only noise (soft beats grainy)
    i64 ns=0;for(int q=0;q<PSLOT;q++)if(P_w[q]<PDUP){i64 d=X_[q]-R_[P_w[q]];ns+=(d*d)>>4;}ns=udiv(ns,2*PDUP);
    if(left<PN*PN-64){static i64 pw[2][80];static int pc[2][80];for(int c=0;c<2;c++)for(int i=0;i<80;i++)pw[c][i]=pc[c][i]=0;
      #define BAND(i) ((i)<4096?(i)>>9:8+((i)>>11))
      for(int i=0;i<PREAL;i++){int c=P_coef[i]>>20?1:0;pw[c][BAND(i)]+=((i64)R_[i]*R_[i])>>4;pc[c][BAND(i)]++;}
      for(int c=0;c<2;c++)for(int b=0;b<80;b++)if(pc[c][b]){i64 m=udiv(pw[c][b],pc[c][b]),n=(b<8?b*512+511:b<<11)<PDUP?udiv(ns,3):udiv(ns*5,8);pw[c][b]=m>n?udiv((m-n)<<12,m+1):0;}
      for(int i=0;i<PREAL;i++)R_[i]=(int)(((i64)R_[i]*pw[P_coef[i]>>20?1:0][BAND(i)])>>12);}}
  for(int i=0;i<PREAL;i++){u32 v=P_coef[i],c=v>>20,k=v&0xfffff;int n=c?256:512;int a=(int)udiv((i64)R_[i]*sc>>9,P_g[i]);if(c)a/=2;if(!(k%n))a=HALF(a);if(k<(u32)n)a=HALF(a);if(c)P_c[c-1][k]=a;else P_y[k]=a;}
  dct(P_y,512,400,1);dct(P_c[0],256,180,1);dct(P_c[1],256,180,1);
  for(int y=0;y<512;y++)for(int x=0;x<512;x++){int Y=((P_y[y*512+x]+8192*2)>>6)<<0,C[2];/* colour, smoothly between its dots */int fx=x-1,fy=y-1,x0=fx>>1,y0=fy>>1,ax=(fx&1)*2+1,ay=(fy&1)*2+1;if(x0<0)x0=0,ax=0;if(y0<0)y0=0,ay=0;int x1=x0<255?x0+1:x0,y1=y0<255?y0+1:y0;for(int c=0;c<2;c++){int*p=P_c[c];C[c]=((p[y0*256+x0]*(4-ax)+p[y0*256+x1]*ax)*(4-ay)+(p[y1*256+x0]*(4-ax)+p[y1*256+x1]*ax)*ay)>>4;}
    int l=P_y[y*512+x]+(128<<6),r=(l+((C[1]*359)>>8)+32)>>6,g=(l-((C[0]*88+C[1]*183)>>8)+32)>>6,b=(l+((C[0]*454)>>8)+32)>>6;(void)Y;u8*q=rgb+(y*512+x)*3;q[0]=r<0?0:r>255?255:r;q[1]=g<0?0:g>255?255:g;q[2]=b<0?0:b>255?255:b;}
  if(P_tick)P_tick(rounds+2,rounds+2);return ln;}
