"use client"

import * as React from "react"
import * as MenubarPrimitive from "@radix-ui/react-menubar"
import {CheckIcon, ChevronRightIcon, CircleIcon} from "lucide-react"

import {cn} from "@/lib/utils"
import {MenuTooltipsContext} from "@/lib/menu-tooltips"
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip"

/** Styled tooltip bridge for menu items — the item's `title` string
 * renders as a fast (250 ms) app-styled tooltip instead of the
 * browser's slow native one, and it appears for DISABLED items too:
 * Radix disables pointer events on data-disabled items (their own
 * className ships `data-[disabled]:pointer-events-none`), so neither a
 * native title tooltip nor a bare hover handler ever fires there —
 * the tooltip explaining WHY an item is gated was invisible exactly
 * where it matters. The wrapper span re-enables pointer events for
 * ITSELF only (hover bubbles from the child and focus-in reaches it
 * from the focused item, so keyboard navigation shows the tooltip
 * too), while the item inside stays non-interactive: clicks still do
 * nothing and Radix still blocks selection. Enabled items show the
 * same styled tooltip — one consistent, always-visible system. */
function MenuTip({
    tip,
    side = "right",
    children,
}: {
    tip: string
    side?: "top" | "right" | "bottom" | "left"
    children: React.ReactElement
}) {
    // The Settings → Nav "Menu tooltips" toggle flows through the shared
    // context — while off the item renders bare (no styled card) and the
    // native title fallback never reaches the DOM (the caller parks it),
    // so BOTH tooltip layers switch off together, portaled content included.
    const tooltipsEnabled = React.useContext(MenuTooltipsContext)
    if (!tooltipsEnabled) {
        return children
    }
    return (
        <Tooltip delayDuration={250}>
            <TooltipTrigger asChild>
                <span data-slot="menu-tip" className="pointer-events-auto block">
                    {children}
                </span>
            </TooltipTrigger>
            <TooltipContent
                side={side}
                sideOffset={6}
                className="max-w-[300px] text-xs leading-relaxed"
            >
                {tip}
            </TooltipContent>
        </Tooltip>
    )
}

/** Render `node` untouched, or bridged into a styled tooltip when a
 * `title` was supplied — shared by every menu item shape below so the
 * bridge is one behavior, not five copies. */
function withMenuTip(
    title: string | undefined,
    node: React.ReactElement,
    side: "top" | "right" | "bottom" | "left"
) {
    if (!title) return node
    return (
        <MenuTip tip={title} side={side}>
            {node}
        </MenuTip>
    )
}

function Menubar({
                     className,
                     ...props
                 }: React.ComponentProps<typeof MenubarPrimitive.Root>) {
    return (
        <MenubarPrimitive.Root
            data-slot="menubar"
            className={cn(
                "bg-background flex h-9 items-center gap-1 rounded-md border p-1 shadow-xs",
                className
            )}
            {...props}
        />
    )
}

function MenubarMenu({
                         ...props
                     }: React.ComponentProps<typeof MenubarPrimitive.Menu>) {
    return <MenubarPrimitive.Menu data-slot="menubar-menu" {...props} />
}

function MenubarGroup({
                          ...props
                      }: React.ComponentProps<typeof MenubarPrimitive.Group>) {
    return <MenubarPrimitive.Group data-slot="menubar-group" {...props} />
}

function MenubarPortal({
                           ...props
                       }: React.ComponentProps<typeof MenubarPrimitive.Portal>) {
    return <MenubarPrimitive.Portal data-slot="menubar-portal" {...props} />
}

function MenubarRadioGroup({
                               ...props
                           }: React.ComponentProps<typeof MenubarPrimitive.RadioGroup>) {
    return (
        <MenubarPrimitive.RadioGroup data-slot="menubar-radio-group" {...props} />
    )
}

function MenubarTrigger({
                            className,
                            title,
                            ...props
                        }: React.ComponentProps<typeof MenubarPrimitive.Trigger> & {
    title?: string
}) {
    // `title` is intercepted (never reaches the DOM) and bridged into the
    // styled tooltip — the native tooltip would double-render next to
    // the styled one on these always-enabled bar triggers.
    return withMenuTip(
        title,
        <MenubarPrimitive.Trigger
            data-slot="menubar-trigger"
            className={cn(
                "focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground flex items-center rounded-sm px-2 py-1 text-sm font-medium outline-hidden select-none",
                className
            )}
            {...props}
        />,
        "bottom"
    )
}

function MenubarContent({
                            className,
                            align = "start",
                            alignOffset = -4,
                            sideOffset = 8,
                            collisionPadding = 12,
                            ...props
                        }: React.ComponentProps<typeof MenubarPrimitive.Content>) {
    return (
        <MenubarPortal>
            <MenubarPrimitive.Content
                data-slot="menubar-content"
                align={align}
                alignOffset={alignOffset}
                sideOffset={sideOffset}
                collisionPadding={collisionPadding}
                className={cn(
                    "bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[12rem] origin-(--radix-menubar-content-transform-origin) overflow-hidden rounded-md border p-1 shadow-md",
                    className
                )}
                {...props}
            />
        </MenubarPortal>
    )
}

function MenubarItem({
                         className,
                         inset,
                         variant = "default",
                         title,
                         ...props
                     }: React.ComponentProps<typeof MenubarPrimitive.Item> & {
    inset?: boolean
    variant?: "default" | "destructive"
    title?: string
}) {
    // `title` is intercepted and bridged into the styled tooltip — the
    // native attribute never fires on disabled items anyway (pointer
    // events are off), and on enabled ones it would double-render.
    return withMenuTip(
        title,
        <MenubarPrimitive.Item
            data-slot="menubar-item"
            data-inset={inset}
            data-variant={variant}
            className={cn(
                "focus:bg-accent focus:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&_svg:not([class*='text-'])]:text-muted-foreground relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />,
        "right"
    )
}

function MenubarCheckboxItem({
                                 className,
                                 children,
                                 checked,
                                 title,
                                 ...props
                             }: React.ComponentProps<typeof MenubarPrimitive.CheckboxItem> & {
    title?: string
}) {
    // `title` bridged into the styled tooltip (see MenubarItem).
    return withMenuTip(
        title,
        <MenubarPrimitive.CheckboxItem
            data-slot="menubar-checkbox-item"
            className={cn(
                "focus:bg-accent focus:text-accent-foreground relative flex cursor-default items-center gap-2 rounded-xs py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            checked={checked}
            {...props}
        >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <MenubarPrimitive.ItemIndicator>
          <CheckIcon className="size-4"/>
        </MenubarPrimitive.ItemIndicator>
      </span>
            {children}
        </MenubarPrimitive.CheckboxItem>,
        "right"
    )
}

function MenubarRadioItem({
                              className,
                              children,
                              ...props
                          }: React.ComponentProps<typeof MenubarPrimitive.RadioItem>) {
    return (
        <MenubarPrimitive.RadioItem
            data-slot="menubar-radio-item"
            className={cn(
                "focus:bg-accent focus:text-accent-foreground relative flex cursor-default items-center gap-2 rounded-xs py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <MenubarPrimitive.ItemIndicator>
          <CircleIcon className="size-2 fill-current"/>
        </MenubarPrimitive.ItemIndicator>
      </span>
            {children}
        </MenubarPrimitive.RadioItem>
    )
}

function MenubarLabel({
                          className,
                          inset,
                          ...props
                      }: React.ComponentProps<typeof MenubarPrimitive.Label> & {
    inset?: boolean
}) {
    return (
        <MenubarPrimitive.Label
            data-slot="menubar-label"
            data-inset={inset}
            className={cn(
                "px-2 py-1.5 text-sm font-medium data-[inset]:pl-8",
                className
            )}
            {...props}
        />
    )
}

function MenubarSeparator({
                              className,
                              ...props
                          }: React.ComponentProps<typeof MenubarPrimitive.Separator>) {
    return (
        <MenubarPrimitive.Separator
            data-slot="menubar-separator"
            className={cn("bg-border -mx-1 my-1 h-px", className)}
            {...props}
        />
    )
}

function MenubarShortcut({
                             className,
                             ...props
                         }: React.ComponentProps<"span">) {
    return (
        <span
            data-slot="menubar-shortcut"
            className={cn(
                "text-muted-foreground ml-auto text-xs tracking-widest",
                className
            )}
            {...props}
        />
    )
}

function MenubarSub({
                        ...props
                    }: React.ComponentProps<typeof MenubarPrimitive.Sub>) {
    return <MenubarPrimitive.Sub data-slot="menubar-sub" {...props} />
}

function MenubarSubTrigger({
                               className,
                               inset,
                               children,
                               title,
                               ...props
                           }: React.ComponentProps<typeof MenubarPrimitive.SubTrigger> & {
    inset?: boolean
    title?: string
}) {
    /* Submenu parents — the tooltip/submenu collision rule: an ENABLED
     * sub-trigger opens its submenu to the RIGHT, and a right-side
     * tooltip card would land exactly on top of it (the reported
     * "tooltip opens to the right ON TOP of the submenu" fight). The
     * submenu IS the affordance, so enabled sub-triggers render NO
     * styled tooltip; DISABLED ones keep it — nothing opens on hover,
     * so the card is the only way to explain WHY the item is gated. */
    if (title && !props.disabled) {
        return (
            <MenubarPrimitive.SubTrigger
                data-slot="menubar-sub-trigger"
                data-inset={inset}
                className={cn(
                    "focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[inset]:pl-8",
                    className
                )}
                {...props}
            >
                {children}
                <ChevronRightIcon className="ml-auto h-4 w-4"/>
            </MenubarPrimitive.SubTrigger>
        )
    }
    // `title` bridged into the styled tooltip (see MenubarItem) — the
    // disabled-parent case only.
    return withMenuTip(
        title,
        <MenubarPrimitive.SubTrigger
            data-slot="menubar-sub-trigger"
            data-inset={inset}
            className={cn(
                "focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[inset]:pl-8",
                className
            )}
            {...props}
        >
            {children}
            <ChevronRightIcon className="ml-auto h-4 w-4"/>
        </MenubarPrimitive.SubTrigger>,
        "right"
    )
}

function MenubarSubContent({
                               className,
                               collisionPadding = 12,
                               ...props
                           }: React.ComponentProps<typeof MenubarPrimitive.SubContent>) {
    return (
        <MenubarPrimitive.SubContent
            data-slot="menubar-sub-content"
            collisionPadding={collisionPadding}
            className={cn(
                "bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[8rem] origin-(--radix-menubar-content-transform-origin) overflow-hidden rounded-md border p-1 shadow-lg",
                className
            )}
            {...props}
        />
    )
}

export {
    Menubar,
    MenubarPortal,
    MenubarMenu,
    MenubarTrigger,
    MenubarContent,
    MenubarGroup,
    MenubarSeparator,
    MenubarLabel,
    MenubarItem,
    MenubarShortcut,
    MenubarCheckboxItem,
    MenubarRadioGroup,
    MenubarRadioItem,
    MenubarSub,
    MenubarSubTrigger,
    MenubarSubContent,
}
