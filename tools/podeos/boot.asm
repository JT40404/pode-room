; pode os: the first 512 bytes. loads the rest from disk, asks for a 640x480 screen, then goes to ring 0 and never leaves
bits 16
org 0x7c00
start: jmp 0:go
go: cli
 xor ax,ax
 mov ds,ax
 mov ss,ax
 mov sp,0x7c00
 mov [drv],dl
 sti
 mov ax,0x1000
 mov es,ax
 mov word [lba],1
 mov cx,KSECT
.rd: push cx
 mov ax,[lba]
 xor dx,dx
 mov bx,18
 div bx          ; ax=track dx=sector-1
 mov cl,dl
 inc cl
 xor dx,dx
 mov bx,2
 div bx          ; ax=cyl dx=head
 mov ch,al
 mov dh,dl
 mov dl,[drv]
 xor bx,bx
 mov ax,0x0201
 int 0x13
 jc bad
 mov ax,es
 add ax,32
 mov es,ax
 inc word [lba]
 pop cx
 loop .rd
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
 in al,0x92
 or al,2
 and al,0xfe
 out 0x92,al
 cli
 lgdt [gdtr]
 mov eax,cr0
 or al,1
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
 jmp 0x10000
align 4
gdt: dq 0
 dq 0x00cf9a000000ffff
 dq 0x00cf92000000ffff
gdtr: dw 23
 dd gdt
lba: dw 0
drv: db 0
times 510-($-$$) db 0
dw 0xaa55
