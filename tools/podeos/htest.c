#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include "holo.h"
int main(){holo_init();static u8 P[65536],Q[65536];u8 o[100];int st;const char*M[]={"pode","pode was born in these conditions.","this one is as long as it gets: eighty seven letters, packed in dots on a fractal. ok...."};
 for(int m=0;m<3;m++){int n=strlen(M[m]);if(n>87)n=87;holo_press((u8*)M[m],n,P);int lo=255,hi=0,cl=0;for(int i=0;i<65536;i++){if(P[i]<lo)lo=P[i];if(P[i]>hi)hi=P[i];cl+=P[i]==1||P[i]==255;}
  int r=holo_read(P,o,&st);printf("len %d range %d-%d clipped %d -> %d %.*s (%d%%)\n",n,lo,hi,cl,r,r,o,st);
  for(int keep=128;keep>=16;keep-=8){int ok=0,T=20;for(int t=0;t<T;t++){int ox=rand()%(257-keep),oy=rand()%(257-keep);memset(Q,0,65536);for(int y=0;y<keep;y++)memcpy(Q+(oy+y)*256+ox,P+(oy+y)*256+ox,keep);int r=holo_read(Q,o,0);ok+=r==n&&!memcmp(o,M[m],n);}printf("  square %d (%.1f%% left): %d/%d\n",keep,keep*keep/655.36,ok,T);if(!ok)break;}
  for(int lose=50;lose<100;lose+=5){int ok=0;for(int t=0;t<10;t++){for(int i=0;i<65536;i++)Q[i]=rand()%100<lose?0:P[i];int r=holo_read(Q,o,0);ok+=r==n&&!memcmp(o,M[m],n);}printf("  random loss %d%%: %d/10\n",lose,ok);}
 }}
