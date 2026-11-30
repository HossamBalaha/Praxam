"use client"

import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"

import {cn} from "@/lib/utils"

/* Standard shadcn/ui Label wrapper : this file shipped EMPTY in the
   v0.1.0 archive (0 bytes) while a dozen components imported it, so
   typecheck reported "not a module" on every one of them. Restored verbatim
   from the shadcn/ui base, adapted to the project's code style. */

function Label({
    className,
    ...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
    return (
        <LabelPrimitive.Root
            data-slot="label"
            className={cn(
                "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
                className
            )}
            {...props}
        />
    )
}

export {Label}
