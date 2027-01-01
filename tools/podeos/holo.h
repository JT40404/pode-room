// a holographic plate. the message becomes dots on a sierpinski triangle; the picture that gets stored is not the triangle but the
// interference pattern it would make (its fourier transform), so every patch of the plate carries a little of every dot.
//  - fractal: the triangle is three smaller copies of itself, and each copy holds the entire message (and so on down: 2187 dots)
//  - holographic: lose part of the plate and the whole message gets dimmer, instead of part of it going missing
#define HN 256
#define HL 8
#define CELLS 2187
#define THIRD 729
#define MAXMSG 87
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef long long i64;
static int hre[HN*HN], him[HN*HN]; static short tw[HN]; // tw: cosine, 14 bits
static u16 cellat[CELLS]; static int soft[THIRD];
static u32 crc32(const u8*p,int n){u32 c=~0u;while(n--){c^=*p++;for(int k=0;k<8;k++)c=(c>>1)^(0xEDB88320u&-(c&1));}return ~c;}
static inline int mul14(int a,int b){return (int)(((i64)a*b)>>14);}
static void holo_init(void){
  // cosine by turning a unit arrow one step at a time (30-bit), no maths chip needed
  i64 c=1073741824,s=0; const i64 C=1073418433,S=26350943; // cos and sin of 2pi/256
  for(int i=0;i<HN;i++){tw[i]=(short)((c+32768)>>16);i64 n=(c*C-s*S)>>30;s=(c*S+s*C)>>30;c=n;}
  for(int i=0;i<CELLS;i++){int t=i,x=0,y=0;static const int w[7]={729,243,81,27,9,3,1};for(int k=0;k<7;k++){int d=t/w[k];t%=w[k];x=x*2+(d==1);y=y*2+(d==2);}cellat[i]=(u16)((y+64)*HN+x);}
  // (y runs from 64, x from 0..127; x is nudged by 1 so nothing sits on the plate's own mirror line)
  for(int i=0;i<CELLS;i++)cellat[i]+=1;
}
static void fft1(int*r,int*m,int st,int inv){
  for(int i=1,j=0;i<HN;i++){int b=HN>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){int t=r[i*st];r[i*st]=r[j*st];r[j*st]=t;t=m[i*st];m[i*st]=m[j*st];m[j*st]=t;}}
  for(int len=2;len<=HN;len<<=1){int h=len>>1,q=HN/len;for(int k=0;k<h;k++){int a=k*q,wr=tw[a],wi=tw[(a+64)&255];if(inv)wi=-wi; // sin(a) = -cos(a+90)
    for(int i=k;i<HN;i+=len){int u=i*st,v=(i+h)*st,xr=mul14(r[v],wr)-mul14(m[v],wi),xi=mul14(r[v],wi)+mul14(m[v],wr);r[v]=r[u]-xr;m[v]=m[u]-xi;r[u]+=xr;m[u]+=xi;}}}
}
static void fft2(int inv){for(int y=0;y<HN;y++)fft1(hre+y*HN,him+y*HN,1,inv);for(int x=0;x<HN;x++)fft1(hre+x,him+x,HN,inv);}
static u32 hseed; static int hrand(void){hseed^=hseed<<13;hseed^=hseed>>17;hseed^=hseed<<5;return (hseed>>7)&3;}
static int isqrt(u32 v){u32 r=0,b=1u<<30;while(b>v)b>>=2;while(b){if(v>=r+b){v-=r+b;r=(r>>1)+b;}else r>>=1;b>>=2;}return (int)r;}
/** press n bytes (1..87) into a 256x256 plate of greys 1..255 (0 means eaten) */
static void holo_press(const u8*msg,int n,u8*plate){
  u8 f[MAXMSG+4];for(int i=0;i<n;i++)f[i]=msg[i];u32 c=crc32(msg,n)^(u32)n*0x9E3779B9u;for(int i=0;i<4;i++)f[n+i]=(u8)(c>>(8*i));
  int bits=(n+4)*8;for(int i=0;i<HN*HN;i++)hre[i]=him[i]=0;hseed=0x90DE0000u|0xB0;
  for(int i=0;i<CELLS;i++){int b=(i%THIRD)%bits,v=(f[b>>3]>>(b&7))&1?256:-256,p=hrand(),k=cellat[i];hre[k]=p==0?v:p==2?-v:0;him[k]=p==1?v:p==3?-v:0;}
  fft2(0);u32 acc=0;for(int i=0;i<HN*HN;i++){int a=hre[i]>>4;acc+=((u32)(a*a))>>14;}int sd=isqrt((acc>>2)*1u)<<4;if(sd<1)sd=1; // rms
  for(int i=0;i<HN*HN;i++){int a=128+hre[i]/((sd*3)/127+1);plate[i]=a<1?1:a>255?255:a;}
}
/** read a plate back. returns the length (0 when too little is left); out needs 92 bytes. strength: how clear it came out, 0..100 */
static int holo_read(const u8*plate,u8*out,int*strength){
  for(int i=0;i<HN*HN;i++){hre[i]=plate[i]?((int)plate[i]-128)*16:0;him[i]=0;}fft2(1);hseed=0x90DE0000u|0xB0;for(int i=0;i<THIRD;i++)soft[i]=0;
  for(int i=0;i<CELLS;i++){int p=hrand(),k=cellat[i];int v=p==0?hre[k]:p==1?him[k]:p==2?-hre[k]:-him[k];soft[i%THIRD]+=v>>8;}
  for(int n=1;n<=MAXMSG;n++){int bits=(n+4)*8;int ok=0,tot=0;for(int i=0;i<n+4;i++)out[i]=0;
    for(int b=0;b<bits;b++){int s=0;for(int i=b;i<THIRD;i+=bits){s+=soft[i];tot+=soft[i]<0?-soft[i]:soft[i];}ok+=s<0?-s:s;if(s>0)out[b>>3]|=1<<(b&7);}
    u32 c=crc32(out,n)^(u32)n*0x9E3779B9u;if(out[n]==(u8)c&&out[n+1]==(u8)(c>>8)&&out[n+2]==(u8)(c>>16)&&out[n+3]==(u8)(c>>24)){if(strength)*strength=tot>100?ok/(tot/100):0;return n;}}
  if(strength)*strength=0;return 0;
}
