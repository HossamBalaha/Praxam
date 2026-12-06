"use client";

import * as React from "react";
import {Check, Copy, ExternalLink, RefreshCw, TerminalSquare} from "lucide-react";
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
    detectPlatform,
    orderedPlatforms,
    planForRuntime,
    type ProvisionPlan,
    type ProvisionPlatform,
} from "@/lib/runtime-provision";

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
 * The IDE never installs anything by itself: the card arms the user
 * with the exact command (no manual terminal archaeology), and
 * re-checking after the install confirms the runtime appeared.
 */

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

    // Detect the platform on the client (the dialog is ssr:false).
    React.useEffect(() => {
        const p = detectPlatform(navigator.userAgent);
        setPlatform(p);
        setActivePlatform(p);
    }, []);

    // The plan (null when the runtime id is unknown — the fallback body).
    const plan: ProvisionPlan | null = planForRuntime(runtimeId);
    const shown = activePlatform ?? platform;
    const command = plan ? plan.commands[shown] : "";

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
        </Dialog>
    );
}
