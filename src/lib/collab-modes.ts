"use client";

/**
 * collab-modes.ts — the interaction-mode contract + the legacy
 * action-label vocabulary of the remodeled live collaboration.
 *
 * The old state-synchronization model (buffer / terminal / structured
 * mirror frames replayed on every peer window) was DISCARDED in the
 * remote-display remodel: the owner's running application is now
 * captured as FRAMES and streamed to every guest's draggable popup
 * (see lib/remote-display.ts, lib/remote-capture.ts), and guest input
 * is mapped back into the host's coordinate space and injected into
 * the host DOM (lib/remote-input.ts). What survives from the old
 * collab-mirror.ts is exactly two things:
 *
 *   1. The SESSION-OWNED INTERACTION MODE — the room's one mode
 *      property, set at creation, switchable live by the host
 *      through the "mode" POST, announced in the hello frame and on
 *      every {kind:"mode"} switch:
 *        "mirror"     — one broadcast stream; every guest's popup
 *                      shows the SAME frames and the viewport (zoom
 *                      level) is shared across popups;
 *        "individual" — the same underlying stream of the owner's
 *                      screen, but each guest's popup keeps fully
 *                      independent viewport controls (zoom, pan) that
 *                      only affect that one popup.
 *   2. The human-readable action labels (describeMirrorAction) — the
 *      IDE page still calls its collabMirror() helper at ~40
 *      high-signal surface changes; the helper no longer SYNCES
 *      anything (the frames carry the view), it only turns the call
 *      into an activity-feed label so guests and the Session Replay
 *      Studio keep reading "opened Notes.txt" style lines.
 */

/* ── The interaction-mode contract ─────────────────────────────── */

export type CollabInteractionMode = "mirror" | "individual";

/** UI copy for the two interaction modes (session bar, session card,
 *  guest popup badges, Create dialog, settings tab). */
export const COLLAB_MODE_META: Record<CollabInteractionMode, {
    label: string;
    short: string;
    blurb: string;
    individualBlurb: string;
}> = {
    mirror: {
        label: "Mirror mode (broadcast)",
        short: "Mirror",
        blurb: "Every guest sees the exact same live stream of the owner's screen; any participant's actions execute on the owner's machine and the updated frames reach everyone simultaneously.",
        individualBlurb: "All popups follow the same view — the shared remote screen.",
    },
    individual: {
        label: "Individual mode (independent viewports)",
        short: "Individual",
        blurb: "Each guest's popup keeps its own viewport controls (zoom / pan) over the owner's same screen; actions still execute on the owner's machine, but viewport adjustments only affect that specific guest's popup.",
        individualBlurb: "Each popup zooms and pans its own view of the same stream.",
    },
};

/* ── The legacy action vocabulary (labels only — no wire frames) ── */

/** The high-signal surface changes the IDE page reports through its
 *  collabMirror() helper. In the remote-display era these frames are
 *  NOT synced anywhere — the helper turns each call into an
 *  activity-feed label via describeMirrorAction below. The shapes are
 *  the same ones the old state-sync wire carried, kept so the page's
 *  ~40 call sites stay untouched. */
/* The optional fields match the IDE page's ~40 emit sites exactly
 * (a close frame may omit the coordinates it no longer needs); only
 * label-only consumers read this type — nothing validates it on the
 * wire anymore. */
export type MirrorAction =
    | { kind: "openFile"; folderSlug: string; fileSlug: string }
    | { kind: "switchTab"; tabId: string }
    | { kind: "closeTab"; tabId: string }
    | { kind: "runFile"; folderSlug: string; fileSlug: string }
    | { kind: "stopRun" }
    | { kind: "saveFile"; folderSlug: string; fileSlug: string }
    | { kind: "filesChanged" }
    | { kind: "openDialog"; dialogId: string; tabId?: string }
    | { kind: "closeDialog"; dialogId: string }
    | { kind: "bottomPanel"; open: boolean; tab?: string }
    | { kind: "openTerminal" }
    | { kind: "menu"; menuId: string; open: boolean; sub?: string | null }
    | { kind: "menuClick"; label: string; menuId?: string; x?: number; y?: number }
    | { kind: "editMode"; on: boolean }
    | { kind: "scroll"; container?: string; x?: number; y?: number }
    | { kind: "menuHover"; menuId?: string; label: string }
    | { kind: "contextMenu"; open: boolean; x?: number; y?: number }
    | { kind: "dropdown"; open: boolean; label?: string; x?: number; y?: number }
    | { kind: "sidebar"; open: boolean }
    | { kind: "rightPanel"; open: boolean }
    | { kind: "distractionFree"; on: boolean }
    | { kind: "theme"; id: string }
    | { kind: "workspaceState"; folder: string | null; tabs: string[]; selected: string | null };

/** Friendly menu-id labels ("File", "Run ▸ Run file") — internal to
 *  describeMirrorAction below. */
const MIRROR_MENU_LABELS: Record<string, string> = {
    file: "the File menu",
    edit: "the Edit menu",
    view: "the View menu",
    run: "the Run menu",
    tools: "the Tools menu",
    focus: "the Focus menu",
    examples: "the Examples menu",
    help: "the Help menu",
    git: "the Git menu",
    collaborate: "the Collaborate menu",
};

const MIRROR_SUB_LABELS: Record<string, string> = {
    "new-file": "New File",
    "new-folder": "New Folder",
    "save": "Save",
    "save-as": "Save As",
    "download": "Download",
    "run-file": "Run file",
    "run-all": "Run all",
    "stop": "Stop",
    "settings": "Settings",
    "toggle-sidebar": "Toggle sidebar",
    "toggle-right-panel": "Toggle right panel",
};

/** One human line per reported surface change — the label set the
 *  activity feed and the Session Replay Studio render ("opened
 *  Notes.txt", "opened the File menu"). Pure: never touches the wire,
 *  never applies anything. */
export function describeMirrorAction(action: MirrorAction): string {
    switch (action.kind) {
        case "openFile":
            return `opened ${action.fileSlug}`;
        case "switchTab":
            return `switched to a tab`;
        case "closeTab":
            return `closed a tab`;
        case "runFile":
            return `ran ${action.fileSlug}`;
        case "stopRun":
            return "stopped the run";
        case "saveFile":
            return `saved ${action.fileSlug}`;
        case "filesChanged":
            return "the project tree changed";
        case "openDialog":
            return `opened ${action.dialogId.replace(/-/g, " ")}`;
        case "closeDialog":
            return `closed ${action.dialogId.replace(/-/g, " ")}`;
        case "bottomPanel":
            return action.tab
                ? `opened the ${action.tab} panel`
                : action.open
                    ? "opened the bottom panel"
                    : "closed the bottom panel";
        case "openTerminal":
            return "opened the terminal";
        case "menu":
            return `${action.open ? "opened" : "closed"} ${MIRROR_MENU_LABELS[action.menuId] ?? `menu ${action.menuId}`}`;
        case "menuClick":
            return `used ${MIRROR_SUB_LABELS[action.label] ?? action.label}`;
        case "editMode":
            return action.on ? "switched the editor to edit mode" : "switched the editor to view mode";
        case "scroll":
            return "scrolled a panel";
        case "menuHover":
            return `browsed ${MIRROR_SUB_LABELS[action.label] ?? action.label}`;
        case "contextMenu":
            return action.open ? "opened a context menu" : "closed a context menu";
        case "dropdown":
            return action.open ? `opened the ${action.label} dropdown` : "closed a dropdown";
        case "sidebar":
            return action.open ? "opened the sidebar" : "closed the sidebar";
        case "rightPanel":
            return action.open ? "opened the right panel" : "closed the right panel";
        case "distractionFree":
            return action.on ? "entered distraction-free mode" : "left distraction-free mode";
        case "theme":
            return `picked the ${action.id} theme`;
        case "workspaceState":
            return "restored the workspace";
    }
}
