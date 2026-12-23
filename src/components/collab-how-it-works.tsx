"use client";

import * as React from "react";
import {GraduationCap, Monitor, ShieldCheck, Users} from "lucide-react";

import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";

/** The Collaborate ▸ How It Works… tutor — a step-by-step walkthrough of
 *  the REMOTE-DISPLAY live sessions in the same teaching style as the
 *  Plugin Tutor: what a session IS (a streamed view of the owner's
 *  running application), how hosting and joining work, what the two
 *  interaction modes mean for the popups' viewports, the input model,
 *  and the privacy contract. Pure static content — no session state. */
export function CollabHowItWorks({open, onOpenChange}: {open: boolean; onOpenChange: (v: boolean) => void}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <GraduationCap className="size-4 text-emerald-500"/>
                        How live sessions work — the tutor
                    </DialogTitle>
                    <DialogDescription>
                        The remote-desktop-style collaboration, step by step — the guest watches your actual
                        running screen, not a copy of the app.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 text-sm leading-relaxed">
                    <section className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">1 · What a session is</h3>
                        <p>
                            A live session is a room on your own Praxam server: a short room code (the meeting point),
                            a door password, and up to 16 participants (you choose the cap, 2–16). One of you — the
                            owner — hosts; everyone else joins as a guest. The guest does <strong>not</strong> run a
                            local copy of the project at all: their whole world is a thin <code>/join</code> page that
                            opens a draggable popup, and that popup displays <strong>your actually running
                            application</strong> as a live stream of frames. Frames and guest input travel
                            AES-GCM encrypted between the participants; the relay runs inside your own app.
                        </p>
                    </section>

                    <section className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">2 · Hosting (the owner)</h3>
                        <p>
                            <strong>Collaborate ▸ Create Session…</strong> opens the dialog: a fresh room code, the door
                            password (the room code itself, or your own), the participant cap, the interaction mode,
                            and the invite link + QR. Press Start and the floating session bar appears — your screen
                            is live. The engine captures the app on every visual change by default (<strong>DOM
                            frames</strong> — vector-sharp, zero traffic while idle); the session card can switch to
                            <strong> Screen video</strong> (a live WebRTC screen capture of the app window, the
                            smoothest tier — the desktop build auto-picks its own window, a plain browser asks once).
                        </p>
                    </section>

                    <section className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">3 · Joining (the guests)</h3>
                        <p>
                            Guests open the invite link (or scan the QR — it opens <code>/join?collab=…</code> on a
                            phone with no install) or paste the code in <strong>Collaborate ▸ Join Session…</strong>.
                            The join page knocks on the door and diagnoses everything honestly before connecting:
                            waiting for the host, wrong password, session full (N of M), or an unreachable server each
                            get their own card. Once in, the guest&rsquo;s draggable popup renders the owner&rsquo;s
                            live screen — drag it, resize it, minimize it, maximize it; its geometry is remembered per
                            room. Every connected guest gets their own independent popup.
                        </p>
                    </section>

                    <section className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <Monitor className="size-3.5 text-icon-info"/>
                            4 · The remote display — frames in, input back
                        </h3>
                        <ul className="list-disc pl-5 space-y-1">
                            <li>
                                <strong>View transfer</strong> — the owner&rsquo;s running application is captured
                                continuously and streamed to every popup. The guest is literally looking at the
                                owner&rsquo;s screen: menus open, files load, runs stream — whatever the owner&rsquo;s
                                app is doing right now.
                            </li>
                            <li>
                                <strong>Input mapping + injection</strong> — when the guest clicks, scrolls or types
                                inside the popup, the coordinates are mapped from the popup&rsquo;s viewport into the
                                frame&rsquo;s coordinate space, relayed to the owner, and injected straight into the
                                owner&rsquo;s live DOM. The owner&rsquo;s app processes the action for real, and the
                                next frames carry the visual change back to every popup. The owner sees each acting
                                guest as a colored ghost cursor over their own screen (switchable in Settings).
                            </li>
                            <li>
                                <strong>The owner&rsquo;s cursor is in the stream</strong> — every frame carries the
                                owner&rsquo;s pointer position, so the popup paints the owner&rsquo;s cursor moving in
                                real time.
                            </li>
                        </ul>
                    </section>

                    <section className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">5 · The two interaction modes</h3>
                        <ul className="list-disc pl-5 space-y-1">
                            <li>
                                <strong>Mirror mode (broadcast)</strong> — every guest sees the exact same stream of
                                frames, and the popups share one zoom level: any participant&rsquo;s action executes on
                                the owner&rsquo;s machine and the updated frames reach everyone simultaneously.
                            </li>
                            <li>
                                <strong>Individual mode (independent viewports)</strong> — still the same underlying
                                owner screen, but each guest&rsquo;s popup has its own independent viewport controls:
                                zoom (Ctrl+wheel or the buttons), pan (the Pan tool, or a zoomed-in drag), fit — all
                                local to that one popup. Actions still execute on the owner; viewport adjustments
                                only affect the guest&rsquo;s own view.
                            </li>
                        </ul>
                        <p className="text-xs text-muted-foreground">
                            The host owns the mode (set at creation, switchable live from the session card — every
                            popup&rsquo;s badge follows instantly). Guest input executes on the owner in BOTH modes;
                            scrolling the owner&rsquo;s actual app is an input in both modes — the Pan tool is the
                            viewport-only scroll.
                        </p>
                    </section>

                    <section className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <ShieldCheck className="size-3.5 text-emerald-500"/>
                            6 · Privacy, permissions and ending it
                    </h3>
                        <ul className="list-disc pl-5 space-y-1">
                            <li>The relay is your own server: local sessions stay on your machine / LAN; external guests need a tunnel or reverse proxy you configure.</li>
                            <li><strong>Public links need a reachable address.</strong> An invite built from <code>localhost</code> or <code>127.0.0.1</code> only works on the host's own machine; a raw public IP usually needs a firewall rule and router port-forward. A tunnel (cloudflared, ngrok, Tailscale, Caddy) is the reliable path — set it in Settings ▸ Collaboration ▸ External host URL, and the Create Session dialog warns while it is empty.</li>
                            <li>Guest permission: hosts can run sessions read-only (guests watch — their input is refused at the door and the popup shows a view-only badge) or edit (guests drive) — per host, in Settings.</li>
                            <li>Frames + input are sealed with the room&rsquo;s per-session key; the relay only ever sees encrypted blobs.</li>
                            <li>Passwords can auto-rotate on a schedule, reconnects never evict anyone, and empty rooms are forgotten after ten minutes.</li>
                            <li><strong>Collaborate ▸ End Session</strong> disconnects every guest at once; closing the tab does the same.</li>
                        </ul>
                    </section>

                    <p className="text-xs text-muted-foreground border-t pt-3">
                        Ready? Open <strong>Collaborate ▸ Create Session…</strong> here, then open the invite link in
                        another browser profile (or a phone — scan the QR) and watch your own screen appear in their
                        popup; click inside it and watch the ghost cursor act on yours.
                    </p>
                </div>

                <div className="flex justify-end">
                    <Button size="sm" className="text-xs" onClick={() => onOpenChange(false)}>
                        <Users className="size-3.5"/>
                        Got it
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
