"use client";

import * as React from "react";
import {Check, ChevronDown, ChevronRight, Copy, ExternalLink, Link2, QrCode, Server, WifiOff} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {encodeQr, qrMaxTextLength, qrToSvg} from "@/lib/qr";

/**
 * SnapshotShareDialog — the IDE-styled share sheet for a "Publish
 * Snapshot" link (File ▸ Publish Snapshot).
 *
 * The share surface, in reading order:
 *   • THE SHARE LINK — the SHORT link when the server could store the
 *     snapshot (bitly-style: <origin>/s/<code>, a handful of readable
 *     characters, one-click copy, opens in a new tab), otherwise the
 *     full self-contained link takes the primary slot;
 *   • WHERE IT RUNS — the link's origin spelled out ("opens the IDE
 *     served from http://192.168.1.5:3333"), because a short link
 *     without its destination is a mystery box;
 *   • THE QR — built from the SHORT link (a ~30-character link is a
 *     small, dense, instantly scannable code; the old full-link QR
 *     was beyond every code's capacity, so it simply never rendered).
 *     When only the long link exists, the QR tries it and says so
 *     honestly when even the largest code cannot carry it;
 *   • THE OFFLINE LINK — the full self-contained form (the whole
 *     workspace inside the URL hash), collapsed but selectable, for
 *     sharing when no Praxam server is reachable;
 *   • the payload stats — file count, byte size, and how much
 *     shorter the shipped form is than plain base64.
 */

/** A link this long (chars) still fits the encoder's highest supported
 * version (40, ECC L, byte mode ≈ 2,953 bytes) — read from the encoder
 * itself (qrMaxTextLength) so the ceiling can never drift from the
 * tables. Anything longer is caught by the encoder's own capacity guard
 * and renders the honest note. */
const QR_MAX_CHARS = qrMaxTextLength("L");

/** The QR's on-screen size — scaled with the code's module count so
 * dense large-payload codes stay scannable, floored at a comfortable
 * minimum (a short-link code is small but never tiny) and capped at
 * the modal's content width. */
function qrDisplayPx(size: number): number {
    // The rendered box includes the 2-module quiet margin on both sides.
    const totalModules = size + 4;
    return Math.round(Math.min(384, Math.max(224, totalModules * 2.4)));
}

/** Human byte size for the stats line. */
function humanBytes(n: number): string {
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** The link's origin (scheme + host) — the "where it runs" answer. */
function originOf(url: string): string {
    try {
        return new URL(url).origin;
    } catch {
        return "";
    }
}

export function SnapshotShareDialog({
    open,
    onOpenChange,
    url,
    shortUrl,
    fileCount,
    totalBytes,
    plainLength,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The full self-contained share URL (compressed when the codec won). */
    url: string;
    /** The server-backed SHORT link (<origin>/s/<code>) — null when the
     * snapshot could not be stored (static hosting, offline server). */
    shortUrl: string | null;
    /** How many files the snapshot carries. */
    fileCount: number;
    /** The snapshot's total content size in bytes. */
    totalBytes: number;
    /** The PLAIN (uncompressed) link length — for the savings line. */
    plainLength: number;
}) {
    // The link that takes the primary slot: the short one whenever it
    // exists — that is the whole point of the share sheet.
    const primaryUrl = shortUrl ?? url;
    // Whether the copy button just copied (drives the check feedback).
    const [copied, setCopied] = React.useState(false);
    // The QR SVG (null while building / when the link is too long).
    const [qrSvg, setQrSvg] = React.useState<string | null>(null);
    // The QR's rendered module count — drives the adaptive display size.
    const [qrSize, setQrSize] = React.useState(0);
    // The QR's display box (scales with the code's density) — applied as
    // inline CSS so the pure-encoder SVG scales without a re-render.
    const qrPx = qrDisplayPx(qrSize);
    // The scrollable full-link <pre> element (for the select-all fallback).
    const linkBoxRef = React.useRef<HTMLPreElement | null>(null);
    // Whether the offline (full) link section is expanded.
    const [offlineOpen, setOfflineOpen] = React.useState(false);
    // The origin the link opens — the "where does this run" line.
    const origin = originOf(primaryUrl);

    // Reset the transient state every time the dialog opens with a new link.
    React.useEffect(() => {
        if (!open) {
            return;
        }
        setCopied(false);
        setQrSvg(null);
        setQrSize(0);
        setOfflineOpen(false);
    }, [open, url, shortUrl]);

    // Build the QR from the PRIMARY link — the short link fits a small,
    // dense, instantly scannable code; the long self-contained link is
    // the only case that can exceed even the largest code's capacity
    // (pure encoder, module booleans only — see lib/qr.ts; nothing
    // user-authored enters the SVG markup).
    React.useEffect(() => {
        if (!open || primaryUrl.length > QR_MAX_CHARS) {
            setQrSvg(null);
            setQrSize(0);
            return;
        }
        try {
            const result = encodeQr(primaryUrl, {level: "L"});
            setQrSvg(qrToSvg(result, {margin: 2, cellSize: 3}));
            setQrSize(result.size);
        } catch {
            // The encoder's own limits (e.g. capacity) — no code, no crash.
            setQrSvg(null);
            setQrSize(0);
        }
    }, [open, primaryUrl]);

    // Copy the primary link, with a text-selection fallback when the
    // clipboard API is blocked (sandboxed iframes, http contexts).
    const copyLink = async () => {
        try {
            await navigator.clipboard.writeText(primaryUrl);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2400);
        } catch {
            const range = document.createRange();
            const node = linkBoxRef.current;
            if (node) {
                range.selectNodeContents(node);
                const selection = window.getSelection();
                selection?.removeAllRanges();
                selection?.addRange(range);
            }
        }
    };

    // The savings line — how much shorter the shipped form is than the
    // plain base64 one (the compressed codec picks the shorter form).
    const savedPercent =
        plainLength > url.length
            ? Math.round((1 - url.length / plainLength) * 100)
            : 0;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] w-[min(44rem,94vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(44rem,94vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Link2 className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Snapshot link ready
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        Anyone opening this link gets the workspace preloaded — files, contents and
                        all. No account, no cloud: it runs from this Praxam server.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
                    {/* The stats strip. */}
                    <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                        <span className="rounded-md border border-border/60 bg-muted/30 px-2 py-1 font-mono">
                            {fileCount} file{fileCount === 1 ? "" : "s"}
                        </span>
                        <span className="rounded-md border border-border/60 bg-muted/30 px-2 py-1 font-mono">
                            {humanBytes(totalBytes)}
                        </span>
                        {savedPercent >= 5 && (
                            <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-mono text-emerald-600 dark:text-emerald-400">
                                {savedPercent}% shorter than plain base64
                            </span>
                        )}
                    </div>

                    {/* THE SHARE LINK — the short link when there is one. */}
                    <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {shortUrl ? "Share link (short)" : "Share link"}
                        </span>
                        <div className="flex flex-wrap items-stretch gap-2">
                            <code
                                ref={linkBoxRef}
                                tabIndex={0}
                                className="min-w-0 flex-1 break-all rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 font-mono text-[13px] font-medium text-foreground"
                                aria-label="The snapshot share link"
                            >
                                {primaryUrl}
                            </code>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                            <Button
                                type="button"
                                className="h-9 gap-1.5 px-4 text-[12.5px]"
                                onClick={() => void copyLink()}
                            >
                                {copied ? (
                                    <Check className="size-4 text-emerald-500" aria-hidden="true"/>
                                ) : (
                                    <Copy className="size-4" aria-hidden="true"/>
                                )}
                                {copied ? "Copied" : "Copy the link"}
                            </Button>
                            <a
                                href={primaryUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3.5 text-[12.5px] font-medium transition-colors hover:bg-accent"
                            >
                                <ExternalLink className="size-4" aria-hidden="true"/>
                                Open in a new tab
                            </a>
                        </div>
                    </div>

                    {/* WHERE IT RUNS — the destination spelled out. */}
                    {origin && (
                        <div className="flex items-start gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
                            <Server className="mt-0.5 size-3.5 shrink-0 text-icon-info dark:text-icon-info" aria-hidden="true"/>
                            <span>
                                Runs at <span className="font-mono text-foreground">{origin}</span> —{" "}
                                {shortUrl ? (
                                    <>
                                        the short link is served by <strong className="text-foreground">this machine's Praxam
                                        server</strong>; keep Praxam running for the link to stay live. The
                                        offline link below works without it.
                                    </>
                                ) : (
                                    <>
                                        the whole workspace travels <strong className="text-foreground">inside the link
                                        itself</strong>, so it opens on any Praxam copy — server or not.
                                    </>
                                )}
                            </span>
                        </div>
                    )}

                    {/* The QR — the run-this-link-on-your-phone affordance,
                        built from the SHORT link (a small, dense code); the
                        full self-contained link only when it fits a code. */}
                    <div className="flex flex-col gap-1.5">
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <QrCode className="size-3.5" aria-hidden="true"/>
                            Scan to open on a phone or tablet
                        </span>
                        {qrSvg ? (
                            <div className="flex flex-wrap items-center gap-4">
                                <div
                                    className="w-fit shrink-0 rounded-xl border border-border/60 bg-white p-3 [&_svg]:h-full [&_svg]:w-full"
                                    aria-label="A QR code that opens this snapshot link"
                                    role="img"
                                    // The SVG comes from the pure QR encoder (lib/qr.ts) —
                                    // module booleans and numeric dimensions only, no
                                    // user-authored markup ever enters the string.
                                    dangerouslySetInnerHTML={{__html: qrSvg}}
                                    style={{width: qrPx, height: qrPx}}
                                />
                                <p className="max-w-64 text-[11.5px] leading-relaxed text-muted-foreground">
                                    Point a phone camera at the code — the workspace opens in its
                                    browser, files and all. {shortUrl ? "The phone needs to reach the server above (same Wi-Fi or network)." : "The code carries the entire workspace inside it."}
                                </p>
                            </div>
                        ) : (
                            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                                This snapshot has no short link (the server could not store it) and the
                                full link is too large for a scannable QR code — copy the link above
                                instead.
                            </p>
                        )}
                    </div>

                    {/* THE OFFLINE LINK — the full self-contained form. */}
                    <div className="flex flex-col gap-1.5">
                        <button
                            type="button"
                            onClick={() => setOfflineOpen((v) => !v)}
                            aria-expanded={offlineOpen}
                            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground transition-colors hover:text-foreground"
                        >
                            {offlineOpen ? (
                                <ChevronDown className="size-3.5" aria-hidden="true"/>
                            ) : (
                                <ChevronRight className="size-3.5" aria-hidden="true"/>
                            )}
                            <WifiOff className="size-3.5" aria-hidden="true"/>
                            Offline link — works without the server ({url.length.toLocaleString()} chars)
                        </button>
                        {offlineOpen && (
                            <pre
                                tabIndex={0}
                                className="max-h-32 overflow-y-auto whitespace-pre-wrap break-all rounded-xl border border-border/60 bg-muted/10 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-muted-foreground select-all"
                                aria-label="The full self-contained snapshot share URL"
                            >
                                {url}
                            </pre>
                        )}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
