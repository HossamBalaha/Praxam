"use client";

import * as React from "react";
import {Braces, Check, Copy, Loader2, Square} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";

/**
 * NodeDebugDialog — the EXPERIMENTAL "Debug With Node" launcher's
 * companion (/api/debug/node POSTs {action:"start"} spawn
 * `node --inspect-brk=0 <file>`; this dialog shows the result).
 *
 * The IDE itself speaks NO CDP protocol — the dialog hands the user
 * everything needed to attach a real debugger:
 *   ▸ the inspector WebSocket URL (selectable + Copy);
 *   ▸ the guidance text: chrome://inspect in Chrome/Edge → "Open
 *     dedicated DevTools for Node", or any CDP client pointed at the
 *     WebSocket URL;
 *   ▸ a Stop button (POST {action:"stop"} — kills the node process
 *     tree) and a status poll while open so "running" stays honest
 *     after the script finishes or DevTools disconnects it.
 */

export function NodeDebugDialog({
    open,
    onOpenChange,
    wsUrl,
    pid,
    file,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The inspector WebSocket URL the launcher captured. */
    wsUrl: string;
    /** The node process id (informational). */
    pid: number | null;
    /** The launched file's display name. */
    file: string;
}) {
    const [copied, setCopied] = React.useState(false);
    const [running, setRunning] = React.useState(true);
    const [stopping, setStopping] = React.useState(false);

    // Poll the launcher's status while open — the node process can exit
    // on its own (script finished after a DevTools session, crash), and
    // the Stop button should reflect that without a manual refresh.
    React.useEffect(() => {
        if (!open) return;
        setRunning(true);
        let cancelled = false;
        const pull = async () => {
            try {
                const res = await fetch("/api/debug/node", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({action: "status"}),
                });
                const data = (await res.json()) as {running?: boolean};
                if (!cancelled) setRunning(!!data.running);
            } catch {
                /* offline — keep the last known state */
            }
        };
        void pull();
        const timer = setInterval(pull, 2500);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [open]);

    // Reset the copied flash when the dialog reopens.
    React.useEffect(() => {
        if (open) setCopied(false);
    }, [open]);

    const copyWsUrl = async () => {
        try {
            await navigator.clipboard.writeText(wsUrl);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            /* clipboard blocked — the URL stays selectable */
        }
    };

    const stopSession = async () => {
        setStopping(true);
        try {
            await fetch("/api/debug/node", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "stop"}),
            });
            setRunning(false);
        } catch {
            /* the next status poll sorts it out */
        } finally {
            setStopping(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[min(34rem,94vw)] gap-0 overflow-hidden p-0 sm:max-w-[min(34rem,94vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Braces className="size-4.5 text-amber-500" aria-hidden="true"/>
                        Node inspector listening
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        {file} is paused on its first line under{" "}
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">node --inspect-brk</code>
                        {pid !== null ? <> (pid {pid})</> : null} — attach a debugger to begin.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-4 px-5 py-4">
                    {/* The inspector WebSocket URL + its copy button. */}
                    <div className="flex items-stretch gap-2">
                        <input
                            readOnly
                            value={wsUrl}
                            aria-label="Inspector WebSocket URL"
                            onFocus={(e) => e.currentTarget.select()}
                            className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-3.5 font-mono text-[12.5px] leading-relaxed text-foreground"
                        />
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void copyWsUrl()}
                            className="h-9 shrink-0 gap-1.5 px-3 text-[12px]"
                            aria-label="Copy the inspector WebSocket URL"
                        >
                            {copied ? <Check className="size-3.5"/> : <Copy className="size-3.5"/>}
                            {copied ? "Copied" : "Copy"}
                        </Button>
                    </div>

                    {/* The attach guidance. */}
                    <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                        Open <code className="rounded bg-muted px-1.5 py-0.5 font-mono">chrome://inspect</code> in
                        Chrome/Edge and use &quot;Open dedicated DevTools for Node&quot;, or connect any CDP client
                        to this WebSocket URL.
                    </p>

                    {/* Live state + Stop. */}
                    <div className="flex items-center gap-2 text-[11.5px]">
                        {running ? (
                            <>
                                <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                                    <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true"/>
                                    inspector running
                                </span>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void stopSession()}
                                    disabled={stopping}
                                    className="ml-auto h-8 gap-1.5 px-2.5 text-[12px] text-red-600 hover:text-red-500 dark:text-red-400"
                                    title="Kill the node process and its process tree"
                                >
                                    {stopping ? <Loader2 className="size-3.5 animate-spin"/> : <Square className="size-3.5"/>}
                                    Stop
                                </Button>
                            </>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                                <span className="size-1.5 rounded-full bg-muted-foreground/50" aria-hidden="true"/>
                                session ended
                            </span>
                        )}
                    </div>
                </div>

                <DialogFooter className="border-t border-border/60 px-5 py-3">
                    <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}
                            className="h-8 px-3 text-[12px]">
                        Close
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
