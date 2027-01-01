ENTRY(_start)
SECTIONS { . = 0x10000; .text : { *(.entry) *(.text*) } .rodata : { *(.rodata*) } .data : { data_a = .; *(.data*) } file_z = .; . = 0x200000; bss_a = .; .bss : { *(.bss*) *(COMMON) } bss_z = .; /DISCARD/ : { *(.note*) *(.eh_frame*) *(.comment*) } }
