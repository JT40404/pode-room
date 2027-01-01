// the command line version: plate press in.rgb out.grey "label" | plate read in.grey out.rgb rounds
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include "holo.h"
#include "picture.h"
static u8 A[786432],P[1048576];
int main(int c,char**v){FILE*f=fopen(v[2],"rb");if(v[1][0]=='p'){fread(A,1,786432,f);int n=strlen(v[4]);if(n>PTITLE)n=PTITLE;pic_press(A,(u8*)v[4],n,P);f=fopen(v[3],"wb");fwrite(P,1,1048576,f);fclose(f);return 0;}
 fread(P,1,1048576,f);u8 l[99];int n=pic_read(P,A,l,atoi(v[4]));if(!n){puts("nothing");return 1;}f=fopen(v[3],"wb");fwrite(A,1,786432,f);fclose(f);printf("%.*s\n",n-4,l+4);return 0;}
