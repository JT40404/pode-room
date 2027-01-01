bits 32
section .entry
global _start
extern kmain, trap, bss_a, bss_z
_start: mov eax,cr0
 and eax,~4
 or eax,2
 mov cr0,eax
 mov eax,cr4
 or eax,0x600      ; the wide registers
 mov cr4,eax
 mov edi,bss_a
 mov ecx,bss_z
 sub ecx,edi
 xor eax,eax
 rep stosb
 call kmain
.h: hlt
 jmp .h
section .text
global stubs
%macro S 1
s%1: 
%if (%1==8)||((%1>=10)&&(%1<=14))||(%1==17)
%else
 push dword 0
%endif
 push dword %1
 jmp com
%endmacro
%assign i 0
%rep 48
S i
%assign i i+1
%endrep
com: pushad
 cld
 push esp
 call trap
 add esp,4
 popad
 add esp,8
 iretd
section .rodata
stubs:
%assign i 0
%rep 48
 dd s%+i
%assign i i+1
%endrep
