"use client";

/**
 * CollaborationTabSection — the Collaboration tab, extracted from
 * settings-dialog.tsx into its own module (part of the settings-dialog
 * split: each tab keeps its own file; the dialog shell owns the tab
 * strip, the search index and the shared settings draft).
 *
 * The tab owns its state entirely: the identity/display preferences and
 * the live-session hosting policy live in the collab-store (NOT in the
 * Settings object), so this section loads + persists them itself with
 * zero props — the dialog shell just renders it inside the tab.
 *
 * Sections:
 *   • Live collaboration — display name, cursor color, guest
 *     permission, the default interaction mode, the capture engine +
 *     its stream targets (resolution / fps / quality tier — the values
 *     sessions you HOST run at AND the request your guest popup sends
 *     when you join someone else), and the host-side ghost cursors
 *     (the per-user prefs of the remote-display era).
 *   • Live session hosting — the remote-desktop-style sharing policy:
 *     the master switch, local vs external access, the external host
 *     invites are built from, the room password policy (room-code /
 *     custom) and the auto-rotation cadence. The CollabSession
 *     component + /api/collab consume these values at share time.
 *   • TURN relay server — the direct P2P transport's NAT traversal
 *     fallback: a turn:/turns: relay URL plus its username/credential,
 *     appended AFTER the STUN entry in the transport's ICE config
 *     (both peers configure their own). Stored locally only; the
 *     credential input is masked and it rides nothing but the P2P
 *     handshake's ICE authentication.
 */
import * as React from "react";
import {
    CopyPlus,
    Eye,
    FlaskConical,
    Globe,
    KeyRound,
    Link2 as LinkIcon,
    Loader2,
    Lock,
    Monitor,
    Palette,
    Power,
    Radar,
    RotateCw,
    ShieldCheck,
    SlidersHorizontal,
    UserCircle,
    Users,
    Video,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Switch} from "@/components/ui/switch";
import {
    IsTurnServerUrl,
    loadCollabIdentity,
    loadCollabSettings,
    saveCollabSettings,
    type CollabSettings,
} from "@/lib/collab-store";

/** The row shape the settings dialog uses — defined locally so this
 *  module has no circular import on the 8,000-line dialog shell. */
import {SettingRow} from "@/components/settings/setting-row";

/** Presence palette offered for the cursor color. */
const COLLAB_COLORS = ["#059669", "#2563eb", "#d97706", "#dc2626", "#7c3aed", "#0891b2", "#be185d", "#65a30d"];

export function CollaborationTabSection() {
    // Draft + persist immediately (the collab settings round-trip their
    // own store, not the dialog's Settings draft — no Save button).
    const [collabDraft, setCollabDraft] = React.useState<CollabSettings>(() => {
        const base = loadCollabSettings();
        const identity = loadCollabIdentity();
        return {
            displayName: base.displayName || identity.name,
            cursorColor: base.cursorColor || identity.color,
            guestPermission: base.guestPermission,
            displayEngine: base.displayEngine,
            domScope: base.domScope,
            confirmDestructiveGuestClicks: base.confirmDestructiveGuestClicks !== false,
            allowGuestScopeRequests: base.allowGuestScopeRequests === true,
            guestTierEscalation: base.guestTierEscalation === true,
            streamFps: base.streamFps,
            streamResolution: base.streamResolution,
            streamQuality: base.streamQuality,
            showGuestCursors: base.showGuestCursors,
            collabInteractionMode: base.collabInteractionMode,
            liveSessionsEnabled: base.liveSessionsEnabled,
            liveSessionAccess: base.liveSessionAccess,
            liveSessionExternalHost: base.liveSessionExternalHost,
            liveSessionPasswordMode: base.liveSessionPasswordMode,
            liveSessionPassword: base.liveSessionPassword,
            liveSessionRotationMinutes: base.liveSessionRotationMinutes,
            liveSessionMaxParticipants: base.liveSessionMaxParticipants ?? 8,
            turnUrl: base.turnUrl,
            turnUsername: base.turnUsername,
            turnCredential: base.turnCredential,
        };
    });
    const persistCollab = React.useCallback(() => {
        setCollabDraft((prev) => {
            try {
                saveCollabSettings({...prev, displayName: prev.displayName.trim()});
            } catch { /* storage — non-fatal */
            }
            return prev;
        });
    }, []);

    /* ── "Use device public IP" — the no-website default for the
     * external host URL: resolve this machine's public IP through the
     * server-side /api/collab/public-ip probe (the app CSP keeps the
     * browser from calling echo hosts directly) and fill the field
     * with http://<ip>:<port>, where <port> is the port the IDE is
     * actually being served on (window.location). */
    const [publicIpBusy, setPublicIpBusy] = React.useState(false);
    const [publicIpError, setPublicIpError] = React.useState<string | null>(null);
    const [publicIpHint, setPublicIpHint] = React.useState<string | null>(null);
    /* ── Reachability probe (the "made the link public, it said no
     * access / firewall" report): the server-side
     * /api/collab/reachability check fetches the configured origin's
     * /api/health, and the host learns BEFORE sharing whether guests
     * can actually reach this machine (router NAT / firewalls usually
     * say no — a tunnel is the fix, and the hint says so). Runs
     * automatically after the public-IP fill and on demand through
     * the Test button. */
    const [reachBusy, setReachBusy] = React.useState(false);
    const [reachVerdict, setReachVerdict] = React.useState<
        { reachable: boolean; note: string } | null
    >(null);
    const probeReachability = React.useCallback(async (baseToProbe: string) => {
        const trimmed = baseToProbe.trim();
        if (!trimmed) {
            setReachVerdict(null);
            return;
        }
        setReachBusy(true);
        try {
            const res = await fetch(
                `/api/collab/reachability?base=${encodeURIComponent(trimmed)}`,
                {cache: "no-store"}
            );
            const data = (await res.json()) as {ok?: boolean; reachable?: boolean; status?: number; error?: string};
            if (!res.ok || !data.ok) {
                setReachVerdict({reachable: false, note: data.error ?? `The probe failed (HTTP ${res.status}).`});
                return;
            }
            if (data.reachable) {
                setReachVerdict({
                    reachable: true,
                    note: `Reachable${data.status ? ` (health answered ${data.status})` : ""} — guests who can see this address can open invite links.`,
                });
            } else {
                setReachVerdict({
                    reachable: false,
                    note: data.error ?? "Unreachable from this machine — check the address and port.",
                });
            }
        } catch (err) {
            setReachVerdict({reachable: false, note: `Probe failed: ${(err as Error).message}`});
        } finally {
            setReachBusy(false);
        }
    }, []);
    const fillWithDevicePublicIp = React.useCallback(async () => {
        setPublicIpBusy(true);
        setPublicIpError(null);
        setPublicIpHint(null);
        try {
            const res = await fetch("/api/collab/public-ip", {cache: "no-store"});
            const data = (await res.json()) as {ok?: boolean; ip?: string; source?: string; error?: string};
            if (!res.ok || !data.ok || !data.ip) {
                setPublicIpError(data.error ?? "The public IP could not be resolved.");
                return;
            }
            // Build http://<ip>:<port> from the port the IDE is serving on
            // (blank when served on the default ports 80/443).
            const port = typeof window !== "undefined" ? window.location.port : "";
            const hostUrl = `http://${data.ip}${port ? `:${port}` : ""}`;
            setCollabDraft((prev) => ({...prev, liveSessionExternalHost: hostUrl}));
            try {
                saveCollabSettings({
                    ...loadCollabSettings(),
                    liveSessionExternalHost: hostUrl,
                });
            } catch { /* storage — the field still carries the value */
            }
            setPublicIpHint(
                `Filled ${hostUrl} (via ${data.source ?? "public IP probe"}) — guests must be able to reach this machine's${port ? ` port ${port}` : " default port"} (firewall / router port forwarding). Sessions stay password-gated and AES-GCM encrypted.`
            );
            // The public-IP fill auto-probes reachability — the exact
            // "link said no access" scenario the user hit is NAT/firewall
            // rejection, and the verdict explains it up front.
            void probeReachability(hostUrl);
        } catch (err) {
            setPublicIpError(`Public IP lookup failed: ${(err as Error).message}`);
        } finally {
            setPublicIpBusy(false);
        }
    }, [probeReachability]);

    return (
        <>
            {/* Under development — the honest pre-1.0 note. The live
                session layer still moves fast (engines, stream knobs,
                cursor behavior); the banner says so up front so nobody
                joins a session expecting a finished tool. */}
            <div
                role="note"
                aria-label="Live collaboration is under development"
                className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5"
            >
                <FlaskConical className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"/>
                <div className="min-w-0">
                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                        Under development
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-amber-700/90 dark:text-amber-300/90">
                        Live collaboration is actively being developed — expect rough edges (frame pacing, mirroring
                        fidelity, cursor behavior) and settings that may still move between releases. The honest
                        boundaries of the current sharing engines are documented in the collaboration guide; feedback
                        is welcome and every release polishes the layer further.
                    </p>
                </div>
            </div>
            {/* ── Live collaboration — the per-user presence prefs. ─── */}
            <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Users className="size-3"/>
                    Live collaboration
                </h3>
                <SettingRow
                    icon={<UserCircle className="size-3.5"/>}
                    label="Display name"
                    hint="What other participants see in the presence bar and the session roster."
                >
                    <Input
                        value={collabDraft.displayName}
                        onChange={(e) => setCollabDraft((prev) => ({
                            ...prev,
                            displayName: e.target.value
                        }))}
                        onBlur={() => persistCollab()}
                        placeholder="(generated guest name)"
                        className="h-7 w-44 text-xs"
                        aria-label="Collaboration display name"
                    />
                </SettingRow>
                <SettingRow
                    icon={<Palette className="size-3.5"/>}
                    label="Cursor color"
                    hint="Your presence color — cursors, avatars and selections use it."
                >
                    <Select
                        value={collabDraft.cursorColor}
                        onValueChange={(v) => {
                            setCollabDraft((prev) => ({...prev, cursorColor: v}));
                            window.setTimeout(persistCollab, 0);
                        }}
                    >
                        <SelectTrigger className="h-7 w-36 text-xs">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            {COLLAB_COLORS.map((c) => (
                                <SelectItem key={c} value={c}>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2.5 rounded-full" style={{backgroundColor: c}}/>
                            {c}
                        </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </SettingRow>
                <SettingRow
                    icon={<ShieldCheck className="size-3.5"/>}
                    label="Guest permission"
                    hint="What guests you invite can do: watch your live screen read-only (their input is refused at the door), or drive it — clicks, scrolls and keys execute on your machine."
                >
                    <Select
                        value={collabDraft.guestPermission}
                        onValueChange={(v) => {
                            setCollabDraft((prev) => ({
                                ...prev,
                                guestPermission: v as "read" | "edit"
                            }));
                            window.setTimeout(persistCollab, 0);
                        }}
                    >
                        <SelectTrigger className="h-7 w-36 text-xs">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="read">read-only</SelectItem>
                            <SelectItem value="edit">edit</SelectItem>
                        </SelectContent>
                    </Select>
                </SettingRow>
                <SettingRow
                    icon={<CopyPlus className="size-3.5"/>}
                    label="Default interaction mode"
                    hint="The mode sessions you HOST start in (the Create Session dialog pre-fills it; switch live from the session card). Mirror: every guest's popup shows the same picture and the zoom level is shared. Individual: each guest's popup zooms and pans its own view of your same screen — their actions still execute on you in both modes."
                >
                    <Select
                        value={collabDraft.collabInteractionMode}
                        onValueChange={(v) => {
                            setCollabDraft((prev) => ({
                                ...prev,
                                collabInteractionMode: v as "mirror" | "individual"
                            }));
                            window.setTimeout(persistCollab, 0);
                        }}
                    >
                        <SelectTrigger className="h-7 w-36 text-xs" aria-label="Collaboration interaction mode">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="mirror">Mirror — one shared view</SelectItem>
                            <SelectItem value="individual">Individual — own views</SelectItem>
                        </SelectContent>
                    </Select>
                </SettingRow>
                <SettingRow
                    icon={<Eye className="size-3.5"/>}
                    label="Show guest input cursors (watch their hands)"
                    hint="While hosting, every acting guest draws a colored ghost pointer + name flag over your own screen — the remote-desktop 'watch their hands' layer (injected input is otherwise invisible). Hidden while the Screen-video engine streams: the flags would ride the shared pixels back and echo each guest's own pointer to them. Off = the roster and activity feed only, no overlay. Takes effect on the next session."
                >
                    <Switch
                        checked={collabDraft.showGuestCursors !== false}
                        onCheckedChange={(v) => {
                            setCollabDraft((prev) => ({...prev, showGuestCursors: v}));
                            window.setTimeout(persistCollab, 0);
                        }}
                    />
                </SettingRow>
                <SettingRow
                    icon={<Monitor className="size-3.5"/>}
                    label="Capture engine"
                    hint="How your screen is streamed to the popups. DOM frames (default): the app view is serialized and shipped on every visual change — vector-sharp at any zoom, works everywhere, zero traffic while idle. Screen video: a WebRTC screen capture of the app window rasterized to pixel frames — the smoothest tier (one share prompt; the desktop app auto-picks its own window). Switchable live from the session card."
                >
                    <Select
                        value={collabDraft.displayEngine}
                        onValueChange={(v) => {
                            setCollabDraft((prev) => ({...prev, displayEngine: v as "dom" | "screen"}));
                            window.setTimeout(persistCollab, 0);
                        }}
                    >
                        <SelectTrigger className="h-7 w-44 text-xs" aria-label="Remote display capture engine">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="dom">DOM frames — on change</SelectItem>
                            <SelectItem value="screen">Screen video — live capture</SelectItem>
                        </SelectContent>
                    </Select>
                </SettingRow>
                {/* DOM MIRROR SCOPE — what the DOM engine shows the guests.
                    Default: the workspace CONTENT as clean themeless HTML
                    ("it should view without themes/design — like html only;
                    not everything mirrored"); the full-app remote-desktop
                    mirror stays one pick away. */}
                <SettingRow
                    icon={<Monitor className="size-3.5"/>}
                    label="DOM mirror scope"
                    hint="What the DOM-frames engine mirrors to your guests. Workspace content (default): the editor + output region as clean, themeless HTML — no host theme, no app chrome, a fraction of the capture cost. Whole app: the full remote-desktop mirror — your themed shell, dialogs and menus included. Only the DOM engine is affected (Screen video always captures the window). Takes effect on the next session."
                >
                    <Select
                        value={collabDraft.domScope ?? "content"}
                        onValueChange={(v) => {
                            setCollabDraft((prev) => ({...prev, domScope: v as "content" | "app"}));
                            window.setTimeout(persistCollab, 0);
                        }}
                    >
                        <SelectTrigger className="h-7 w-48 text-xs" aria-label="DOM mirror scope">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="content">Workspace content — themeless</SelectItem>
                            <SelectItem value="app">Whole app — remote desktop</SelectItem>
                        </SelectContent>
                    </Select>
                </SettingRow>
                {/* CONFIRM DESTRUCTIVE GUEST ACTIONS — the host-side gate:
                    a guest click landing on a delete/remove/clear-styled
                    control asks the HOST before it is injected. */}
                <SettingRow
                    icon={<ShieldCheck className="size-3.5"/>}
                    label="Confirm destructive guest actions"
                    hint="When a guest clicks a control that looks destructive (delete / remove / clear / reset …), the host is asked to confirm before the click is injected. Deny and nothing happens. Turn this off only in fully trusted sessions."
                >
                    <Switch
                        checked={collabDraft.confirmDestructiveGuestClicks !== false}
                        onCheckedChange={(v) => {
                            setCollabDraft((prev) => ({...prev, confirmDestructiveGuestClicks: v === true}));
                            window.setTimeout(persistCollab, 0);
                        }}
                    />
                </SettingRow>
                {/* The stream defaults: the capture engine's targets — what
                    your hosted sessions run at AND what your guest popup
                    asks for when you join someone else (the strongest of all
                    active requests wins on the host). Each pick may be
                    "Auto": the DOM engine resolves to 10 fps + Sharp, the
                    screen engine to 10 fps + Balanced, and the resolution
                    tracks the actual viewport / popup surface. */}
                <SettingRow
                    icon={<SlidersHorizontal className="size-3.5"/>}
                    label="Default stream targets"
                    hint="Resolution caps the screen engine's raster width (the DOM engine is vector — unaffected). Frame rate caps the pixel-frame rate AND scales the DOM engine's minimum capture spacing (a higher ask streams a busier picture). Each pick can be Auto: the resolution follows the actual viewport, the fps and quality follow the live engine (DOM frames → 10 fps + Sharp; screen video → 10 fps + Balanced). These are your defaults when you HOST, and the request your guest popup sends when you JOIN — the host serves the strongest of its own defaults and all active guest asks."
                >
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Select
                            value={String(collabDraft.streamResolution)}
                            onValueChange={(v) => {
                                const resolved = v === "auto" ? "auto" : Math.max(640, Math.min(1920, Number(v) || 1280));
                                setCollabDraft((prev) => ({...prev, streamResolution: resolved}));
                                window.setTimeout(persistCollab, 0);
                            }}
                        >
                            <SelectTrigger className="h-7 w-[112px] text-xs" aria-label="Stream resolution cap">
                                <SelectValue/>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="auto">Auto (viewport)</SelectItem>
                                {[640, 960, 1280, 1600, 1920].map((r) => (
                                    <SelectItem key={r} value={String(r)}>{r} px wide</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Select
                            value={String(collabDraft.streamFps)}
                            onValueChange={(v) => {
                                const resolved = v === "auto" ? "auto" : Math.max(1, Math.min(30, Number(v) || 5));
                                setCollabDraft((prev) => ({...prev, streamFps: resolved}));
                                window.setTimeout(persistCollab, 0);
                            }}
                        >
                            <SelectTrigger className="h-7 w-[100px] text-xs" aria-label="Stream frame-rate cap">
                                <SelectValue/>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="auto">Auto (engine)</SelectItem>
                                {[2, 5, 10, 15, 20, 30].map((n) => (
                                    <SelectItem key={n} value={String(n)}>{n} fps</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </SettingRow>
                <SettingRow
                    icon={<Video className="size-3.5"/>}
                    label="Default quality tier"
                    hint="Sharp: webfonts embedded into DOM frames + high-JPEG screen video — the most faithful picture (heavier frames). Balanced: no font embedding, mid JPEG. Fast: latency first — lower JPEG, the tightest capture spacing. Auto picks fidelity-first (Sharp) for the DOM engine and bandwidth-first (Balanced) for the screen engine. Guests retune their own ask from their popup's Stream menu; the strongest ask wins."
                >
                    <div className="flex items-center gap-1.5">
                        {(["auto", "sharp", "balanced", "fast"] as const).map((tier) => (
                            <Button
                                key={tier}
                                variant={collabDraft.streamQuality === tier ? "default" : "outline"}
                                size="sm"
                                className="h-7 px-2.5 text-[11px] capitalize"
                                title={tier === "auto" ? "Auto — Sharp for DOM frames, Balanced for screen video" : undefined}
                                onClick={() => {
                                    setCollabDraft((prev) => ({...prev, streamQuality: tier}));
                                    window.setTimeout(persistCollab, 0);
                                }}
                            >
                                {tier}
                            </Button>
                        ))}
                    </div>
                </SettingRow>
                <p className="text-[10px] text-muted-foreground leading-relaxed pt-1">
                    Sessions run through the Collaborate menu (Create Session / Copy Invite Link /
                    End Session); guests open the thin /join page — the door card always asks for the
                    room's password/key — and watch your screen in their own popups. These defaults
                    apply to every future session.
                </p>
            </section>

            {/* ── Live session hosting — the remote-desktop-style sharing
          controls: master switch, local vs external access, the room
          password policy (room-code / custom, auto-rotation) and the
          external host that makes invite links reachable off-network. */}
            <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Globe className="size-3"/>
                    Live session hosting
                </h3>
                <SettingRow
                    icon={<Power className="size-3.5"/>}
                    label="Enable live sessions"
                    hint="Master switch for hosting and joining live collaboration sessions. When off, the Collaborate share actions are disabled."
                >
                    <Switch
                        checked={collabDraft.liveSessionsEnabled}
                        onCheckedChange={(v) => {
                            setCollabDraft((prev) => ({...prev, liveSessionsEnabled: v}));
                            window.setTimeout(persistCollab, 0);
                        }}
                    />
                </SettingRow>
                <SettingRow
                    icon={<Globe className="size-3.5"/>}
                    label="Allow access from"
                    hint="Local limits sessions to this machine and LAN. External also accepts guests from other networks — they reach you through a tunnel or reverse proxy whose public address goes in the external host field below."
                >
                    <Select
                        value={collabDraft.liveSessionAccess}
                        onValueChange={(v) => {
                            setCollabDraft((prev) => ({
                                ...prev,
                                liveSessionAccess: v as "local" | "external"
                            }));
                            window.setTimeout(persistCollab, 0);
                        }}
                    >
                        <SelectTrigger className="h-7 w-44 text-xs">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="local">This machine / LAN only</SelectItem>
                            <SelectItem value="external">External networks too</SelectItem>
                        </SelectContent>
                    </Select>
                </SettingRow>
                {collabDraft.liveSessionAccess === "external" && (
                    <SettingRow
                        icon={<LinkIcon className="size-3.5"/>}
                        label="External host URL"
                        hint="The public base URL guests open — your website / tunnel / reverse proxy if you have one, or this device's public IP when you don't. Invite links are built from it; empty falls back to the current address."
                    >
                        <div className="flex flex-col items-end gap-1.5">
                            <div className="flex items-center gap-1.5">
                                <Input
                                    value={collabDraft.liveSessionExternalHost}
                                    onChange={(e) => setCollabDraft((prev) => ({
                                        ...prev,
                                        liveSessionExternalHost: e.target.value
                                    }))}
                                    onBlur={() => persistCollab()}
                                    placeholder="https://praxam.example.com  ·  http://203.0.113.7:3333"
                                    className="h-7 w-56 text-xs"
                                    aria-label="External host URL for live session invites"
                                />
                                {/* Reachability test — probes the configured
                            origin's /api/health server-side and reports
                            whether guests can actually reach it (the
                            public-link "no access" diagnosis, up front). */}
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 gap-1.5 text-xs"
                                    disabled={reachBusy || !collabDraft.liveSessionExternalHost.trim()}
                                    onClick={() => void probeReachability(collabDraft.liveSessionExternalHost)}
                                    title="Check whether this address answers — the same check guests' browsers make when they open an invite"
                                >
                                    {reachBusy ? <Loader2 className="size-3.5 animate-spin"/> :
                                        <Radar className="size-3.5"/>}
                                    Test
                                </Button>
                                {/* No website? Default the host to this device's
                            PUBLIC IP — resolved server-side by
                            /api/collab/public-ip (fixed echo hosts, no
                            user input) and combined with the port the
                            IDE is actually serving on, so guests on the
                            same network reach the invite link directly. */}
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 gap-1.5 text-xs"
                                    disabled={publicIpBusy}
                                    onClick={() => void fillWithDevicePublicIp()}
                                    title="Fill the field with this device's public IP and the IDE's port — use it when you have no website/tunnel. Guests must be able to reach this machine's port (firewall / router port forwarding)."
                                >
                                    {publicIpBusy ? <Loader2 className="size-3.5 animate-spin"/> :
                                        <Globe className="size-3.5"/>}
                                    Use device public IP
                                </Button>
                            </div>
                            {publicIpError && (
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 max-w-[26rem] text-right"
                                   role="status">
                                    {publicIpError}
                                </p>
                            )}
                            {reachVerdict && (
                                <p
                                    role="status"
                                    className={`max-w-[26rem] text-right text-[10px] leading-relaxed ${reachVerdict.reachable ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                                    {reachVerdict.reachable ? "✓ " : "⚠ "}{reachVerdict.note}
                                </p>
                            )}
                            {publicIpHint && (
                                <p className="text-[10px] text-muted-foreground max-w-[26rem] text-right">
                                    {publicIpHint}
                                </p>
                            )}
                        </div>
                    </SettingRow>
                )}
                <SettingRow
                    icon={<Lock className="size-3.5"/>}
                    label="Room password"
                    hint="Room code doubles as the join password, or set your own. Joining always requires the right password; the session's payloads are encrypted between participants."
                >
                    <Select
                        value={collabDraft.liveSessionPasswordMode}
                        onValueChange={(v) => {
                            setCollabDraft((prev) => ({
                                ...prev,
                                liveSessionPasswordMode: v as "room-code" | "custom"
                            }));
                            window.setTimeout(persistCollab, 0);
                        }}
                    >
                        <SelectTrigger className="h-7 w-44 text-xs">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="room-code">Room code is the password</SelectItem>
                            <SelectItem value="custom">Custom password</SelectItem>
                        </SelectContent>
                    </Select>
                </SettingRow>
                {collabDraft.liveSessionPasswordMode === "custom" && (
                    <SettingRow
                        icon={<KeyRound className="size-3.5"/>}
                        label="Custom password"
                        hint="Asked of every joiner when the room password is set to custom. Empty falls back to the room code."
                    >
                        <Input
                            value={collabDraft.liveSessionPassword}
                            onChange={(e) => setCollabDraft((prev) => ({
                                ...prev,
                                liveSessionPassword: e.target.value
                            }))}
                            onBlur={() => persistCollab()}
                            placeholder="(the room code)"
                            className="h-7 w-44 text-xs"
                            aria-label="Custom room password"
                        />
                    </SettingRow>
                )}
                <SettingRow
                    icon={<Users className="size-3.5"/>}
                    label="Max participants per session"
                    hint="The participant cap for sessions you host (2–16). The server refuses joins once the room holds this many distinct users — reconnecting participants are always allowed back in."
                >
                    <Select
                        value={String(collabDraft.liveSessionMaxParticipants ?? 8)}
                        onValueChange={(v) => {
                            setCollabDraft((prev) => ({
                                ...prev,
                                liveSessionMaxParticipants: Math.max(2, Math.min(16, Number(v) || 8))
                            }));
                            window.setTimeout(persistCollab, 0);
                        }}
                    >
                        <SelectTrigger className="h-7 w-44 text-xs">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            {Array.from({length: 15}, (_, i) => i + 2).map((n) => (
                                <SelectItem key={n} value={String(n)}>{n} participants</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </SettingRow>
                <SettingRow
                    icon={<RotateCw className="size-3.5"/>}
                    label="Rotate password every (minutes)"
                    hint="0 = never. When >0 the join password changes automatically on this cadence — connected participants keep working, new joiners need the fresh password from the session card."
                >
                    <div className="flex items-center gap-1.5">
                        {([
                            {label: "Off", v: 0},
                            {label: "15m", v: 15},
                            {label: "30m", v: 30},
                            {label: "1h", v: 60},
                            {label: "6h", v: 360},
                        ] as const).map((preset) => (
                            <Button
                                key={preset.label}
                                variant={collabDraft.liveSessionRotationMinutes === preset.v ? "default" : "outline"}
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => {
                                    setCollabDraft((prev) => ({
                                        ...prev,
                                        liveSessionRotationMinutes: preset.v
                                    }));
                                    window.setTimeout(persistCollab, 0);
                                }}
                            >
                                {preset.label}
                            </Button>
                        ))}
                    </div>
                </SettingRow>
                <p className="text-[10px] text-muted-foreground leading-relaxed pt-1">
                    Rooms are password-gated and every payload relayed between participants is
                    AES-GCM encrypted — the relay only ever forwards ciphertext. External
                    sharing needs a tunnel or reverse proxy (cloudflared, ngrok, Caddy…) whose
                    public address goes in the external host field.
                </p>
            </section>

            {/* ── TURN relay server — the direct P2P transport's NAT
          traversal fallback: appended after STUN in the datachannel's
          ICE config, so pairs a direct path cannot reach still connect
          P2P through the user's own relay instead of dropping to the
          relay hop. All three fields persist in the LOCAL collab
          settings store only. */}
            <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Radar className="size-3"/>
                    TURN relay server (NAT traversal)
                </h3>
                <SettingRow
                    icon={<Globe className="size-3.5"/>}
                    label="TURN relay server URL"
                    hint="A TURN relay for guest↔host pairs a direct/STUN path cannot reach (symmetric NAT, strict firewalls): turn:host:port for UDP/TCP, turns:host:port for TLS. Added after the STUN server in the P2P transport's ICE config. Stored locally only; it rides the P2P handshake (used by this browser's ICE agent against your TURN server — never sent to the Praxam relay). Empty = direct + STUN only."
                >
                    <div className="flex flex-col items-end gap-1.5">
                        <Input
                            value={collabDraft.turnUrl}
                            onChange={(e) => setCollabDraft((prev) => ({
                                ...prev,
                                turnUrl: e.target.value
                            }))}
                            onBlur={() => persistCollab()}
                            placeholder="turn:turn.example.com:3478  ·  turns:relay.example.com:5349"
                            className="h-7 w-64 text-xs"
                            aria-label="TURN relay server URL"
                        />
                        {(collabDraft.turnUrl.trim().length > 0 && !IsTurnServerUrl(collabDraft.turnUrl)) && (
                            <p className="max-w-[26rem] text-right text-[10px] text-amber-600 dark:text-amber-400" role="status">
                                A TURN URL needs the turn: or turns: scheme and a host — an invalid URL is not saved.
                            </p>
                        )}
                    </div>
                </SettingRow>
                <SettingRow
                    icon={<UserCircle className="size-3.5"/>}
                    label="TURN username"
                    hint="The long-term username your TURN server issued (coturn's static-auth user, a cloud relay's access key…). Stored locally only; it rides the P2P handshake's relay authentication."
                >
                    <Input
                        value={collabDraft.turnUsername}
                        onChange={(e) => setCollabDraft((prev) => ({
                            ...prev,
                            turnUsername: e.target.value
                        }))}
                        onBlur={() => persistCollab()}
                        placeholder="(anonymous)"
                        className="h-7 w-44 text-xs"
                        aria-label="TURN username"
                    />
                </SettingRow>
                <SettingRow
                    icon={<KeyRound className="size-3.5"/>}
                    label="TURN credential"
                    hint="The TURN server's password/secret. Stored locally only and masked here; it never leaves this browser except as the P2P handshake's ICE authentication against your own TURN server. Takes effect on the next session."
                >
                    <Input
                        type="password"
                        autoComplete="off"
                        value={collabDraft.turnCredential}
                        onChange={(e) => setCollabDraft((prev) => ({
                            ...prev,
                            turnCredential: e.target.value
                        }))}
                        onBlur={() => persistCollab()}
                        placeholder="(the TURN secret)"
                        className="h-7 w-44 text-xs"
                        aria-label="TURN credential"
                    />
                </SettingRow>
                <p className="text-[10px] text-muted-foreground leading-relaxed pt-1">
                    One-on-one sessions try the direct datachannel first (STUN, then your TURN relay when
                    it is configured here); the encrypted relay hop stays the fallback for whatever
                    P2P cannot carry. Guests bring their own TURN settings from their copy of this tab.
                </p>
            </section>
        </>
    );
}
