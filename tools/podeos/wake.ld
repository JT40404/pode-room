SECTIONS { . = 0x140000; .text : { *(.first) *(.text*) *(.rodata*) *(.data*) packed_ = .; } /DISCARD/ : { *(.note*) *(.eh_frame*) *(.comment*) *(.bss*) } }
