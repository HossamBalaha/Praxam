/**
 * menu-hover-mirror — the live "which menu item are they about to
 * pick" layer (the remote-desktop-grade menu fidelity round).
 *
 * While a peer's menu is open, their pointer's hovered item is
 * broadcast (as a `menuHover` mirror action — the wire shape lives in
 * lib/collab-mirror.ts). This module owns the two DOM halves:
 *
 *   ▸ TRACK (this window): a delegated document-level pointerover
 *     listener — active only while a Radix menu is open — that
 *     resolves the hovered menu item's visible label and dispatches
 *     "praxam:menubar-hover" {menuId, label} on every CHANGE (the
 *     page seals it into the collab wire). Menubar dropdowns, their
 *     submenus and right-click context menus all ride the same path,
 *     because they are all `[role="menu"]` surfaces.
 *
 *   ▸ APPLY (a remote window): paint a soft highlight on the menu
 *     item whose visible label matches, so everyone sees the peer's
 *     pointer "resting" on the item — the pre-click cue of screen
 *     sharing. Label matching is textual (the wire carries no node
 *     ids); the match runs within the OPEN menu's content only.
 *
 * No loop: tracking emits only for LOCAL pointers; the apply paints
 * classes without dispatching pointer events, so nothing echoes.
 */

/** The CSS class the apply side paints (see globals.css — a sky ring,
 *  a tinted background and a pulsing peer dot). */
const REMOTE_HOVER_CLASS = "praxam-remote-hover";

/** The selector every Radix menu item shape matches — plain items,
 *  checkbox items, radio items — inside any open `[role="menu"]`
 *  (menubar content, submenu content, context menu content). */
const MENU_ITEM_SELECTOR =
    '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';

/** The visible label of a menu item (trimmed, capped) — the wire id. */
export function menuItemLabel(el: Element): string {
    const raw = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    return raw.length > 80 ? raw.slice(0, 80) : raw;
}

/** Install the local hover tracker (call once from the IDE page mount;
 *  returns the cleanup). Emits "praxam:menubar-hover" {menuId, label}
 *  only while a `[role="menu"]` is open, only when the hovered label
 *  actually changes — a resting pointer never spams. */
export function installMenuHoverTracker(): () => void {
    let lastLabel = "";
    const onOver = (e: Event) => {
        const target = e.target;
        if (!(target instanceof Element)) return;
        const menu = target.closest('[role="menu"]');
        if (!menu) {
            // Pointer left every menu — the next hover re-arms.
            if (lastLabel) lastLabel = "";
            return;
        }
        const item = target.closest(MENU_ITEM_SELECTOR);
        const label = item ? menuItemLabel(item) : "";
        if (!label || label === lastLabel) return;
        lastLabel = label;
        window.dispatchEvent(
            new CustomEvent("praxam:menubar-hover", {
                detail: {label},
            })
        );
    };
    document.addEventListener("pointerover", onOver, {capture: true, passive: true});
    return () => {
        document.removeEventListener("pointerover", onOver, {capture: true});
    };
}

/** Paint (or clear, when label is null) the remote-hover highlight on
 *  the matching item of every OPEN menu. Multiple open menus (a
 *  submenu chain) all get the highlight — the peer sees the drill. */
export function applyRemoteMenuHover(label: string | null): void {
    // Clear every previous highlight first — the highlight MOVES.
    document.querySelectorAll(`.${REMOTE_HOVER_CLASS}`).forEach((el) => {
        el.classList.remove(REMOTE_HOVER_CLASS);
    });
    if (!label) return;
    const menus = document.querySelectorAll('[role="menu"]');
    for (const menu of menus) {
        const items = menu.querySelectorAll(MENU_ITEM_SELECTOR);
        for (const item of items) {
            if (menuItemLabel(item) === label) {
                item.classList.add(REMOTE_HOVER_CLASS);
            }
        }
    }
}
