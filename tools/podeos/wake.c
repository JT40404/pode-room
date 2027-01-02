// the first thing that runs once the bits are back together: it moves itself out of the way, unpacks the system to where it lives, and goes there
#include "lz.h"
__asm__(".section .first\n.globl first\nfirst: cld\n mov $0x10000,%esi\n mov $0x140000,%edi\n mov 0x7df8,%ecx\n rep movsb\n mov $second,%eax\n jmp *%eax\nsecond: call unpack\n mov $0x10000,%eax\n jmp *%eax\n.text\n");
extern const unsigned char packed_[];
void unpack(void){undo(packed_+4,(unsigned char*)0x10000,*(const unsigned int*)packed_,(unsigned short*)0x170000);}
