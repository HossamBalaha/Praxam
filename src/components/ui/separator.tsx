"use client"

import * as React from "react"
import * as SeparatorPrimitive from "@radix-ui/react-separator"

import {cn} from "@/lib/utils"

/* Standard shadcn/ui Separator wrapper : this file shipped EMPTY in
   the v0.1.0 archive (0 bytes) while extensions-panel imported it, so
   typecheck reported "not a module". Restored verbatim from the shadcn/ui
   base, adapted to the project's code style. */

function Separator({
    className,
    orientation = "horizontal",
    decorative = true,
    ...props
}: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
    return (
        <SeparatorPrimitive.Root
            data-slot="separator"
            decorative={decorative}
            orientation={orientation}
            className={cn(
                "bg-border shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px",
                className
            )}
            {...props}
        />
    )
}

export {Separator}
