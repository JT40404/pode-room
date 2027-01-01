// the command line version: plate press in.rgb out.grey "label" ["message"] | plate read in.grey out.rgb rounds | plate hide light.grey delta "message" | plate listen light.grey
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include "holo.h"
#include "picture.h"
static u8 A[786432],P[1048576],O[1048576];
int main(int c,char**v){FILE*f=fopen(v[2],"rb");
 if(!strcmp(v[1],"press")){fread(A,1,786432,f);int n=strlen(v[4]);if(n>PTITLE)n=PTITLE;pic_press(A,(u8*)v[4],n,(u8*)(c>5?v[5]:""),c>5?strlen(v[5]):0,P);f=fopen(v[3],"wb");fwrite(P,1,1048576,f);fclose(f);return 0;}
 fread(P,1,1048576,f);
 if(!strcmp(v[1],"hide")){pic_hide(P,(u8*)v[4],strlen(v[4]),O);f=fopen(v[3],"wb");fwrite(O,1,1048576,f);fclose(f);return 0;}
 u8 l[140];if(!strcmp(v[1],"listen")){int n=pic_listen(P,l);if(!n){puts("nothing");return 1;}printf("%.*s\n",n,l);return 0;}
 static u8 m[400];int mn,n=pic_read(P,A,l,atoi(v[4]),m,&mn);if(!n){puts("nothing");return 1;}f=fopen(v[3],"wb");fwrite(A,1,786432,f);fclose(f);printf("%.*s\n",n-4,l+4);if(mn>0)printf("message: %.*s\n",mn,m);if(mn<0)puts("message lost");return 0;}
