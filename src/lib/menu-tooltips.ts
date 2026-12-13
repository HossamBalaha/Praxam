"use client";

import * as React from "react";

import {loadSettings} from "@/lib/settings";

/** Context carrying the menu-tooltips setting (Settings → Nav) down to
 *  every menu tooltip bridge. menu-bar.tsx provides the live value; the
 *  SHARED ui/menubar.tsx MenuTip consumes it, so portaled menu content
 *  (Radix renders submenus outside the bar DOM) respects the toggle
 *  too — turning "Menu tooltips" on now unmutes BOTH tooltip layers
 *  everywhere, not just the items rendered inside the bar. The default
 *  (false — OFF by default per the settings default) is the fallback
 *  when no provider is mounted. */
export const MenuTooltipsContext = React.createContext(false);

/** Live-reading hook for the menu-tooltips setting: starts from the
 *  persisted value and follows every settings save (the
 *  "praxam:settings-saved" event) so flipping the toggle applies
 *  immediately, without a reload. */
export function useMenuTooltipsEnabled(): boolean {
    const [enabled, setEnabled] = React.useState(() => loadSettings().menuTooltips === true);
    React.useEffect(() => {
        const read = () => setEnabled(loadSettings().menuTooltips === true);
        read();
        window.addEventListener("praxam:settings-saved", read);
        return () => window.removeEventListener("praxam:settings-saved", read);
    }, []);
    return enabled;
}
