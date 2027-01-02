// a holographic plate. the message becomes dots on a sierpinski carpet (a square with its middle taken out, in eight squares with their middles
// taken out, five times over: 32768 dots). what gets stored is not the carpet but the interference pattern it would make (its fourier transform),
// so every patch of the plate carries a little of every dot: lose part of it and the whole message gets dimmer, no part of it goes missing.
//  - the carpet is the same turned half way round, and so is the fourier transform of any real picture: one half of it is the other, nothing is wasted
//  - a message fills the plate whatever its length. 2041 letters go in once, 1017 twice, 505 four times, and so on: the shorter, the tougher
//  - each bit is woven into the next six (a convolutional code), so a few lost dots are worked out from the ones around them
#define HN 256
#define DOTS 16384
#define SLOTS 32768
#define MAXMSG 2041
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef long long i64;
static int hre[HN*HN], him[HN*HN]; static short tw[HN]; // tw: cosine, 14 bits
static u16 cellat[DOTS]; static int soft[SLOTS]; static u32 trace_[SLOTS/2][2];
/** four bytes at a time from tables it makes the first time */
static u32 crc32(const u8*p,int n){static u32 T[4][256];if(!T[0][1])for(int k=0;k<4;k++)for(u32 i=0;i<256;i++){u32 c=k?T[k-1][i]:i;if(k)c=c>>8^T[0][c&255];else for(int j=0;j<8;j++)c=(c>>1)^(0xEDB88320u&-(c&1));T[k][i]=c;}
  u32 c=~0u;for(;n>3;n-=4,p+=4){c^=(u32)p[0]|(u32)p[1]<<8|(u32)p[2]<<16|(u32)p[3]<<24;c=T[3][c&255]^T[2][c>>8&255]^T[1][c>>16&255]^T[0][c>>24];}while(n-->0)c=c>>8^T[0][(c^*p++)&255];return ~c;}
static inline int mul14(int a,int b){return (int)(((i64)a*b)>>14);}
static void holo_init(void){
  // cosine by turning a unit arrow one step at a time (30-bit), no maths chip needed
  i64 c=1073741824,s=0; const i64 C=1073418433,S=26350943; // cos and sin of 2pi/256
  for(int i=0;i<HN;i++){tw[i]=(short)((c+32768)>>16);i64 n=(c*C-s*S)>>30;s=(c*S+s*C)>>30;c=n;}
  int n=0;for(int y=0;y<243;y++)for(int x=121+(y>=121);x<243;x++){int a=x,b=y;while((a|b)&&!(a%3==1&&b%3==1)){a/=3;b/=3;}if(!(a|b))cellat[n++]=(u16)(((y-121)&255)*HN+x-121);}
}
static void fft1(int*r,int*m,int st,int inv){
  for(int i=1,j=0;i<HN;i++){int b=HN>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){int t=r[i*st];r[i*st]=r[j*st];r[j*st]=t;t=m[i*st];m[i*st]=m[j*st];m[j*st]=t;}}
  for(int len=2;len<=HN;len<<=1){int h=len>>1,q=HN/len;for(int k=0;k<h;k++){int a=k*q,wr=tw[a],wi=tw[(a+64)&255];if(inv)wi=-wi; // sin(a) = -cos(a+90)
    for(int i=k;i<HN;i+=len){int u=i*st,v=(i+h)*st,xr=mul14(r[v],wr)-mul14(m[v],wi),xi=mul14(r[v],wi)+mul14(m[v],wr);r[v]=r[u]-xr;m[v]=m[u]-xi;r[u]+=xr;m[u]+=xi;}}}
}
static void fft2(int inv){for(int y=0;y<HN;y++)fft1(hre+y*HN,him+y*HN,1,inv);for(int x=0;x<HN;x++)fft1(hre+x,him+x,HN,inv);}
static u32 hseed; static int hrand(void){hseed^=hseed<<13;hseed^=hseed>>17;hseed^=hseed<<5;return (hseed>>7)&3;}
static int isqrt(u32 v){u32 r=0,b=1u<<30;while(b>v)b>>=2;while(b){if(v>=r+b){v-=r+b;r=(r>>1)+b;}else r>>=1;b>>=2;}return (int)r;}
/** where the i-th of the 32768 places for a bit is: scattered, so neighbours in the message are never neighbours in the carpet */
static inline u32 slotof(u32 i){i=(i*20077u+977u)&(SLOTS-1);i^=i>>7;return (i*12345u)&(SLOTS-1);}
static inline int even(u32 v){v^=v>>4;v^=v>>2;return (v^v>>1)&1;}
#define ROOM(c) ((DOTS>>(c))/8-1) // bytes that fit when the message goes in 1, 2, 4 ... 128 times; the last one lets the weave run out
/** press n bytes (1..2041) into a 256x256 plate of greys 1..255 (0 means eaten) */
static void holo_press(const u8*msg,int n,u8*plate){
  static u8 f[DOTS/8];int c=7;while(ROOM(c)<n+6)c--;int room=ROOM(c);for(int i=0;i<=room;i++)f[i]=0;
  f[0]=(u8)n;f[1]=(u8)(n>>8);for(int i=0;i<n;i++)f[2+i]=msg[i];u32 k=crc32(f,room-4);for(int i=0;i<4;i++)f[room-4+i]=(u8)(k>>(8*i));
  int steps=DOTS>>c,m=steps*2;u32 w=0;for(int i=0;i<HN*HN;i++)hre[i]=him[i]=0;
  for(int i=0;i<steps;i++){w=(w<<1|(f[i>>3]>>(i&7)&1))&127;for(int j=0;j<2;j++)for(int s=i*2+j;s<SLOTS;s+=m){u32 q=slotof(s);(q&1?him:hre)[cellat[q>>1]]=even(w&(j?0133:0171))^(q*2654435761u>>31)?-256:256;}}
  fft2(0);u32 acc=0;for(int i=0;i<HN*HN;i++){int a=hre[i]>>4;acc+=((u32)(a*a))>>14;}int sd=isqrt(acc>>2)<<4;if(sd<1)sd=1; // rms
  for(int i=0;i<HN*HN;i++){int a=128+hre[i]/((sd*3)/127+1);plate[i]=a<1?1:a>255?255:a;}
}
/** the most likely message behind what came back: every way the bits could have gone is followed at once, 64 of them alive at a time. 1 when it adds up */
static int unweave(int c,u8*f){
  int steps=DOTS>>c,m=steps*2,room=ROOM(c);static int cost[2][64];static signed char sg[64][2];if(!sg[0][0])for(int s=0;s<64;s++)for(int j=0;j<2;j++)sg[s][j]=even(s<<1&(j?0133:0171))?-1:1;
  int*a=cost[0],*b=cost[1];for(int s=0;s<64;s++)a[s]=s?-(1<<28):0;
  for(int i=0;i<steps;i++){int v0=0,v1=0;for(int s=i*2;s<SLOTS;s+=m){v0+=soft[s];v1+=soft[s+1];}
    u32 t0=0,t1=0;for(int s=0;s<32;s++){ // s and s+32 lead to 2s and 2s+1; both taps hold the newest and the oldest bit, so the signs just flip
      int d=sg[s][0]*v0+sg[s][1]*v1,p=a[s]+d,q=a[s+32]-d,r=a[s]-d,z=a[s+32]+d;b[2*s]=p>q?p:q;b[2*s+1]=r>z?r:z;u32 h=p<=q,g=r<=z;if(s<16)t0|=h<<(2*s)|g<<(2*s+1);else t1|=h<<(2*s-32)|g<<(2*s-31);}
    trace_[i][0]=t0;trace_[i][1]=t1;if(!(i&255)){int k=b[0];for(int s=0;s<64;s++)b[s]-=k;}int*t=a;a=b;b=t;}
  int s=0;for(int i=0;i<=room;i++)f[i]=0;for(int i=steps-1;i>=0;i--){f[i>>3]|=(u8)((s&1)<<(i&7));s=s>>1|(int)(trace_[i][s>>5]>>(s&31)&1)<<5;}
  u32 k=crc32(f,room-4),w=0;for(int i=0;i<4;i++)w|=(u32)f[room-4+i]<<(8*i);int n=f[0]|f[1]<<8;return k==w&&n>0&&n<=room-6;
}
/** plates from before the carpet: 87 letters at most, 2187 dots on a sierpinski triangle, three times over. people have some saved, so they still read */
#define OLDMSG 87
#define THIRD 729
static int holo_old(u8*out){
  hseed=0x90DE00B0u;for(int i=0;i<THIRD;i++)soft[i]=0;
  for(int i=0;i<3*THIRD;i++){int t=i,x=0,y=0;for(int w=729;w;w/=3){int d=t/w;t%=w;x=x*2+(d==1);y=y*2+(d==2);}int p=hrand(),k=(y+64)*HN+x+1,v=p==0?hre[k]:p==1?him[k]:p==2?-hre[k]:-him[k];soft[i%THIRD]+=v>>8;}
  for(int n=1;n<=OLDMSG;n++){int bits=(n+4)*8;for(int i=0;i<n+4;i++)out[i]=0;for(int b=0;b<bits;b++){int s=0;for(int i=b;i<THIRD;i+=bits)s+=soft[i];if(s>0)out[b>>3]|=1<<(b&7);}
    u32 c=crc32(out,n)^(u32)n*0x9E3779B9u,w=0;for(int i=0;i<4;i++)w|=(u32)out[n+i]<<(8*i);if(c==w)return n;}
  return 0;
}
/** read a plate back. returns the length, 0 when too little is left. out needs 2048 bytes */
static int holo_read(const u8*plate,u8*out){
  for(int i=0;i<HN*HN;i++){hre[i]=plate[i]?((int)plate[i]-128)*16:0;him[i]=0;}fft2(1);
  for(u32 i=0;i<SLOTS;i++){u32 q=slotof(i);int v=(q&1?him:hre)[cellat[q>>1]]>>6;soft[i]=q*2654435761u>>31?-v:v;}
  for(int c=7;c>=0;c--)if(unweave(c,out)){int n=out[0]|out[1]<<8;for(int i=0;i<n;i++)out[i]=out[i+2];return n;}
  return holo_old(out);
}
