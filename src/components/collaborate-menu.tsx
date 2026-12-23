"use client";

import * as React from "react";
import {GraduationCap, History, Link2, MessageSquare, PhoneOff, SettingsIcon, Share2, UserPlus, Users, Video} from "lucide-react";

import {Button} from "@/components/ui/button";
import {MenubarContent, MenubarItem, MenubarLabel, MenubarMenu, MenubarSeparator, MenubarTrigger} from "@/components/ui/menubar";
import {useChromeLanguage} from "@/lib/i18n-react";

/** The top-level Collaborate menu (Live Share-style session controls)
 *  of the REMOTE-DISPLAY era: the owner hosts a room, the guests open
 *  the thin /join page and watch the owner's live screen in their own
 *  draggable popups. The session card itself (roster, invite link + QR,
 *  mode + engine switches) lives in the CollabSession component;
 *  Settings → Collaboration carries the defaults. Kept in its own file
 *  so menu-bar.tsx stays under the lint line budget. */
export function CollaborateMenu({
                                    collabActive,
                                    collabPeers,
                                    onCollabShareWorkspace,
                                    onCollabJoinSession,
                                    onCollabCopyInvite,
                                    onCollabEndSession,
                                    onOpenCollabHowItWorks,
                                    onOpenSettingsTab,
                                    onOpenSessionReplay,
                                    sessionReplayRecording,
                                }: {
    /** True while a session is live — drives the Share/End item pair. */
    collabActive?: boolean;
    /** Live peer count for the trigger badge. */
    collabPeers?: number;
    onCollabShareWorkspace?: () => void;
    onCollabJoinSession?: () => void;
    onCollabCopyInvite?: () => void;
    onCollabEndSession?: () => void;
    /** Opens the step-by-step session tutor dialog. */
    onOpenCollabHowItWorks?: () => void;
    /** Deep-link the Settings dialog to the Collaboration tab. */
    onOpenSettingsTab?: (tab: "collaboration") => void;
    /** Opens the Session Replay Studio (record + replay sessions). */
    onOpenSessionReplay?: () => void;
    /** True while the Session Replay Studio's recorder is capturing —
     *  the item shows a live REC hint (the recorder keeps running with
     *  the studio dialog closed; this is the only visible trace). */
    sessionReplayRecording?: boolean;
}) {
    const {t} = useChromeLanguage();
    return (
        /* value="collaborate" — the stable controlled-menubar id the live
         *  menu mirroring (praxam:menubar-menu / praxam:menubar-apply)
         *  addresses this menu by (menu-bar.tsx owns the pattern). */
        <MenubarMenu value="collaborate">
            <MenubarTrigger asChild title="Collaborate menu — live share sessions, invite links, guest permissions">
                <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium gap-1.5" role="menuitem">
                    {sessionReplayRecording ? (
                        /* The CAMERA REC indicator on the closed menu — a
                         * camcorder icon with the pulsing red dot, exactly
                         * like a camera recording. It rides the TRIGGER so
                         * the recording state stays visible WITHOUT opening
                         * the menu (the in-item REC pill only shows while
                         * the dropdown is open). */
                        <span className="relative inline-flex" title="Session Replay is recording">
                            <Video className="size-3.5 text-red-500"/>
                            <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-red-500 animate-pulse ring-1 ring-background"/>
                        </span>
                    ) : (
                        <Users className="size-3.5 text-emerald-500"/>
                    )}
                    {t("menuCollaborate")}
                    {sessionReplayRecording && (
                        /* aria-hidden — the pill is a VISUAL cue; it must
                         * never change the trigger's accessible name
                         * ("Collaborate" stays "Collaborate" — exact-name
                         * lookups by tests and screen readers keep
                         * working). The recording state is announced by
                         * the title + the studio item's own pill. */
                        <span aria-hidden="true" className="inline-flex items-center gap-0.5 rounded-full border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-red-600 dark:text-red-400">
                            <span className="size-1.5 rounded-full bg-red-500 animate-pulse"/>
                            REC
                        </span>
                    )}
                    {collabActive && (
                        <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-medium text-emerald-600 dark:text-emerald-400">
                            <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse"/>
                            {typeof collabPeers === "number" ? collabPeers : 0} peer{collabPeers === 1 ? "" : "s"}
                        </span>
                    )}
                </Button>
            </MenubarTrigger>
            <MenubarContent align="start" className="w-64">
                <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Live session
                </MenubarLabel>
                <MenubarItem
                    onClick={onCollabShareWorkspace}
                    disabled={!onCollabShareWorkspace || !!collabActive}
                    className="gap-2 cursor-pointer"
                    title="Open the Create Session dialog — room code, door password, max participants (2–16) and the invite link, then start hosting"
                >
                    <Share2 className="size-3.5 text-emerald-500"/>
                    <span className="flex-1">Create Session…</span>
                </MenubarItem>
                <MenubarItem
                    onClick={onCollabJoinSession}
                    disabled={!onCollabJoinSession || !!collabActive}
                    className="gap-2 cursor-pointer"
                    title="Join an existing session — paste the invite link or room code; the dialog verifies the room, the password and the participant capacity before connecting"
                >
                    <UserPlus className="size-3.5 text-icon-info"/>
                    <span className="flex-1">Join Session…</span>
                </MenubarItem>
                <MenubarItem
                    onClick={onCollabCopyInvite}
                    disabled={!onCollabCopyInvite || !collabActive}
                    className="gap-2 cursor-pointer"
                    title="Copy the invite link for the active session to the clipboard"
                >
                    <Link2 className="size-3.5 text-icon-info"/>
                    <span className="flex-1">Copy Invite Link</span>
                </MenubarItem>
                <MenubarItem
                    onClick={onCollabEndSession}
                    disabled={!onCollabEndSession || !collabActive}
                    className="gap-2 cursor-pointer"
                    title="End the live session and disconnect every guest"
                >
                    <PhoneOff className="size-3.5 text-red-500"/>
                    <span className="flex-1">End Session</span>
                </MenubarItem>
                <MenubarItem
                    onClick={() => {
                        // The host's review panel lives in the CollabSession
                        // component — the window event opens it (the same
                        // praxam:collab-* CustomEvent pattern the session
                        // card's other controls use).
                        window.dispatchEvent(new CustomEvent("praxam:collab-open-reviews"));
                    }}
                    disabled={!collabActive}
                    className="gap-2 cursor-pointer"
                    title="The session's async review threads — PR-style comments over the workspace (persisted with the room, every participant sees them live)"
                >
                    <MessageSquare className="size-3.5 text-violet-500"/>
                    <span className="flex-1">Reviews…</span>
                </MenubarItem>
                <MenubarSeparator/>
                <MenubarItem
                    onClick={onOpenCollabHowItWorks}
                    disabled={!onOpenCollabHowItWorks}
                    className="gap-2 cursor-pointer"
                    title="A step-by-step tutor: what a session is, hosting, joining, what syncs live, the see-or-behind-the-scenes switches and the privacy model"
                >
                    <GraduationCap className="size-3.5 text-icon-info"/>
                    <span className="flex-1">How It Works…</span>
                </MenubarItem>
                <MenubarSeparator/>
                <MenubarItem
                    onClick={onOpenSessionReplay}
                    disabled={!onOpenSessionReplay}
                    className="gap-2 cursor-pointer"
                    title="Record the live session as an encrypted event log and replay it later — timeline scrubbing, per-participant tracks, export sealed with a passphrase (the recording keeps running when the studio dialog is closed)"
                >
                    {/* The CAMERA icon while recording (the camcorder +
                     * pulsing dot a camera shows) — the history icon
                     * returns when the recording stops. */}
                    {sessionReplayRecording ? (
                        <span className="relative inline-flex">
                            <Video className="size-3.5 text-red-500"/>
                            <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-red-500 animate-pulse ring-1 ring-background"/>
                        </span>
                    ) : (
                        <History className="size-3.5 text-violet-500"/>
                    )}
                    <span className="flex-1">Session Replay Studio…</span>
                    {sessionReplayRecording && (
                        // aria-hidden — the visual REC cue; the item's
                        // accessible name stays stable for lookups.
                        <span aria-hidden="true" className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-red-600 dark:text-red-400">
                            <span className="size-1.5 rounded-full bg-red-500 animate-pulse"/>
                            REC
                        </span>
                    )}
                </MenubarItem>
                <MenubarItem
                    onClick={() => onOpenSettingsTab?.("collaboration")}
                    disabled={!onOpenSettingsTab}
                    className="gap-2 cursor-pointer"
                    title="Display name, cursor color and guest permissions (read-only vs edit)"
                >
                    <SettingsIcon className="size-3.5 text-muted-foreground"/>
                    <span className="flex-1">Collaboration Settings…</span>
                </MenubarItem>
            </MenubarContent>
        </MenubarMenu>
    );
}
