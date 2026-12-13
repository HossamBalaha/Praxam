"use client";

import * as React from "react";
import {ThemeProvider as NextThemesProvider} from "next-themes";
// The GENERAL praxam.* localStorage migration story — one versioned,
// ordered registry of key renames applied once per boot (the runner's
// guard makes later boots a no-op). Wired at the root so EVERY route
// inherits it, not just the IDE page.
import {useLocalStorageMigrations} from "@/lib/storage-migrations";

/**
 * Wraps `next-themes` so we can toggle between light and dark mode.
 * Mounted on the root layout; Praxam Light (the light family) is the
 * default look — the OS preference only applies when the user picks
 * the "system" option explicitly.
 */
export function ThemeProvider({
                                  children,
                                  ...props
                              }: React.ComponentProps<typeof NextThemesProvider>) {
    // One-time storage migration pass (see lib/storage-migrations.ts).
    useLocalStorageMigrations();
    return <NextThemesProvider {...props}>{children}</NextThemesProvider>;
}
