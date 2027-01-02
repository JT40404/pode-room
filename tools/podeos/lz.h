// the system sits packed in the picture, and this unpacks it: lzma (lc 2, lp 0, pb 0), the size known beforehand, the calls and jumps put back after.
// the start code and mend() use the same one
typedef struct{const unsigned char*p;unsigned int r,c;}Rc;
static int rbit(Rc*d,unsigned short*q){if(d->r<1u<<24){d->r<<=8;d->c=d->c<<8|*d->p++;}unsigned int b=(d->r>>11)**q;if(d->c<b){d->r=b;*q+=(unsigned short)((2048-*q)>>5);return 0;}d->r-=b;d->c-=b;*q-=(unsigned short)(*q>>5);return 1;}
static unsigned int rtree(Rc*d,unsigned short*q,int n){unsigned int m=1;for(int i=0;i<n;i++)m=m<<1|(unsigned int)rbit(d,q+m);return m-(1u<<n);}
static unsigned int rback(Rc*d,unsigned short*q,int n){unsigned int m=1,v=0;for(int i=0;i<n;i++){int b=rbit(d,q+m);m=m<<1|(unsigned int)b;v|=(unsigned int)b<<i;}return v;}
static unsigned int rlen(Rc*d,unsigned short*q){if(!rbit(d,q))return rtree(d,q+2,3)+2;if(!rbit(d,q+1))return rtree(d,q+10,3)+10;return rtree(d,q+18,8)+18;}
#define LZ_W 4160 // how many little numbers it needs to think with
static void undo(const unsigned char*s,unsigned char*o,unsigned int n,unsigned short*w){
  unsigned short*M=w,*R0=w+12,*R1=w+24,*R2=w+36,*R3=w+48,*R4=w+60,*SL=w+80,*SP=w+340,*AL=w+480,*LN=w+500,*RL=w+780,*LT=w+1060;
  for(unsigned int i=0;i<LZ_W;i++)w[i]=1024;
  Rc d={s+5,~0u,(unsigned int)s[1]<<24|(unsigned int)s[2]<<16|(unsigned int)s[3]<<8|s[4]};unsigned int at=0,r0=0,r1=0,r2=0,r3=0,l;int st=0;
  while(at<n){
    if(!rbit(&d,M+st)){unsigned short*q=LT+768*(at?o[at-1]>>6:0);unsigned int m=1;if(st>6){unsigned int k=o[at-r0-1];while(m<256){unsigned int b=k>>7&1;k<<=1;unsigned int v=(unsigned int)rbit(&d,q+((1+b)<<8)+m);m=m<<1|v;if(b!=v)break;}}
      while(m<256)m=m<<1|(unsigned int)rbit(&d,q+m);o[at++]=(unsigned char)m;st=st<4?0:st<10?st-3:st-6;continue;}
    if(rbit(&d,R0+st)){if(!rbit(&d,R1+st)){if(!rbit(&d,R4+st)){st=st<7?9:11;o[at]=o[at-r0-1];at++;continue;}}
      else{unsigned int t;if(!rbit(&d,R2+st))t=r1;else{if(!rbit(&d,R3+st))t=r2;else{t=r3;r3=r2;}r2=r1;}r1=r0;r0=t;}
      l=rlen(&d,RL);st=st<7?8:11;}
    else{r3=r2;r2=r1;r1=r0;l=rlen(&d,LN);st=st<7?7:10;unsigned int z=rtree(&d,SL+64*(l<6?l-2:3),6);
      if(z<4)r0=z;else{int b=(int)(z>>1)-1;r0=(2|(z&1))<<b;if(z<14)r0+=rback(&d,SP+r0-z,b);else{unsigned int v=0;for(int i=0;i<b-4;i++){if(d.r<1u<<24){d.r<<=8;d.c=d.c<<8|*d.p++;}d.r>>=1;v<<=1;if(d.c>=d.r){d.c-=d.r;v|=1;}}r0+=(v<<4)+rback(&d,AL,4);}}}
    while(l--&&at<n){o[at]=o[at-r0-1];at++;}}
  for(unsigned int i=0;i+5<=n;)if(o[i]==0xe8||o[i]==0xe9){*(unsigned int*)(o+i+1)-=i;i+=5;}else i++;
}
