"use client";

import * as React from "react";
import {Clock3, FolderOpen, Save, Trash2} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {
    deleteSession,
    describeSession,
    loadSessions,
    saveSession,
    type WorkspaceSession,
} from "@/lib/workspace-sessions";

/**
 * WorkspaceSessionsDialog — the named WORKSPACE SESSIONS manager:
 * save the current working surface (open tabs, split panes, bottom
 * panel, AI sidebar, terminal count) under an activity name, and
 * restore any saved session whole. The page hands in two closures —
 * captureSession (reads the live surface into a snapshot) and
 * applySession (restores it) — so the dialog stays pure UI + storage
 * and the page stays the single owner of the state it mutates.
 */

export function WorkspaceSessionsDialog({
    open,
    onOpenChange,
    captureSession,
    applySession,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Read the live working surface into a snapshot body. */
    captureSession: () => Omit<WorkspaceSession, "id" | "name" | "createdAt">;
    /** Restore a saved session (the page applies tabs + layout). */
    applySession: (session: WorkspaceSession) => void;
}) {
    // The stored sessions, newest first.
    const [sessions, setSessions] = React.useState<WorkspaceSession[]>([]);
    // The name input for a new session.
    const [name, setName] = React.useState("");
    // Which session id was just restored (the confirm flash).
    const [restoredId, setRestoredId] = React.useState<string | null>(null);

    // Load the list every time the dialog opens.
    React.useEffect(() => {
        if (open) {
            setSessions(loadSessions());
            setRestoredId(null);
        }
    }, [open]);

    // Save the current surface under the typed name (or an
    // auto-name when the input is empty).
    const saveCurrent = () => {
        const trimmed = name.trim();
        const stamp = new Date();
        const auto =
            `Session ${stamp.toLocaleDateString()} ${stamp.getHours()}:${String(stamp.getMinutes()).padStart(2, "0")}`;
        const body = captureSession();
        const session: WorkspaceSession = {
            id: `ws-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
            name: trimmed.length > 0 ? trimmed.slice(0, 60) : auto,
            createdAt: Date.now(),
            ...body,
        };
        setSessions(saveSession(session));
        setName("");
    };

    // Restore one session (the page does the applying).
    const restore = (session: WorkspaceSession) => {
        applySession(session);
        setRestoredId(session.id);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[80vh] w-[min(34rem,94vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(34rem,94vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <FolderOpen className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Workspace sessions
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        Save the current surface — open tabs, split pane, bottom panel, AI sidebar —
                        under an activity name, and restore it whole later.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                    {/* The save row. */}
                    <form
                        className="flex items-center gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            saveCurrent();
                        }}
                    >
                        <input
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Name this session — e.g. Debugging, Paper writing…"
                            aria-label="The session name to save under"
                            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[13px] outline-none transition-colors focus:border-emerald-500/60"
                        />
                        <Button type="submit" size="sm" className="h-8 gap-1.5 px-3 text-[12.5px]">
                            <Save className="size-3.5"/>
                            Save current
                        </Button>
                    </form>

                    {/* The saved sessions (newest first). */}
                    <div className="flex flex-col gap-2" role="list" aria-label="Saved workspace sessions">
                        {sessions.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-border/60 p-4 text-center text-[12.5px] text-muted-foreground">
                                No saved sessions yet — save the current surface to name it once and
                                restore it in one click.
                            </p>
                        ) : (
                            sessions.map((session) => (
                                <div
                                    key={session.id}
                                    role="listitem"
                                    className="flex items-center gap-3 rounded-xl border border-border/60 bg-card px-3.5 py-2.5"
                                >
                                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span className="truncate text-[13px] font-semibold">{session.name}</span>
                                        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                            <Clock3 className="size-3 shrink-0" aria-hidden="true"/>
                                            {describeSession(session)}
                                        </span>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => restore(session)}
                                        className="h-7 px-2.5 text-[11.5px]"
                                    >
                                        {restoredId === session.id ? "Restored ✓" : "Restore"}
                                    </Button>
                                    <button
                                        type="button"
                                        onClick={() => setSessions(deleteSession(session.id))}
                                        aria-label={`Delete the session ${session.name}`}
                                        title="Delete this session"
                                        className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                                    >
                                        <Trash2 className="size-3.5"/>
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
