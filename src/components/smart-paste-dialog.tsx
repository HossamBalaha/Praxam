"use client";

import * as React from "react";
import {ClipboardPaste, FileSpreadsheet, Braces, Link2, Loader2, Quote, Send} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {detectPasteKind, smartPasteOffers, type SmartPasteOffer} from "@/lib/smart-paste";

/**
 * SmartPasteDialog — the context-aware paste surface. When a paste
 * lands in the Python editor carrying structured data (CSV, JSON) or
 * a reference URL, the page's capture-phase paste interceptor holds
 * the native paste and opens this dialog with the CONVERSION offers
 * (lib/smart-paste): CSV → a pd.DataFrame literal, JSON → a dict /
 * list literal, URL → a dated citation comment — or plain paste.
 * Also opened manually from Tools ▸ Code Analysis ▸ Smart Paste…
 * (it then reads the live clipboard, with a paste-in textarea as the
 * permission-free fallback).
 *
 * Insertion lands at the caret through the same
 * document.execCommand("insertText") path the extension-insert
 * watchdog uses — the editor's native undo stack stays intact.
 */

/** The icon of one offer kind. */
function offerIcon(id: string) {
    if (id === "dataframe") return FileSpreadsheet;
    if (id === "dict") return Braces;
    if (id === "citation") return Quote;
    return ClipboardPaste;
}

export function SmartPasteDialog({
    open,
    onOpenChange,
    /** The clipboard text to convert (the interceptor supplies it;
     *  manual opens start empty and read the clipboard / textarea). */
    initialText,
    /** Insert the chosen text at the editor caret. */
    onInsert,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialText?: string;
    onInsert: (text: string) => void;
}) {
    // The clipboard text being considered.
    const [text, setText] = React.useState(initialText ?? "");
    // Clipboard read state (manual opens only).
    const [reading, setReading] = React.useState(false);
    const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

    // Reset / hydrate on open.
    React.useEffect(() => {
        if (!open) return;
        setText(initialText ?? "");
        if (!initialText) {
            // Manual open: try the async clipboard API (a permission
            // prompt may appear; failure falls back to the textarea).
            setReading(true);
            navigator.clipboard
                .readText()
                .then((t) => {
                    if (t.trim()) setText(t);
                })
                .catch(() => {
                    /* permission denied — the textarea below is the path */
                })
                .finally(() => setReading(false));
        }
    }, [open, initialText]);

    const stats = React.useMemo(() => (text.trim() ? detectPasteKind(text) : null), [text]);
    const offers = React.useMemo(() => (text.trim() ? smartPasteOffers(text) : []), [text]);
    const [picked, setPicked] = React.useState<string | null>(null);

    // Reset the pick when the offers change.
    React.useEffect(() => {
        setPicked(offers.length > 0 ? offers[0]!.id : null);
    }, [offers]);

    const chosen: SmartPasteOffer | null = offers.find((o) => o.id === picked) ?? null;

    /** Insert the converted (or plain) text and close. */
    const apply = (converted: string) => {
        onInsert(converted);
        onOpenChange(false);
    };

    const kindLabel =
        stats?.kind === "csv"
            ? `CSV — ${stats.columns} columns × ${stats.rows} rows`
            : stats?.kind === "json-object"
                ? `JSON object — ${stats.rows} top-level keys`
                : stats?.kind === "json-array"
                    ? `JSON array — ${stats.rows} items`
                    : stats?.kind === "url"
                        ? "URL — a reference link"
                        : stats?.kind === "code"
                            ? "Code — paste as-is"
                            : "Plain text";

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[80vh] w-[min(60rem,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(60rem,96vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <ClipboardPaste className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Smart paste
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        The clipboard carries structured data — convert it to the literal your script
                        actually wants, or paste it plain. The conversion lands at the caret with the
                        editor&apos;s undo intact.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
                    {/* The source — detected kind + the raw clipboard
                        (editable textarea when no text arrived). */}
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-[12px]">
                            <span className="font-semibold">Detected:</span>
                            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-400">
                                {stats ? kindLabel : reading ? "reading the clipboard…" : "nothing yet"}
                            </span>
                            {reading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true"/>}
                        </div>
                        {(!text || !stats) ? (
                            <textarea
                                ref={textareaRef}
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                                placeholder="Paste the clipboard here (Ctrl+V) — a CSV block, a JSON reply, a URL…"
                                aria-label="Paste the clipboard contents to convert"
                                className="min-h-28 rounded-xl border border-border bg-background p-3 font-mono text-[12px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                            />
                        ) : (
                            <details className="rounded-xl border border-border/60 bg-muted/20">
                                <summary className="cursor-pointer list-none px-3 py-2 text-[11.5px] font-medium text-muted-foreground [&::-webkit-details-marker]:hidden">
                                    The raw clipboard ({stats.chars.toLocaleString()} characters)
                                </summary>
                                <pre className="max-h-32 overflow-auto border-t border-border/40 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
                                    {text.slice(0, 2000)}
                                </pre>
                            </details>
                        )}
                    </div>

                    {/* The offers — one card per conversion. */}
                    {offers.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Convert to
                            </span>
                            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Smart paste conversions">
                                {offers.map((offer) => {
                                    const Icon = offerIcon(offer.id);
                                    const active = picked === offer.id;
                                    return (
                                        <button
                                            key={offer.id}
                                            type="button"
                                            role="radio"
                                            aria-checked={active}
                                            onClick={() => setPicked(offer.id)}
                                            className={cn(
                                                "flex flex-col gap-1 rounded-xl border p-3 text-left transition-colors",
                                                active
                                                    ? "border-emerald-500/50 bg-emerald-500/10"
                                                    : "border-border/60 bg-card hover:bg-muted/40"
                                            )}
                                        >
                                            <span className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                                                <Icon className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                                {offer.label}
                                            </span>
                                            <span className="text-[11px] leading-snug text-muted-foreground">{offer.detail}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* The conversion preview. */}
                    {chosen && (
                        <div className="flex min-h-0 flex-col gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Preview — lands at the caret
                            </span>
                            <pre className="max-h-52 overflow-auto rounded-xl border border-border/60 bg-muted/20 p-3 font-mono text-[11.5px] leading-relaxed">
                                {chosen.converted}
                            </pre>
                        </div>
                    )}
                </div>

                {/* The action bar: convert / plain paste / cancel. */}
                <div className="flex flex-wrap items-center gap-2 border-t border-border/60 bg-muted/30 px-5 py-3">
                    <Button
                        size="sm"
                        className="gap-1.5"
                        disabled={!chosen}
                        onClick={() => chosen && apply(chosen.converted)}
                    >
                        <Send className="size-3.5" aria-hidden="true"/>
                        Insert {chosen ? chosen.label.toLowerCase() : "…"}
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        disabled={!text.trim()}
                        onClick={() => apply(text)}
                        title="Paste the clipboard exactly as it is"
                    >
                        <ClipboardPaste className="size-3.5" aria-hidden="true"/>
                        Paste as-is
                    </Button>
                    {stats?.kind === "url" && (
                        <a
                            href={text.trim()}
                            target="_blank"
                            rel="noreferrer"
                            className="ml-auto inline-flex items-center gap-1 text-[11.5px] font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                        >
                            <Link2 className="size-3" aria-hidden="true"/>
                            open the link
                        </a>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
