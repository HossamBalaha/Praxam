"use client";

/**
 * SupportDialog — Help ▸ "Support The Project ☕": the coffee-QR
 * dialog. The Buy Me A Coffee link has lived in the README badge and
 * the Help menu for a while; the QR (scanned straight from the dialog
 * on a phone) makes it a two-second act — Praxam stays free (CC
 * BY-NC-4.0), support is always optional.
 *
 * Self-contained: opens on the "praxam:open-support" window event, so
 * any surface (menu bar, footer links) can raise it without prop
 * plumbing. The QR asset ships at public/support/qr-code.png.
 */

import * as React from "react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Coffee, ExternalLink} from "lucide-react";

const SUPPORT_URL = "https://www.buymeacoffee.com/hossammbalaha";

export function SupportDialog() {
    const [open, setOpen] = React.useState(false);

    React.useEffect(() => {
        const onOpen = () => setOpen(true);
        window.addEventListener("praxam:open-support", onOpen);
        return () => window.removeEventListener("praxam:open-support", onOpen);
    }, []);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            {/* AUTO-FIT WIDTH — the fixed sm:max-w-sm could clip the QR row
                (QR + text column) on narrow viewports, forcing horizontal
                squeeze/scroll ("auto fit horizontally the Support the
                project ☕ modal in the help"). The dialog now measures its
                content: min floor 360px, cap 420px, and the row WRAPS below
                the QR instead of clipping on the narrow side. */}
            <DialogContent className="sm:max-w-[420px] w-[min(420px,calc(100vw-3rem))] min-w-[360px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Coffee className="size-5 text-amber-600 dark:text-amber-400" aria-hidden="true"/>
                        Support the project ☕
                    </DialogTitle>
                    <DialogDescription>
                        Praxam is free and stays free (CC BY-NC 4.0). If it helps you, an optional coffee is
                        the two-second way to say thanks — never required.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-muted/20 p-3">
                    {/* The author-supplied coffee QR — scan it with a phone camera. */}
                    <img
                        src="/public/support/qr-code.png"
                        alt="A QR code that opens the Buy Me A Coffee page for the author"
                        width={112}
                        height={112}
                        className="size-28 shrink-0 rounded-md bg-white object-contain p-1"
                        draggable={false}
                    />
                    <div className="min-w-0 flex-1 grid gap-2">
                        <p className="text-xs leading-relaxed text-muted-foreground">
                            Point a phone camera at the QR — it opens the support page directly.
                        </p>
                        <code className="block truncate rounded bg-muted/60 px-1.5 py-0.5 text-[10.5px]">
                            buymeacoffee.com/hossammbalaha
                        </code>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="w-fit gap-1.5"
                            onClick={() => window.open(SUPPORT_URL, "_blank", "noopener,noreferrer")}
                        >
                            <ExternalLink className="size-3.5" aria-hidden="true"/>
                            Open the support page
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
