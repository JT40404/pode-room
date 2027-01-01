; pode os: the first 512 bytes, and they are the top of a picture. the file is a real bmp of the token image (512 x 512, 24 bit), and the same
; bytes start the machine: the header's own numbers run as harmless instructions and jump to the code right after it. the code reads the
; picture into memory and puts the lowest bit of every colour back together: that is the whole operating system. there is no other copy.
bits 16
org 0x7c00
PIC equ 0x3000000
SECT equ 1536
top: db 'BM'              ; inc dx, dec bp
 dd 0x0c0290              ; the size of the file. also: nop, add cl,[si], and half of add al,al
 db 0xc0,0xeb,go-top-9,0  ; the other half, and a jump past the rest of the header
 dd 512                   ; where the colours start
 dd 40,512,512
 dw 1,24
 dd 0,786432,2835,2835,0,0
go: dec dx
 jmp 0:go2
go2: cli
 xor ax,ax
 mov ds,ax
 mov ss,ax
 mov sp,0x7c00
 mov [drv],dl
 mov word [lba],1
 mov dword [dst],PIC
 in al,0x92
 or al,2
 and al,0xfe
 out 0x92,al
 sti
 ; a track at a time, and each one straight up above the first megabyte
.rd: mov ax,[lba]
 xor dx,dx
 mov bx,18
 div bx                   ; ax=track dx=sector-1
 mov cx,dx
 sub bx,dx                ; what is left of this track
 inc cx
 mov si,bx
 shr ax,1                 ; the lowest bit is the side
 mov ch,al
 setc dh
 mov dl,[drv]
 push word 0x2000
 pop es
 mov ax,si
 mov ah,2
 xor bx,bx
 int 0x13
 jc bad
 add [lba],si
 shl si,7                 ; in fours
 cli
 push ds
 lgdt [gdtr]
 mov eax,cr0
 inc ax
 mov cr0,eax
 mov bx,16
 mov ds,bx
 mov es,bx
 dec ax
 mov cr0,eax
 xor bx,bx
 mov ds,bx
 mov es,bx
 movzx ecx,si
 mov esi,0x20000
 mov edi,[dst]
 a32 rep movsd
 mov [dst],edi
 pop ds
 sti
 cmp word [lba],SECT
 jbe .rd
 ; the letters: the 8x16 font the machine already has
 mov ax,0x1130
 mov bh,6
 int 0x10
 push ds
 push es
 pop ds
 mov si,bp
 xor ax,ax
 mov es,ax
 mov di,0x5000
 mov cx,2048
 rep movsw
 pop ds
 ; 640x480, 256 colours, one flat piece of memory
 mov ax,0x4f01
 mov cx,0x101
 mov di,0x6000
 int 0x10
 mov ax,0x4f02
 mov bx,0x4101
 int 0x10
 cli
 lgdt [gdtr]
 mov eax,cr0
 inc ax
 mov cr0,eax
 jmp 8:prot
bad: mov ax,0x0e21
 int 0x10
 jmp $
bits 32
prot: mov ax,16
 mov ds,ax
 mov es,ax
 mov ss,ax
 mov fs,ax
 mov gs,ax
 mov esp,0x1f0000
 mov esi,PIC
 mov edi,0x10000
 mov ecx,[kb]
 shl ecx,3
.bit: lodsb
 shr al,1
 rcr ah,1
 dec ecx
 test cl,7
 jnz .bit
 mov [edi],ah
 inc edi
 test ecx,ecx
 jnz .bit
 jmp 0x10000
align 4
gdt: dq 0
 dq 0x00cf9b000000ffff     ; already marked as used, so these 512 bytes never change while it runs
 dq 0x00cf93000000ffff
gdtr: dw 23
 dd gdt
lba equ 0x7e00
drv equ 0x7e02
dst equ 0x7e04
times 504-($-$$) db 0
kb: dd KBYTES              ; how long the system in the picture is
times 510-($-$$) db 0
dw 0xaa55
