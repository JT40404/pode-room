// pode os. one address space, no users, no protection, everything in ring 0: the shell, the compiler, pode's own code.
void*memcpy(void*d,const void*s,unsigned n); void*memset(void*d,int c,unsigned n);
#include "lz.h"
#include "holo.h"
#include "picture.h"
#include "shape.h"
#include "face.h"
typedef struct{u32 edi,esi,ebp,esp,ebx,edx,ecx,eax,no,err,eip,cs,fl;}Regs;
void*memcpy(void*d,const void*s,unsigned n){u8*a=d;const u8*b=s;while(n--)*a++=*b++;return d;}
void*memset(void*d,int c,unsigned n){u8*a=d;while(n--)*a++=(u8)c;return d;}
__attribute__((target("general-regs-only"))) static inline void outb(u16 p,u8 v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
__attribute__((target("general-regs-only"))) static inline u8 inb(u16 p){u8 v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static int len(const char*s){int n=0;while(s[n])n++;return n;}
static int same(const char*a,const char*b){while(*a&&*a==*b)a++,b++;return *a==*b;}
/* ---- screen: 640x480. the left is where you type, the right is his plate, his reading and his face ---- */
static u8 back[640*480]; static u8*lfb; static int dy0=480,dy1=0;
#define FONT ((u8*)0x5000)
#define COLS 46
#define ROWS 28
static char txt[ROWS][COLS]; static u8 tcol[ROWS][COLS]; static int cx,cy; static u8 ink=10; static int quiet;
#define PX 376
#define PY 24
static void dirty(int a,int b){if(a<0)a=0;if(b>480)b=480;if(a<dy0)dy0=a;if(b>dy1)dy1=b;}
static void flush(void){if(dy1<=dy0||!lfb)return;u32*d=(u32*)(lfb+dy0*640),*s=(u32*)(back+dy0*640);int n=(dy1-dy0)*160;__asm__ volatile("rep movsl":"+S"(s),"+D"(d),"+c"(n)::"memory");dy0=480;dy1=0;}
static void fill(int x,int y,int w,int h,int c){for(int j=y<0?0:y;j<y+h&&j<480;j++)for(int i=x<0?0:x;i<x+w&&i<640;i++)back[j*640+i]=(u8)c;dirty(y,y+h);}
static void glyph(int x,int y,u8 ch,int f,int b){const u8*g=FONT+ch*16;for(int j=0;j<16;j++){u8*p=back+(y+j)*640+x;u8 m=g[j];for(int i=0;i<8;i++)p[i]=(m<<i)&128?f:b;}dirty(y,y+16);}
static void label(int x,int y,const char*s,int f,int b){for(;*s;s++,x+=8)glyph(x,y,(u8)*s,f,b);}
static void cell(int r,int c){glyph(4+c*8,24+r*16,(u8)(txt[r][c]?txt[r][c]:' '),tcol[r][c],0);}
static void cursor(int on){if(cx<COLS)fill(4+cx*8,24+cy*16+13,8,2,on?11:0);}
static void scroll(void){for(int r=0;r<ROWS-1;r++)for(int c=0;c<COLS;c++){txt[r][c]=txt[r+1][c];tcol[r][c]=tcol[r+1][c];}for(int c=0;c<COLS;c++)txt[ROWS-1][c]=0;
  for(int y=24;y<24+(ROWS-1)*16;y++)memcpy(back+y*640,back+(y+16)*640,4+COLS*8);fill(0,24+(ROWS-1)*16,4+COLS*8,16,0);dirty(24,24+ROWS*16);}
static int mute; static void ser(char c){if(!mute)outb(0x3f8,(u8)c);}
static void nl(void){cursor(0);cx=0;if(++cy>=ROWS){scroll();cy=ROWS-1;}}
static void putc(char c){ser(c);if(quiet)return;if(c=='\n'){nl();return;}if(cx>=COLS)nl();txt[cy][cx]=c;tcol[cy][cx]=ink;cell(cy,cx);cx++;}
static void puts(const char*s){while(*s)putc(*s++);}
static void putn(int v){char b[12];int i=11;b[i]=0;u32 u=v<0?0u-(u32)v:(u32)v;do b[--i]='0'+u%10;while(u/=10);if(v<0)b[--i]='-';puts(b+i);}
static void puthx(u32 v,int d){while(d--)putc("0123456789abcdef"[(v>>(d*4))&15]);}
static void inks(int c,const char*s){int o=ink;ink=c;puts(s);ink=o;}
/* ---- time, keys, stopping ---- */
static volatile u32 ticks; static volatile int brk; static volatile u8 kq[256]; static volatile u8 kh,kt; static int shift,ctrl,caps; static u32 quakes,since;
static const char km[]="\0\0331234567890-=\b\tqwertyuiop[]\n\0asdfghjkl;'`\0\\zxcvbnm,./\0*\0 ", ks[]="\0\033!@#$%^&*()_+\b\tQWERTYUIOP{}\n\0ASDFGHJKL:\"~\0|ZXCVBNM<>?\0*\0 ";
#define UP 1
#define DOWN 2
__attribute__((target("general-regs-only"))) static void kput(u8 c){kq[kh++]=c;}
__attribute__((target("general-regs-only"))) static void keyirq(void){u8 s=inb(0x60);static int e0;if(s==0xe0){e0=1;return;}int up=s&128;s&=127;if(s==42||s==54){if(!e0)shift=!up;e0=0;return;}if(s==29){ctrl=!up;e0=0;return;}if(up){e0=0;return;}if(s==58){caps^=1;return;}
  if(s==72){kput(UP);e0=0;return;}if(s==80){kput(DOWN);e0=0;return;}if(e0&&s!=28&&s!=53){e0=0;return;}e0=0;if(s>=58)return;char c=shift?ks[s]:km[s];if(caps&&((c>='a'&&c<='z')||(c>='A'&&c<='Z')))c^=32;
  if(ctrl&&(c=='c'||c=='C')){brk=1;return;}if(c==27){brk=1;return;}if(c)kput((u8)c);}
static void*jb[5]; static const char*why; static u32 whyat;
__attribute__((noreturn)) __attribute__((target("general-regs-only"))) static void out_of_here(const char*w,u32 at){why=w;whyat=at;__asm__ volatile("sti");__builtin_longjmp(jb,1);}
static void nosound(void){outb(0x61,inb(0x61)&0xfc);}
__attribute__((target("general-regs-only"))) void trap(Regs*r){
  if(r->no>=32){if(r->no==32){ticks++;if(mute&&ticks-since>100)brk=1;}else if(r->no==33)keyirq();if(r->no>=40)outb(0xa0,0x20);outb(0x20,0x20);return;}
  static const char*N[]={"divided by zero","debug","nmi","breakpoint","overflow","out of bounds","that isn't an instruction","no device","fell twice","?","bad tss","no segment","stack trouble","protection fault","page fault"};
  quakes++;out_of_here(r->no<15?N[r->no]:"something the cpu hated",r->eip);
}
static struct{u16 lo,sel;u8 z,t;u16 hi;}__attribute__((packed)) idt[256]; struct Ptr{u16 n;u32 a;}__attribute__((packed)); extern u32 stubs[];
static void irq_init(void){for(int i=0;i<48;i++){idt[i].lo=stubs[i]&0xffff;idt[i].hi=stubs[i]>>16;idt[i].sel=8;idt[i].t=0x8e;}struct Ptr p={sizeof idt-1,(u32)idt};__asm__ volatile("lidt %0"::"m"(p));
  outb(0x20,0x11);outb(0xa0,0x11);outb(0x21,32);outb(0xa1,40);outb(0x21,4);outb(0xa1,2);outb(0x21,1);outb(0xa1,1);outb(0x21,0xfc);outb(0xa1,0xff);
  outb(0x43,0x36);outb(0x40,11932&255);outb(0x40,11932>>8);__asm__ volatile("sti");}
static void bar(void);
static void idle(void){bar();flush();__asm__ volatile("hlt");if(brk)out_of_here("stopped",0);}
/* ---- plates ---- */
#define PLATES 32
static u8 plate[PLATES][HN*HN]; static int cur,pn;
static void edge(void){fill(PX-2,PY-2,260,1,2);fill(PX-2,PY+257,260,1,2);fill(PX-2,PY-2,1,260,2);fill(PX+257,PY-2,1,260,2);}
static void showplate(void){if(quiet)return;((volatile u32*)0x6100)[15]=0;((volatile u32*)0x6100)[14]=(u32)cur;u8*p=plate[cur];for(int y=0;y<256;y++){u8*d=back+(PY+y)*640+PX;for(int x=0;x<256;x++){u8 v=p[y*256+x];d[x]=v?64+(v>>2):0;}}dirty(PY,PY+256);}
static void showread(void){ // what the light brings back: the carpet, out of the plate. both halves of it, every second dot
  if(quiet)return;int mx=256;for(int i=0;i<DOTS;i+=5){int k=cellat[i],a=hre[k]<0?-hre[k]:hre[k],b=him[k]<0?-him[k]:him[k];if(a+b>mx)mx=a+b;}
  for(int y=0;y<128;y++)for(int x=0;x<128;x++){int m=0;for(int q=0;q<4;q++){int k=((y*2+(q>>1)-128)&255)*256+((x*2+(q&1)-128)&255),a=hre[k]<0?-hre[k]:hre[k],b=him[k]<0?-him[k]:him[k];if(a+b>m)m=a+b;}int v=m/(mx/64+1);back[(312+y)*640+PX+x]=64+(v>63?63:v);}dirty(312,440);}
/** the picture this machine started from is still in memory, upside down and blue first like every bmp. he draws himself from it */
#define PIC ((const u8*)0x3000000)
#define FACE 120
static void face(void){for(int y=0;y<FACE;y++)for(int x=0;x<FACE;x++){int c[3]={0},n=0;for(int j=y*512/FACE;j<(y+1)*512/FACE;j++)for(int i=x*512/FACE;i<(x+1)*512/FACE;i++,n++)for(int k=0;k<3;k++)c[k]+=PIC[((511-j)*512+i)*3+2-k];
  int best=0,bd=1<<30;for(int p=0;p<31;p++){int d=0;for(int k=0;k<3;k++){int e=c[k]/n-face_pal[p*3+k];d+=e*e;}if(d<bd){bd=d;best=p;}}back[(312+y)*640+PX+256-FACE+x]=(u8)(161+best);}dirty(312,312+FACE);}
static void side(void){edge();label(PX,290,"what it reads back",2,0);face();}
/* ---- whole pictures. the page puts one in rgb (or a saved plate in big) and types picture() or hang(); the addresses are at 0x6100 ---- */
static u8 big[PN*PN],rgb[512*512*3],biglab[100]; static u8 bigmsg[PMSG+4],heard[PMSG+4]; static int bigon; static u8 cube[144]; static volatile u32*const box=(volatile u32*)0x6100; static u32 ref[4+768];
static const u8 bay[4][4]={{0,8,2,10},{12,4,14,6},{3,11,1,9},{15,7,13,5}};
static void showbig(void){if(quiet)return;box[15]=1;for(int y=0;y<256;y++)for(int x=0;x<256;x++){u8 v=big[y*4*PN+x*4];back[(PY+y)*640+PX+x]=v?64+(v>>2):0;}dirty(PY,PY+256);}
static void showpic(void){if(quiet)return;box[15]=2;for(int y=0;y<256;y++)for(int x=0;x<256;x++){const u8*q=rgb+(y*1024+x*2)*3;int d=bay[y&3][x&3]*16+8,R=(q[0]*5+d)>>8,G=(q[1]*5+d)>>8,B=(q[2]*3+d)>>8;back[(PY+y)*640+PX+x]=cube[R*24+G*4+B];}
  for(int y=0;y<128;y++)for(int x=0;x<128;x++){u8 v=big[y*8*PN+x*8];back[(312+y)*640+PX+x]=v?64+(v>>2):0;}dirty(PY,440);}
static void bar(void); static void progress(int a,int b){if(quiet)return;fill(PX,444,256*a/b,3,11);if(a==b)fill(PX,444,256,3,0);bar();flush();if(brk){fill(PX,444,256,3,0);out_of_here("stopped",0);}}
/* ---- pode mode: the language. one pass, straight to machine code ---- */
enum{T_END,T_NL,T_NUM,T_STR,T_ID,T_OP};
enum{S_BEAN,S_BOWL,S_MAKE,S_BUILT};
#define CODEMAX (512*1024)
#define MAXS 1024
static u8 code[CODEMAX]; static u32 cp; static char pool[128*1024]; static u32 pp; static int heap[1024*1024]; static u32 hp;
static struct Sym{char n[20];u8 kind;int nargs;u32 v;u32 src,srcn,at,end;u8 gives;}sym[MAXS]; static int nsym,nbuilt; static u32 ftab[MAXS]; static u8 isfn[MAXS]; static u32 leafa,leafz,cmpz; // where the last plain value or comparison went, so it can be folded into what follows
static struct{char n[20];int off;}loc[64]; static int nloc,infn,frame_n,gave; static char srcs[256*1024]; static u32 sp_;
static const char*src0,*sp,*tokat; static int tk,tv; static char ts[256]; static int tl;
static int expects,passes;
__attribute__((noreturn)) static void err(const char*m){out_of_here(m,0);}
static void e1(int b){if(cp>=CODEMAX-16)err("out of room for code");code[cp++]=(u8)b;}
static void e4(u32 v){e1(v);e1(v>>8);e1(v>>16);e1(v>>24);}
static void eb(const char*h){for(;*h;h++){if(*h==' ')continue;int a=*h<='9'?*h-'0':*h-'a'+10;h++;int b=*h<='9'?*h-'0':*h-'a'+10;e1(a*16+b);}}
static int al(char c){return (c>='a'&&c<='z')||(c>='A'&&c<='Z')||c=='_';} static int dg(char c){return c>='0'&&c<='9';}
static void next(void){while(*sp==' '||*sp=='\t'||*sp=='\r')sp++;if(sp[0]=='/'&&sp[1]=='/')while(*sp&&*sp!='\n')sp++;tokat=sp;char c=*sp;if(!c){tk=T_END;return;}if(c=='\n'||c==';'){sp++;tk=T_NL;return;}
  if(dg(c)){u32 v=0;tk=T_NUM;if(c=='0'&&sp[1]=='x'){sp+=2;for(;;sp++){int d=dg(*sp)?*sp-'0':*sp>='a'&&*sp<='f'?*sp-87:*sp>='A'&&*sp<='F'?*sp-55:-1;if(d<0)break;v=v*16+d;}}else while(dg(*sp))v=v*10+(*sp++-'0');tv=(int)v;return;}
  if(al(c)){tl=0;while(al(*sp)||dg(*sp)){if(tl<19)ts[tl++]=*sp;sp++;}ts[tl]=0;tk=T_ID;return;}
  if(c=='"'){tk=T_STR;tl=0;sp++;while(*sp!='"'){if(!*sp||*sp=='\n')err("a string that never ends");char d=*sp++;if(d=='\\'){d=*sp++;if(d=='n')d='\n';}if(tl<250)ts[tl++]=d;}sp++;ts[tl]=0;return;}
  if(c=='\''&&sp[1]&&sp[2]=='\''){tk=T_NUM;tv=(u8)sp[1];sp+=3;return;}
  tk=T_OP;ts[0]=c;ts[1]=ts[2]=0;char d=sp[1];if((d=='='&&(c=='='||c=='!'||c=='<'||c=='>'))||(c=='&'&&d=='&')||(c=='|'&&d=='|')||(c=='<'&&d=='<')||(c=='>'&&d=='>')){ts[1]=d;sp++;}sp++;}
static int op(const char*s){return tk==T_OP&&same(ts,s);} static int kw(const char*s){return tk==T_ID&&same(ts,s);}
static char emsg[96]; static void want(const char*s){if(!op(s)){char*p=emsg;const char*a="i wanted ";while(*a)*p++=*a++;while(*s)*p++=*s++;a=" here";while(*a)*p++=*a++;*p=0;err(emsg);}next();}
static void skipnl(void){while(tk==T_NL)next();}
static int find(const char*s){for(int i=nsym-1;i>=0;i--)if(same(sym[i].n,s))return i;return -1;} static int lfind(const char*s){for(int i=nloc-1;i>=0;i--)if(same(loc[i].n,s))return i;return -1;}
static int add(const char*s,int k){if(nsym>=MAXS)err("out of room for names");int i=nsym++;memset(&sym[i],0,sizeof sym[i]);for(int j=0;j<19&&s[j];j++)sym[i].n[j]=s[j];sym[i].kind=k;return i;}
static void expr(void); static void lor(void); static void block(void);
static void leaf(u32 a){leafa=a;leafz=cp;} static int isleaf(u32 a){return leafz==cp&&leafa==a&&cp>a;}
static u32 rd4(u32 a){return code[a]|code[a+1]<<8|code[a+2]<<16|(u32)code[a+3]<<24;}
/** the value just made goes on the stack: straight from where it lives when it is a plain one */
static void push(u32 a){if(isleaf(a)){u8 k=code[a];u32 v=rd4(a+(k==0x8b?2:1));cp=a;if(k==0xb8){if((int)v>=-128&&(int)v<128){e1(0x6a);e1(v);}else{e1(0x68);e4(v);}}else if(k==0xa1){e1(0xff);e1(0x35);e4(v);}else{e1(0xff);e1(0xb5);e4(v);}}else e1(0x50);}
static u32 str(const char*s){int n=len(s)+1;if(pp+n>sizeof pool)err("out of room for words");u32 a=(u32)pool+pp;memcpy(pool+pp,s,n);pp+=n;return a;}
static void unknown(const char*s){char*p=emsg;const char*a="i don't know ";while(*a)*p++=*a++;while(*s)*p++=*s++;*p=0;err(emsg);}
static void call(int i){struct Sym s=sym[i];next();next();skipnl();int n=0;while(!op(")")){u32 a0=cp;expr();push(a0);n++;skipnl();if(op(",")){next();skipnl();}else if(!op(")"))want(")");}next();
  if(s.kind==S_BUILT?s.nargs!=n&&s.nargs>=0:s.nargs!=n){char*p=emsg;const char*a=s.n;while(*a)*p++=*a++;a=" takes ";while(*a)*p++=*a++;*p++='0'+s.nargs%10;a=s.nargs==1?" thing":" things";while(*a)*p++=*a++;*p=0;err(emsg);}
  if(s.kind==S_BUILT){eb("89e0");e1(0x6a);e1(n);e1(0x50);e1(0xb8);e4(s.v);eb("ffd0");e1(0x81);e1(0xc4);e4(8+n*4);}else{e1(0xff);e1(0x15);e4((u32)&ftab[i]);if(n){e1(0x81);e1(0xc4);e4(n*4);}}}
static void prim(void){
  if(tk==T_NUM){u32 a=cp;e1(0xb8);e4(tv);leaf(a);next();return;}
  if(tk==T_STR){e1(0xb8);e4(str(ts));next();return;}
  if(op("(")){next();skipnl();expr();skipnl();want(")");return;}
  if(op("-")){next();u32 a=cp;prim();if(isleaf(a)&&code[a]==0xb8){u32 v=0u-rd4(a+1);cp=a;e1(0xb8);e4(v);leaf(a);}else eb("f7d8");return;}
  if(op("!")){next();prim();eb("85c0 0f94c0 0fb6c0");return;}
  if(op("~")){next();prim();eb("f7d0");return;}
  if(tk==T_ID){int l=lfind(ts);if(l>=0&&*sp!='('){u32 a=cp;e1(0x8b);e1(0x85);e4(loc[l].off);leaf(a);next();}
    else{int i=find(ts);if(i<0)unknown(ts);if(sym[i].kind>=S_MAKE){const char*q=sp;while(*q==' ')q++;if(*q!='(')err("that one is a maker: call it with ( )");sp=q;call(i);}
      else if(sym[i].kind==S_BEAN){u32 a=cp;e1(0xa1);e4(sym[i].v);leaf(a);next();}else{u32 a=cp;e1(0xb8);e4(sym[i].v);leaf(a);next();}}
    while(op("[")){u32 a=leafa;int k=leafz==cp&&code[a]==0xb8;u32 base=k?rd4(a+1):0;if(k){cp=a;next();expr();want("]");eb("8b0485");e4(base);}else{e1(0x50);next();expr();want("]");eb("59 8b0481");}}return;}
  err("i don't follow this part");}
static int prec(void){if(tk!=T_OP)return 0;if(op("*")||op("/")||op("%"))return 6;if(op("+")||op("-"))return 5;if(op("<<")||op(">>"))return 4;if(op("<")||op(">")||op("<=")||op(">="))return 3;if(op("==")||op("!="))return 2;if(op("&")||op("|")||op("^"))return 1;return 0;}
static void cc(char a,char b){eb("0f");e1(a=='='?0x94:a=='!'?0x95:a=='<'?(b?0x9e:0x9c):(b?0x9d:0x9f));eb("c0 0fb6c0");cmpz=cp;}
/** eax (op) a plain value, without going through the stack */
static void direct(char a,char b,u32 at){u8 k=code[at];u32 v=rd4(at+(k==0x8b?2:1));cp=at;int n=k==0xb8,d=k==0x8b;
  #define OPS(imm,mem) if(n){e1(imm);e4(v);}else{e1(mem);e1(d?0x85:0x05);e4(v);}
  if(a=='+'){OPS(0x05,0x03)}else if(a=='-'){OPS(0x2d,0x2b)}else if(a=='&'){OPS(0x25,0x23)}else if(a=='|'){OPS(0x0d,0x0b)}else if(a=='^'){OPS(0x35,0x33)}
  else if(a=='*'){int s=0;while(n&&s<31&&(1u<<s)!=v)s++;if(n&&s<31){if(s){eb("c1e0");e1(s);}}else if(n){eb("69c0");e4(v);}else{eb("0faf");e1(d?0x85:0x05);e4(v);}}
  else if(n&&b==a&&(a=='<'||a=='>')){eb(a=='<'?"c1e0":"c1f8");e1(v&31);}
  else if(a=='/'||a=='%'||(b==a&&a!='='&&a!='!')){if(n){e1(0xb9);e4(v);}else{e1(0x8b);e1(d?0x8d:0x0d);e4(v);}if(a=='/')eb("99 f7f9");else if(a=='%')eb("99 f7f9 89d0");else eb(a=='<'?"d3e0":"d3f8");}
  else{OPS(0x3d,0x3b) cc(a,b);}}
static int fold(char a,char b,int x,int y,int*o){unsigned u=(unsigned)x,w=(unsigned)y;if(a=='+')*o=(int)(u+w);else if(a=='-')*o=(int)(u-w);else if(a=='*')*o=(int)(u*w);else if(a=='&')*o=x&y;else if(a=='|')*o=x|y;else if(a=='^')*o=x^y;else if(a=='<'&&b=='<')*o=(int)(u<<(w&31));else if(a=='>'&&b=='>')*o=x>>(w&31);else if(a=='/'&&y&&y!=-1)*o=x/y;else if(a=='%'&&y&&y!=-1)*o=x%y;else return 0;return 1;}
static void bin(int p){u32 a0=cp;prim();for(;;){int q=prec();if(!q||q<p)return;char a=ts[0],b=ts[1];next();skipnl();int kl=isleaf(a0)&&code[a0]==0xb8;u32 lv=kl?rd4(a0+1):0,at=cp;
  // the right side first as if it stood alone: a plain value folds straight in, anything else takes the long way round
  if(tk==T_NUM||tk==T_ID||op("-")){const char*s0=sp,*t0=tokat;int k0=tk,v0=tv;static char sv[32];char keep[20];for(int i=0;i<20;i++)keep[i]=ts[i];(void)sv;u32 pp0=pp;const char*z=sp;while(*z==' ')z++;
    if(!(tk==T_ID&&(*z=='('||*z=='['))){bin(q+1);if(isleaf(at)){int o;if(kl&&code[at]==0xb8&&fold(a,b,(int)lv,(int)rd4(at+1),&o)){cp=a0;e1(0xb8);e4((u32)o);leaf(a0);}else direct(a,b,at);continue;}cp=at;pp=pp0;sp=s0;tokat=t0;tk=k0;tv=v0;for(int i=0;i<20;i++)ts[i]=keep[i];}}
  e1(0x50);bin(q+1);eb("89c1 58");
  if(a=='+')eb("01c8");else if(a=='-')eb("29c8");else if(a=='*')eb("0fafc1");else if(a=='/')eb("99 f7f9");else if(a=='%')eb("99 f7f9 89d0");else if(a=='<'&&b=='<')eb("d3e0");else if(a=='>'&&b=='>')eb("d3f8");
  else if(a=='&')eb("21c8");else if(a=='|')eb("09c8");else if(a=='^')eb("31c8");else{eb("39c8");cc(a,b);}}}
static void fix(u32 at){leafz=cmpz=0;u32 v=cp-at-4;code[at]=v;code[at+1]=v>>8;code[at+2]=v>>16;code[at+3]=v>>24;} static u32 hole(void){u32 a=cp;e4(0);return a;}
/** jump away when the test came out false. a comparison jumps on its own flags instead of being turned into a 1 first */
static u32 unless(void){if(cmpz==cp&&cp>6){u8 k=code[cp-5];cp-=6;e1(0x0f);e1((k^1)-0x10);}else eb("85c0 0f84");cmpz=leafz=0;return hole();}
static void land(void){bin(1);while(op("&&")){next();skipnl();eb("85c0 0f84");u32 a=hole();bin(1);eb("85c0 0f95c0 0fb6c0");fix(a);}}
static void lor(void){land();while(op("||")){next();skipnl();eb("85c0 0f85");u32 a=hole();land();fix(a);eb("85c0 0f95c0 0fb6c0");}}
static void expr(void){lor();}
static void snap_out(void){if(brk)out_of_here("stopped",0);out_of_here("too deep: it kept calling itself",0);}
static void back_to(u32 top){eb("833d");e4((u32)&brk);eb("00 7407 b8");e4((u32)snap_out);eb("ffd0");e1(0xe9);e4(top-cp-4);}
static u32 outs[64]; static int nouts,loops; /** every stop in the loop that just ended lands here */ static void landouts(int from){while(nouts>from)fix(outs[--nouts]);}
static int mklocal(const char*n){int l=lfind(n);if(l>=0)return l;if(nloc>=64)err("too many beans in one maker");l=nloc++;int i=0;for(;n[i]&&i<19;i++)loc[l].n[i]=n[i];loc[l].n[i]=0;loc[l].off=-4*(++frame_n);return l;}
static int mkglobal(const char*n){int i=find(n);if(i>=0){if(sym[i].kind!=S_BEAN)err("that name is taken");return i;}if(hp+1>=1024*1024)err("out of memory");i=add(n,S_BEAN);sym[i].v=(u32)&heap[hp++];return i;}
static void store(const char*n){int l=lfind(n);if(l>=0){e1(0x89);e1(0x85);e4(loc[l].off);return;}int i=find(n);if(i<0)unknown(n);if(sym[i].kind!=S_BEAN)err("you can only change beans");e1(0xa3);e4(sym[i].v);}
static int say_str(int*a,int n){(void)n;puts((char*)a[0]);return 0;} static int say_num(int*a,int n){(void)n;putn(a[0]);return 0;} static int say_end(int*a,int n){(void)a;(void)n;putc('\n');return 0;}
static void ccall(int(*f)(int*,int)){e1(0x50);eb("89e0 6a01 50 b8");e4((u32)f);eb("ffd0 83c40c");}
static int expect_(int*a,int n){(void)n;expects++;int ok=a[1]==a[0];passes+=ok;inks(ok?10:12,ok?"yes  ":"NO   ");puts((char*)a[2]);if(!ok){puts("  (got ");putn(a[1]);puts(", wanted ");putn(a[0]);putc(')');}putc('\n');return ok;}
static void copyname(char*d){int i=0;for(;ts[i]&&i<19;i++)d[i]=ts[i];d[i]=0;}
static void stmt(void){
  char n[20];
  if(op("{")){block();return;}
  if(kw("bean")){next();if(tk!=T_ID)err("a bean needs a name");copyname(n);next();if(op("=")){next();skipnl();expr();}else eb("31c0");if(infn)mklocal(n);else mkglobal(n);store(n);return;}
  if(kw("bowl")){if(infn)err("make bowls outside, then use them inside");next();if(tk!=T_ID)err("a bowl needs a name");copyname(n);next();want("[");if(tk!=T_NUM)err("say how many beans fit, as a number");int c=tv;next();want("]");if(c<1||hp+c>=1024*1024)err("that bowl is too big");int i=find(n);if(i>=0&&sym[i].kind!=S_BOWL)err("that name is taken");if(i<0)i=add(n,S_BOWL);sym[i].v=(u32)&heap[hp];hp+=c;return;}
  if(kw("stop")){next();if(!loops)err("stop only works inside a loop");if(nouts>=64)err("too many stops");e1(0xe9);outs[nouts++]=hole();return;}
  if(kw("give")){next();if(!infn)err("give only works inside a maker");if(tk==T_NL||op("}"))eb("31c0");else{expr();gave=1;}eb("c9 c3");return;}
  if(kw("if")){next();expr();u32 a=unless();skipnl();block();const char*s=sp;int k=tk,v=tv;char t[24];for(int i=0;i<20;i++)t[i]=ts[i];const char*ta=tokat;skipnl();if(kw("else")){next();skipnl();e1(0xe9);u32 b=hole();fix(a);if(kw("if"))stmt();else block();fix(b);}else{fix(a);sp=s;tk=k;tv=v;tokat=ta;for(int i=0;i<20;i++)ts[i]=t[i];}return;}
  if(kw("chew")){next();u32 top=cp;leafz=cmpz=0;expr();u32 a=unless();skipnl();int o0=nouts;loops++;block();loops--;back_to(top);fix(a);landouts(o0);return;}
  if(kw("hop")){next();if(tk!=T_ID)err("hop needs a bean: hop i 0 to 9 { }");copyname(n);next();expr();if(infn)mklocal(n);else mkglobal(n);store(n);if(!kw("to"))err("i wanted to here");next();u32 top=cp;leafz=cmpz=0;expr();int pl=isleaf(top)&&code[top]!=0xa1,im=code[top]==0xb8;u32 ev=pl?rd4(top+(im?1:2)):0;if(pl)cp=top;else if(isleaf(top)){eb("89c1");}else eb("89c1");
    {int l=lfind(n);if(l>=0){e1(0x8b);e1(0x85);e4(loc[l].off);}else{e1(0xa1);e4(sym[find(n)].v);}}if(pl&&im){e1(0x3d);e4(ev);}else if(pl){e1(0x3b);e1(0x85);e4(ev);}else eb("39c8");eb("0f8f");u32 a=hole();leafz=cmpz=0;skipnl();int o0=nouts;loops++;block();loops--;{int l=lfind(n);if(l>=0){e1(0xff);e1(0x85);e4(loc[l].off);}else{eb("ff05");e4(sym[find(n)].v);}}back_to(top);fix(a);landouts(o0);return;}
  if(kw("say")||kw("mutter")){int m=kw("mutter");next();while(tk!=T_NL&&tk!=T_END&&!op("}")){if(tk==T_STR){e1(0xb8);e4(str(ts));next();ccall(say_str);}else if(kw("text")){next();prim();ccall(say_str);}else{expr();ccall(say_num);}if(op(",")){next();skipnl();}else break;}if(!m)ccall(say_end);return;}
  if(kw("expect")){next();const char*a=tokat;expr();e1(0x50);if(!kw("is"))err("i wanted is here: expect square(3) is 9");next();expr();char q[72];int i=0;while(a<tokat&&*a!='\n'&&i<70)q[i++]=*a++;while(i&&q[i-1]==' ')i--;q[i]=0;
    u32 s=str(q);eb("59 68");e4(s);eb("51 50");eb("89e0 6a03 50 b8");e4((u32)expect_);eb("ffd0 83c414");return;}
  if(kw("raw")){next();for(;;){if(tk!=T_NUM)err("raw wants numbers: raw 0x90, 0x90");e1(tv);next();if(op(","))next();else break;}return;}
  if(tk==T_ID){int l=lfind(ts),i=l>=0?-1:find(ts);const char*q=sp;while(*q==' ')q++;
    if(*q=='='&&q[1]!='='){copyname(n);next();next();skipnl();expr();store(n);return;}
    if(*q=='['&&(l>=0||(i>=0&&sym[i].kind<S_MAKE))){ // b[i] = v, or just a look
      u32 back_=cp;const char*s0=tokat;if(l<0&&sym[i].kind==S_BOWL){u32 base=sym[i].v;next();next();u32 a0=cp;expr();want("]");if(op("=")){int pl=isleaf(a0);u8 lk[8];int ln=cp-a0;if(pl)for(int z=0;z<ln;z++)lk[z]=code[a0+z];if(pl)cp=a0;else e1(0x50);next();skipnl();expr();if(pl){e1(lk[0]==0xb8?0xb9:0x8b);if(lk[0]==0x8b)e1(0x8d);if(lk[0]==0xa1)e1(0x0d);for(int z=lk[0]==0x8b?2:1;z<ln;z++)e1(lk[z]);}else e1(0x59);eb("89048d");e4(base);return;}cp=back_;sp=s0;next();goto look;}if(l>=0){e1(0x8b);e1(0x85);e4(loc[l].off);}else if(sym[i].kind==S_BEAN){e1(0xa1);e4(sym[i].v);}else{e1(0xb8);e4(sym[i].v);}next();next();e1(0x50);expr();want("]");if(op("=")){e1(0x50);next();skipnl();expr();eb("59 5a 89048a");return;}cp=back_;sp=s0;next();}
  }
  look:expr();}
static void block(void){want("{");for(;;){skipnl();if(op("}")){next();return;}if(tk==T_END)err("i wanted } somewhere");stmt();if(tk!=T_NL&&!op("}"))err("one thing at a time: new line here");}}
static void maker(void){next();if(tk!=T_ID)err("a maker needs a name");char n[20];copyname(n);const char*from=tokat;next();want("(");nloc=0;frame_n=0;int na=0;while(!op(")")){if(tk!=T_ID)err("names only in there");if(nloc>=16)err("too many things to take");int l=nloc++;copyname(loc[l].n);na++;next();if(op(","))next();else if(!op(")"))want(")");}next();
  for(int i=0;i<na;i++)loc[i].off=8+4*(na-1-i);int i=find(n);if(i>=0&&sym[i].kind!=S_MAKE)err(sym[i].kind==S_BUILT?"that one is built in":"that name is taken");if(i>=0&&sym[i].nargs!=na)err("it already takes a different number of things");int isnew=i<0;if(isnew){i=add(n,S_MAKE);sym[i].nargs=na;}
  infn=1;gave=0;u32 at=cp;eb("55 89e5 81ec");u32 h=hole();eb("81fc");e4(0x108000);eb("7707 b8");e4((u32)snap_out);eb("ffd0");skipnl();block();eb("31c0 c9 c3");u32 fs=frame_n*4;code[h]=fs;code[h+1]=fs>>8;code[h+2]=fs>>16;code[h+3]=fs>>24;
  infn=0;nloc=0;nouts=loops=0;ftab[i]=(u32)code+at;sym[i].at=at;sym[i].end=cp;sym[i].gives=gave;u32 sn=(tk==T_END?sp:tokat)-from;if(sp_+sn+6<sizeof srcs){sym[i].src=sp_;memcpy(srcs+sp_,"make ",5);memcpy(srcs+sp_+5,from,sn);sp_+=sn+5;while(sp_>sym[i].src&&(srcs[sp_-1]=='\n'||srcs[sp_-1]==' '))sp_--;srcs[sp_++]=0;sym[i].srcn=sp_-sym[i].src-1;}}
/* the book: every maker, bowl and bean somebody defined since the start, as source, in order, each one ended by a 1. a picture can carry it, and the machine
   that starts from that picture reads it first. defining something again changes its page, it doesn't add one */
static char book[192*1024]; static u32 bookn; static int writing;
static int stale=1; // the packed book below is older than the book
static void page(const char*s,u32 n,int whole){ // the page with the same first two words goes, this one takes its place
  while(n&&(s[n-1]==' '||s[n-1]=='\n'||s[n-1]==';'))n--;if(!writing||!n||n>16000)return;stale=1;u32 w=0;int sp1=0;if(whole)w=n;else for(;w<n;w++){if(s[w]==' ')sp1++;if(sp1==1&&s[w]!=' '&&!al(s[w])&&!dg(s[w]))break;if(sp1>1)break;}
  u32 at=0;while(at<bookn){u32 e=at;while(book[e]!=1)e++;u32 i=0;while(i<w&&at+i<e&&book[at+i]==s[i])i++;char c=book[at+w];if(i==w&&(whole?at+w==e:!al(c)&&!dg(c))){e++;if(bookn-(e-at)+n+1>=sizeof book)err("the book is full");char*d=book+at+n+1;const char*q=book+e;u32 m=bookn-e;if(d<q)for(u32 j=0;j<m;j++)d[j]=q[j];else while(m--)d[m]=q[m];bookn=bookn-(e-at)+n+1;memcpy(book+at,s,n);book[at+n]=1;book[bookn]=0;return;}at=e+1;}
  if(bookn+n+2>=sizeof book)err("the book is full");memcpy(book+bookn,s,n);bookn+=n;book[bookn++]=1;book[bookn]=0;}
/* the book as it goes into a picture: packed. the bits of pode mode that show up most are one byte each, so the same picture holds twice as much.
   it starts with two 2s. a 1 still ends every page and a 0 ends the book. a 2 means the next byte is just itself */
#include "pack.h"
static char zbook[192*1024]; static short pfrom[129];
static const u8*packed(void){if(!stale)return(const u8*)zbook;stale=0;if(!pfrom[128]){int k=0;for(int c=0;c<=128;c++){while(k<PKN&&PD[k][0]<c)k++;pfrom[c]=(short)k;}}
  u32 n=0;if(bookn){zbook[n++]=2;zbook[n++]=2;}for(u32 i=0;i<bookn;){if(n>sizeof zbook-4)err("the book is full");u8 c=(u8)book[i];int k=0,l=0,z=0;if(c<128)for(k=pfrom[c],z=pfrom[c+1];k<z;k++){for(l=1;PD[k][l]&&book[i+l]==PD[k][l];l++);if(!PD[k][l])break;}
    if(k<z){zbook[n++]=(char)PC[k];i+=l;}else{if(c!=1&&c!=10&&(c<32||c>127))zbook[n++]=2;zbook[n++]=(char)c;i++;}}
  zbook[n]=0;return(const u8*)zbook;}
static u32 unpacked(const char*z,u32 n,char*o,u32 max){static u8 who[256];if(!who[PC[0]])for(int k=0;k<PKN;k++)who[PC[k]]=(u8)(k+1);u32 m=0;for(u32 i=2;i<n&&m+20<max;i++){u8 c=(u8)z[i];if(c==2&&i+1<n)o[m++]=z[++i];else if(who[c])for(const char*p=PD[who[c]-1];*p;)o[m++]=*p++;else o[m++]=(char)c;}return m;}
/** compile and run a piece of source, one statement at a time. 1 when everything went through */
static int lastv; static int lastwas;
static int run(const char*s){
  int ns=nsym;u32 cp0=cp,hp0=hp;static int depth;int top=depth++==0;void*keep[5];memcpy(keep,jb,sizeof jb);static volatile int kn;static volatile u32 kc,kh_;kn=ns;kc=cp0;kh_=hp0;volatile int running=0;volatile int pd=depth-1;volatile int oldq=quiet;
  if(__builtin_setjmp(jb)){nosound();infn=0;nloc=0;nouts=loops=0;brk=0;depth=pd;quiet=oldq;if(!running){nsym=kn;cp=kc;hp=kh_;}if(cx)putc('\n');inks(12,running&&!same(why,"stopped")?"fell over: ":"");inks(12,why);if(whyat){puts(" at 0x");puthx(whyat,8);}putc('\n');memcpy(jb,keep,sizeof jb);return 0;}
  src0=sp=s;infn=0;nloc=0;nouts=loops=0;next();
  for(;;){skipnl();if(tk==T_END)break;running=0;kn=nsym;kc=cp;kh_=hp;
    const char*st=tokat;int def=kw("bean")||kw("bowl");
    if(kw("make")){maker();if(tk!=T_NL&&tk!=T_END)err("one thing at a time: new line here");page(st,(u32)((tk==T_END?sp:tokat)-st),0);continue;}
    u32 at=cp;lastwas=0;{const char*q=tokat;(void)q;int isx=!(kw("bean")||kw("bowl")||kw("if")||kw("chew")||kw("hop")||kw("say")||kw("mutter")||kw("expect")||kw("raw")||op("{"));if(isx&&tk==T_ID){const char*p=sp;while(*p==' ')p++;if(*p=='='&&p[1]!='=')isx=0;if(*p=='['){int d=0;do{if(*p=='[')d++;if(*p==']')d--;p++;}while(*p&&d);while(*p==' ')p++;if(*p=='='&&p[1]!='=')isx=0;}if(*p=='('){int i=find(ts);if(i>=0&&sym[i].kind==S_BUILT)isx=isfn[i];else if(i>=0&&sym[i].kind==S_MAKE)isx=sym[i].gives;}}lastwas=isx;}
    eb("55 89e5 53 56 57 81ec 00000000");stmt();if(tk!=T_NL&&tk!=T_END)err("one thing at a time: new line here");eb("8d65f4 5f 5e 5b c9 c3");running=1;
    u32 was=cp;u32 dl_=(u32)((tk==T_END?sp:tokat)-st);lastv=((int(*)(void))(code+at))();if(def)page(st,dl_,0);if(cp==was)cp=at;if(lastwas&&!quiet&&top){ink=14;puts("= ");putn(lastv);putc('\n');ink=10;}}
  depth--;memcpy(jb,keep,sizeof jb);return 1;}
/* ---- what the machine gives him, as makers ---- */
#define A(i) a[n-1-(i)]
#define F(x) static int x(int*a,int n){(void)a;(void)n;
static int inr(int x,int y){return x>=0&&y>=0&&x<256&&y<256;}
F(b_peek) return *(int*)A(0);} F(b_poke) *(int*)A(0)=A(1);return A(1);} F(b_peekb) return *(u8*)A(0);} F(b_pokeb) *(u8*)A(0)=(u8)A(1);return A(1);}
F(b_out) outb(A(0),A(1));return 0;} F(b_in) return inb(A(0));}
F(b_dot) box[15]=3;int x=A(0),y=A(1);if(inr(x,y)){back[(PY+y)*640+PX+x]=(u8)A(2);dirty(PY+y,PY+y+1);}return 0;}
F(b_look) int x=A(0),y=A(1);return inr(x,y)?back[(PY+y)*640+PX+x]:0;}
F(b_box) box[15]=3;for(int y=0;y<A(3)&&y<256;y++)for(int x=0;x<A(2)&&x<256;x++)if(inr(A(0)+x,A(1)+y))back[(PY+A(1)+y)*640+PX+A(0)+x]=(u8)A(4);dirty(PY,PY+256);return 0;}
F(b_line) box[15]=3;int x0=A(0),y0=A(1),x1=A(2),y1=A(3),c=A(4),dx=x1>x0?x1-x0:x0-x1,dy=y1>y0?y0-y1:y1-y0,sx=x0<x1?1:-1,sy=y0<y1?1:-1,e=dx+dy;for(int g=0;g<4096;g++){if(inr(x0,y0))back[(PY+y0)*640+PX+x0]=(u8)c;if(x0==x1&&y0==y1)break;int q=2*e;if(q>=dy){e+=dy;x0+=sx;}if(q<=dx){e+=dx;y0+=sy;}}dirty(PY,PY+256);return 0;}
/** a filled triangle in the plate window. corners in any order, anything outside the window is left out */
F(b_tri) box[15]=3;int p[3][2]={{A(0),A(1)},{A(2),A(3)},{A(4),A(5)}},c=A(6);for(int i=0;i<3;i++)for(int k=0;k<2;k++)if(p[i][k]<-4000||p[i][k]>4000)return 0;
  for(int i=0;i<2;i++)for(int k=0;k<2-i;k++)if(p[k][1]>p[k+1][1])for(int q=0;q<2;q++){int t=p[k][q];p[k][q]=p[k+1][q];p[k+1][q]=t;}
  int y0=p[0][1],y1=p[1][1],y2=p[2][1];if(y0==y2||y2<0||y0>255)return 0;
  for(int y=y0<0?0:y0;y<=y2&&y<256;y++){int u=p[0][0]+(p[2][0]-p[0][0])*(y-y0)/(y2-y0),low=y>=y1&&y2!=y1,v=low?p[1][0]+(p[2][0]-p[1][0])*(y-y1)/(y2-y1):y1!=y0?p[0][0]+(p[1][0]-p[0][0])*(y-y0)/(y1-y0):p[1][0];
    if(u>v){int t=u;u=v;v=t;}if(u<0)u=0;if(v>255)v=255;u8*d=back+(PY+y)*640+PX;while(u<=v)d[u++]=(u8)c;}dirty(PY+(y0<0?0:y0),PY+(y2>255?255:y2)+1);return 1;}
F(b_shape) return (int)shape_;}
/* how far somebody pulled at the plate window since the last time it was asked. 256 is once around. the page writes it, asking empties it, and box 22 tells the page somebody is listening */
F(b_drag) int k=20+(A(0)&1),d=(int)box[k];box[k]=0;box[22]++;return d;}
F(b_wipe) box[15]=3;fill(PX,PY,256,256,0);return 0;}
F(b_sin) return (tw[(A(0)+192)&255])>>4;} F(b_cos) return tw[A(0)&255]>>4;}
static u32 rs=0x70de; F(b_rnd) rs^=rs<<13;rs^=rs>>17;rs^=rs<<5;return A(0)>0?(int)((rs>>1)%(u32)A(0)):0;} F(b_seed) rs=(u32)A(0)*2654435761u|1;return 0;}
F(b_ticks) return (int)ticks;} F(b_wait) u32 t=ticks;int w=A(0)/10;while((int)(ticks-t)<w)idle();return 0;}
static u8 waitkey(void); static int sin_(void); F(b_key) if(mute)err("work that goes on by itself can't wait for a key");return waitkey();} F(b_beep) int f=A(0);if(f>20){int d=1193182/f;outb(0x43,0xb6);outb(0x42,d);outb(0x42,d>>8);outb(0x61,inb(0x61)|3);}u32 t=ticks;while((int)(ticks-t)<A(1)/10)idle();nosound();return 0;}
F(b_cls) for(int r=0;r<ROWS;r++)for(int c=0;c<COLS;c++)txt[r][c]=0;fill(0,24,4+COLS*8,ROWS*16,0);cx=cy=0;return 0;}
F(b_press) const char*s=(const char*)A(0);int l=len(s);if(l<1)err("press some words into it");bigon=0;if(l>MAXMSG)err("one plate holds 2041 letters. press less, or freeze");holo_press((const u8*)s,l,plate[cur]);pn=l;showplate();return l;}
static int bigbite(int pc){int left=0;for(int i=0;i<PN*PN;i++)left+=big[i]!=0;int goal=pc==100?0:left-(left/100)*pc;for(int g=0;g<20000&&left>goal;g++){int ar[1]={PN};int x=b_rnd(ar,1),y=b_rnd(ar,1);ar[0]=40;int r=12+b_rnd(ar,1);for(int j=-r;j<=r;j++)if(y+j>=0&&y+j<PN)for(int i=-r;i<=r;i++)if(i*i+j*j<=r*r&&x+i>=0&&x+i<PN){u8*q=big+(y+j)*PN+x+i;if(*q){*q=0;left--;}}}if(!goal)for(int i=0;i<PN*PN;i++)big[i]=0;showbig();return left/(PN*PN/100);}
F(b_bite) int pc=A(0);if(pc<0)pc=0;if(pc>100)pc=100;if(bigon)return bigbite(pc);u8*p=plate[cur];int left=0;for(int i=0;i<65536;i++)left+=p[i]!=0;int goal=left-(left/100)*pc;if(pc==100)goal=0;for(int g=0;g<4000&&left>goal;g++){int ar[1]={256};int x=b_rnd(ar,1),y=b_rnd(ar,1);ar[0]=14;int r=4+b_rnd(ar,1);for(int j=-r;j<=r;j++)for(int i=-r;i<=r;i++)if(i*i+j*j<=r*r&&inr(x+i,y+j)){u8*q=p+(y+j)*256+x+i;if(*q){*q=0;left--;}}}showplate();return left*100/65536;}
F(b_eat) int x0=A(0),y0=A(1);if(bigon){int l=0;for(int y=0;y<PN;y++)for(int x=0;x<PN;x++){u8*q=big+y*PN+x;if(x>>2>=x0&&y>>2>=y0&&x>>2<x0+A(2)&&y>>2<y0+A(3))*q=0;l+=*q!=0;}showbig();return l/(PN*PN/100);}u8*p=plate[cur];for(int y=0;y<A(3)&&y<256;y++)for(int x=0;x<A(2)&&x<256;x++)if(inr(x0+x,y0+y))p[(y0+y)*256+x0+x]=0;showplate();int left=0;for(int i=0;i<65536;i++)left+=p[i]!=0;return left*100/65536;}
static u8 readout[DOTS/8+8];
F(b_picture) int l=0;while(l<PTITLE&&biglab[l])l++;int ml=0;while(ml<PMSG&&bigmsg[ml])ml++;pic_press(rgb,biglab,l,bigmsg,ml,big);bigmsg[0]=0;ref[0]=0;bigon=1;showbig();box[5]++;box[6]=1;return 0;}
F(b_hang) ref[0]=0;bigon=1;showbig();return 0;}
/* the collection: the page puts what pode's own list says about a number in ref (number, limit, 1 if the file is byte for byte his, then a 32 x 32 version of the art) */
static int verdict;
F(b_verify) if(!bigon||box[6]!=2)err("read a plate first: develop()");if(!ref[0])err("nothing to check it against. bring a pode plate in from the page");
  static int m[2][3072];int av[2][3]={{0}};const u8*want=(const u8*)(ref+4);for(int y=0;y<32;y++)for(int x=0;x<32;x++)for(int c=0;c<3;c++){int t=0;for(int j=0;j<16;j++)for(int i=0;i<16;i++)t+=rgb[((y*16+j)*512+x*16+i)*3+c];int k=(y*32+x)*3+c;m[0][k]=t>>4;m[1][k]=want[k]*16;av[0][c]+=t>>4;av[1][c]+=want[k]*16;}
float xx=0,yy=0,xy=0;for(int k=0;k<3072;k++){float a=(float)(m[0][k]-(av[0][k%3]>>10)),b=(float)(m[1][k]-(av[1][k%3]>>10));xx+=a*a;yy+=b*b;xy+=a*b;}
  int off=xx>0&&yy>0&&xy>0?100000-(int)(xy/(fsq(xx)*fsq(yy))*100000):100000;if(off<0)off=0; // 0: the same picture. 100000: nothing alike
  verdict=ref[2]?1:off<(int)ref[1]?2:off<9000?3:4;inks(11,"pode #");ink=11;putn((int)ref[0]);ink=10;
  puts(verdict==1?" is real. this is the exact\nfile pode made, nothing changed.\n":verdict==2?" is real. the file has been\nthrough something, the picture matches.\n":verdict==3?" it says, and it looks close,\nbut too much is gone to be sure.\n":": no. the label says so, but that\nisn't the picture pode made.\n");box[5]++;box[6]=3;box[7]=(u32)verdict;box[9]=(u32)off;return verdict;}
/* a message in a picture that still looks like itself: the page puts its light in big */
F(b_whisper) const char*q=(const char*)A(0);int l=0;for(;q[l]&&l<PMSG;l++)bigmsg[l]=(u8)q[l];bigmsg[l]=0;return l;}
F(b_hide) int l=0;while(l<HMSG&&bigmsg[l])l++;if(!l)err("nothing to hide: whisper(\"your message\") first");bigon=0;pic_hide(big,bigmsg,l,big);bigmsg[0]=0;puts("hidden\n");box[5]++;box[6]=4;return l;}
F(b_listen) bigon=0;int l=pic_listen(big,heard);heard[l]=0;if(l){puts("it says: ");inks(11,(char*)heard);putc('\n');}box[5]++;box[6]=5;box[7]=(u32)l;return l;}
/* his mind, all of it: every part of it by name, every thought, and which thoughts belong together. whoever starts the machine copies it in
   (the layout is in src/mindpack.js). th[].f is 1 for a thought he had in here, so it can be carried back out */
#define MT 640
#define MW 40
#define HERE "what he thinks in pode os"
static struct{u32 na,n,rev,max;char an[32][48];struct{u16 r;u8 z,f;char t[252];}th[MT];}M;
static u32 wh[MT+1][MW]; static u8 wc[MT+1]; static struct{u32 h,c;}df[16384]; static u32 inrev=~0u,lkrev,lkof=~0u; static int lk[8];
static const char dull[]=" the and for but not you your his her him has had was are who how why its our one all any can did does own out now too two this that with what when from into than then them they have been were will would where which there their these those about only still just more most each some also very here over could should because while ";
/** the words in a thought, as numbers: lowercase, endings off, the dull ones left out */
static int wordsof(const char*t,u32*o){int n=0;while(*t&&n<MW){char w[24];int l=0;while(*t&&!al(*t))t++;for(;al(*t)||*t=='\'';t++)if(*t!='\''&&l<22)w[l++]=*t<'a'&&*t!='_'?*t+32:*t;w[l]=0;if(l<3)continue;
  {const char*d=dull;int hit=0;while(*d){d++;int k=0;while(k<l&&d[k]==w[k])k++;if(k==l&&d[k]==' '){hit=1;break;}while(*d&&*d!=' ')d++;}if(hit)continue;}
  if(l>5&&w[l-3]=='i'&&w[l-2]=='n'&&w[l-1]=='g')l-=3;else if(l>4&&w[l-2]=='e'&&w[l-1]=='d')l-=2;else if(l>3&&w[l-1]=='s'&&w[l-2]!='s')l--;if(l>3&&(w[l-1]=='e'||w[l-1]==w[l-2]))l--;
  u32 h=2166136261u;for(int i=0;i<l;i++)h=(h^(u8)w[i])*16777619u;int i=0;while(i<n&&o[i]!=h)i++;if(i==n)o[n++]=h;}return n;}
static u32 dslot_(u32 h){u32 i=(h^h>>14)&16383;while(df[i].c&&df[i].h!=h)i=(i+1)&16383;return i;}
/** once after the mind changes: every thought's words, and how many thoughts use each word */
static void indexmind(void){if(inrev==M.rev)return;if(M.n>MT)M.n=MT;if(M.na>32)M.na=32;memset(df,0,sizeof df);for(u32 i=0;i<M.n;i++){wc[i]=wordsof(M.th[i].t,wh[i]);for(int k=0;k<wc[i];k++){u32 s=dslot_(wh[i][k]);df[s].h=wh[i][k];df[s].c++;}}inrev=M.rev;lkof=~0u;}
/** how close two thoughts are: the words they share, the rare ones counting most */
static int close_(int a,int b){int s=0;for(int i=0;i<wc[a];i++)for(int j=0;j<wc[b];j++)if(wh[a][i]==wh[b][j]){u32 c=df[dslot_(wh[a][i])].c;if(c&&c<=M.n/6+2)s+=4096/c;}return s*16/(6+wc[b]);}
static int nth_(int i){if(i<0||i>=(int)M.n)err("there is no thought with that number");return i;}
F(b_thoughts) return (int)M.n;} F(b_thought) return (int)M.th[nth_(A(0))].t;} F(b_regions) return (int)M.na;}
F(b_region) if((u32)A(0)>=M.na)err("there is no part with that number");return (int)M.an[A(0)];} F(b_regionof) return M.th[nth_(A(0))].r;}
F(b_recall) indexmind();wc[MT]=(u8)wordsof((const char*)A(0),wh[MT]);int at=-1,top=0;for(u32 i=0;i<M.n;i++){int s=close_(MT,(int)i);if(s>top){top=s;at=(int)i;}}return at;}
F(b_link) int i=nth_(A(0)),k=A(1);indexmind();if(lkof!=(u32)i||lkrev!=M.rev){int sc[8]={0};for(int q=0;q<8;q++)lk[q]=-1;for(int j=0;j<(int)M.n;j++){if(j==i)continue;int s=close_(i,j),q=7;if(s<=sc[7])continue;while(q>0&&s>sc[q-1]){sc[q]=sc[q-1];lk[q]=lk[q-1];q--;}sc[q]=s;lk[q]=j;}lkof=(u32)i;lkrev=M.rev;}return k<0||k>7?-1:lk[k];}
F(b_think) const char*t=(const char*)A(0);int l=len(t);if(l<12||l>250)err("a thought is 12 to 250 letters");if(M.n>=MT)err("his mind is full in here");u32 a_=0;while(a_<M.na&&!same(M.an[a_],HERE))a_++;if(a_==M.na){if(a_>=32)err("no room for another part");memcpy(M.an[a_],HERE,sizeof HERE);M.na++;}int i=(int)M.n;M.th[i].r=(u16)a_;M.th[i].f=1;memcpy(M.th[i].t,t,l+1);M.n++;M.rev++;return i;}
static void wrapped(const char*t){while(*t){int l=0;while(t[l]&&t[l]!=' ')l++;if(cx&&cx+l>COLS)putc('\n');for(int i=0;i<l;i++)putc(t[i]);t+=l;if(*t==' '){if(cx&&cx<COLS)putc(' ');t++;}}putc('\n');}
F(b_tell) int i=nth_(A(0));ink=3;putn(i);puts(". ");puts(M.an[M.th[i].r&31]);putc('\n');ink=10;wrapped(M.th[i].t);return i;}
static int b_rnd(int*a,int n); static int b_press(int*a,int n);
F(b_mind) if(!M.n){puts("nothing on my mind yet\n");return 0;}int q[1]={(int)M.n};q[0]=b_rnd(q,1);const char*t=M.th[q[0]].t;b_tell(q,1);if(len(t)<=MAXMSG){q[0]=(int)t;b_press(q,1);}return 0;}
F(b_develop) if(bigon){int mn=0;heard[0]=0;int r=pic_read(big,rgb,readout,8,heard,&mn);heard[mn>0?mn:0]=0;if(!r){puts("too little left. nothing comes back.\n");return 0;}readout[r]=0;memcpy(biglab,readout+4,r-3);showpic();const char*t=(const char*)readout+4;for(const char*p=t;*p;p++)if(*p=='|'){t=p+1;break;}for(char*p=(char*)t;*p;p++)if(*p=='|')*p=0;inks(11,*t?t:"a picture");puts(" came back\n");if(mn>0){puts("with a message: ");inks(11,(char*)heard);putc('\n');}if(mn<0)puts("there was a message too, but too\nlittle of it is left.\n");box[5]++;box[6]=2;return r;}
  int r=holo_read(plate[cur],readout);showread();readout[r]=0;if(r){ink=11;puts((char*)readout);ink=10;putc('\n');}else puts("too little left. nothing comes back.\n");return r;}
F(b_plate) int i=A(0);if(i<0||i>=PLATES)err("plates go from 0 to 31");bigon=0;cur=i;showplate();return i;}
F(b_grain) int x=A(0),y=A(1);return !inr(x,y)?0:bigon?big[y*4*PN+x*4]:plate[cur][y*256+x];}
static int named(int v){const char*s=(const char*)v;int i=find(s);if(i<0||sym[i].kind!=S_MAKE)unknown(s);return i;}
F(b_freeze) int i=named(A(0)),l=(int)sym[i].srcn,k=0;const char*s=srcs+sym[i].src;if(l>MAXMSG*PLATES)err("too long for 32 plates");for(int o=0;o<l;o+=MAXMSG,k++)holo_press((const u8*)s+o,l-o<MAXMSG?l-o:MAXMSG,plate[k]);cur=0;bigon=0;showplate();return k;}
static char thawed[MAXMSG*PLATES+1];
F(b_thaw) int o=0;bigon=0;for(int k=0;k<A(0)&&k<PLATES;k++){int r=holo_read(plate[k],readout);if(!r)err("a plate is too far gone");cur=k;showplate();showread();memcpy(thawed+o,readout,r);o+=r;}thawed[o]=0;const char*s1=sp,*s0=src0,*ta=tokat;int k1=tk,lw=lastwas;int ok=run(thawed);sp=s1;src0=s0;tokat=ta;tk=k1;lastwas=lw;if(!ok)err("it came back, but it doesn't run");return o;}
F(b_words) for(int i=0;i<nsym;i++)if(sym[i].kind==S_MAKE){puts(sym[i].n);putc(' ');}putc('\n');return 0;}
F(b_show) int i=named(A(0));inks(7,srcs+sym[i].src);putc('\n');return 0;}
F(b_guts) int i=named(A(0));puthx((u32)code+sym[i].at,8);puts(": ");for(u32 k=sym[i].at;k<sym[i].end;k++){puthx(code[k],2);putc(' ');}putc('\n');return (int)(sym[i].end-sym[i].at);}
/** what a name is to the compiler: 0 nothing, 1 a bean, 2 a bowl, 3 a maker, 4 built in. and how many things it takes (-1: as many as you like) */
F(b_known) int i=find((const char*)A(0));return i<0?0:sym[i].kind==S_BEAN?1:sym[i].kind==S_BOWL?2:sym[i].kind==S_MAKE?3:4;}
F(b_takes) int i=find((const char*)A(0));return i<0?0:sym[i].kind==S_MAKE||sym[i].kind==S_BUILT?sym[i].nargs:0;}
F(b_addrof) int i=find((const char*)A(0));if(i>=0&&(sym[i].kind==S_BEAN||sym[i].kind==S_BOWL))return (int)sym[i].v;return (int)((u32)code+sym[named(A(0))].at);}
F(b_mulhigh) return (int)(((i64)A(0)*A(1))>>32);}
F(b_copy) u8*d=(u8*)A(0);const u8*q=(const u8*)A(1);u32 m=(u32)A(2);if(d>q&&d<q+m){while(m--)d[m]=q[m];}else __asm__ volatile("rep movsb":"+D"(d),"+S"(q),"+c"(m)::"memory");return A(0);}
F(b_set) u8*d=(u8*)A(0);u32 m=(u32)A(2);__asm__ volatile("rep stosb":"+D"(d),"+c"(m):"a"(A(1)):"memory");return A(0);}
F(b_crcof) return (int)crc32((const u8*)A(0),A(1));}
F(b_cycles) u32 a_,d_;__asm__ volatile("rdtsc":"=a"(a_),"=d"(d_));return (int)(a_>>1);}
F(b_pressat) int l=A(1);if(l<1||l>MAXMSG)err("one plate holds 1 to 2041 letters");bigon=0;holo_press((const u8*)A(0),l,plate[cur]);pn=l;showplate();return l;}
F(b_readat) int q=holo_read(plate[cur],readout);memcpy((void*)A(0),readout,q);return q;}
/* the whole system is in the lowest bit of that picture. mend() reads it again, checks it, and puts back every byte of the running one that changed */
extern u8 _start[],data_a[],file_z[];
/** how many bytes of the picture the system takes, packed: the start code knows */
#define SYSN (*(const u32*)0x7df8)
F(b_mend) static u8 bag[512*512*3/8],good[256*1024];static u16 w[LZ_W];u32 z=(u32)(file_z-_start),s=SYSN,want=0;const u8*q=PIC;int put=0;if(s<600||s>sizeof bag-4)err("the picture i started from is damaged, so i can't trust it");
  for(u32 i=0;i<s+4;i++){u32 v=0;for(int k=0;k<8;k++)v|=(u32)(*q++&1)<<k;if(i<s)bag[i]=(u8)v;else want|=v<<((i-s)*8);}
  u32 h=s;for(u32 i=0;i+4<s&&i<4096;i++)if(*(u32*)(bag+i)==z&&bag[i+4]==0){h=i;break;}if(crc32(bag,(int)s)!=want||h==s||z>sizeof good)err("the picture i started from is damaged, so i can't trust it");
  undo(bag+h+4,good,z,w);for(u32 i=0;i<(u32)(data_a-_start);i++)if(_start[i]!=good[i]){_start[i]=good[i];put++;}
  return put;}
/* a picture he made himself. lay(addr) says: the 786944 bytes there are a picture that starts a machine. the page lets people save it */
F(b_lay) const u8*q=(const u8*)A(0);if(q[0]!='B'||q[1]!='M'||q[510]!=0x55||q[511]!=0xaa)err("that isn't a picture a machine can start from");box[17]=(u32)q;box[16]++;return (int)box[16];}
F(b_book) return (int)packed();}
F(b_atstart) const char*s=(const char*)A(0);char q[200];int l=0;for(const char*h="atstart(\"";*h;h++)q[l++]=*h;for(int i=0;s[i];i++){if(s[i]=='"'||l>190)err("one short line without quotes in it");q[l++]=s[i];}q[l++]='"';q[l++]=')';page(q,(u32)l,1);return 0;}
/** the book this picture came with, if it has one: after the system and its checksum, 'pode', a length, the pages, a checksum */
static int layer; static u8 low(u32 at){const u8*q=PIC+at*8;u8 v=0;for(int k=0;k<8;k++)v|=(u8)((q[k]>>layer&1)<<k);return v;}
static u32 low4(u32 at){return low(at)|(u32)low(at+1)<<8|(u32)low(at+2)<<16|(u32)low(at+3)<<24;}
/** the second lowest bits of the picture can hold a whole mind: 'mind', a length, then how many parts (a byte), their names (each ended by a 0), and every thought
   as a byte with its part plus 1, its letters and a 0. one more 0 ends it. then a checksum */
static void wake(void){static u8 bag[512*512*3/8];layer=1;u32 n=low4(4),want=low4(0)==0x646e696d&&n>2&&n<=sizeof bag-12?1:0;if(want){for(u32 i=0;i<n;i++)bag[i]=low(8+i);want=crc32(bag,(int)n)==low4(8+n)?2:1;}layer=0;
  if(want<2){if(want)puts("the mind in this picture is damaged, so i left it alone\n");return;}bag[n-1]=0;u32 i=1,na=bag[0]>32?32:bag[0],m=0;memset(&M,0,sizeof M);M.max=MT;
  for(u32 a=0;a<na;a++){int l=0;for(;i<n&&bag[i];i++)if(l<47)M.an[a][l++]=(char)bag[i];i++;}
  while(i<n&&bag[i]&&m<MT){M.th[m].r=(u16)((bag[i++]-1)&31);int l=0;for(;i<n&&bag[i];i++)if(l<251)M.th[m].t[l++]=(char)bag[i];i++;m++;}
  M.na=na;M.n=m;M.rev=1;box[19]=m;puts("this picture came with a mind: ");putn((int)m);puts(" thoughts.\n");}
static void unpack(void){static char zbag[96*1024],plain[192*1024];char*bag=zbag;u32 at=SYSN+4;if(low4(at)!=0x65646f70)return;u32 n=low4(at+4);if(n>=sizeof zbag||at+n+12>512*512*3/8)return;for(u32 i=0;i<n;i++)bag[i]=(char)low(at+8+i);if(crc32((u8*)bag,(int)n)!=low4(at+8+n)){puts("the book in this picture is damaged, so i left it shut\n");return;}if(n>2&&bag[0]==2&&bag[1]==2){n=unpacked(zbag,n,plain,sizeof plain);bag=plain;}
  for(u32 i=0,z;i<n;i=z+1){z=i;while(z<n&&bag[z]!=1)z++;bag[z]=0;quiet=mute=1;since=ticks+6000;run(bag+i);quiet=mute=0;}
  for(u32 i=0;i<bookn;i++){const char*h="atstart(\"";int k=0;while(h[k]&&book[i+k]==h[k])k++;if(!h[k]){char q[200];int m=0;for(u32 j=i+k;book[j]!='"';j++)q[m++]=book[j];q[m]=0;quiet=1;run(q);quiet=0;}while(book[i]!=1)i++;}
  box[18]=1;inks(11,"this picture came with a book. i read it.\n\n");}
F(b_ring) u32 c;__asm__ volatile("mov %%cs,%0":"=r"(c));return (int)(c&3);}
F(b_ink) ink=(u8)A(0);return 0;} F(b_letter) putc((char)A(0));return 0;} F(b_falls) return (int)quakes;}
F(b_reboot) outb(0x64,0xfe);return 0;}
/* what a bigger program needs: calling a maker by its name, work that goes on by itself while the prompt waits, the whole screen, keys without waiting */
F(b_run) int i=named(A(0));if(sym[i].nargs>1)err("run only does makers that take 0 or 1 things");return ((int(*)(int))ftab[i])(A(1));}
/** a maker or a built-in by its name, with what it takes lying in a row of beans */
/** what a compiler of his own has to know: where a call to a name goes (a maker: the place that holds its address, so a newer one is found too. a built-in: its code), and how a loop hears escape */
F(b_doorof) int i=find((const char*)A(0));return i<0||sym[i].kind<S_MAKE?0:sym[i].kind==S_MAKE?(int)&ftab[i]:(int)sym[i].v;}
F(b_stopat) return A(0)?(int)(u32)snap_out:(int)&brk;}
F(b_runwith) const char*s=(const char*)A(0);int i=find(s),c=A(2),q[10];const int*w=(const int*)A(1);if(i<0||(sym[i].kind!=S_MAKE&&sym[i].kind!=S_BUILT))unknown(s);if(c<0||c>10||(sym[i].nargs>=0&&sym[i].nargs!=c))err("it takes a different number of things");
  for(int k=0;k<c;k++)q[c-1-k]=w[k];if(sym[i].kind==S_BUILT)return ((int(*)(int*,int))sym[i].v)(q,c);
  return ((int(*)(int,int,int,int,int,int,int,int,int,int))ftab[i])(q[0],q[1],q[2],q[3],q[4],q[5],q[6],q[7],q[8],q[9]);}
#define TASKS 8
static struct{int i;u32 gap,due;}task[TASKS]; static int ntask;
F(b_every) int i=named(A(1)),g=A(0),k=0;if(sym[i].nargs)err("every wants a maker that takes nothing");while(k<ntask&&task[k].i!=i)k++;if(g<=0){if(k<ntask)task[k]=task[--ntask];return ntask;}if(k==TASKS)err("eight things at once is the most");if(g<5)g=5;task[k].i=i;task[k].gap=(u32)g;task[k].due=ticks+(u32)g;if(k==ntask)ntask++;return ntask;}
F(b_write) int x=A(0),y=A(1);char q[81];const char*s=(const char*)A(2);int l=0;if(x<0||y<0||y>464)return 0;while(l<80&&s[l]&&x+l*8<=632){q[l]=s[l];l++;}q[l]=0;label(x,y,q,(u8)A(3),(u8)A(4));return l;}
F(b_paint) int x=A(0),y=A(1),w=A(2),h=A(3);if(x<0){w+=x;x=0;}if(y<0){h+=y;y=0;}if(x+w>640)w=640-x;if(y+h>480)h=480-y;if(w>0&&h>0)fill(x,y,w,h,(u8)A(4));return 0;}
F(b_move) int x=A(0),y=A(1);cursor(0);cx=x<0?0:x>=COLS?COLS-1:x;cy=y<0?0:y>=ROWS?ROWS-1:y;return 0;}
F(b_pressed) if(mute)return 0;if(kh!=kt)return kq[kt++];int c=sin_();return c<0?0:c=='\r'?'\n':c;}
F(b_help) puts("bean x = 5              a number with a name\nmake twice(n) { give n * 2 }\nif x > 3 { }  else { }\nchew x > 0 { x = x - 1 }   while\nhop i 0 to 9 { say i }     for. stop leaves\nbowl b[10]              ten beans in a row\nsay \"x is \", x\nexpect twice(2) is 4\n");inks(11,"press(\"words\")  bite(60)  develop()\n");puts("picture() the picture from the page. same words\nmind() mindmap() what pode thinks, all of it\ntell(recall(\"jump\")) follow(3) within(2)\nfreeze(\"twice\") puts a maker in pictures\nthaw(n) brings it back and compiles it\nshow(\"twice\") guts(\"twice\") words()\ndot line box wipe sin cos rnd beep wait key\npeek poke in out raw: the whole machine\nmend() checks me against the picture i\nstarted from. ring() where you are. esc stops.\n");return 0;}
static void built(const char*s,int(*f)(int*,int),int n,int val){int i=add(s,S_BUILT);sym[i].nargs=n;sym[i].v=(u32)f;isfn[i]=(u8)val;}
static const char lib[]=
"make bigger(a, b) { if a > b { give a }\n give b }\n"
"make smaller(a, b) { if a < b { give a }\n give b }\n"
"make twice(n) { give n * 2 }\n"
"make carpet(x, y, size) { if size < 3 { dot(x, y, 64 + (x + y) / 8)\n give 1 }\n bean h = size / 3\n bean n = 0\n hop i 0 to 8 { if i != 4 { n = n + carpet(x + i % 3 * h, y + i / 3 * h, h) } }\n give n }\n"
"make spin() { wipe()\n hop i 0 to 1400 { bean r = i / 12\n dot(128 + sin(i * 5) * r / 1024, 128 + cos(i * 5) * r / 1024, 64 + i % 64) } }\n"
"make mindmap() { hop r 0 to regions() - 1 { bean c = 0\n hop i 0 to thoughts() - 1 { if regionof(i) == r { c = c + 1 } }\n say r, \". \", text region(r), \" (\", c, \")\" } }\n"
"make within(r) { hop i 0 to thoughts() - 1 { if regionof(i) == r { tell(i) } } }\n"
"bowl trail[8]\n"
"make follow(n) { hop s 0 to 4 { trail[s] = n\n tell(n)\n bean k = 0\n bean m = link(n, 0)\n hop j 0 to s { if trail[j] == m { k = k + 1\n m = link(n, k)\n j = -1 } }\n if m < 0 { stop }\n n = m } }\n"
"make hello() { say \"pode mode. ring \", ring(), \". nobody above me.\" }\n";
/* ---- the shell. whatever you type is compiled and run ---- */
static int sin_(void){return inb(0x3fd)&1?inb(0x3f8):-1;}
static u8 waitkey(void){while(kh==kt){int c=sin_();if(c>=0)return (u8)(c=='\r'?'\n':c);idle();}return kq[kt++];}
static void bar(void){static u32 last=~0u;u32 s=ticks/100;if(s==last)return;if(last==~0u)fill(0,0,640,18,2);else{fill(0,0,266,18,2);fill(536,0,104,18,2);}last=s;label(4,1,"pode os 1.0   ring 0   pode mode",15,2);char b[16]="up 00:00:00";b[3]='0'+s/36000%10;b[4]='0'+s/3600%10;b[6]='0'+s/600%6;b[7]='0'+s/60%10;b[9]='0'+s/10%6;b[10]='0'+s%10;label(540,1,b,15,2);label(PX,448,"[pode industries]",12,0);}
/** whatever asked to run every so often gets its go while the prompt waits. it can't print over what somebody is typing, and one that falls over is taken off */
static int tasks(void){int fell=0;for(int k=0;k<ntask;k++){if((int)(ticks-task[k].due)<0)continue;task[k].due=ticks+task[k].gap;char q[24];int l=0;for(const char*s=sym[task[k].i].n;*s;s++)q[l++]=*s;q[l++]='(';q[l++]=')';q[l]=0;int oq=quiet,lw=lastwas,x=cx,y=cy;u8 o=ink;cursor(0);quiet=1;since=ticks;mute=1;int ok=run(q);quiet=oq;mute=0;lastwas=lw;ink=o;cx=x;cy=y;brk=0;
  if(!ok){int i=task[k].i;task[k]=task[--ntask];k--;putc('\n');inks(12,sym[i].n);inks(12," fell over, so it won't run any more\n");fell=1;}}return fell;}
static char buf[16384]; static char hist[16][256]; static int hn;
static int depthof(const char*s){int d=0,q=0;for(;*s;s++){if(*s=='"'&&(s==buf||s[-1]!='\\'))q^=1;if(*s=='\n')q=0;if(!q){if(s[0]=='/'&&s[1]=='/'){while(*s&&*s!='\n')s++;if(!*s)break;continue;}if(*s=='{')d++;if(*s=='}')d--;}}return d;}
static void unput(void){if(cx>0){cursor(0);cx--;}else if(cy>0){cy--;cx=COLS-1;}txt[cy][cx]=0;cell(cy,cx);ser('\b');}
void kmain(void){
  lfb=(u8*)*(u32*)0x6028;outb(0x3c8,0);static const u8 P[16][3]={{13,8,6},{16,24,40},{45,106,40},{40,130,130},{150,40,40},{92,60,30},{166,110,40},{200,190,170},{110,100,90},{90,130,220},{140,220,110},{255,210,28},{235,80,60},{230,130,200},{240,170,60},{250,243,224}};
  outb(0x3c8,0);for(int i=0;i<16;i++)for(int k=0;k<3;k++)outb(0x3c9,P[i][k]>>2);for(int i=16;i<64;i++)for(int k=0;k<3;k++)outb(0x3c9,i);
  for(int i=0;i<64;i++){int r=i<32?i/2:16+(i-32)*47/32,g=6+i*54/64,b=i<32?6+i/4:14-(i-32)/6;outb(0x3c9,r);outb(0x3c9,g);outb(0x3c9,b);}for(int i=128;i<161;i++)for(int k=0;k<3;k++)outb(0x3c9,i&63);for(int i=0;i<93;i++)outb(0x3c9,face_pal[i]>>2);
  for(int i=0;i<144;i++){cube[i]=i<48?16+i:i<81?128+i-48:192+i-81;outb(0x3c8,cube[i]);outb(0x3c9,i/24*63/5);outb(0x3c9,i/4%6*63/5);outb(0x3c9,i%4*21);}
  box[0]=0x45444f50;box[1]=(u32)big;box[2]=(u32)rgb;box[3]=(u32)biglab;box[4]=PN;box[5]=box[6]=box[7]=box[16]=box[17]=box[18]=box[19]=box[20]=box[21]=box[22]=0;box[8]=(u32)ref;box[10]=(u32)bigmsg;box[11]=(u32)heard;box[12]=(u32)&M;box[13]=(u32)plate;box[14]=0;M.max=MT;P_tick=progress;
  outb(0x3f9,0);outb(0x3fb,3);outb(0x3fa,0);
  irq_init();holo_init();
  built("peek",b_peek,1,1);built("poke",b_poke,2,0);built("peekb",b_peekb,1,1);built("pokeb",b_pokeb,2,0);built("out",b_out,2,0);built("in",b_in,1,1);built("dot",b_dot,3,0);built("look",b_look,2,1);built("box",b_box,5,0);built("line",b_line,5,0);built("wipe",b_wipe,0,0);built("tri",b_tri,7,0);built("shape",b_shape,0,1);built("drag",b_drag,1,1);built("sin",b_sin,1,1);built("cos",b_cos,1,1);built("rnd",b_rnd,1,1);built("seed",b_seed,1,0);built("ticks",b_ticks,0,1);built("wait",b_wait,1,0);built("key",b_key,0,1);built("beep",b_beep,2,0);built("cls",b_cls,0,0);
  built("press",b_press,1,0);built("bite",b_bite,1,0);built("eat",b_eat,4,0);built("develop",b_develop,0,0);built("plate",b_plate,1,0);built("grain",b_grain,2,1);built("freeze",b_freeze,1,1);built("thaw",b_thaw,1,0);built("words",b_words,0,0);built("picture",b_picture,0,0);built("hang",b_hang,0,0);built("verify",b_verify,0,0);built("whisper",b_whisper,1,0);built("hide",b_hide,0,0);built("listen",b_listen,0,0);built("mind",b_mind,0,0);built("thoughts",b_thoughts,0,1);built("thought",b_thought,1,0);built("regions",b_regions,0,1);built("region",b_region,1,0);built("regionof",b_regionof,1,1);built("recall",b_recall,1,1);built("link",b_link,2,1);built("think",b_think,1,1);built("tell",b_tell,1,0);built("show",b_show,1,0);built("guts",b_guts,1,1);built("addrof",b_addrof,1,1);built("known",b_known,1,1);built("doorof",b_doorof,1,1);built("stopat",b_stopat,1,1);built("takes",b_takes,1,1);built("ring",b_ring,0,1);built("mulhigh",b_mulhigh,2,1);built("copy",b_copy,3,0);built("crcof",b_crcof,2,1);built("set",b_set,3,0);built("cycles",b_cycles,0,1);built("pressat",b_pressat,2,0);built("readat",b_readat,1,1);built("ink",b_ink,1,0);built("letter",b_letter,1,0);built("falls",b_falls,0,1);built("reboot",b_reboot,0,0);built("help",b_help,0,0);built("mend",b_mend,0,1);built("lay",b_lay,1,0);built("book",b_book,0,1);built("atstart",b_atstart,1,0);built("run",b_run,2,1);built("runwith",b_runwith,3,1);built("every",b_every,2,0);built("write",b_write,5,0);built("paint",b_paint,5,0);built("move",b_move,2,0);built("pressed",b_pressed,0,1);nbuilt=nsym;
  fill(0,0,640,480,0);side();bar();
  ink=10;inks(11,"pode os\n");puts("everything here runs in ring 0: you, me,\nthe shell, the compiler. nothing is locked.\nwhat you type gets turned into machine code.\n\n");
  quiet=1;run(lib);quiet=0;
  {int a[1]={(int)"pode was born in these conditions."};b_press(a,1);a[0]=70;b_bite(a,1);puts("the picture on the right is a message.\nmost of it got eaten. here's what it says:\n");b_develop(a,0);}
  puts("\ntype ");inks(11,"help()");puts(" and press enter\n\n");
  writing=1;wake();unpack();ser(4);int hp_=-1,hush=0;u32 bl=0;
  for(;;){int n=0;buf[0]=0;hp_=-1;int ls=0;if(!quiet&&!hush)inks(2,"> ");hush=0;
    for(;;){u8 c;for(;;){int s=sin_();if(s>=0){c=(u8)(s=='\r'?'\n':s);break;}if(kh!=kt){c=kq[kt++];break;}brk=0;if(ticks/50!=bl){bl=ticks/50;cursor(bl&1);}if(!quiet&&tasks()){inks(2,"> ");puts(buf+ls);}bar();flush();__asm__ volatile("hlt");}
      if(c==14){quiet=1;n=0;buf[0]=0;ls=0;continue;}if(c==15){quiet=0;hush=1;n=0;buf[0]=0;break;}
      if(c=='\b'||c==127){if(n>ls){n--;buf[n]=0;unput();}continue;}
      if(c==UP||c==DOWN){if(c==UP?hp_+1<hn&&hp_<15:hp_>=0){hp_+=c==UP?1:-1;while(n>ls){n--;unput();}if(hp_>=0){const char*h=hist[(hn-1-hp_)&15];for(;*h&&n<16000;h++){buf[n++]=*h;putc(*h);}}buf[n]=0;}continue;}
      if(c=='\n'){buf[n++]='\n';buf[n]=0;if(!quiet)putc('\n');if(depthof(buf)>0&&n<16000){ls=n;if(!quiet)inks(2,". ");continue;}break;}
      if(c<32||n>=16000)continue;buf[n++]=(char)c;buf[n]=0;if(!quiet)putc((char)c);}
    if(n>1&&n<250&&!quiet){memcpy(hist[hn&15],buf,n);hist[hn&15][n-1]=0;for(int i=0;i<n-1;i++)if(buf[i]=='\n')hist[hn&15][i]=' ';hn++;}
    brk=0;expects=passes=0;run(buf);if(expects){ser('\x05');}ser('\x04');}
}
