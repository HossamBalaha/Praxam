"use client";

import * as React from "react";
import {Blocks, FlaskConical, GraduationCap, Package, Play, Puzzle, ShieldCheck, Sparkles} from "lucide-react";

import type {ExtensionsCenterTab} from "@/components/extensions-panel";
import {Button} from "@/components/ui/button";
import {MenubarContent, MenubarItem, MenubarLabel, MenubarMenu, MenubarSeparator, MenubarTrigger} from "@/components/ui/menubar";
import {useChromeLanguage} from "@/lib/i18n-react";
import {
    getExtensionState,
    loadInstalledPlugins,
    runCommand,
    subscribeExtensions,
} from "@/lib/extensions-registry";

/** One installed plugin as the menu needs it — the manifest plus the
 *  derived runnability (its worker must be live for commands). */
interface InstalledPluginRow {
    id: string;
    name: string;
    commands: Array<{id: string; title: string}>;
    running: boolean;
}

/** Live snapshot for the menu's Installed section — re-read whenever
 *  the extensions store mutates (install / uninstall / start / stop),
 *  so the list, the counts and the runnability are always current. */
function useInstalledPluginRows(): InstalledPluginRow[] {
    const [rows, setRows] = React.useState<InstalledPluginRow[]>(() => snapshotRows());
    React.useEffect(() => {
        const update = () => setRows(snapshotRows());
        update();
        return subscribeExtensions(update);
    }, []);
    return rows;
}

function snapshotRows(): InstalledPluginRow[] {
    const runningIds = new Set(getExtensionState().running.map((r) => r.id));
    return loadInstalledPlugins().map((ext) => ({
        id: ext.id,
        name: ext.name,
        commands: (ext.contributions.commands ?? []).map((c) => ({id: c.id, title: c.title})),
        running: runningIds.has(ext.id),
    }));
}

/** The top-level Extensions menu (between Tools and Git) — the six
 *  surfaces of the Extensions center dialog (each deep-linking
 *  straight to its tab), then a divider and the LIVE installed-plugins
 *  list: one item per contributed command, click RUNS it right there
 *  (Lorem Ipsum inserts its three paragraphs at the caret; plugins
 *  without commands deep-link to the Installed tab; disabled plugins
 *  stay visible but inert with an explaining tooltip). Kept in its own
 *  file so menu-bar.tsx stays under the lint line budget. */
export function ExtensionsMenu({
                                   onOpenExtensions,
                                   extensionsInstalledCount,
                               }: {
    /** Opens the Extensions center dialog deep-linked to the given tab. */
    onOpenExtensions?: (tab?: ExtensionsCenterTab) => void;
    /** Live count of user-installed plugins (built-ins excluded). */
    extensionsInstalledCount?: number;
}) {
    // The localized menu label comes from the shared chrome strings.
    const {t} = useChromeLanguage();
    // The live rows for the bottom section (divider + run-on-click).
    const installedRows = useInstalledPluginRows();
    return (
        /* value="extensions" — the stable controlled-menubar id the live
         *  menu mirroring (praxam:menubar-menu / praxam:menubar-apply)
         *  addresses this menu by (menu-bar.tsx owns the pattern). */
        <MenubarMenu value="extensions">
            <MenubarTrigger asChild title="Extensions & plugins — manage, learn, verify, test and RUN your installed plugins">
                <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                    <Blocks className="size-3.5 text-fuchsia-500" aria-hidden="true"/>
                    {t("menuExtensions")}
                </Button>
            </MenubarTrigger>
            <MenubarContent align="start" className="w-72">
                <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Extensions center
                </MenubarLabel>
                {/* Item order mirrors the panel's tab order (the plugin
                    lifecycle): Manage → Examples → Installed → Tutor →
                    Verify → Test I/O. */}
                <MenubarItem
                    onClick={() => onOpenExtensions?.("manage")}
                    disabled={!onOpenExtensions}
                    className="gap-2 cursor-pointer"
                    title="Built-in extensions — enable/disable, run commands"
                >
                    <Puzzle className="size-3.5 text-fuchsia-500"/>
                    <span className="flex-1">Manage Extensions…</span>
                </MenubarItem>
                <MenubarItem
                    onClick={() => onOpenExtensions?.("examples")}
                    disabled={!onOpenExtensions}
                    className="gap-2 cursor-pointer"
                    title="One-click install from a dozen ready example plugins — the Install button flips to Uninstall once installed"
                >
                    <Sparkles className="size-3.5 text-amber-500"/>
                    <span className="flex-1">Examples Gallery…</span>
                </MenubarItem>
                <MenubarItem
                    onClick={() => onOpenExtensions?.("installed")}
                    disabled={!onOpenExtensions}
                    className="gap-2 cursor-pointer"
                    title="Your installed plugins — enable/disable, run commands, uninstall, install from file or JSON"
                >
                    <Package className="size-3.5 text-emerald-500"/>
                    <span className="flex-1">Installed Plugins…</span>
                    {(extensionsInstalledCount ?? 0) > 0 && (
                        <span className="text-[9px] text-muted-foreground">{extensionsInstalledCount}</span>
                    )}
                </MenubarItem>
                <MenubarItem
                    onClick={() => onOpenExtensions?.("tutor")}
                    disabled={!onOpenExtensions}
                    className="gap-2 cursor-pointer"
                    title="A 7-step walkthrough of manifests, permissions and the praxam.* API"
                >
                    <GraduationCap className="size-3.5 text-icon-info"/>
                    <span className="flex-1">Plugin Tutor…</span>
                </MenubarItem>
                <MenubarItem
                    onClick={() => onOpenExtensions?.("verify")}
                    disabled={!onOpenExtensions}
                    className="gap-2 cursor-pointer"
                    title="Check a plugin manifest field by field before installing it"
                >
                    <ShieldCheck className="size-3.5 text-emerald-500"/>
                    <span className="flex-1">Verify Plugin…</span>
                </MenubarItem>
                <MenubarItem
                    onClick={() => onOpenExtensions?.("test")}
                    disabled={!onOpenExtensions}
                    className="gap-2 cursor-pointer"
                    title="Run a plugin against a test document and watch its output live"
                >
                    <FlaskConical className="size-3.5 text-violet-500"/>
                    <span className="flex-1">Test Plugin I/O…</span>
                </MenubarItem>
                {/* ── The divider + the live installed list — the plugins
                    the user actually has, RUNNABLE from the menu (the
                    "what do I do with an installed plugin?" answer). */}
                <MenubarSeparator/>
                <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Installed — click to run
                </MenubarLabel>
                {installedRows.length === 0 ? (
                    <MenubarItem
                        disabled
                        className="gap-2"
                        title="Install a plugin first — the Examples Gallery has one-click examples"
                    >
                        <span className="flex-1 text-muted-foreground">No plugins installed yet — try the Examples Gallery</span>
                    </MenubarItem>
                ) : (
                    installedRows.map((ext) => {
                        // No commands → the item manages the plugin instead.
                        if (ext.commands.length === 0) {
                            return (
                                <MenubarItem
                                    key={ext.id}
                                    onClick={() => onOpenExtensions?.("installed")}
                                    disabled={!onOpenExtensions}
                                    className="gap-2 cursor-pointer"
                                    title={`"${ext.name}" contributes no commands — open its card in the Installed tab`}
                                >
                                    <Package className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1 truncate">{ext.name}</span>
                                    <span className="text-[9px] text-muted-foreground">no commands</span>
                                </MenubarItem>
                            );
                        }
                        // One item per command — each runs on click.
                        return ext.commands.map((command) => (
                            <MenubarItem
                                key={`${ext.id}:${command.id}`}
                                className="gap-2 cursor-pointer"
                                disabled={!ext.running}
                                onClick={() => runCommand(ext.id, command.id)}
                                title={ext.running
                                    ? `Run "${command.title}" — ${ext.name} acts in the active editor right away`
                                    : `"${ext.name}" is disabled — enable it in the Installed tab first`}
                            >
                                <Play className={ext.running ? "size-3.5 text-emerald-500" : "size-3.5 text-muted-foreground"}/>
                                <span className="flex-1 truncate">{command.title}</span>
                                <span className="text-[9px] text-muted-foreground truncate max-w-[90px]">{ext.name}</span>
                            </MenubarItem>
                        ));
                    })
                )}
            </MenubarContent>
        </MenubarMenu>
    );
}
