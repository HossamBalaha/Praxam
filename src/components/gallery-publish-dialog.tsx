"use client";

import * as React from "react";
import {CheckSquare, Download, Globe, Loader2, Square} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";

/**
 * GalleryPublishDialog — ONE-CLICK STATIC PUBLISH from the File menu:
 * bundle the current project (or the picked subset of its files) into
 * a single self-contained, syntax-highlighted, read-only gallery page
 * — no server, no git knowledge, no account: the downloaded .html IS
 * the publication, and it renders offline forever.
 *
 * The dialog lists the folder's files with checkboxes (text + code
 * files pre-checked; images join automatically as embedded figures),
 * publishes through /api/publish/gallery, downloads the page, and
 * offers a same-tab preview through a blob URL.
 */

/** One pickable file of the folder. */
export interface GalleryFileRef {
    /** The file slug. */
    slug: string;
    /** The display name. */
    name: string;
    /** True when pre-checked (text/code kinds). */
    texty: boolean;
}

export function GalleryPublishDialog({
    open,
    onOpenChange,
    folder,
    folderName,
    files,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The folder slug to publish. */
    folder: string;
    /** The folder's display name. */
    folderName: string;
    /** The folder's files (text/code files are pre-checked). */
    files: GalleryFileRef[];
}) {
    // The checked set (slugs).
    const [checked, setChecked] = React.useState<Set<string>>(new Set());
    // The publish state.
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [doneName, setDoneName] = React.useState<string | null>(null);
    const previewRef = React.useRef<string | null>(null);

    // Re-seed the checks every open.
    React.useEffect(() => {
        if (!open) return;
        setChecked(new Set(files.filter((f) => f.texty).map((f) => f.slug)));
        setError(null);
        setDoneName(null);
    }, [open, files]);

    // Clean up any blob preview URL on close/unmount.
    React.useEffect(
        () => () => {
            if (previewRef.current) URL.revokeObjectURL(previewRef.current);
        },
        []
    );

    // Publish: build the page, download it, keep the preview URL.
    const publish = async () => {
        setBusy(true);
        setError(null);
        try {
            const res = await fetch("/api/publish/gallery", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({folder, files: [...checked]}),
            });
            const json = (await res.json()) as {ok?: boolean; html?: string; filename?: string; error?: string};
            if (!res.ok || json.ok !== true || !json.html) {
                throw new Error(json.error ?? `HTTP ${res.status}`);
            }
            // Download the page.
            const blob = new Blob([json.html], {type: "text/html"});
            const url = URL.createObjectURL(blob);
            if (previewRef.current) URL.revokeObjectURL(previewRef.current);
            previewRef.current = url;
            const a = document.createElement("a");
            a.href = url;
            a.download = json.filename ?? "praxam-gallery.html";
            a.click();
            setDoneName(json.filename ?? "praxam-gallery.html");
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setBusy(false);
        }
    };

    const textyFiles = files.filter((f) => f.texty);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] w-[min(38rem,94vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(38rem,94vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Globe className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Publish a static gallery
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        {folderName || "This project"} becomes ONE self-contained, read-only HTML page —
                        syntax-highlighted code, embedded figures, zero server. No git, no account.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
                    {/* The file checklist. */}
                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Files ({checked.size} selected)
                            </span>
                            <div className="flex items-center gap-2 text-[11px]">
                                <button
                                    type="button"
                                    className="text-muted-foreground underline-offset-2 hover:underline"
                                    onClick={() => setChecked(new Set(textyFiles.map((f) => f.slug)))}
                                >
                                    All code
                                </button>
                                <button
                                    type="button"
                                    className="text-muted-foreground underline-offset-2 hover:underline"
                                    onClick={() => setChecked(new Set())}
                                >
                                    None
                                </button>
                            </div>
                        </div>
                        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-xl border border-border/60 bg-muted/10 p-1.5" role="group" aria-label="Pick the files to publish">
                            {textyFiles.length === 0 ? (
                                <p className="p-3 text-center text-[12px] text-muted-foreground">
                                    No publishable text files in this folder.
                                </p>
                            ) : (
                                textyFiles.map((f) => {
                                    const on = checked.has(f.slug);
                                    return (
                                        <button
                                            key={f.slug}
                                            type="button"
                                            role="checkbox"
                                            aria-checked={on}
                                            onClick={() =>
                                                setChecked((prev) => {
                                                    const next = new Set(prev);
                                                    if (on) next.delete(f.slug);
                                                    else next.add(f.slug);
                                                    return next;
                                                })
                                            }
                                            className={cn(
                                                "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors",
                                                on ? "bg-emerald-500/10" : "hover:bg-accent"
                                            )}
                                        >
                                            {on ? (
                                                <CheckSquare className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                            ) : (
                                                <Square className="size-4 shrink-0 text-muted-foreground" aria-hidden="true"/>
                                            )}
                                            <span className="truncate font-mono text-[12px]">{f.name}</span>
                                        </button>
                                    );
                                })
                            )}
                        </div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                            Images in the folder (the captured figures) embed automatically — every
                            selected file and figure lands inside the single page.
                        </p>
                    </div>

                    {/* The error, if any. */}
                    {error && (
                        <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-600 dark:text-red-400">
                            {error}
                        </p>
                    )}

                    {/* The publish row. */}
                    <div className="flex flex-wrap items-center gap-2.5">
                        <Button
                            type="button"
                            className="h-9 gap-1.5 px-4 text-[12.5px]"
                            disabled={busy || checked.size === 0}
                            onClick={() => void publish()}
                        >
                            {busy ? <Loader2 className="size-4 animate-spin"/> : <Download className="size-4"/>}
                            {busy ? "Publishing…" : "Publish the gallery page"}
                        </Button>
                        {doneName && previewRef.current && (
                            <a
                                href={previewRef.current}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[12.5px] font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                            >
                                Preview {doneName} in a new tab →
                            </a>
                        )}
                        {doneName && (
                            <span className="text-[11.5px] text-muted-foreground">
                                Downloaded — the file renders offline, forever.
                            </span>
                        )}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
