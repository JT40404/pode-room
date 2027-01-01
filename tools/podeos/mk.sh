set -e
K="-m32 -std=gnu11 -O2 -march=pentium4 -msse2 -mfpmath=sse -ffp-contract=off -mstackrealign -ffreestanding -fno-pic -fno-pie -fno-stack-protector -fno-builtin -fno-asynchronous-unwind-tables -fno-strict-aliasing -fno-tree-loop-distribute-patterns -fcf-protection=none -Wall -Wno-misleading-indentation -Wno-unused-function -Wno-clobbered"
python3 seed.py ../../public/pode.webp face.h; nasm -f elf32 entry.asm -o entry.o; gcc $K -c kernel.c -o kernel.o; ld -z noexecstack --no-warn-rwx-segments -m elf_i386 -T link.ld entry.o kernel.o -o k.elf; objcopy -O binary k.elf k.bin
nasm -f bin -DKBYTES=$(stat -c%s k.bin) boot.asm -o boot.bin
mkdir -p ../../public/os; python3 seed.py ../../public/pode.webp boot.bin k.bin ../../public/os/pode.bmp; rm -f *.o k.elf k.bin boot.bin
