"use client";

import * as React from "react";
import {Check, Copy, Download, ExternalLink, RefreshCw, TerminalSquare} from "lucide-react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {cn} from "@/lib/utils";
import {
    detectPlatform,
    orderedPlatforms,
    planForRuntime,
    type ProvisionPlan,
    type ProvisionPlatform,
} from "@/lib/runtime-provision";
import {downloadSpecForRuntime, loadRuntimeMirrors, ResolveRuntimeDownloadUrl, setRuntimeMirror} from "@/lib/runtime-download-spec";
import {isAssistedDownloadEnabled, setAssistedDownloadEnabled} from "@/lib/runtime-download-gate";

/**
 * RuntimeProvisionDialog — the AUTOMATED ENVIRONMENT PROVISIONING
 * card: when a run is attempted and the file's language runtime is
 * missing (and Settings → Runtime provisioning says "prompt"), this
 * dialog shows the one-command provisioning plan for the missing
 * runtime — the exact install command per platform (the visitor's
 * detected platform first, copyable), the official docs link, a
 * Re-check button that re-probes the machine, and a "Stop prompting"
 * switch that turns the setting off.
 *
 * The copyable manual command stays the PRIMARY path. The OPT-IN
 * "Assisted runtime downloads" gate (default OFF, toggled in this
 * card's footer) adds a "Download for me" affordance for the runtimes
 * with a canonical artifact (Python / Node / Go): a confirmation
 * dialog naming the exact URL and destination, then a streamed
 * server-side download of the official installer into the downloads
 * folder. The app still never RUNS the installer — the final message
 * says where it landed and what to do next.
 *
 * MIRRORS — the assisted tier also carries a per-runtime "Download
 * mirror" input: a user-supplied URL (validated http/https, stored
 * client-side under praxam.runtimeMirrors) whose ORIGIN substitutes
 * the official host in the resolved URL the confirmation names; the
 * canonical URL stays the default, "Reset to official" clears the
 * preference, and the verification gates (content-type + the spec's
 * size caps) are unchanged either way.
 */

/** One SSE event from /api/runtime-download (the stream the button opens). */
interface DownloadEvent {
    type: "start" | "progress" | "done" | "error";
    label?: string;
    url?: string;
    fileName?: string;
    destPath?: string;
    received?: number;
    total?: number | null;
    path?: string;
    bytes?: number;
    manualStep?: string;
    note?: string;
    error?: string;
}

export function RuntimeProvisionDialog({
    open,
    onOpenChange,
    runtimeId,
    runtimeLabel,
    onRecheck,
    onDisablePrompts,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The missing runtime id (from /api/runtime-check, or "python"). */
    runtimeId: string;
    /** The label the run error showed. */
    runtimeLabel?: string;
    /** Re-probe the runtimes (the Settings panel's same fresh check). */
    onRecheck?: () => void;
    /** Turn the provisioning prompts off (writes the setting). */
    onDisablePrompts?: () => void;
}) {
    // The visitor's platform (detected once per mount).
    const [platform, setPlatform] = React.useState<ProvisionPlatform>("linux");
    // Which platform's command is expanded (defaults to the detected one).
    const [activePlatform, setActivePlatform] = React.useState<ProvisionPlatform | null>(null);
    // The copied flash state.
    const [copied, setCopied] = React.useState(false);
    // The assisted-downloads gate (default OFF — read once per open).
    const [assisted, setAssisted] = React.useState(false);
    // Whether the confirmation AlertDialog is open.
    const [confirmOpen, setConfirmOpen] = React.useState(false);
    // The user-supplied MIRROR input (prefilled with the stored mirror
    // or the canonical URL) + its validation refusal line.
    const [mirrorInput, setMirrorInput] = React.useState("");
    const [mirrorError, setMirrorError] = React.useState<string | null>(null);
    // Whether a mirror is STORED for this runtime (drives the honest
    // "resolved URL" disclosure + the Reset button's emphasis).
    const [mirrorStored, setMirrorStored] = React.useState(false);
    // The live download state (null = idle).
    const [download, setDownload] = React.useState<
        {phase: "running"; received: number; total: number | null} |
        {phase: "done"; path: string; bytes: number; manualStep: string} |
        {phase: "error"; error: string} |
        null
    >(null);
    // The in-flight assisted download's stream controller — closing (or
    // unmounting) the dialog aborts the reader loop so its progress
    // setStates never land against a hidden dialog the user can neither
    // see nor cancel from anymore.
    const downloadAbortRef = React.useRef<AbortController | null>(null);
    React.useEffect(() => {
        if (open) return;
        downloadAbortRef.current?.abort();
        downloadAbortRef.current = null;
    }, [open]);
    React.useEffect(() => () => {
        downloadAbortRef.current?.abort();
        downloadAbortRef.current = null;
    }, []);

    // Detect the platform on the client (the dialog is ssr:false) and
    // re-read the gate every time the card opens.
    React.useEffect(() => {
        const p = detectPlatform(navigator.userAgent);
        setPlatform(p);
        setActivePlatform(p);
        setAssisted(isAssistedDownloadEnabled());
        setConfirmOpen(false);
        setDownload(null);
        // The MIRROR input re-seeds every open: the STORED mirror for
        // this runtime, or the canonical URL for the detected platform
        // (the prefill shows exactly what an unset preference means).
        const spec = downloadSpecForRuntime(runtimeId);
        const stored = loadRuntimeMirrors()[spec?.id ?? ""] ?? "";
        setMirrorInput(stored || (spec ? spec.urls[p] : ""));
        setMirrorError(null);
        setMirrorStored(!!stored);
    }, [open, runtimeId]);

    // The plan (null when the runtime id is unknown — the fallback body).
    const plan: ProvisionPlan | null = planForRuntime(runtimeId);
    const shown = activePlatform ?? platform;
    const command = plan ? plan.commands[shown] : "";
    // The canonical download spec for the assisted path (null = the
    // runtime has no registered artifact — the button stays hidden).
    const downloadSpec = downloadSpecForRuntime(runtimeId);
    // The RESOLVED download URL — the user's mirror substituted when
    // one is stored, the canonical URL otherwise. This is the exact
    // URL the confirmation dialog names.
    const downloadUrl = ResolveRuntimeDownloadUrl(runtimeId, shown);
    const downloadFile = downloadSpec ? downloadSpec.fileName[shown] : "";

    // Copy the active command.
    const copyCommand = React.useCallback(async () => {
        try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            /* clipboard blocked — the command stays selectable */
        }
    }, [command]);

    // Toggle the assisted-downloads gate (persisted via the gate store).
    const toggleAssisted = () => {
        const next = !assisted;
        setAssisted(next);
        setAssistedDownloadEnabled(next);
    };

    // Apply the typed MIRROR — validated on the way in (the refusal is
    // surfaced, the preference is stored only when accepted). An empty
    // input clears the preference (back to the official host).
    const applyMirror = () => {
        if (!downloadSpec) return;
        const problem = setRuntimeMirror(downloadSpec.id, mirrorInput);
        if (problem) {
            setMirrorError(problem);
            return;
        }
        setMirrorError(null);
        const stored = loadRuntimeMirrors()[downloadSpec.id] ?? "";
        setMirrorStored(!!stored);
        setMirrorInput(stored || downloadSpec.urls[shown]);
    };

    // Reset to the OFFICIAL canonical URL — clears the stored mirror
    // preference for this runtime and reseeds the input.
    const resetMirrorToOfficial = () => {
        if (!downloadSpec) return;
        setRuntimeMirror(downloadSpec.id, "");
        setMirrorStored(false);
        setMirrorError(null);
        setMirrorInput(downloadSpec.urls[shown]);
    };

    // Run the confirmed assisted download: POST /api/runtime-download
    // and parse the SSE stream with a fetch reader (EventSource cannot
    // POST). Every terminal event lands in the `download` state.
    const runDownload = React.useCallback(async () => {
        setConfirmOpen(false);
        setDownload({phase: "running", received: 0, total: null});
        const controller = new AbortController();
        downloadAbortRef.current?.abort();
        downloadAbortRef.current = controller;
        try {
            const res = await fetch("/api/runtime-download", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({runtime: runtimeId, platform: shown, assisted: true}),
                signal: controller.signal,
            });
            if (!res.ok || !res.body) {
                const data = (await res.json().catch(() => ({}))) as {error?: string};
                setDownload({phase: "error", error: data.error ?? `HTTP ${res.status}`});
                return;
            }
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            for (;;) {
                const {done, value} = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, {stream: true});
                // SSE frames are separated by a blank line.
                const frames = buffer.split("\n\n");
                buffer = frames.pop() ?? "";
                for (const frame of frames) {
                    const line = frame.split("\n").find((l) => l.startsWith("data: "));
                    if (!line) continue;
                    try {
                        const event = JSON.parse(line.slice(6)) as DownloadEvent;
                        if (event.type === "start") {
                            setDownload({phase: "running", received: 0, total: null});
                        } else if (event.type === "progress") {
                            setDownload({
                                phase: "running",
                                received: event.received ?? 0,
                                total: event.total ?? null,
                            });
                        } else if (event.type === "done") {
                            setDownload({
                                phase: "done",
                                path: event.path ?? "",
                                bytes: event.bytes ?? 0,
                                manualStep: event.manualStep ?? "Install it yourself when ready.",
                            });
                        } else if (event.type === "error") {
                            setDownload({phase: "error", error: event.error ?? "The download failed."});
                        }
                    } catch {
                        /* a malformed frame — the next one is independent */
                    }
                }
            }
        } catch (err) {
            // The dialog closing mid-download aborts the stream — that is
            // a dismissal, not a failure worth an error phase.
            if ((err as Error)?.name === "AbortError") return;
            setDownload({phase: "error", error: (err as Error).message || "The download failed."});
        } finally {
            if (downloadAbortRef.current === controller) downloadAbortRef.current = null;
        }
    }, [runtimeId, shown]);

    // A human byte formatter for the progress line.
    const fmtBytes = (n: number): string => {
        if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
        if (n >= 1024) return `${Math.round(n / 1024)} KB`;
        return `${n} B`;
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[min(36rem,94vw)] gap-0 overflow-hidden p-0 sm:max-w-[min(36rem,94vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <TerminalSquare className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Install {plan?.label ?? runtimeLabel ?? "the missing runtime"}
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        {plan
                            ? plan.why
                            : "This file's language runtime was not found on this machine — install it once and the Run button works."}
                    </DialogDescription>
                </DialogHeader>

                {plan ? (
                    <div className="flex flex-col gap-4 px-5 py-4">
                        {/* The platform tabs — the detected platform first. */}
                        <div className="flex items-center gap-1.5" role="tablist" aria-label="Install command platforms">
                            {orderedPlatforms(platform).map((p) => (
                                <button
                                    key={p}
                                    type="button"
                                    role="tab"
                                    aria-selected={shown === p}
                                    onClick={() => setActivePlatform(p)}
                                    className={cn(
                                        "rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition-colors",
                                        shown === p
                                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                            : "border-border text-muted-foreground hover:bg-accent"
                                    )}
                                >
                                    {p === "windows" ? "Windows" : p === "macos" ? "macOS" : "Linux"}
                                </button>
                            ))}
                        </div>
                        {/* The command + its copy button. */}
                        <div className="flex items-stretch gap-2">
                            <pre className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-3.5 font-mono text-[12.5px] leading-relaxed">
                                {command}
                            </pre>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={copyCommand}
                                className="h-9 shrink-0 gap-1.5 px-3 text-[12px]"
                                aria-label="Copy the install command"
                            >
                                {copied ? <Check className="size-3.5"/> : <Copy className="size-3.5"/>}
                                {copied ? "Copied" : "Copy"}
                            </Button>
                        </div>
                        {/* The docs + recheck + opt-out row. */}
                        <div className="flex flex-wrap items-center gap-3">
                            <a
                                href={plan.docsUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                            >
                                Official download <ExternalLink className="size-3.5" aria-hidden="true"/>
                            </a>
                            {onRecheck && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={onRecheck}
                                    className="h-8 gap-1.5 px-2.5 text-[12px]"
                                >
                                    <RefreshCw className="size-3.5"/>
                                    I installed it — check again
                                </Button>
                            )}
                            {onDisablePrompts && (
                                <button
                                    type="button"
                                    onClick={onDisablePrompts}
                                    className="ml-auto text-[11.5px] text-muted-foreground underline-offset-2 hover:underline"
                                >
                                    Stop showing provisioning prompts
                                </button>
                            )}
                        </div>

                        {/* ── The OPT-IN assisted download tier. ── */}
                        <div className="rounded-xl border border-border/60 bg-muted/20 p-3.5">
                            <label className="flex cursor-pointer items-start gap-2.5">
                                <input
                                    type="checkbox"
                                    checked={assisted}
                                    onChange={toggleAssisted}
                                    className="mt-0.5 size-3.5 accent-emerald-600"
                                    aria-label="Enable assisted runtime downloads"
                                />
                                <span className="flex flex-col gap-0.5">
                                    <span className="text-[12.5px] font-medium">Assisted runtime downloads</span>
                                    <span className="text-[11px] leading-snug text-muted-foreground">
                                        Off by default. When on, this card can download the official installer for
                                        runtimes with a canonical artifact (Python, Node.js, Go) into the downloads
                                        folder — the IDE never runs it, and the copyable command above stays the
                                        primary path.
                                    </span>
                                </span>
                            </label>

                            {/* The Download for me affordance (gate ON + a spec + idle). */}
                            {assisted && downloadSpec && !download && (
                                <Button
                                    type="button"
                                    size="sm"
                                    className="mt-3 h-8 gap-1.5 px-3 text-[12px]"
                                    onClick={() => setConfirmOpen(true)}
                                >
                                    <Download className="size-3.5"/>
                                    Download for me ({shown === "windows" ? "Windows" : shown === "macos" ? "macOS" : "Linux"})
                                </Button>
                            )}
                            {/* The per-runtime DOWNLOAD MIRROR — a user-supplied
                                mirror for this runtime. The stored mirror's ORIGIN
                                substitutes the official host in the resolved URL the
                                confirmation names; the canonical URL stays the default;
                                the content-type + size caps are unchanged. */}
                            {assisted && downloadSpec && !download && (
                                <div className="mt-3 flex flex-col gap-1.5">
                                    <label
                                        htmlFor="runtime-mirror-input"
                                        className="text-[11px] font-medium"
                                    >
                                        Download mirror
                                    </label>
                                    <div className="flex items-stretch gap-1.5">
                                        <Input
                                            id="runtime-mirror-input"
                                            value={mirrorInput}
                                            onChange={(event) => {
                                                setMirrorInput(event.target.value);
                                                setMirrorError(null);
                                            }}
                                            placeholder={downloadSpec.urls[shown]}
                                            spellCheck={false}
                                            className="h-8 flex-1 rounded-lg border-border/60 bg-background/60 px-2.5 font-mono text-[11px]"
                                            title="User-supplied mirror, validated http/https, caps unchanged."
                                        />
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={applyMirror}
                                            className="h-8 shrink-0 px-2.5 text-[11.5px]"
                                        >
                                            Save
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={resetMirrorToOfficial}
                                            className="h-8 shrink-0 px-2.5 text-[11.5px]"
                                            title="Clear the stored mirror — the official canonical URL applies again"
                                        >
                                            Reset to official
                                        </Button>
                                    </div>
                                    {mirrorError && (
                                        <p className="text-[11px] text-red-600 dark:text-red-400" role="alert">
                                            {mirrorError}
                                        </p>
                                    )}
                                    {mirrorStored ? (
                                        <p className="break-all text-[10.5px] leading-snug text-muted-foreground">
                                            Mirror active — the resolved URL is <code className="rounded bg-muted px-1 py-0.5 font-mono">{downloadUrl}</code>. The mirror host replaces the official host; the artifact path, file name and the content-type + size caps stay official.
                                        </p>
                                    ) : (
                                        <p className="text-[10.5px] leading-snug text-muted-foreground">
                                            User-supplied mirror, validated http/https, caps unchanged. Leave the canonical URL to download from the official host.
                                        </p>
                                    )}
                                </div>
                            )}
                            {/* The live progress line. */}
                            {download?.phase === "running" && (
                                <div className="mt-3 flex flex-col gap-1.5">
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                        <div
                                            className="h-full rounded-full bg-emerald-500/80 transition-all"
                                            style={{
                                                width: download.total
                                                    ? `${Math.min(100, Math.round((download.received / download.total) * 100))}%`
                                                    : "35%",
                                            }}
                                        />
                                    </div>
                                    <span className="text-[11px] text-muted-foreground">
                                        Downloading {downloadFile} — {fmtBytes(download.received)}
                                        {download.total ? ` of ${fmtBytes(download.total)}` : " (size unknown)"}
                                    </span>
                                </div>
                            )}
                            {/* The honest completion note. */}
                            {download?.phase === "done" && (
                                <div className="mt-3 flex flex-col gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5">
                                    <span className="text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                                        Saved {fmtBytes(download.bytes)} — nothing was run.
                                    </span>
                                    <code className="break-all font-mono text-[10.5px] text-muted-foreground">
                                        {download.path}
                                    </code>
                                    <span className="text-[11px] leading-snug text-muted-foreground">
                                        {download.manualStep} Verify the file&apos;s checksum against the release page
                                        before installing if you want full supply-chain assurance.
                                    </span>
                                </div>
                            )}
                            {/* The honest failure note. */}
                            {download?.phase === "error" && (
                                <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-[11.5px] text-red-600 dark:text-red-400">
                                    {download.error}
                                </p>
                            )}
                        </div>

                        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                            After installing, press the re-check (or restart the app) — every runtime the
                            machine can see appears in Settings → Python → Other language runtimes, and the
                            Run button picks it up automatically.
                        </p>
                    </div>
                ) : (
                    /* The unknown-runtime fallback body. */
                    <div className="flex flex-col gap-3 px-5 py-4 text-[12.5px] text-muted-foreground">
                        <p>
                            The IDE could not map <code className="rounded bg-muted px-1.5 py-0.5 font-mono">{runtimeId}</code>{" "}
                            to an installer. The runtime&apos;s own download page and the machine&apos;s package
                            manager are the next step — after installing, the re-check below confirms it.
                        </p>
                        {onRecheck && (
                            <Button type="button" variant="outline" size="sm" onClick={onRecheck} className="w-fit gap-1.5 px-3 text-[12px]">
                                <RefreshCw className="size-3.5"/>
                                Check again
                            </Button>
                        )}
                    </div>
                )}
            </DialogContent>

            {/* The confirmation — names EXACTLY what will be downloaded
                and where it goes before anything touches the network. */}
            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <AlertDialogContent className="max-w-md">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2">
                            <Download className="size-4 text-emerald-600"/>
                            Download {downloadSpec?.label ?? "the runtime"}?
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="flex flex-col gap-2 text-[12px] leading-relaxed">
                                <span>
                                    The server will download the official {downloadSpec?.label} {downloadSpec?.version}{" "}
                                    artifact for your platform and save it — nothing is executed, nothing is
                                    installed silently.
                                </span>
                                <code className="break-all rounded bg-muted px-2 py-1.5 font-mono text-[10.5px]">
                                    {downloadUrl}
                                </code>
                                <span>
                                    It lands in the app&apos;s <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px]">downloads</code>{" "}
                                    folder next to your projects as{" "}
                                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px]">{downloadFile}</code>{" "}
                                    (hard-capped at 500 MB, content-type and size verified).
                                </span>
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void runDownload()}>
                            Download it
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Dialog>
    );
}
