"use client"

import * as React from "react"
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu"
import {CheckIcon, ChevronRightIcon, CircleIcon} from "lucide-react"

import {cn} from "@/lib/utils"
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip"

/** Styled tooltip bridge for dropdown/context-menu items — the same
 * behavior the menubar ships: an item's `title` renders as a fast
 * app-styled tooltip that ALSO appears on DISABLED items (Radix turns
 * pointer events off on data-disabled items, so native title tooltips
 * never fire there). See ui/menubar.tsx for the full rationale. */
function DropdownTip({
    tip,
    children,
}: {
    tip: string
    children: React.ReactElement
}) {
    return (
        <Tooltip delayDuration={250}>
            <TooltipTrigger asChild>
                <span data-slot="dropdown-tip" className="pointer-events-auto block">
                    {children}
                </span>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={6} className="max-w-[300px] text-xs leading-relaxed">
                {tip}
            </TooltipContent>
        </Tooltip>
    )
}

/** Render `node` untouched unless a `title` was supplied (shared by the
 * item shapes below). */
function withDropdownTip(title: string | undefined, node: React.ReactElement) {
    if (!title) return node
    return <DropdownTip tip={title}>{node}</DropdownTip>
}

/* LIVE DROPDOWN MIRRORING (the "side menus are not working" half of
   the "everything must be mirrored" layer): every dropdown menu in the
   app routes through this Root, so this is the single place that can
   broadcast its open/close — the Explorer's "New" toolbar menu, the
   sidebar option menus, the menu-bar's quick-action dropdowns, all of
   them. The IDE page listens for the "praxam:dd-menu" frames, seals
   them into the collab mirror wire (lib/collab-mirror.ts — the
   `dropdown` action) and every connected window in mirror mode
   replays the trigger click at the same relative viewport position
   (open; label match as the fallback) or dismisses (close). No
   session live → no listener → a no-op. The dispatch is
   try/catch-wrapped so the primitive stays SSR-safe.

   The trigger element is captured by DropdownMenuTrigger's pointerdown
   (module-level ref below) — the anchor + accessible name the open
   frames carry. */
const lastDropdownTriggerRef: {el: Element | null} = {el: null};

/** The trigger's accessible name — aria-label, title, or the trimmed
 * inner text, in that order (the same labels the apply side's fallback
 * search matches on). */
function dropdownTriggerLabel(el: Element | null): string | undefined {
    if (!el) return undefined;
    const aria = el.getAttribute("aria-label");
    if (aria && aria.trim()) return aria.trim();
    const title = el.getAttribute("title");
    if (title && title.trim()) return title.trim();
    const text = el.textContent?.trim();
    if (text) return text.slice(0, 128);
    return undefined;
}

function DropdownMenu({
                          onOpenChange,
                          ...props
                      }: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
    return (
        <DropdownMenuPrimitive.Root
            data-slot="dropdown-menu"
            {...props}
            onOpenChange={(open) => {
                onOpenChange?.(open)
                try {
                    // The frame carries the trigger's name + viewport position
                    // (normalized 0..1 like the mirrored pointers) when the
                    // capture ref still holds the trigger that opened it.
                    const el = lastDropdownTriggerRef.el;
                    let x: number | undefined;
                    let y: number | undefined;
                    if (el instanceof Element) {
                        const rect = el.getBoundingClientRect();
                        if (rect.width > 0 || rect.height > 0) {
                            const w = window.innerWidth || 1;
                            const h = window.innerHeight || 1;
                            x = Math.min(1, Math.max(0, (rect.left + rect.width / 2) / w));
                            y = Math.min(1, Math.max(0, (rect.top + rect.height / 2) / h));
                        }
                    }
                    const label = dropdownTriggerLabel(el);
                    window.dispatchEvent(
                        new CustomEvent("praxam:dd-menu", {
                            detail: {
                                open,
                                ...(label !== undefined ? {label} : {}),
                                ...(x !== undefined ? {x} : {}),
                                ...(y !== undefined ? {y} : {}),
                            },
                        })
                    )
                } catch {
                    /* SSR / detached document — mirroring is best-effort */
                }
            }}
        />
    )
}

function DropdownMenuPortal({
                                ...props
                            }: React.ComponentProps<typeof DropdownMenuPrimitive.Portal>) {
    return (
        <DropdownMenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props} />
    )
}

function DropdownMenuTrigger({
                                 onPointerDown,
                                 ...props
                             }: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
    return (
        <DropdownMenuPrimitive.Trigger
            data-slot="dropdown-menu-trigger"
            {...props}
            onPointerDown={(e) => {
                // Capture the trigger for the mirror frames this dropdown's
                // open changes emit (see the Root's comment above).
                try {
                    lastDropdownTriggerRef.el = e.currentTarget;
                } catch {
                    /* SSR — nothing to capture */
                }
                onPointerDown?.(e)
            }}
        />
    )
}

function DropdownMenuContent({
                                 className,
                                 sideOffset = 4,
                                 ...props
                             }: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
    return (
        <DropdownMenuPrimitive.Portal>
            <DropdownMenuPrimitive.Content
                data-slot="dropdown-menu-content"
                sideOffset={sideOffset}
                className={cn(
                    "bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-[8rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md",
                    className
                )}
                {...props}
            />
        </DropdownMenuPrimitive.Portal>
    )
}

function DropdownMenuGroup({
                               ...props
                           }: React.ComponentProps<typeof DropdownMenuPrimitive.Group>) {
    return (
        <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
    )
}

function DropdownMenuItem({
                              className,
                              inset,
                              variant = "default",
                              title,
                              ...props
                          }: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
    inset?: boolean
    variant?: "default" | "destructive"
    title?: string
}) {
    // `title` is intercepted and bridged into the styled tooltip — see
    // DropdownTip above for the disabled-item rationale.
    return withDropdownTip(
        title,
        <DropdownMenuPrimitive.Item
            data-slot="dropdown-menu-item"
            data-inset={inset}
            data-variant={variant}
            className={cn(
                "focus:bg-accent focus:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&_svg:not([class*='text-'])]:text-muted-foreground relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />
    )
}

function DropdownMenuCheckboxItem({
                                      className,
                                      children,
                                      checked,
                                      title,
                                      ...props
                                  }: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem> & {
    title?: string
}) {
    // `title` bridged into the styled tooltip (see DropdownTip).
    return withDropdownTip(
        title,
        <DropdownMenuPrimitive.CheckboxItem
            data-slot="dropdown-menu-checkbox-item"
            className={cn(
                "focus:bg-accent focus:text-accent-foreground relative flex cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            checked={checked}
            {...props}
        >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <CheckIcon className="size-4"/>
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
            {children}
        </DropdownMenuPrimitive.CheckboxItem>
    )
}

function DropdownMenuRadioGroup({
                                    ...props
                                }: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
    return (
        <DropdownMenuPrimitive.RadioGroup
            data-slot="dropdown-menu-radio-group"
            {...props}
        />
    )
}

function DropdownMenuRadioItem({
                                   className,
                                   children,
                                   ...props
                               }: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
    return (
        <DropdownMenuPrimitive.RadioItem
            data-slot="dropdown-menu-radio-item"
            className={cn(
                "focus:bg-accent focus:text-accent-foreground relative flex cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <CircleIcon className="size-2 fill-current"/>
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
            {children}
        </DropdownMenuPrimitive.RadioItem>
    )
}

function DropdownMenuLabel({
                               className,
                               inset,
                               ...props
                           }: React.ComponentProps<typeof DropdownMenuPrimitive.Label> & {
    inset?: boolean
}) {
    return (
        <DropdownMenuPrimitive.Label
            data-slot="dropdown-menu-label"
            data-inset={inset}
            className={cn(
                "px-2 py-1.5 text-sm font-medium data-[inset]:pl-8",
                className
            )}
            {...props}
        />
    )
}

function DropdownMenuSeparator({
                                   className,
                                   ...props
                               }: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
    return (
        <DropdownMenuPrimitive.Separator
            data-slot="dropdown-menu-separator"
            className={cn("bg-border -mx-1 my-1 h-px", className)}
            {...props}
        />
    )
}

function DropdownMenuShortcut({
                                  className,
                                  ...props
                              }: React.ComponentProps<"span">) {
    return (
        <span
            data-slot="dropdown-menu-shortcut"
            className={cn(
                "text-muted-foreground ml-auto text-xs tracking-widest",
                className
            )}
            {...props}
        />
    )
}

function DropdownMenuSub({
                             ...props
                         }: React.ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
    return <DropdownMenuPrimitive.Sub data-slot="dropdown-menu-sub" {...props} />
}

function DropdownMenuSubTrigger({
                                    className,
                                    inset,
                                    children,
                                    title,
                                    ...props
                                }: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & {
    inset?: boolean
    title?: string
}) {
    /* Submenu parents — the same tooltip/submenu collision rule as
     * ui/menubar.tsx: an ENABLED sub-trigger opens its submenu to the
     * RIGHT where a right-side tooltip card would land on top of it,
     * so enabled parents render NO styled tooltip (the submenu IS the
     * affordance); DISABLED ones keep the card — nothing opens on
     * hover, and the explanation of the gate is exactly what matters
     * there. */
    if (title && !props.disabled) {
        return (
            <DropdownMenuPrimitive.SubTrigger
                data-slot="dropdown-menu-sub-trigger"
                data-inset={inset}
                className={cn(
                    "focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[inset]:pl-8",
                    className
                )}
                {...props}
            >
                {children}
                <ChevronRightIcon className="ml-auto size-4"/>
            </DropdownMenuPrimitive.SubTrigger>
        )
    }
    // `title` bridged into the styled tooltip (see DropdownTip) — the
    // disabled-parent case only.
    return withDropdownTip(
        title,
        <DropdownMenuPrimitive.SubTrigger
            data-slot="dropdown-menu-sub-trigger"
            data-inset={inset}
            className={cn(
                "focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[inset]:pl-8",
                className
            )}
            {...props}
        >
            {children}
            <ChevronRightIcon className="ml-auto size-4"/>
        </DropdownMenuPrimitive.SubTrigger>
    )
}

function DropdownMenuSubContent({
                                    className,
                                    ...props
                                }: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
    return (
        <DropdownMenuPrimitive.SubContent
            data-slot="dropdown-menu-sub-content"
            className={cn(
                "bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[8rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-hidden rounded-md border p-1 shadow-lg",
                className
            )}
            {...props}
        />
    )
}

export {
    DropdownMenu,
    DropdownMenuPortal,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuItem,
    DropdownMenuCheckboxItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubTrigger,
    DropdownMenuSubContent,
}
