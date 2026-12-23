"use client";

import * as React from "react";
import {Clock3, FolderOpen, FolderPlus, Save, Trash2, X} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {
    broadcastWorkspaceRoots,
    deleteSession,
    describeSession,
    loadSessions,
    MAX_ROOTS,
    removeSessionRoot,
    saveSession,
    type SessionRoot,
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
 *
 * MULTI-ROOT: a workspace may now carry SEVERAL project roots at once.
 * The "Add root…" composer below the save row reuses the existing
 * project flow's APIs (GET /api/projects to pick a registered project,
 * POST /api/projects/create to make a new one), the roots ride in the
 * saved snapshot, and RESTORE switches the whole multi-root layout —
 * the dialog broadcasts praxam:workspace-roots so any surface that
 * subscribed (the explorer tree's one-line integration, see
 * subscribeWorkspaceRoots) re-groups around the restored roots.
 */

/** One project row from GET /api/projects. */
interface ProjectRow {
    name: string;
    path: string;
    scriptCount?: number;
}

/** Slugify a project name for the session root's slug field. */
function slugifyProjectName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "project";
}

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
    // The MULTI-ROOT composer state — the roots the NEXT save carries.
    const [draftRoots, setDraftRoots] = React.useState<SessionRoot[]>([]);
    // The registered projects (GET /api/projects) for the Add root picker.
    const [projects, setProjects] = React.useState<ProjectRow[] | null>(null);
    // Whether the Add root composer is expanded.
    const [addRootOpen, setAddRootOpen] = React.useState(false);
    // The new-project name input (POST /api/projects/create).
    const [newProjectName, setNewProjectName] = React.useState("");
    // Whether a create-project call is in flight.
    const [creatingProject, setCreatingProject] = React.useState(false);

    // Load the list every time the dialog opens.
    React.useEffect(() => {
        if (open) {
            setSessions(loadSessions());
            setRestoredId(null);
            setAddRootOpen(false);
            setNewProjectName("");
            // The registered projects for the composer (best-effort —
            // a failed fetch keeps the composer on create-only).
            void fetch("/api/projects")
                .then(async (res) => {
                    const data = (await res.json().catch(() => ({}))) as {projects?: ProjectRow[]};
                    setProjects(Array.isArray(data.projects) ? data.projects : []);
                })
                .catch(() => setProjects([]));
        }
    }, [open]);

    // Add one root to the composer (deduped by path, capped client-side
    // at MAX_ROOTS — addSessionRoot enforces the same rule on save).
    const addDraftRoot = (root: SessionRoot) => {
        setDraftRoots((current) => {
            if (current.some((x) => x.path === root.path)) return current;
            if (current.length >= MAX_ROOTS) return current;
            return [...current, root];
        });
    };

    // Create a brand-new project through the same API the project-add
    // flow uses, then add it as a root (the route creates + registers
    // + switches the active project server-side).
    const createProjectRoot = async () => {
        const trimmed = newProjectName.trim();
        if (!trimmed || creatingProject) return;
        setCreatingProject(true);
        try {
            const res = await fetch("/api/projects/create", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({name: trimmed}),
            });
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                projectPath?: string;
                projectName?: string;
                error?: string;
            };
            if (res.ok && data.ok && data.projectPath) {
                addDraftRoot({
                    slug: slugifyProjectName(data.projectName ?? trimmed),
                    name: data.projectName ?? trimmed,
                    path: data.projectPath,
                });
                setNewProjectName("");
            }
        } finally {
            setCreatingProject(false);
        }
    };

    // Save the current surface under the typed name (or an
    // auto-name when the input is empty). The multi-root composer's
    // roots ride along (the page's capture predates multi-root, so the
    // dialog owns the roots half of the snapshot).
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
            ...(draftRoots.length > 0 ? {roots: draftRoots} : {}),
        };
        setSessions(saveSession(session));
        setName("");
    };

    // Remove a root from a SAVED session (immutable model update + re-save).
    const removeRootFromSession = (session: WorkspaceSession, rootPath: string) => {
        const updated = removeSessionRoot(session, rootPath);
        setSessions(saveSession(updated));
    };

    // Restore one session (the page does the applying) — the whole
    // multi-root layout switches at once, and the roots broadcast lets
    // every subscribed surface (the explorer tree) re-group.
    const restore = (session: WorkspaceSession) => {
        applySession(session);
        broadcastWorkspaceRoots(session.roots ?? []);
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
                        Save the current surface — open tabs, split pane, bottom panel, AI sidebar, project
                        roots — under an activity name, and restore it whole later.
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

                    {/* ── The multi-root composer — the roots the NEXT save
                        carries (the "Add root…" action). */}
                    <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                        <div className="flex items-center gap-2">
                            <span className="text-[12px] font-semibold">Project roots</span>
                            <span className="text-[11px] text-muted-foreground">
                                {draftRoots.length}/{MAX_ROOTS} — restore switches the whole layout
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="ml-auto h-6 gap-1 px-2 text-[11px]"
                                disabled={draftRoots.length >= MAX_ROOTS}
                                onClick={() => setAddRootOpen((v) => !v)}
                                title="Add a project root to this workspace — pick a registered project or create a new one (the same APIs the project menus use)"
                            >
                                <FolderPlus className="size-3"/>
                                Add root…
                            </Button>
                        </div>
                        {/* The composed roots (removable chips). */}
                        {draftRoots.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                                {draftRoots.map((root) => (
                                    <span
                                        key={root.path}
                                        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10.5px] text-emerald-700 dark:text-emerald-400"
                                        title={root.path}
                                    >
                                        {root.name}
                                        <button
                                            type="button"
                                            onClick={() => setDraftRoots((current) => current.filter((x) => x.path !== root.path))}
                                            aria-label={`Remove the root ${root.name}`}
                                            className="text-muted-foreground transition-colors hover:text-red-500"
                                        >
                                            <X className="size-2.5"/>
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                        {/* The composer body — the registered projects + create. */}
                        {addRootOpen && (
                            <div className="mt-2 flex flex-col gap-2">
                                {projects === null ? (
                                    <span className="text-[11px] text-muted-foreground">Loading projects…</span>
                                ) : (
                                    <div className="flex flex-wrap gap-1.5">
                                        {projects.length === 0 ? (
                                            <span className="text-[11px] text-muted-foreground">
                                                No registered projects yet — create one below.
                                            </span>
                                        ) : (
                                            projects.map((p) => (
                                                <button
                                                    key={p.path}
                                                    type="button"
                                                    onClick={() =>
                                                        addDraftRoot({
                                                            slug: slugifyProjectName(p.name),
                                                            name: p.name,
                                                            path: p.path,
                                                        })
                                                    }
                                                    className={cn(
                                                        "rounded-full border border-border px-2 py-0.5 text-[10.5px] transition-colors hover:bg-accent",
                                                        draftRoots.some((x) => x.path === p.path) && "opacity-50"
                                                    )}
                                                    title={`Add "${p.name}" (${p.path}) as a root`}
                                                >
                                                    + {p.name}
                                                </button>
                                            ))
                                        )}
                                    </div>
                                )}
                                <form
                                    className="flex items-center gap-2"
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        void createProjectRoot();
                                    }}
                                >
                                    <input
                                        value={newProjectName}
                                        onChange={(e) => setNewProjectName(e.target.value)}
                                        placeholder="…or create a new project"
                                        aria-label="The new project name to create and add as a root"
                                        className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[12px] outline-none transition-colors focus:border-emerald-500/60"
                                        disabled={creatingProject || draftRoots.length >= MAX_ROOTS}
                                    />
                                    <Button
                                        type="submit"
                                        variant="outline"
                                        size="sm"
                                        className="h-7 shrink-0 px-2.5 text-[11.5px]"
                                        disabled={creatingProject || !newProjectName.trim() || draftRoots.length >= MAX_ROOTS}
                                    >
                                        Create + add
                                    </Button>
                                </form>
                            </div>
                        )}
                    </div>

                    {/* The saved sessions (newest first) — each row carries
                        its roots as top-level groups of the layout. */}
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
                                    className="flex flex-col gap-2 rounded-xl border border-border/60 bg-card px-3.5 py-2.5"
                                >
                                    <div className="flex items-center gap-3">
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
                                    {/* The session's ROOT GROUPS — the top-level
                                        projects restoring this session switches to. */}
                                    {(session.roots?.length ?? 0) > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {session.roots!.map((root) => (
                                                <span
                                                    key={root.path}
                                                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground"
                                                    title={root.path}
                                                >
                                                    {root.name}
                                                    <button
                                                        type="button"
                                                        onClick={() => removeRootFromSession(session, root.path)}
                                                        aria-label={`Remove the root ${root.name} from this session`}
                                                        title={`Remove ${root.name} from this session`}
                                                        className="text-muted-foreground/60 transition-colors hover:text-red-500"
                                                    >
                                                        <X className="size-2.5"/>
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
