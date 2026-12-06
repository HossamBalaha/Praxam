"use client";

import * as React from "react";

/**
 * useMenubarMirror — the CONTROLLED menubar value + the live menu
 * mirroring wiring (the "when mirroring, menus are not reflecting"
 * fix — the remote-desktop-style layer under Settings →
 * Collaboration → Interaction mode = Mirror).
 *
 * The menu bar's open dropdown is controlled state so a remote peer
 * can drive it:
 *   • every LOCAL change (trigger click, the classic hover-switch
 *     between menus, Escape / outside-click closing) dispatches
 *     "praxam:menubar-menu" {menuId: string|null, closedId: string|null}
 *     — the IDE page seals it into the collab mirror wire, so every
 *     connected window (the website, the desktop app, whatever is in
 *     the room) sees the same dropdown open, flip and close LIVE;
 *   • "praxam:menubar-apply" {menuId: string|null} drives the value
 *     back, so a remote peer's menu opens here too.
 *
 * SUBMENUS (the "everything must be mirrored" round): the hover-opened
 * submenus INSIDE a menu (File ▸ Open Project, Tools ▸ Workbenches, …
 * nested chains included) mirror through the same pattern with a
 * module-level OPEN-SUB CHAIN store:
 *   • every LOCAL submenu change (hover-open, hover-switch, item
 *     click, close) dispatches "praxam:menubar-sub" {menuId, subs} —
 *     `subs` is the full open chain joined with ">" ("" = none) —
 *     which the IDE page seals as the `sub` field of a "menu" mirror
 *     action;
 *   • "praxam:menubar-sub-apply" {subs: string} writes the chain back,
 *     so the peer's MirroredSub instances open/close identically.
 *
 * No echo loop: the apply paths set state directly (Radix never calls
 * onValueChange / onOpenChange for programmatic changes), and only
 * LOCAL interactions emit. No session live, or the guest is in
 * "individual" mode → the page never applies the events and the
 * menubar keeps behaving exactly as before.
 *
 * On CLOSE ("") the wire still wants to know WHICH menu was left (the
 * activity feed's "closed the File menu" label); onValueChange only
 * carries the NEW value, so a ref keeps the last open one.
 */

/** The single open-subchain listener shape. */
type SubChainListener = (subs: ReadonlySet<string>) => void;

/** The currently open menubar value ("" = none) — module-level so a
 *  MirroredSub can attribute its open to the right PARENT menu at
 *  event time without threading a context through 16 MenubarMenu
 *  sites. Updated by every local value change AND every remote apply. */
let currentOpenMenuBar = "";

/** The menubar that is open RIGHT NOW ("" = none) — read by the
 *  menu-click tracker so a menuClick mirror frame can carry the owning
 *  menubar id (the apply side prefers matching inside that menu). */
export function getCurrentOpenMenuBar(): string {
    return currentOpenMenuBar;
}

/** The open submenu chain — the set of MirroredSub values that are
 *  open RIGHT NOW (a chain: hovering Tools ▸ Appearance ▸ Theme opens
 *  all three, so a Set, not a single value). Module-level singleton:
 *  one menubar per window. */
let openSubs: ReadonlySet<string> = new Set();
const subChainListeners = new Set<SubChainListener>();

/** Install the REMOTE apply listener once per window: the IDE page
 *  (applyPeerMirror's "menu" case) dispatches
 *  "praxam:menubar-sub-apply" {subs: string} with the peer's open
 *  chain (joined with ">", "" = none); this writes the store QUIETLY —
 *  remote applies never echo back through the local emit path. */
if (typeof window !== "undefined") {
    window.addEventListener("praxam:menubar-sub-apply", (e: Event) => {
        const d = (e as CustomEvent).detail as {subs?: string} | undefined;
        const raw = typeof d?.subs === "string" ? d.subs : "";
        const next = new Set<string>(raw ? raw.split(">") : []);
        setSubsQuiet(next);
    });
}

/** Update the open-sub store WITHOUT broadcasting (the remote apply
 *  path — never echo). */
function setSubsQuiet(next: ReadonlySet<string>): void {
    openSubs = next;
    for (const l of subChainListeners) l(next);
}

/** Update the open-sub store from a LOCAL interaction and broadcast
 *  the full chain (menuId = the parent menubar that is open). */
function setSubsLocal(next: ReadonlySet<string>): void {
    setSubsQuiet(next);
    const subs = [...next].join(">");
    window.dispatchEvent(
        new CustomEvent("praxam:menubar-sub", {
            detail: {menuId: currentOpenMenuBar || null, subs},
        })
    );
}

export function useMenubarMirror(): {
    menuBarValue: string;
    onMenuBarValueChange: (v: string) => void;
} {
    const [menuBarValue, setMenuBarValue] = React.useState("");
    const menuBarValueRef = React.useRef("");
    const onMenuBarValueChange = React.useCallback((v: string) => {
        const closedId = menuBarValueRef.current || null;
        menuBarValueRef.current = v;
        currentOpenMenuBar = v;
        setMenuBarValue(v);
        // Switching or closing the menubar closes every open submenu
        // with it — the chain store resets (the value-change frame
        // carries sub: null on the wire, so peers reset too).
        if (openSubs.size > 0) setSubsQuiet(new Set());
        // null menuId = every menu closed (the wire's open:false half);
        // closedId = the menu that was left, for the feed's label.
        window.dispatchEvent(
            new CustomEvent("praxam:menubar-menu", {
                detail: {menuId: v || null, closedId: v ? null : closedId},
            })
        );
    }, []);
    React.useEffect(() => {
        const onApplyRemoteMenu = (e: Event) => {
            const d = (e as CustomEvent).detail as {menuId?: string | null} | undefined;
            const next = typeof d?.menuId === "string" && d.menuId ? d.menuId : "";
            menuBarValueRef.current = next;
            currentOpenMenuBar = next;
            setMenuBarValue(next);
        };
        window.addEventListener("praxam:menubar-apply", onApplyRemoteMenu);
        return () => window.removeEventListener("praxam:menubar-apply", onApplyRemoteMenu);
    }, []);
    return {menuBarValue, onMenuBarValueChange};
}

/** A MirroredSub's controlled wiring — open state derived from the
 *  shared chain store; LOCAL opens/closes broadcast the full chain so
 *  peers see the drill-down live. */
export function useSubmenuMirror(value: string): {
    open: boolean;
    onOpenChange: (open: boolean) => void;
} {
    const [open, setOpen] = React.useState(() => openSubs.has(value));
    React.useEffect(() => {
        const sync = (subs: ReadonlySet<string>) => setOpen(subs.has(value));
        sync(openSubs);
        subChainListeners.add(sync);
        return () => {
            subChainListeners.delete(sync);
        };
    }, [value]);
    const onOpenChange = React.useCallback(
        (next: boolean) => {
            // Radix fires onOpenChange for LOCAL interactions only —
            // the remote apply writes the store through setSubsQuiet,
            // never through here, so there is no echo loop.
            const nextSet = new Set(openSubs);
            if (next) nextSet.add(value);
            else nextSet.delete(value);
            setSubsLocal(nextSet);
        },
        [value]
    );
    return {open, onOpenChange};
}
