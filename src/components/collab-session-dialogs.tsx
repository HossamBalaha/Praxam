"use client";

import * as React from "react";
import {useRouter} from "next/navigation";
import {Check, Dices, ExternalLink, Github, KeyRound, Link2, Loader2, LogIn, Share2, TriangleAlert, Users} from "lucide-react";

import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {useToast} from "@/hooks/use-toast";
import {loadCollabSettings, makeRoomCode, rememberLiveSession, roomInviteUrl, saveCollabSettings} from "@/lib/collab-store";
import {COLLAB_MODE_META, type CollabInteractionMode} from "@/lib/collab-modes";
import {encodeQr, qrMaxTextLength, qrToSvg} from "@/lib/qr";
import {
    BuildReviewThreadsMarkdown,
    IsValidGitHubTokenShape,
    ParseGitHubPrUrl,
    type ReviewComment,
    type ReviewPushThread,
} from "@/lib/review-comments";

/** The participant-cap range the server clamps to (2–16). */
const CHOICES = Array.from({length: 15}, (_, i) => i + 2);

/** What the Join dialog learned about a room from the probe endpoint. */
type JoinProbe =
    | { state: "idle" }
    | { state: "checking" }
    | { state: "missing" }
    | { state: "password" }
    | { state: "full"; maxUsers: number; participants: number }
    | { state: "ready"; maxUsers: number; participants: number }
    | { state: "remote"; origin: string; url: string }
    | { state: "error"; message: string };

export interface CollabSessionDialogsProps {
    /** The Create Session dialog (Collaborate ▸ Create Session…). */
    createOpen: boolean;
    onCreateOpenChange: (open: boolean) => void;
    /** The Join Session dialog (Collaborate ▸ Join Session…). */
    joinOpen: boolean;
    onJoinOpenChange: (open: boolean) => void;
    /** Start hosting: the page computes the door password from the
     *  Collaboration settings and mounts the remote-display host. The
     *  mode is the picked INTERACTION MODE for the new room (Mirror /
     *  Individual — switchable live from the session card). */
    onStart: (room: string, maxParticipants: number, mode: CollabInteractionMode) => void;
}

/** Extract a room code from whatever the user pasted — a full invite
 *  URL (?collab=swift-falcon-42), a bare code, or a code with stray
 *  spaces. Returns null when nothing code-shaped is present. */
function extractRoomCode(input: string): string | null {
    const trimmed = input.trim();
    if (!trimmed) return null;
    // A full invite link carries the code in its query string.
    const paramMatch = trimmed.match(/[?&]collab=([a-z0-9-]{3,40})/i);
    if (paramMatch) return paramMatch[1].toLowerCase();
    // Otherwise the whole trimmed input should BE the code.
    if (/^[a-z0-9-]{3,40}$/i.test(trimmed)) return trimmed.toLowerCase();
    return null;
}

/** Detect a CROSS-ORIGIN invite: the pasted input is a full invite URL
 *  whose origin is ANOTHER Praxam server (the owner's machine — not
 *  the one serving this page). Rooms live on the server that created
 *  them, so joining means OPENING THAT ORIGIN's thin /join page — the
 *  guest then watches the owner's live screen in a draggable popup
 *  and their clicks execute on the owner's machine. */
function crossOriginInvite(input: string): { origin: string; url: string } | null {
    const trimmed = input.trim();
    if (!/^https?:\/\//i.test(trimmed)) return null; // a bare code never names an origin
    try {
        const url = new URL(trimmed);
        if (typeof window === "undefined") return null;
        if (url.origin.toLowerCase() === window.location.origin.toLowerCase()) return null;
        return {origin: url.origin, url: trimmed};
    } catch {
        return null;
    }
}

export function CollabSessionDialogs({
                                          createOpen,
                                          onCreateOpenChange,
                                          joinOpen,
                                          onJoinOpenChange,
                                          onStart,
                                      }: CollabSessionDialogsProps) {
    const {toast} = useToast();
    // The join navigation: internal hops go through the router (the
    // Next.js lint rule's own prescription); cross-origin hops keep
    // window.location.assign (a full document load of another host).
    const router = useRouter();
    // ── Create dialog state ─────────────────────────────────────────
    const [roomCode, setRoomCode] = React.useState("");
    const [maxParticipants, setMaxParticipants] = React.useState(8);
    // The interaction MODE this new room starts in — the persisted
    // Settings → Collaboration default, overridable per session here.
    const [createMode, setCreateMode] = React.useState<CollabInteractionMode>("mirror");
    const [copied, setCopied] = React.useState<"link" | "password" | null>(null);
    const copyTimer = React.useRef<number | undefined>(undefined);
    // The copied-chip timer dies with the dialog (a route change within
    // the 1.6 s window used to fire setState on an unmounted component).
    React.useEffect(() => {
        return () => {
            if (copyTimer.current) window.clearTimeout(copyTimer.current);
        };
    }, []);

    // ── Join dialog state ───────────────────────────────────────────
    const [joinInput, setJoinInput] = React.useState("");
    const [joinPassword, setJoinPassword] = React.useState("");
    const [probe, setProbe] = React.useState<JoinProbe>({state: "idle"});

    // Fresh defaults every time the Create dialog opens: a new room
    // code (never reuse a hosted code) and the persisted cap.
    React.useEffect(() => {
        if (createOpen) {
            setRoomCode(makeRoomCode());
            setMaxParticipants(loadCollabSettings().liveSessionMaxParticipants ?? 8);
            setCreateMode(loadCollabSettings().collabInteractionMode === "individual" ? "individual" : "mirror");
            setCopied(null);
        }
    }, [createOpen]);

    // Reset the Join dialog when it opens.
    React.useEffect(() => {
        if (joinOpen) {
            setJoinInput("");
            setJoinPassword("");
            setProbe({state: "idle"});
        }
    }, [joinOpen]);

    // Shared clipboard helper with the copied-chip feedback.
    const copyText = async (text: string, kind: "link" | "password") => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(kind);
            if (copyTimer.current) window.clearTimeout(copyTimer.current);
            copyTimer.current = window.setTimeout(() => setCopied(null), 1600);
        } catch {
            toast({title: "Could not copy", description: text});
        }
    };

    // The door password the page will compute for this room (preview
    // only — the real one is derived on Start).
    const settings = loadCollabSettings();
    const doorPasswordPreview =
        settings.liveSessionPasswordMode === "custom"
            ? settings.liveSessionPassword || roomCode || "(the room code)"
            : roomCode || "(the room code)";
    const inviteLink = roomCode ? roomInviteUrl(roomCode) : "";
    // The invite QR — the /join link is short (a room code), so the QR
    // is small and instantly scannable by a phone.
    const inviteQr = React.useMemo(() => {
        if (!inviteLink || inviteLink.length > qrMaxTextLength("L")) return null;
        try {
            return qrToSvg(encodeQr(inviteLink, {level: "L"}), {margin: 2, cellSize: 3});
        } catch {
            return null;
        }
    }, [inviteLink]);
    // The ORIGIN the invite actually points at (shown in the
    // reachability warnings below) and whether it is a same-machine /
    // loopback address.
    const inviteHost = (() => {
        try {
            return new URL(inviteLink).host || "this machine";
        } catch {
            return "this machine";
        }
    })();
    const isLocalInviteHost =
        typeof window === "undefined" ||
        inviteHost === "this machine" ||
        /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(inviteHost);

    // Start hosting — persist the chosen cap, copy the invite, hand the
    // room to the page.
    const startSession = () => {
        const room = roomCode || makeRoomCode();
        try {
            saveCollabSettings({
                ...loadCollabSettings(),
                liveSessionMaxParticipants: Math.max(2, Math.min(16, maxParticipants)),
                // The picked mode becomes BOTH this room's mode (the
                // mount's mode prop) and the NEXT session's default.
                collabInteractionMode: createMode,
            });
        } catch {
            /* storage — the cap still rides this session */
        }
        void (async () => {
            const url = roomInviteUrl(room);
            try {
                await navigator.clipboard.writeText(url);
                toast({
                    variant: "success",
                    title: "Live session started",
                    description: "The invite link is on your clipboard — guests open it (or scan the QR) and watch your screen in their own popup.",
                });
            } catch {
                toast({
                    variant: "success",
                    title: "Live session started",
                    description: `Room ${room} — copy the invite link from the session card. Guests also need the door password to join.`,
                });
            }
        })();
        onStart(room, Math.max(2, Math.min(16, maxParticipants)), createMode);
        onCreateOpenChange(false);
    };

    // Probe the room (exists / password / capacity) before joining.
    const checkRoom = async () => {
        // A CROSS-ORIGIN invite cannot be probed from here (the relay
        // is same-origin only — CORS blocks a foreign fetch) and must
        // never be joined from here either: state the honest plan and
        // let Join open the owner's server.
        const remote = crossOriginInvite(joinInput);
        if (remote) {
            setProbe({state: "remote", origin: remote.origin, url: remote.url});
            return;
        }
        const code = extractRoomCode(joinInput);
        if (!code) {
            setProbe({state: "error", message: "Paste an invite link or a room code (letters, digits, dashes)."});
            return;
        }
        setProbe({state: "checking"});
        try {
            const res = await fetch(
                `/api/collab?room=${encodeURIComponent(code)}&probe=1&pw=${encodeURIComponent(joinPassword)}`
            );
            if (!res.ok) {
                setProbe({state: "error", message: `The room could not be checked (HTTP ${res.status}).`});
                return;
            }
            const json = await res.json();
            if (!json || json.exists !== true) {
                setProbe({state: "missing"});
            } else if (json.full) {
                setProbe({state: "full", maxUsers: json.maxUsers ?? 8, participants: json.participants ?? 0});
            } else if (json.needsPassword) {
                setProbe({state: "password"});
            } else {
                setProbe({state: "ready", maxUsers: json.maxUsers ?? 8, participants: json.participants ?? 0});
            }
        } catch {
            setProbe({state: "error", message: "The room could not be checked — the IDE server may be restarting."});
        }
    };

    // The latest checkRoom — the debounced auto-probe below always calls
    // the freshest closure without re-arming its timer on re-renders.
    const checkRoomRef = React.useRef(checkRoom);
    React.useEffect(() => {
        checkRoomRef.current = checkRoom;
    });

    // AUTO-PROBE (debounced): the room check runs by itself whenever an
    // invite link / room code is pasted — the joiner should never have
    // to know the "Check Room" button exists to be protected from the
    // ghost-room trap (joining a code no live session holds would
    // CREATE a new session on THIS server with this user as host —
    // nothing to watch at all).
    React.useEffect(() => {
        if (!joinOpen) return;
        if (crossOriginInvite(joinInput)) return; // the remote hint needs no polling
        if (!extractRoomCode(joinInput)) return;
        const timer = window.setTimeout(() => {
            void checkRoomRef.current();
        }, 600);
        return () => window.clearTimeout(timer);
    }, [joinInput, joinPassword, joinOpen]);

    // While the probe says MISSING, keep re-checking: the guest is
    // usually EARLY (the host has not started the session yet) — the
    // room appears and the join unlocks the moment it does.
    React.useEffect(() => {
        if (probe.state !== "missing") return;
        const interval = window.setInterval(() => {
            void checkRoomRef.current();
        }, 4_000);
        return () => window.clearInterval(interval);
    }, [probe.state]);

    // Join as a GUEST — in the remote-display architecture this window
    // must NOT run the IDE: joining means OPENING THE THIN /JOIN PAGE
    // (the same server for a same-origin invite; the OWNER's server for
    // a cross-origin one). The door password (when typed) rides
    // sessionStorage so the join page connects without re-prompting.
    const joinSession = () => {
        const remote = crossOriginInvite(joinInput);
        if (remote) {
            window.location.assign(remote.url);
            return;
        }
        const code = extractRoomCode(joinInput);
        if (!code) {
            setProbe({state: "error", message: "Paste an invite link or a room code (letters, digits, dashes)."});
            return;
        }
        const door = joinPassword.trim();
        if (door) {
            rememberLiveSession(code, door, false);
        }
        onJoinOpenChange(false);
        router.push(`/join?collab=${encodeURIComponent(code)}`);
    };

    return (
        <>
            {/* ── CREATE SESSION ─────────────────────────────────── */}
            <Dialog open={createOpen} onOpenChange={onCreateOpenChange}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Share2 className="size-4 text-emerald-500"/>
                            Create a Live Session
                        </DialogTitle>
                        <DialogDescription>
                            Host a remote display of this workspace — guests open the invite link, get a draggable
                            popup showing your live screen, and their clicks and keys execute here. Frames and input
                            travel AES-GCM encrypted.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-4">
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-xs">Room code</Label>
                            <div className="flex gap-2">
                                <Input value={roomCode} readOnly className="h-8 font-mono text-xs"/>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 shrink-0"
                                    title="Generate a fresh room code"
                                    onClick={() => {
                                        setRoomCode(makeRoomCode());
                                        setCopied(null);
                                    }}
                                >
                                    <Dices className="size-3.5"/>
                                    New code
                                </Button>
                            </div>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-xs">Max participants</Label>
                            <Select
                                value={String(maxParticipants)}
                                onValueChange={(v) => setMaxParticipants(Math.max(2, Math.min(16, Number(v) || 8)))}
                            >
                                <SelectTrigger className="h-8 w-40 text-xs">
                                    <SelectValue/>
                                </SelectTrigger>
                                <SelectContent>
                                    {CHOICES.map((n) => (
                                        <SelectItem key={n} value={String(n)}>{n} participants</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <p className="text-[10px] text-muted-foreground">
                                The server refuses joins once the room holds this many distinct users — reconnecting participants are always allowed back in.
                            </p>
                        </div>
                        {/* The interaction MODE the room starts in — every
                            guest joining gets their own draggable popup
                            displaying THIS screen; the mode decides the
                            viewport policy (switchable live from the
                            session card while hosting). */}
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-xs">Interaction mode</Label>
                            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Interaction mode">
                                {(["mirror", "individual"] as const).map((m) => (
                                    <button
                                        key={m}
                                        type="button"
                                        role="radio"
                                        aria-checked={createMode === m}
                                        onClick={() => setCreateMode(m)}
                                        className={
                                            "flex flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors " +
                                            (createMode === m
                                                ? m === "mirror"
                                                    ? "border-icon-info/60 bg-icon-info/10"
                                                    : "border-violet-500/60 bg-violet-500/10"
                                                : "border-border/70 hover:bg-muted/40")
                                        }
                                    >
                                        <span className="flex items-center gap-1.5 text-xs font-medium">
                                            <span
                                                className={
                                                    "size-2 rounded-full " +
                                                    (m === "mirror" ? "bg-icon-info" : "bg-violet-500")
                                                }
                                                aria-hidden="true"
                                            />
                                            {COLLAB_MODE_META[m].short}
                                        </span>
                                        <span className="text-[10px] leading-snug text-muted-foreground">
                                            {m === "mirror"
                                                ? "every guest's popup shows the same picture; the zoom level is shared"
                                                : "each guest's popup zooms and pans its own view of your same screen"}
                                        </span>
                                    </button>
                                ))}
                            </div>
                            <p className="text-[10px] text-muted-foreground">
                                Guests join into their own draggable popup over your live screen — {createMode === "mirror" ? COLLAB_MODE_META.mirror.individualBlurb : COLLAB_MODE_META.individual.individualBlurb}. You can switch this live from the session card.
                            </p>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-xs">Door password</Label>
                            <div className="flex gap-2">
                                <Input value={doorPasswordPreview} readOnly className="h-8 font-mono text-xs"/>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 shrink-0"
                                    title="Copy the door password peers will be asked for"
                                    onClick={() => void copyText(doorPasswordPreview, "password")}
                                >
                                    {copied === "password" ? <Check className="size-3.5"/> : <KeyRound className="size-3.5"/>}
                                    {copied === "password" ? "Copied" : "Copy"}
                                </Button>
                            </div>
                            <p className="text-[10px] text-muted-foreground">
                                {settings.liveSessionPasswordMode === "custom"
                                    ? "Your custom password (Settings → Collaboration) — empty falls back to the room code."
                                    : "The room code itself is the password (Settings → Collaboration can switch to a custom one)."}
                            </p>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-xs">Invite link — opens the guest page</Label>
                            <div className="flex gap-2">
                                <Input value={inviteLink} readOnly className="h-8 text-xs"/>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 shrink-0"
                                    title="Copy the invite link (starts with the current host; external access needs Settings → Collaboration)"
                                    onClick={() => void copyText(inviteLink, "link")}
                                >
                                    {copied === "link" ? <Check className="size-3.5"/> : <Link2 className="size-3.5"/>}
                                    {copied === "link" ? "Copied" : "Copy"}
                                </Button>
                            </div>
                            {inviteQr && (
                                /* pb-5 — generous bottom margin below the QR row:
                                   phone-scan breathing room before the dialog's
                                   footer actions (the earlier pb-2.5 was still
                                   too tight in live use). */
                                <div className="flex items-center gap-3 rounded-md border bg-muted/20 p-2.5 pb-5">
                                    <div
                                        // mr-3 — extra right margin on the QR
                                        // image itself (beyond the row's gap-3):
                                        // the code reads as its own block, with
                                        // clear breathing room before the
                                        // description text, at phone-scan size.
                                        className="mr-3 shrink-0 rounded-md bg-white p-1.5"
                                        // The QR is generated in-app from the invite
                                        // link (lib/qr.ts — the same stack the snapshot
                                        // share sheet uses); the SVG markup is ours.
                                        dangerouslySetInnerHTML={{__html: inviteQr}}
                                        style={{width: 88, height: 88}}
                                        role="img"
                                        aria-label="A QR code of the invite link — phone guests scan this to open the join page"
                                    />
                                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                                        Phone guests scan the QR — it opens the thin <b>/join</b> page with the
                                        remote-display popup, no app install needed.
                                    </p>
                                </div>
                            )}
                            {/* REACHABILITY WARNING — the "public link says
                                no access / firewall" report: while external
                                access is ON but no external host is
                                configured, the invite silently falls back
                                to THIS machine's address, which off-network
                                guests cannot reach. Explain it inline and
                                offer the two real fixes (a tunnel base URL
                                via Settings, or this device's public IP —
                                which itself needs a firewall rule /
                                port-forward). */}
                            {settings.liveSessionAccess === "external" && !settings.liveSessionExternalHost.trim() && (
                                <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs" role="status">
                                    <TriangleAlert className="size-3.5 shrink-0 text-amber-500"/>
                                    <span>
                                        External access is ON but no external host is set, so this invite points at
                                        this machine's own address (<span className="font-mono">{inviteHost}</span>) —
                                        off-network guests will get "no access". Set a tunnel / reverse-proxy URL in
                                        Settings → Collaboration → External host (cloudflared, ngrok, Tailscale,
                                        Caddy…), or use this device's public IP knowing most networks need a firewall
                                        rule + router port-forward to accept inbound connections.
                                    </span>
                                </div>
                            )}
                            {/* Same warning, shortened, when the invite IS
                                localhost but the host wanted public — the
                                link is only same-machine reachable. */}
                            {settings.liveSessionAccess === "local" && isLocalInviteHost && (
                                <p className="text-[10px] text-muted-foreground">
                                    This invite is LAN / same-machine reachable only. To share beyond your network,
                                    Settings → Collaboration → External access + a tunnel host (a plain public IP
                                    usually needs a firewall rule and router port-forward).
                                </p>
                            )}
                        </div>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" size="sm" onClick={() => onCreateOpenChange(false)}>
                            Cancel
                        </Button>
                        <Button type="button" size="sm" onClick={startSession} className="gap-1.5">
                            <Users className="size-3.5"/>
                            Start Session
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* ── JOIN SESSION ───────────────────────────────────── */}
            <Dialog open={joinOpen} onOpenChange={onJoinOpenChange}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <LogIn className="size-4 text-icon-info"/>
                            Join a Live Session
                        </DialogTitle>
                        <DialogDescription>
                            Paste the invite link (or the room code) you received from the host. You will open the
                            thin guest page and watch the owner&rsquo;s live screen in your own draggable popup —
                            your clicks and keys run on their machine.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-4">
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-xs">Invite link or room code</Label>
                            <Input
                                value={joinInput}
                                onChange={(e) => {
                                    setJoinInput(e.target.value);
                                    setProbe({state: "idle"});
                                }}
                                placeholder="http://…/join?collab=swift-falcon-42  —  or  swift-falcon-42"
                                className="h-8 font-mono text-xs"
                                autoFocus
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-xs">Room password (optional)</Label>
                            <Input
                                type="password"
                                value={joinPassword}
                                onChange={(e) => {
                                    setJoinPassword(e.target.value);
                                    setProbe({state: "idle"});
                                }}
                                placeholder="Leave empty to be prompted at the door"
                                className="h-8"
                            />
                        </div>
                        {probe.state !== "idle" && (
                            <div
                                className="flex items-start gap-2 rounded-md border p-2.5 text-xs"
                                aria-live="polite"
                            >
                                {probe.state === "checking" && <span className="text-muted-foreground">Checking the room…</span>}
                                {probe.state === "remote" && (
                                    <>
                                        <LogIn className="size-3.5 shrink-0 text-icon-info"/>
                                        <span>
                                            This invite is hosted at <span className="font-mono text-foreground">{probe.origin}</span> — Join opens
                                            the owner's Praxam there and the remote display shows THEIR live screen
                                            (the room cannot be joined from this server; rooms live where they were
                                            created).
                                        </span>
                                    </>
                                )}
                                {probe.state === "missing" && (
                                    <>
                                        <TriangleAlert className="size-3.5 shrink-0 text-amber-500"/>
                                        <span>
                                            No live session found for that code on THIS server — there is nothing to
                                            watch here. Rooms live on the server that created them: open the host's
                                            invite link (it points at THEIR Praxam), or ask them to resend it. If you
                                            are waiting for the host to start the session, this keeps re-checking and
                                            unlocks the moment their room appears.
                                        </span>
                                    </>
                                )}
                                {probe.state === "password" && (
                                    <>
                                        <KeyRound className="size-3.5 shrink-0 text-amber-500"/>
                                        <span>The room is live and needs its door password — type it above and check again.</span>
                                    </>
                                )}
                                {probe.state === "full" && (
                                    <>
                                        <Users className="size-3.5 shrink-0 text-red-500"/>
                                        <span>Session is full — {probe.participants} of {probe.maxUsers} participants. Ask the host for a bigger cap or wait for someone to leave.</span>
                                    </>
                                )}
                                {probe.state === "ready" && (
                                    <>
                                        <Check className="size-3.5 shrink-0 text-emerald-500"/>
                                        <span>Room verified — {probe.participants} of {probe.maxUsers} participants connected. Ready to join.</span>
                                    </>
                                )}
                                {probe.state === "error" && (
                                    <>
                                        <TriangleAlert className="size-3.5 shrink-0 text-red-500"/>
                                        <span>{probe.message}</span>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                    <DialogFooter className="gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => void checkRoom()} disabled={probe.state === "checking"}>
                            Check Room
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            onClick={joinSession}
                            // The ghost-room guard: joining a code no live session
                            // holds on THIS server would create a room here with
                            // this user as host — nothing to watch at all. Only
                            // the probe's MISSING verdict blocks — a PASSWORD or
                            // FULL room still lets the join try (the join page
                            // answers with its own honest notice).
                            disabled={probe.state === "missing" || probe.state === "checking"}
                            title={
                                probe.state === "missing"
                                    ? "No live session holds that code on this server — there is nothing to watch here"
                                    : undefined
                            }
                        >
                            Open the guest page
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

/* ── The REVIEWS' "Push to GitHub PR" popover ─────────────────────────
 * The async review threads' export half: ONE consolidated GitHub PR
 * comment built from the live session's threads (a section per
 * UNRESOLVED thread — file:line, author, body), previewed here exactly
 * as it will post, confirmed explicitly, and shipped through
 * /api/github-pr-review (the token rides the request only — it is
 * never persisted server-side). The host's Reviews dialog (in
 * collab-session.tsx) renders this popover next to its thread list. */

/** The localStorage key the GitHub token persists under — this browser
 *  only, never any server. */
const GITHUB_TOKEN_STORAGE_KEY = "praxam.githubToken";

export interface ReviewGithubPushDialogProps {
    /** The popover's open state (the Reviews dialog owns the button). */
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The live review threads to push (the host's session list). */
    threads: ReviewComment[];
}

/** Distill the live thread list into the wire shape the push route
 *  accepts — the pure lib's own caps validate it again server-side. */
function toPushThreads(threads: ReviewComment[]): ReviewPushThread[] {
    return threads.map((c) => ({file: c.file, line: c.line, author: c.author.name, body: c.body, resolved: c.resolved}));
}

export function ReviewGithubPushDialog({open, onOpenChange, threads}: ReviewGithubPushDialogProps) {
    const {toast} = useToast();

    // ── The push state ───────────────────────────────────────────
    const [prUrl, setPrUrl] = React.useState("");
    const [token, setToken] = React.useState("");
    // The EXPLICIT confirm arm — the first click arms ("Confirm — post
    // the comment"), the second posts; any edit disarms again.
    const [armed, setArmed] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [result, setResult] = React.useState<{ok: true; commentUrl: string} | {ok: false; error: string} | null>(null);

    // Fresh state every time the popover opens: the remembered token
    // (this browser's localStorage), never a stale verdict.
    React.useEffect(() => {
        if (!open) return;
        setResult(null);
        setArmed(false);
        try {
            setToken(window.localStorage.getItem(GITHUB_TOKEN_STORAGE_KEY) ?? "");
        } catch {
            setToken("");
        }
    }, [open]);

    /** Persist the token locally (this browser only — it never leaves
     *  except as the push request's own Authorization hop). */
    const persistToken = (value: string) => {
        try {
            window.localStorage.setItem(GITHUB_TOKEN_STORAGE_KEY, value);
        } catch {
            /* storage blocked — the typed value still pushes once */
        }
    };

    // The distilled threads, the exact markdown body and the shape
    // gates — the preview IS the post (BuildReviewThreadsMarkdown is
    // the same pure builder the route runs).
    const pushThreads = React.useMemo(() => toPushThreads(threads), [threads]);
    const unresolvedCount = React.useMemo(() => pushThreads.filter((t) => !t.resolved).length, [pushThreads]);
    const markdown = React.useMemo(
        () => (unresolvedCount > 0 ? BuildReviewThreadsMarkdown(pushThreads) : ""),
        [pushThreads, unresolvedCount]
    );
    const targetValid = ParseGitHubPrUrl(prUrl) !== null;
    const tokenValid = IsValidGitHubTokenShape(token);
    const canPush = (unresolvedCount > 0) && targetValid && tokenValid && !busy;

    /** The two-click flow: arm on the first click, POST on the second —
     *  a public GitHub comment is never posted off a single click. */
    const pushToGithub = async () => {
        if (!canPush) return;
        if (!armed) {
            setArmed(true);
            return;
        }
        setBusy(true);
        try {
            persistToken(token);
            const res = await fetch("/api/github-pr-review", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({prUrl, token, threads: pushThreads}),
            });
            const json = (await res.json()) as {ok?: boolean; commentUrl?: string; error?: string};
            if (res.ok && json.ok && typeof json.commentUrl === "string" && json.commentUrl.length > 0) {
                setResult({ok: true, commentUrl: json.commentUrl});
                setArmed(false);
                toast({
                    variant: "success",
                    title: "Reviews pushed to GitHub",
                    description: "The consolidated review comment is live on the pull request.",
                });
            } else {
                setResult({
                    ok: false,
                    error: typeof json.error === "string" && json.error.length > 0 ? json.error : `The push failed (HTTP ${res.status}).`,
                });
                setArmed(false);
            }
        } catch (err) {
            setResult({
                ok: false,
                error: `The push could not reach this Praxam's server: ${(err as Error).message || "network error"}.`,
            });
            setArmed(false);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="gap-3 p-4 sm:max-w-md max-w-[calc(100vw-2rem)]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Github className="size-4"/>
                        Push reviews to a GitHub PR
                    </DialogTitle>
                    <DialogDescription>
                        Post this session&apos;s unresolved review threads as ONE consolidated comment on a GitHub
                        pull request — the exact markdown below is what lands on the PR.
                    </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-3">
                    {/* The PR target — a GitHub pull-request web URL. */}
                    <div className="flex flex-col gap-1.5">
                        <Label className="text-xs">Pull-request URL</Label>
                        <Input
                            value={prUrl}
                            onChange={(e) => {
                                setPrUrl(e.target.value);
                                setArmed(false);
                                setResult(null);
                            }}
                            placeholder="https://github.com/owner/repo/pull/123"
                            className="h-8 font-mono text-xs"
                            aria-label="The GitHub pull-request URL the reviews push to"
                            autoFocus
                        />
                        {(prUrl.trim().length > 0 && !targetValid) && (
                            <p className="text-[10px] text-amber-600 dark:text-amber-400" role="status">
                                That is not a GitHub pull-request URL — it needs the github.com/owner/repo/pull/123 shape.
                            </p>
                        )}
                    </div>
                    {/* The token — a GitHub PAT with repo scope; password
                        field, remembered in this browser's localStorage
                        only (the tooltip says so), never any server. */}
                    <div className="flex flex-col gap-1.5">
                        <Label className="text-xs">GitHub token</Label>
                        <Input
                            type="password"
                            autoComplete="off"
                            value={token}
                            onChange={(e) => {
                                setToken(e.target.value);
                                setArmed(false);
                                setResult(null);
                            }}
                            onBlur={() => persistToken(token)}
                            placeholder="ghp_… (a PAT with repo access)"
                            className="h-8 font-mono text-xs"
                            aria-label="The GitHub personal access token for the push"
                            title="Stored locally only (this browser's localStorage, key praxam.githubToken) — it never touches Praxam's server storage; it rides the one push request as its Authorization header."
                        />
                        <p className="text-[10px] leading-relaxed text-muted-foreground">
                            Stored locally only (this browser&apos;s localStorage, key <span className="font-mono">praxam.githubToken</span>) —
                            it is sent once with the push and never persisted on any server. Needs read/write access to
                            the PR&apos;s repository (a classic PAT with repo scope, or a fine-grained token with pull-request
                            write).
                        </p>
                        {(token.length > 0 && !tokenValid) && (
                            <p className="text-[10px] text-amber-600 dark:text-amber-400" role="status">
                                That does not look like a GitHub token (ghp_…, github_pat_… or a plain opaque token, no spaces).
                            </p>
                        )}
                    </div>
                    {/* The exact body preview — the route posts this verbatim. */}
                    <div className="flex flex-col gap-1.5">
                        <Label className="text-xs">
                            The comment that will be posted — {unresolvedCount} unresolved thread{unresolvedCount === 1 ? "" : "s"}
                        </Label>
                        <pre
                            className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-2 font-mono text-[10px] leading-relaxed"
                            aria-label="The exact markdown body that will be posted to the pull request"
                        >
                            {markdown || "(no unresolved threads — resolve state is honored, nothing to post)"}
                        </pre>
                    </div>
                    {/* The explicit confirm — armed state says what the
                        second click does, a public post is never one
                        accidental click. */}
                    {armed && (
                        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed" role="status">
                            <TriangleAlert className="size-3.5 shrink-0 text-amber-500"/>
                            <span>
                                One consolidated comment ({unresolvedCount} thread section{unresolvedCount === 1 ? "" : "s"}) will be
                                posted publicly on that pull request under your token&apos;s identity — Confirm posts it,
                                editing anything above cancels.
                            </span>
                        </div>
                    )}
                    {result && !result.ok && (
                        <div className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-[11px] leading-relaxed text-red-600 dark:text-red-400" role="alert">
                            <TriangleAlert className="size-3.5 shrink-0"/>
                            <span>{result.error}</span>
                        </div>
                    )}
                    {result && result.ok && (
                        <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-300" role="status">
                            <Check className="size-3.5 shrink-0"/>
                            <span className="min-w-0 break-all">
                                Posted.{" "}
                                <a
                                    href={result.commentUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-medium underline underline-offset-2"
                                >
                                    Open the comment on GitHub <ExternalLink className="inline size-3"/>
                                </a>
                            </span>
                        </div>
                    )}
                </div>
                <DialogFooter className="gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                        Close
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        className="gap-1.5"
                        // Unresolved threads + a parsed PR URL + a plausible
                        // token gate the button; the SECOND click posts.
                        disabled={!canPush}
                        onClick={() => void pushToGithub()}
                        title={
                            unresolvedCount === 0
                                ? "Nothing to push — every thread is resolved"
                                : !targetValid
                                    ? "A GitHub pull-request URL is required first"
                                    : !tokenValid
                                        ? "A GitHub token is required first"
                                        : armed
                                            ? "Post the consolidated comment to the pull request now"
                                            : "Arm the push — one more click confirms and posts"
                        }
                    >
                        {busy ? <Loader2 className="size-3.5 animate-spin"/> : <Github className="size-3.5"/>}
                        {busy ? "Posting…" : armed ? "Confirm — post the comment" : "Push to GitHub"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
