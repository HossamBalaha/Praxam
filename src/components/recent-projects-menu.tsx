"use client";

import * as React from "react";
import {History, X} from "lucide-react";

import {MenubarItem, MenubarSeparator, MenubarSub, MenubarSubContent, MenubarSubTrigger} from "@/components/ui/menubar";

/** Short relative-time label for the recent list. */
function recentProjectLabel(at: number): string {
    // Milliseconds since the project was last opened by Praxam.
    const deltaMs = Date.now() - at;
    if (deltaMs < 60_000) return "just now";
    if (deltaMs < 3_600_000) return `${Math.floor(deltaMs / 60_000)}m ago`;
    if (deltaMs < 86_400_000) return `${Math.floor(deltaMs / 3_600_000)}h ago`;
    return `${Math.floor(deltaMs / 86_400_000)}d ago`;
}

/** The File ▸ Recent Projects submenu — the MRU of projects PRAXAM
 *  itself opened through a DELIBERATE action (select / create /
 *  upload / import / deep link), newest first, at most 10 entries.
 *  Same list as the Open Project submenu above it (Default + the MRU +
 *  Open Folder…), rendered here with relative times and the Clear
 *  action. Kept in its own file so menu-bar.tsx stays under the lint
 *  line budget. */
export function RecentProjectsMenu({
                                        recentProjects,
                                        onSelectProject,
                                        onClearRecentProjects,
                                    }: {
    /** The MRU list, newest first (empty renders a hint row). */
    recentProjects?: {path: string; name: string; at: number}[];
    /** Switch the active project to the picked entry. */
    onSelectProject?: (projectPath: string) => void;
    /** Forget the whole recent list. */
    onClearRecentProjects?: () => void;
}) {
    return (
        <MenubarSub>
            <MenubarSubTrigger className="gap-2 cursor-pointer" title="Projects Praxam itself opened recently, newest first (deliberate opens only — never the raw registered list)">
                <History className="size-3.5 text-muted-foreground"/>
                <span className="flex-1">Recent Projects</span>
            </MenubarSubTrigger>
            <MenubarSubContent className="w-64">
                {recentProjects && recentProjects.length > 0 ? (
                    recentProjects.map((p) => (
                        <MenubarItem
                            key={p.path}
                            onClick={() => onSelectProject?.(p.path)}
                            className="gap-2 cursor-pointer"
                            title={`Switch back to "${p.name}" — opened ${recentProjectLabel(p.at)}`}
                        >
                            <History className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1 truncate">{p.name}</span>
                            <span className="text-[9px] text-muted-foreground">{recentProjectLabel(p.at)}</span>
                        </MenubarItem>
                    ))
                ) : (
                    <MenubarItem disabled className="gap-2">
                        <span className="flex-1 text-muted-foreground">No recent projects yet</span>
                    </MenubarItem>
                )}
                {recentProjects && recentProjects.length > 0 && (
                    <>
                        <MenubarSeparator/>
                        <MenubarItem
                            onClick={onClearRecentProjects}
                            disabled={!onClearRecentProjects}
                            className="gap-2 cursor-pointer"
                            title="Forget the recent-projects list (the projects themselves stay registered)"
                        >
                            <X className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">Clear Recent List</span>
                        </MenubarItem>
                    </>
                )}
            </MenubarSubContent>
        </MenubarSub>
    );
}
