"use client";

/**
 * /join — the thin remote-display guest page. This page NEVER imports
 * the IDE: a guest must not run a local instance of the project —
 * they receive the owner's actual running screen as frames inside a
 * draggable popup and send their input back (see JoinClient).
 */

import dynamic from "next/dynamic";
import {Monitor} from "lucide-react";

const JoinClient = dynamic(
    () => import("@/components/join-client").then((m) => m.JoinClient),
    {
        ssr: false,
        loading: () => (
            <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background text-foreground">
                <Monitor className="size-8 animate-pulse text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                <p className="text-xs text-muted-foreground" role="status">Loading the live-session guest…</p>
            </div>
        ),
    }
);

export default function JoinPage() {
    return <JoinClient/>;
}
