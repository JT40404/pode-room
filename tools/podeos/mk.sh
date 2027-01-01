set -e
K="-m32 -std=gnu11 -O2 -march=pentium4 -msse2 -mfpmath=sse -ffp-contract=off -mstackrealign -ffreestanding -fno-pic -fno-pie -fno-stack-protector -fno-builtin -fno-asynchronous-unwind-tables -fno-strict-aliasing -fno-tree-loop-distribute-patterns -fcf-protection=none -Wall -Wno-misleading-indentation -Wno-unused-function -Wno-clobbered"
nasm -f elf32 entry.asm -o entry.o; gcc $K -c kernel.c -o kernel.o; ld -z noexecstack --no-warn-rwx-segments -m elf_i386 -T link.ld entry.o kernel.o -o k.elf; objcopy -O binary k.elf k.bin
S=$(( ($(stat -c%s k.bin)+511)/512 )); nasm -f bin -DKSECT=$S boot.asm -o boot.bin
head -c 1474560 /dev/zero > podeos.img; dd if=boot.bin of=podeos.img conv=notrunc 2>/dev/null; dd if=k.bin of=podeos.img bs=512 seek=1 conv=notrunc 2>/dev/null; echo "kernel $(stat -c%s k.bin) bytes, $S sectors"
mkdir -p ../../public/os; cp podeos.img ../../public/os/podeos.img; rm -f *.o k.elf k.bin boot.bin podeos.img
