"use client";

import * as React from "react";
import {
    ArrowDownUp,
    CheckCircle2,
    Download,
    KeyRound,
    Loader2,
    Plug,
    Send,
    TerminalSquare,
    TriangleAlert,
    Upload,
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {toast} from "@/hooks/use-toast";
import {
    countSshSyncTransfers,
    validateSshPath,
    type SshConfig,
    type SshSyncPlanEntry,
    type SshSyncPlanSummary,
} from "@/lib/ssh-remote";

/**
 * SshDialog — the SSH REMOTE workbench (Terminal ▸ SSH Remote…).
 *
 * SCOPE, stated in the dialog itself: a remote-EXECUTION workbench,
 * not a remote backend — commands run on the remote host as the
 * configured user (key path or agent auth; NO passwords are stored
 * anywhere — the config in localStorage carries paths only), and the
 * IDE itself remains local.
 *
 * Surfaces: the connection form (host / port / user / key path),
 * Test connection (ssh -o BatchMode=yes -o ConnectTimeout=5), a
 * command runner whose output STREAMS through /api/ssh's SSE (60 s
 * and 1 MB caps, both shown), an Upload button that scps the CURRENT
 * file (the page passes its folder/file slugs — the route resolves
 * them through the shared path discipline), and a Download button
 * that scps a remote file INTO the current file — but only after the
 * route's size+sha256 comparison ran.
 *
 * The SYNC TAB (the "SSH Remote Workbench File Sync" feature):
 * bidirectional synchronization of the remote workbench's configured
 * remote directory against ONE local mirror subfolder of the
 * project. The order of operations is the whole safety story — Run
 * dry run lists both sides and answers with the EXACT table
 * (direction, remote path, local path, reason, mtime+size); the Apply
 * button stays disabled until the user TYPES "sync" in the
 * confirmation box; and the apply re-plans server-side so a stale
 * table can never move a file. Conflicts (a file edited on BOTH
 * sides) are shown in the table and never auto-resolved.
 */

/** The localStorage key the (secret-free) config persists under. */
const SSH_CONFIG_KEY = "praxam.ssh.config";

/** The localStorage key the sync tab's (secret-free) preferences persist
 *  under — the remote directory and the local mirror folder name. */
const SSH_SYNC_PREFS_KEY = "praxam.ssh.sync";

/** One per-file outcome the apply phase reports — every failure names
 *  its exact reason (the table underneath always shows the fresh plan). */
interface SshSyncResultRow {
    path: string;
    direction: string;
    ok: boolean;
    error?: string;
}

/** The current file the page may hand in (for the upload action). */
export interface SshCurrentFile {
    folder: string;
    file: string;
    name: string;
}

/** "1.2 KB" / "1.4 MB" — the sync table's size column. */
function formatSyncBytes(n: number | null): string {
    if (n === null) return "—";
    if (n < 1024) return `${n} B`;
    const kb = n / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    const mb = kb / 1024;
    if (mb < 1024) return `${mb.toFixed(1)} MB`;
    return `${(mb / 1024).toFixed(1)} GB`;
}

/** The sync table's mtime column — a compact local date+time. */
function formatSyncTime(ms: number | null): string {
    if (ms === null) return "—";
    return new Date(ms).toLocaleString(undefined, {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false});
}

/** The direction cell's glyph + tone for one plan row. */
function syncDirectionStyle(direction: SshSyncPlanEntry["direction"]): {label: string; className: string} {
    if (direction === "download") return {label: "download", className: "text-emerald-600 dark:text-emerald-400"};
    if (direction === "upload") return {label: "upload", className: "text-sky-600 dark:text-sky-400"};
    if (direction === "delete-remote") return {label: "delete remote", className: "text-red-600 dark:text-red-400"};
    if (direction === "delete-local") return {label: "delete local", className: "text-red-600 dark:text-red-400"};
    if (direction === "conflict") return {label: "conflict", className: "text-amber-600 dark:text-amber-400"};
    return {label: "in sync", className: "text-muted-foreground"};
}

export function SshDialog({
    open,
    onOpenChange,
    currentFile,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The ACTIVE editor file when the mount point knows it (null =
     *  the dialog tracks the last SAVED file via praxam:file-saved). */
    currentFile?: SshCurrentFile | null;
}) {
    // The connection form state.
    const [host, setHost] = React.useState("");
    const [port, setPort] = React.useState("22");
    const [user, setUser] = React.useState("");
    const [keyPath, setKeyPath] = React.useState("");
    // The test connection result (null = untested).
    const [testResult, setTestResult] = React.useState<{ok: boolean; message: string} | null>(null);
    const [testing, setTesting] = React.useState(false);
    // The command runner state.
    const [command, setCommand] = React.useState("");
    const [output, setOutput] = React.useState<string | null>(null);
    const [running, setRunning] = React.useState(false);
    // The remote upload destination (directory path).
    const [remotePath, setRemotePath] = React.useState("~/");
    const [uploading, setUploading] = React.useState(false);
    // The last SAVED file (praxam:file-saved carries {folder, fileSlug})
    // — the upload target when no active-file prop was handed in.
    const [lastSaved, setLastSaved] = React.useState<SshCurrentFile | null>(null);
    // The tab switch: the command/upload/download runner vs the sync.
    const [tab, setTab] = React.useState<"run" | "sync">("run");
    // The download row — a remote file to scp INTO the current file.
    const [downloadRemotePath, setDownloadRemotePath] = React.useState("");
    const [downloading, setDownloading] = React.useState(false);
    // The sync tab's two roots — the configured remote directory and
    // the local mirror subfolder inside the project.
    const [syncRemoteDir, setSyncRemoteDir] = React.useState("~/project");
    const [syncMirrorFolder, setSyncMirrorFolder] = React.useState("SSH Sync Mirror");
    // The honest message line's TONE — a refusal or failure renders red
    // regardless of what the table underneath still says.
    const [syncIsError, setSyncIsError] = React.useState(false);
    // The dry-run plan table + its summary + the honest message.
    const [syncPlan, setSyncPlan] = React.useState<SshSyncPlanEntry[] | null>(null);
    const [syncSummary, setSyncSummary] = React.useState<SshSyncPlanSummary | null>(null);
    const [syncMessage, setSyncMessage] = React.useState<string | null>(null);
    const [syncTruncated, setSyncTruncated] = React.useState(false);
    // The per-file outcomes the apply phase reported.
    const [syncResults, setSyncResults] = React.useState<SshSyncResultRow[] | null>(null);
    // Whether a dry run or an apply is in flight (one at a time).
    const [syncBusy, setSyncBusy] = React.useState(false);
    // The typed confirmation gate — Apply stays disabled unless this
    // is exactly "sync".
    const [syncConfirm, setSyncConfirm] = React.useState("");

    // Track the last saved file while mounted (the honest fallback for
    // mount points that do not know the active editor file).
    React.useEffect(() => {
        const onSaved = (event: Event) => {
            const detail = (event as CustomEvent<{folder?: string; fileSlug?: string}>).detail ?? {};
            if (typeof detail.folder === "string" && typeof detail.fileSlug === "string") {
                setLastSaved({
                    folder: detail.folder,
                    file: detail.fileSlug,
                    name: detail.fileSlug.split("-").pop() ?? detail.fileSlug,
                });
            }
        };
        window.addEventListener("praxam:file-saved", onSaved);
        return () => window.removeEventListener("praxam:file-saved", onSaved);
    }, []);
    // The effective upload target: the prop wins, the tracked save is
    // the honest fallback.
    const uploadTarget = currentFile ?? lastSaved;

    // Load the stored config on open (paths only, never secrets).
    React.useEffect(() => {
        if (!open) return;
        try {
            const raw = window.localStorage.getItem(SSH_CONFIG_KEY);
            if (raw) {
                const stored = JSON.parse(raw) as Partial<SshConfig>;
                if (typeof stored.host === "string") setHost(stored.host);
                if (typeof stored.port === "number") setPort(String(stored.port));
                if (typeof stored.user === "string") setUser(stored.user);
                if (typeof stored.keyPath === "string") setKeyPath(stored.keyPath);
            }
        } catch {
            /* corrupt config — the empty form wins */
        }
        setTestResult(null);
        setOutput(null);
        // The sync tab also resets — a stale plan helps nobody.
        setSyncPlan(null);
        setSyncSummary(null);
        setSyncMessage(null);
        setSyncResults(null);
        setSyncConfirm("");
        setSyncIsError(false);
        // Load the sync preferences (paths and names only, never secrets).
        try {
            const rawPrefs = window.localStorage.getItem(SSH_SYNC_PREFS_KEY);
            if (rawPrefs) {
                const stored = JSON.parse(rawPrefs) as {remoteDir?: unknown; mirrorFolder?: unknown};
                if (typeof stored.remoteDir === "string") setSyncRemoteDir(stored.remoteDir);
                if (typeof stored.mirrorFolder === "string") setSyncMirrorFolder(stored.mirrorFolder);
            }
        } catch {
            /* corrupt preferences — the defaults win */
        }
    }, [open]);

    // Persist the config (paths only).
    const persistConfig = (next: Partial<SshConfig>) => {
        try {
            const merged = {host, port: Number(port) || 22, user, keyPath, ...next};
            window.localStorage.setItem(SSH_CONFIG_KEY, JSON.stringify(merged));
        } catch {
            /* storage unavailable — the session-only config still works */
        }
    };

    // Persist the sync tab's preferences (names only, never secrets).
    const persistSyncPrefs = () => {
        try {
            window.localStorage.setItem(SSH_SYNC_PREFS_KEY, JSON.stringify({remoteDir: syncRemoteDir, mirrorFolder: syncMirrorFolder}));
        } catch {
            /* storage unavailable — the session-only preferences still work */
        }
    };

    // The config object every action sends.
    const config: SshConfig = {
        host: host.trim(),
        port: Number(port) || 22,
        user: user.trim(),
        keyPath: keyPath.trim(),
    };

    // Test the connection (ssh BatchMode round-trip).
    const testConnection = async () => {
        if (testing) return;
        setTesting(true);
        setTestResult(null);
        persistConfig(config);
        try {
            const res = await fetch("/api/ssh", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "test", config}),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; message?: string; error?: string};
            setTestResult({
                ok: data.ok === true,
                message: data.message ?? data.error ?? `HTTP ${res.status}`,
            });
        } catch (err) {
            setTestResult({ok: false, message: (err as Error).message || "Network error."});
        } finally {
            setTesting(false);
        }
    };

    // Run one command, parsing the SSE stream with a fetch reader.
    const runCommand = async () => {
        if (running || !command.trim()) return;
        setRunning(true);
        setOutput("");
        persistConfig(config);
        try {
            const res = await fetch("/api/ssh", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "run", config, command}),
            });
            if (!res.ok || !res.body) {
                const data = (await res.json().catch(() => ({}))) as {error?: string};
                setOutput(`[error] ${data.error ?? `HTTP ${res.status}`}`);
                return;
            }
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            let text = "";
            for (;;) {
                const {done, value} = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, {stream: true});
                const frames = buffer.split("\n\n");
                buffer = frames.pop() ?? "";
                for (const frame of frames) {
                    const line = frame.split("\n").find((l) => l.startsWith("data: "));
                    if (!line) continue;
                    try {
                        const event = JSON.parse(line.slice(6)) as {
                            out?: string;
                            error?: string;
                            exit?: number;
                            durationMs?: number;
                            capped?: boolean;
                        };
                        if (typeof event.out === "string") {
                            text += event.out;
                            setOutput(text);
                        } else if (typeof event.error === "string") {
                            text += `\n[error] ${event.error}\n`;
                            setOutput(text);
                        } else if (event.exit !== undefined) {
                            text += `\n[exit ${event.exit} · ${Math.round((event.durationMs ?? 0) / 100) / 10}s${event.capped ? " · output capped at 1 MB" : ""}]`;
                            setOutput(text);
                        }
                    } catch {
                        /* a malformed frame — the next one is independent */
                    }
                }
            }
        } catch (err) {
            setOutput((prev) => `${prev ?? ""}\n[error] ${(err as Error).message}`);
        } finally {
            setRunning(false);
        }
    };

    // Upload the current file via scp (path-checked server-side).
    const uploadCurrent = async () => {
        if (uploading || !uploadTarget) return;
        const target = validateSshPath(remotePath);
        if (!target) {
            toast({
                title: "SSH upload",
                description: "The remote path must be absolute (or ~/), with no spaces or shell characters.",
                variant: "destructive",
            });
            return;
        }
        setUploading(true);
        persistConfig(config);
        try {
            const res = await fetch("/api/ssh", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    action: "upload",
                    config,
                    folder: uploadTarget.folder,
                    file: uploadTarget.file,
                    remotePath: target,
                }),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; message?: string; error?: string};
            if (!res.ok || !data.ok) {
                toast({title: "SSH upload", description: data.error ?? `HTTP ${res.status}`, variant: "destructive"});
            } else {
                toast({title: "SSH upload", description: data.message ?? "Uploaded."});
            }
        } catch (err) {
            toast({title: "SSH upload", description: (err as Error).message || "Network error.", variant: "destructive"});
        } finally {
            setUploading(false);
        }
    };

    // Download a remote file INTO the current file — the route runs its
    // size+sha256 comparison first, so an identical file is a no-op and
    // the toast says exactly what happened.
    const downloadCurrent = async () => {
        if (downloading || !uploadTarget || !downloadRemotePath.trim()) return;
        setDownloading(true);
        persistConfig(config);
        try {
            const res = await fetch("/api/ssh", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    action: "download",
                    config,
                    folder: uploadTarget.folder,
                    file: uploadTarget.file,
                    remotePath: downloadRemotePath.trim(),
                }),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; message?: string; error?: string};
            if (!res.ok || !data.ok) {
                toast({title: "SSH download", description: data.error ?? `HTTP ${res.status}`, variant: "destructive"});
            } else {
                toast({title: "SSH download", description: data.message ?? "Downloaded."});
            }
        } catch (err) {
            toast({title: "SSH download", description: (err as Error).message || "Network error.", variant: "destructive"});
        } finally {
            setDownloading(false);
        }
    };

    // Run the sync DRY RUN — the exact table, nothing moved. The force
    // flag lets the apply handler refresh the table without fighting
    // the busy gate (the buttons share one in-flight flag).
    const runSyncDryRun = async (force = false) => {
        if (syncBusy && !force) return;
        setSyncBusy(true);
        setSyncResults(null);
        setSyncConfirm("");
        persistConfig(config);
        persistSyncPrefs();
        try {
            const res = await fetch("/api/ssh", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "sync", config, mode: "dry-run", remoteDir: syncRemoteDir, mirrorFolder: syncMirrorFolder}),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; entries?: SshSyncPlanEntry[]; summary?: SshSyncPlanSummary; message?: string; error?: string; truncated?: boolean};
            if (!res.ok || !data.ok) {
                setSyncPlan(null);
                setSyncSummary(null);
                setSyncMessage(data.error ?? `HTTP ${res.status}`);
                setSyncIsError(true);
                return;
            }
            setSyncPlan(Array.isArray(data.entries) ? data.entries : []);
            setSyncSummary(data.summary ?? null);
            setSyncMessage(data.message ?? "");
            setSyncTruncated(data.truncated === true);
            setSyncIsError(false);
        } catch (err) {
            setSyncPlan(null);
            setSyncSummary(null);
            setSyncMessage((err as Error).message || "Network error.");
            setSyncIsError(true);
        } finally {
            setSyncBusy(false);
        }
    };

    // Apply the plan — the typed gate ("sync") is the whole point; the
    // server re-plans from a fresh listing before moving anything, so
    // the table the user confirmed is never trusted blindly.
    const applySync = async () => {
        if (syncBusy || syncConfirm !== "sync") return;
        setSyncBusy(true);
        persistConfig(config);
        persistSyncPrefs();
        try {
            const res = await fetch("/api/ssh", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "sync", config, mode: "apply", confirm: syncConfirm, remoteDir: syncRemoteDir, mirrorFolder: syncMirrorFolder}),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; applied?: number; failed?: number; results?: SshSyncResultRow[]; message?: string; error?: string};
            if (!res.ok || !data.ok) {
                // A COMPLETED apply can still end in ok:false when some
                // per-file transfers failed — the results then carry
                // every exact reason, so they stay visible in the dialog.
                setSyncIsError(true);
                if (Array.isArray(data.results) && data.results.length > 0) {
                    setSyncResults(data.results);
                    setSyncMessage(data.message ?? `HTTP ${res.status}`);
                    toast({title: "SSH sync", description: data.message ?? `HTTP ${res.status}`, variant: "destructive"});
                } else {
                    setSyncMessage(data.error ?? `HTTP ${res.status}`);
                    toast({title: "SSH sync", description: data.error ?? `HTTP ${res.status}`, variant: "destructive"});
                }
                return;
            }
            const applyResults = Array.isArray(data.results) ? data.results : [];
            toast({title: "SSH sync", description: data.message ?? "Applied."});
            setSyncIsError(false);
            // Refresh the table so it shows the post-apply reality (an
            // idempotent re-run says "nothing to transfer"), then keep
            // the per-file apply results visible above it.
            await runSyncDryRun(true);
            setSyncResults(applyResults);
        } catch (err) {
            setSyncMessage((err as Error).message || "Network error.");
            setSyncIsError(true);
            toast({title: "SSH sync", description: (err as Error).message || "Network error.", variant: "destructive"});
        } finally {
            setSyncBusy(false);
            setSyncConfirm("");
        }
    };

    // Whether the Apply button has something to run (the gate reads the
    // fresh plan's transfer count, never a stale one).
    const syncPending = syncSummary !== null ? countSshSyncTransfers(syncSummary) : 0;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] w-[min(52rem,95vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(52rem,95vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <TerminalSquare className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        SSH remote
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        A remote-execution workbench, not a remote backend: commands run on the remote
                        host as the configured user (key or agent — no passwords stored), while the IDE
                        itself stays local. Limits: 5 s connect, 60 s per command, 1 MB of output. Uploads
                        and downloads move the current file only; the Sync tab dry-runs every plan before
                        anything moves, and applies only after you type “sync”.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                    {/* The connection form. */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Host</span>
                            <input
                                value={host}
                                onChange={(e) => setHost(e.target.value)}
                                placeholder="203.0.113.10"
                                aria-label="The remote host"
                                className="rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Port</span>
                            <input
                                value={port}
                                onChange={(e) => setPort(e.target.value)}
                                placeholder="22"
                                aria-label="The SSH port"
                                className="rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-medium text-muted-foreground">User</span>
                            <input
                                value={user}
                                onChange={(e) => setUser(e.target.value)}
                                placeholder="deploy"
                                aria-label="The remote user"
                                className="rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Key path (optional)</span>
                            <input
                                value={keyPath}
                                onChange={(e) => setKeyPath(e.target.value)}
                                placeholder="~/.ssh/id_ed25519"
                                aria-label="The local key path (empty for agent auth)"
                                className="rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                            />
                        </label>
                    </div>

                    {/* The test row + result. */}
                    <div className="flex flex-col gap-1.5">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="w-fit h-8 gap-1.5 px-3 text-[12px]"
                            onClick={() => void testConnection()}
                            disabled={testing || !host.trim() || !user.trim()}
                            title="ssh -o BatchMode=yes -o ConnectTimeout=5 user@host — one silent round-trip"
                        >
                            {testing ? <Loader2 className="size-3.5 animate-spin"/> : <Plug className="size-3.5"/>}
                            Test connection
                        </Button>
                        {testResult && (
                            <p className={cn(
                                "flex items-start gap-1.5 rounded-lg p-2 text-[11.5px]",
                                testResult.ok
                                    ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                    : "border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
                            )}>
                                {testResult.ok ? <KeyRound className="mt-0.5 size-3.5 shrink-0"/> : <TriangleAlert className="mt-0.5 size-3.5 shrink-0"/>}
                                {testResult.message}
                            </p>
                        )}
                    </div>

                    {/* The tab switcher — the command runner vs the sync. */}
                    <div role="tablist" aria-label="The SSH workbench's two surfaces" className="flex w-fit items-center gap-1 rounded-lg border border-border/60 bg-muted/40 p-1">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={tab === "run"}
                            onClick={() => setTab("run")}
                            className={cn("rounded-md px-3 py-1 text-[12px]", tab === "run" ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
                        >
                            Command &amp; files
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={tab === "sync"}
                            onClick={() => setTab("sync")}
                            className={cn("flex items-center gap-1.5 rounded-md px-3 py-1 text-[12px]", tab === "sync" ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
                        >
                            <ArrowDownUp className="size-3.5" aria-hidden="true"/>
                            Sync
                        </button>
                    </div>

                    {tab === "run" && (
                        <>
                    {/* The command runner. */}
                    <form
                        className="flex items-stretch gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            void runCommand();
                        }}
                    >
                        <input
                            value={command}
                            onChange={(e) => setCommand(e.target.value)}
                            placeholder="uptime && df -h /"
                            aria-label="The remote command to run"
                            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                        />
                        <Button
                            type="submit"
                            size="sm"
                            className="h-9 shrink-0 gap-1.5 px-3 text-[12px]"
                            disabled={running || !command.trim() || !host.trim() || !user.trim()}
                        >
                            {running ? <Loader2 className="size-3.5 animate-spin"/> : <Send className="size-3.5"/>}
                            Run
                        </Button>
                    </form>

                    {/* The streamed output. */}
                    {output !== null && (
                        <pre className="max-h-56 overflow-auto rounded-xl border border-border/60 bg-muted/40 p-3 font-mono text-[11px] leading-relaxed" aria-live="polite">
{output}
                        </pre>
                    )}

                    {/* The upload row — the CURRENT file via scp. */}
                    <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/20 p-3">
                        <span className="text-[12px] font-semibold">Upload the current file</span>
                        <div className="flex items-stretch gap-2">
                            <input
                                value={remotePath}
                                onChange={(e) => setRemotePath(e.target.value)}
                                placeholder="~/uploads/"
                                aria-label="The remote destination path"
                                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-9 shrink-0 gap-1.5 px-3 text-[12px]"
                                onClick={() => void uploadCurrent()}
                                disabled={uploading || !uploadTarget || !host.trim() || !user.trim()}
                                title={uploadTarget ? `scp ${uploadTarget.name} to ${remotePath}` : "Save a file first (the dialog tracks the last saved file)"}
                            >
                                {uploading ? <Loader2 className="size-3.5 animate-spin"/> : <Upload className="size-3.5"/>}
                                Upload
                            </Button>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                            {uploadTarget
                                ? <>Uploads <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px]">{uploadTarget.name}</code> (the active or last-saved file) via scp — no passwords, key or agent auth only.</>
                                : "No upload target yet — save a file in the editor first (the dialog tracks the last saved file)."}
                        </span>
                    </div>

                    {/* The download row — a remote file INTO the current
                        file, overwritten only after the route's
                        size+sha256 comparison ran. */}
                    <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/20 p-3">
                        <span className="text-[12px] font-semibold">Download a remote file into the current file</span>
                        <div className="flex items-stretch gap-2">
                            <input
                                value={downloadRemotePath}
                                onChange={(e) => setDownloadRemotePath(e.target.value)}
                                placeholder="~/project/src/main.py"
                                aria-label="The remote file to download"
                                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-9 shrink-0 gap-1.5 px-3 text-[12px]"
                                onClick={() => void downloadCurrent()}
                                disabled={downloading || !uploadTarget || !downloadRemotePath.trim() || !host.trim() || !user.trim()}
                                title={uploadTarget ? `scp the remote file over ${uploadTarget.name} — after a size+sha256 comparison` : "Save a file first (the dialog tracks the last saved file)"}
                            >
                                {downloading ? <Loader2 className="size-3.5 animate-spin"/> : <Download className="size-3.5"/>}
                                Download
                            </Button>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                            {uploadTarget
                                ? <>Overwrites <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px]">{uploadTarget.name}</code> — but only after comparing the remote size and sha256 against the local copy: identical files are left alone, and the toast says exactly what happened.</>
                                : "No download target yet — save a file in the editor first (the dialog tracks the last saved file)."}
                        </span>
                    </div>
                        </>
                    )}

                    {tab === "sync" && (
                        <div className="flex flex-col gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
                            {/* The sync's two roots. */}
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <label className="flex flex-col gap-1">
                                    <span className="text-[11px] font-medium text-muted-foreground">Remote directory</span>
                                    <input
                                        value={syncRemoteDir}
                                        onChange={(e) => setSyncRemoteDir(e.target.value)}
                                        placeholder="~/project"
                                        aria-label="The remote directory to synchronize"
                                        className="rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                                    />
                                </label>
                                <label className="flex flex-col gap-1">
                                    <span className="text-[11px] font-medium text-muted-foreground">Local mirror folder (inside the project)</span>
                                    <input
                                        value={syncMirrorFolder}
                                        onChange={(e) => setSyncMirrorFolder(e.target.value)}
                                        placeholder="SSH Sync Mirror"
                                        aria-label="The local mirror folder name inside the project"
                                        className="rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                                    />
                                </label>
                            </div>
                            {/* The dry-run button — always available, always
                                safe: nothing moves before it. */}
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-fit h-8 gap-1.5 px-3 text-[12px]"
                                onClick={() => void runSyncDryRun()}
                                disabled={syncBusy || !syncRemoteDir.trim() || !syncMirrorFolder.trim() || !host.trim() || !user.trim()}
                                title="Lists both sides through one ssh find call and one local walk — nothing is transferred"
                            >
                                {syncBusy ? <Loader2 className="size-3.5 animate-spin"/> : <ArrowDownUp className="size-3.5"/>}
                                Run dry run
                            </Button>
                            {/* The honest message line (dry-run summary or the
                                exact refusal reason). */}
                            {syncMessage !== null && (
                                <p className={cn(
                                    "rounded-lg p-2 text-[11.5px]",
                                    syncIsError
                                        ? "border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
                                        : syncPending > 0
                                            ? "border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400"
                                            : "border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                )}>
                                    {syncMessage}
                                </p>
                            )}
                            {/* The per-file apply results — every failure
                                names its exact reason. */}
                            {syncResults !== null && syncResults.length > 0 && (
                                <div className="flex flex-col gap-1" aria-label="The per-file apply results">
                                    {syncResults.map((row) => (
                                        <p key={`${row.direction}-${row.path}`} className={cn("flex items-start gap-1.5 font-mono text-[10.5px]", row.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
                                            {row.ok ? <CheckCircle2 className="mt-0.5 size-3 shrink-0" aria-hidden="true"/> : <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true"/>}
                                            {row.direction} {row.path}{row.ok ? " — done" : ` — ${row.error ?? "failed"}`}
                                        </p>
                                    ))}
                                </div>
                            )}
                            {/* The dry-run table — the EXACT plan. */}
                            {syncPlan !== null && syncPlan.length > 0 && (
                                <div className="max-h-64 overflow-auto rounded-xl border border-border/60">
                                    <table className="w-full border-collapse text-left text-[11px]">
                                        <thead className="sticky top-0 bg-muted/60 backdrop-blur">
                                            <tr>
                                                <th scope="col" className="px-2 py-1.5 font-semibold">Direction</th>
                                                <th scope="col" className="px-2 py-1.5 font-semibold">Reason</th>
                                                <th scope="col" className="px-2 py-1.5 font-semibold">Remote path</th>
                                                <th scope="col" className="px-2 py-1.5 font-semibold">Local path</th>
                                                <th scope="col" className="px-2 py-1.5 font-semibold">Remote</th>
                                                <th scope="col" className="px-2 py-1.5 font-semibold">Local</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {syncPlan.map((entry) => {
                                                const style = syncDirectionStyle(entry.direction);
                                                return (
                                                    <tr key={entry.path} className="border-t border-border/40">
                                                        <td className={cn("px-2 py-1 font-semibold", style.className)}>{style.label}</td>
                                                        <td className="px-2 py-1 text-muted-foreground" title={`Why: ${entry.reason}`}>{entry.reason}</td>
                                                        <td className="max-w-[16rem] truncate px-2 py-1 font-mono" title={`${syncRemoteDir}/${entry.path}`}>{syncRemoteDir}/{entry.path}</td>
                                                        <td className="max-w-[16rem] truncate px-2 py-1 font-mono" title={`${syncMirrorFolder}/${entry.path}`}>{syncMirrorFolder}/{entry.path}</td>
                                                        <td className="whitespace-nowrap px-2 py-1 font-mono text-muted-foreground" title={entry.remoteMtimeMs !== null ? `Remote mtime ${new Date(entry.remoteMtimeMs).toLocaleString()}` : "Not on the remote side"}>
                                                            {formatSyncBytes(entry.remoteSize)}{entry.remoteMtimeMs !== null ? ` · ${formatSyncTime(entry.remoteMtimeMs)}` : ""}
                                                        </td>
                                                        <td className="whitespace-nowrap px-2 py-1 font-mono text-muted-foreground" title={entry.localMtimeMs !== null ? `Local mtime ${new Date(entry.localMtimeMs).toLocaleString()}` : "Not on the local side"}>
                                                            {formatSyncBytes(entry.localSize)}{entry.localMtimeMs !== null ? ` · ${formatSyncTime(entry.localMtimeMs)}` : ""}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                            {syncPlan !== null && syncTruncated && (
                                <span className="text-[10.5px] text-muted-foreground">Only the first 300 rows are shown — the apply still plans server-side against the full listing.</span>
                            )}
                            {/* The typed confirmation gate + the Apply
                                button. The gate refuses anything but
                                exactly "sync", and the apply re-plans
                                server-side before moving a file. */}
                            <div className="flex flex-wrap items-center gap-2">
                                <input
                                    value={syncConfirm}
                                    onChange={(e) => setSyncConfirm(e.target.value)}
                                    placeholder='Type "sync" to confirm'
                                    aria-label='The typed sync confirmation — Apply stays disabled until it reads exactly "sync"'
                                    className="w-44 rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-emerald-500/60"
                                />
                                <Button
                                    type="button"
                                    size="sm"
                                    className="h-9 shrink-0 gap-1.5 px-3 text-[12px]"
                                    onClick={() => void applySync()}
                                    disabled={syncBusy || syncPending === 0 || syncConfirm !== "sync"}
                                    title={syncPending === 0 ? "Nothing to apply — run the dry run first (or both sides already match)" : "Applies the fresh plan server-side: downloads, uploads and propagated deletions"}
                                >
                                    {syncBusy ? <Loader2 className="size-3.5 animate-spin"/> : <ArrowDownUp className="size-3.5"/>}
                                    Apply
                                </Button>
                            </div>
                            <span className="text-[11px] text-muted-foreground">
                                Bidirectional: newer remote files download, newer local files upload, deletions propagate, and a file edited on BOTH sides shows as a conflict the sync never auto-resolves. Key or agent auth only, BatchMode, argv-based scp/ssh — nothing moves before you type “sync”.
                            </span>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
