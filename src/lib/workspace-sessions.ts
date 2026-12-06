/**
 * WORKSPACE SESSIONS — named presets that snapshot the IDE's working
 * surface (open tabs, the active file, the split pane, the bottom
 * panel + tab, the AI sidebar, the terminal count) so a layout can be
 * saved per activity ("Debugging", "Paper writing") and restored
 * whole, instead of re-opening six tabs by hand every morning.
 *
 * The snapshot TYPE is shared by the page (which captures and
 * applies it against its live state) and the dialog (which lists,
 * names, deletes and restores). Storage is localStorage — sessions
 * are user preferences of THIS browser, exactly like the rest of the
 * layout preferences — under one key, capped, oldest-evicted.
 */

import {STORAGE_PREFIX} from "@/lib/config";

/** The storage key every session list lives under. */
const SESSIONS_KEY = `${STORAGE_PREFIX}.workspace-sessions`;

/** How many named sessions are kept (oldest evicted first). */
export const MAX_SESSIONS = 12;

/** The layout half of a snapshot — the same fields the built-in
 *  layout presets target (lib/layout-presets), plus the surface
 *  state a preset never carried: open TABS and the active file. */
export interface SessionLayout {
    sidebarVisible: boolean;
    bottomPanelOpen: boolean;
    bottomTab: string;
    splitPaneOpen: boolean;
    splitOrientation: "right" | "down";
    aiChatOpen: boolean;
    distractionFree: boolean;
}

/** One open editor tab, as the snapshot carries it. */
export interface SessionTab {
    /** The folder slug. */
    folder: string;
    /** The file slug. */
    file: string;
    /** The display name ("utils.py"). */
    name: string;
}

/** A whole saved working surface. */
export interface WorkspaceSession {
    id: string;
    name: string;
    createdAt: number;
    layout: SessionLayout;
    tabs: SessionTab[];
    /** The active tab's file name (or "" when none). */
    activeFile: string;
    /** How many terminal sessions were open (informational — the
     *  terminals themselves cannot be re-created, only counted). */
    terminalCount: number;
}

/** A fresh, safe snapshot when nothing was captured (all defaults). */
export function emptySessionLayout(): SessionLayout {
    return {
        sidebarVisible: true,
        bottomPanelOpen: true,
        bottomTab: "output",
        splitPaneOpen: false,
        splitOrientation: "right",
        aiChatOpen: false,
        distractionFree: false,
    };
}

/** Coerce an unknown parsed record into a WorkspaceSession —
 *  defensive against corrupted/older storage shapes: every field is
 *  validated, every invalid value falls back to its default, and a
 *  record missing its id/name is dropped entirely (null). */
export function normalizeSession(raw: unknown): WorkspaceSession | null {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > 64) return null;
    if (typeof r.name !== "string" || r.name.length === 0 || r.name.length > 60) return null;
    const layoutRaw = (typeof r.layout === "object" && r.layout !== null ? r.layout : {}) as Record<string, unknown>;
    const tabsRaw = Array.isArray(r.tabs) ? r.tabs : [];
    const tabs: SessionTab[] = [];
    for (const t of tabsRaw.slice(0, 40)) {
        const tab = t as Record<string, unknown>;
        if (
            typeof tab.folder === "string" && tab.folder.length > 0 &&
            typeof tab.file === "string" && tab.file.length > 0 &&
            typeof tab.name === "string" && tab.name.length > 0
        ) {
            tabs.push({folder: tab.folder, file: tab.file, name: tab.name});
        }
    }
    return {
        id: r.id,
        name: r.name,
        createdAt: typeof r.createdAt === "number" && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
        layout: {
            sidebarVisible: layoutRaw.sidebarVisible !== false,
            bottomPanelOpen: layoutRaw.bottomPanelOpen !== false,
            bottomTab: typeof layoutRaw.bottomTab === "string" && layoutRaw.bottomTab.length > 0
                ? layoutRaw.bottomTab.slice(0, 40)
                : "output",
            splitPaneOpen: layoutRaw.splitPaneOpen === true,
            splitOrientation: layoutRaw.splitOrientation === "down" ? "down" : "right",
            aiChatOpen: layoutRaw.aiChatOpen === true,
            distractionFree: layoutRaw.distractionFree === true,
        },
        tabs,
        activeFile: typeof r.activeFile === "string" ? r.activeFile.slice(0, 200) : "",
        terminalCount:
            typeof r.terminalCount === "number" && Number.isFinite(r.terminalCount) && r.terminalCount >= 0
                ? Math.min(Math.round(r.terminalCount), 16)
                : 0,
    };
}

/** Load every stored session (newest first). Corrupted records are
 *  dropped, never thrown. */
export function loadSessions(): WorkspaceSession[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(SESSIONS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map(normalizeSession)
            .filter((s): s is WorkspaceSession => s !== null)
            .sort((a, b) => b.createdAt - a.createdAt);
    } catch {
        return [];
    }
}

/** Persist the list (newest first, capped at MAX_SESSIONS). */
function persist(sessions: WorkspaceSession[]): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.slice(0, MAX_SESSIONS)));
    } catch {
        /* storage full — the save degrades to this-session-only */
    }
}

/** Save (or update by id) one session, newest first. */
export function saveSession(session: WorkspaceSession): WorkspaceSession[] {
    const next = [session, ...loadSessions().filter((s) => s.id !== session.id)];
    persist(next);
    return next.slice(0, MAX_SESSIONS);
}

/** Delete a session by id. */
export function deleteSession(id: string): WorkspaceSession[] {
    const next = loadSessions().filter((s) => s.id !== id);
    persist(next);
    return next;
}

/** A short human summary for the dialog rows ("5 tabs · Debugging · saved 2h ago"). */
export function describeSession(session: WorkspaceSession, now = Date.now()): string {
    const ageMs = Math.max(0, now - session.createdAt);
    const mins = Math.floor(ageMs / 60_000);
    const age = mins < 1 ? "just now" : mins < 60 ? `${mins}m ago` : mins < 1440 ? `${Math.floor(mins / 60)}h ago` : `${Math.floor(mins / 1440)}d ago`;
    const parts = [`${session.tabs.length} tab${session.tabs.length === 1 ? "" : "s"}`];
    if (session.layout.splitPaneOpen) parts.push("split");
    if (session.layout.aiChatOpen) parts.push("AI");
    if (session.terminalCount > 0) parts.push(`${session.terminalCount} terminal${session.terminalCount === 1 ? "" : "s"}`);
    return `${parts.join(" · ")} — saved ${age}`;
}

/** A fresh session id (crypto-random, short). */
export function makeSessionId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID().slice(0, 13);
    }
    return `ws-${Date.now().toString(36)}`;
}
