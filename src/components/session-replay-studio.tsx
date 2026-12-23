"use client";

import * as React from "react";
import {Captions, Circle, Download, History, KeyRound, Pause, Play, Radio, Upload, Video} from "lucide-react";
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
    BuildInteractiveHtmlPlayer,
    decryptRecording,
    encryptRecording,
    eventsAt,
    formatTimecode,
    latestPerActor,
    subscribeRecording,
    tracksOf,
    type EncryptedRecordingFile,
    type HtmlPlayerFrame,
    type ReplayFramePayload,
    type ReplayRecording,
} from "@/lib/session-replay";
import {decompressFrameText, stitchFrameCss} from "@/lib/remote-display";
import {exportReplayWebm} from "@/lib/replay-webm";

/**
 * SessionReplayStudio — record any collaboration session as an
 * ENCRYPTED event log and replay it later with timeline scrubbing and
 * per-participant tracks: every pairing session becomes a rewatchable
 * teaching artifact.
 *
 * Two modes over one dialog:
 *   • RECORD — start the recorder (it subscribes to the collab events
 *     the IDE already broadcasts: local + peer actions, edits, carets,
 *     terminal output); the live event count and elapsed clock tick
 *     while it runs; stop seals the log.
 *   • REPLAY — scrub the timeline (or press play: 1x/2x/4x speed),
 *     watch the per-participant tracks fill with events, read the
 *     event log at the scrub point, and see each actor's latest
 *     action at that moment.
 *
 * Export/import are the shared E2E envelope (lib/e2e-crypto): the
 * recording leaves the machine as passphrase-sealed ciphertext only.
 */

/** The playback speeds. */
const SPEEDS = [1, 2, 4] as const;

/** Base64 of one byte array — chunked (one spread would blow the call
 *  argument limit on multi-MB audio bodies). */
function bytesToBase64(bytes: Uint8Array): string {
    const CHUNK = 0x8000;
    let out = "";
    for (let i = 0; i < bytes.length; i += CHUNK) {
        out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return btoa(out);
}

/** Decode one recorded frame payload into a data: URL — the same
 *  pipeline a guest popup runs (inflate → CSS-channel stitch) but
 *  ending in a SELF-CONTAINED data: URL the exported page carries
 *  anywhere (a blob: URL would die with this document). */
async function decodeFrameToDataUrl(payload: ReplayFramePayload, cssCache: Map<string, string>): Promise<string | null> {
    try {
        let text = payload.enc === "z" ? (await decompressFrameText(payload.data)) ?? payload.data : payload.data;
        if (payload.styleHash) {
            if (payload.cssData) {
                const css = payload.enc === "z" ? await decompressFrameText(payload.cssData) : payload.cssData;
                if (css) cssCache.set(payload.styleHash, css);
            }
            const css = cssCache.get(payload.styleHash);
            if (css) text = stitchFrameCss(text, css);
        }
        if (payload.fmt === "jpeg") {
            return text.startsWith("data:") ? text : `data:image/jpeg;base64,${text}`;
        }
        return `data:image/svg+xml;base64,${bytesToBase64(new TextEncoder().encode(text))}`;
    } catch {
        return null;
    }
}

/** Join the recording's audio chunks into one base64 body — the
 *  chunks in SEQ order are the byte stream (the same order the
 *  MediaSource player feeds); the first chunk's mime names it. */
function assembleAudioBase64(recording: ReplayRecording): {mime: string; base64: string} | null {
    const chunks = recording.events
        .filter((e) => e.kind === "audio" && typeof e.audio?.data === "string" && e.audio.data.length > 0)
        .sort((a, b) => (a.audio?.seq ?? 0) - (b.audio?.seq ?? 0));
    if (chunks.length === 0) return null;
    let total = 0;
    let mime = "audio/webm";
    const buffers: Uint8Array[] = [];
    for (const chunk of chunks) {
        try {
            const binary = atob(chunk.audio!.data);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            buffers.push(bytes);
            total += bytes.length;
            if (chunk.audio!.mime.length > 0) mime = chunk.audio!.mime;
        } catch {
            /* a corrupt chunk is skipped — the rest of the stream stands */
        }
    }
    if (total === 0) return null;
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const buffer of buffers) {
        joined.set(buffer, offset);
        offset += buffer.length;
    }
    return {mime, base64: bytesToBase64(joined)};
}

export function SessionReplayStudio({
    open,
    onOpenChange,
    room,
    localActor,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The live room code (the recording's label; "" when none). */
    room: string;
    /** This browser's display name in the session. */
    localActor: string;
}) {
    // ── The recorder state. ────────────────────────────────────
    const recorderRef = React.useRef<ReturnType<typeof subscribeRecording> | null>(null);
    const [recordingLive, setRecordingLive] = React.useState(false);
    const [eventCount, setEventCount] = React.useState(0);
    const [elapsed, setElapsed] = React.useState(0);

    // The finished recording being replayed (or null).
    const [recording, setRecording] = React.useState<ReplayRecording | null>(null);

    // ── The playback state. ────────────────────────────────────
    const [time, setTime] = React.useState(0);
    const [playing, setPlaying] = React.useState(false);
    const [speed, setSpeed] = React.useState<(typeof SPEEDS)[number]>(1);
    const rafRef = React.useRef<number | null>(null);
    const lastTickRef = React.useRef<number>(0);

    // ── The export/import state. ───────────────────────────────
    const [passphrase, setPassphrase] = React.useState("");
    const [importPass, setImportPass] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    // The inline failure notice (a wrong passphrase, a file that is not
    // a replay, an export that could not be sealed) — the old flow
    // swallowed these silently, which read as "the studio does not
    // work"; the message says exactly what went wrong and why.
    const [notice, setNotice] = React.useState<"" | "import" | "export">("");
    // The WebM export's live progress + its plain-language error.
    const [webmProgress, setWebmProgress] = React.useState(0);
    const [webmError, setWebmError] = React.useState<string | null>(null);
    // The interactive HTML export's cap note (frame sampling / the
    // dropped audio) + its plain-language error.
    const [htmlNote, setHtmlNote] = React.useState<string | null>(null);
    const [htmlError, setHtmlError] = React.useState<string | null>(null);
    const importRef = React.useRef<HTMLInputElement | null>(null);

    // Closing the dialog PAUSES the playback but NEVER cancels a live
    // recording — the studio's whole point is recording the session
    // while you keep working (close the dialog, collaborate, reopen,
    // stop & load). The recorder itself lives in a ref and its window
    // listeners stay attached until the user stops it or the session
    // ends, so nothing is lost by hiding the dialog.
    React.useEffect(() => {
        if (open) return;
        setPlaying(false);
    }, [open]);

    // The recorder's live counters (the start stamp lives in a ref,
    // seeded once at the start button, so the interval effect stays
    // dep-clean and the clock stays honest).
    const startRef = React.useRef(0);
    React.useEffect(() => {
        if (!recordingLive) return;
        const tick = window.setInterval(() => {
            setEventCount(recorderRef.current?.count() ?? 0);
            setElapsed(performance.now() - startRef.current);
        }, 500);
        return () => window.clearInterval(tick);
    }, [recordingLive]);

    // The playback clock (requestAnimationFrame, speed-scaled).
    React.useEffect(() => {
        if (!playing || !recording) return;
        lastTickRef.current = performance.now();
        const step = (now: number) => {
            const dt = now - lastTickRef.current;
            lastTickRef.current = now;
            setTime((prev) => {
                const next = prev + dt * speed;
                if (next >= recording.durationMs) {
                    setPlaying(false);
                    return recording.durationMs;
                }
                return next;
            });
            rafRef.current = requestAnimationFrame(step);
        };
        rafRef.current = requestAnimationFrame(step);
        return () => {
            if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        };
    }, [playing, speed, recording]);

    // Start / stop the recorder.
    const startRecording = () => {
        if (recorderRef.current) return;
        recorderRef.current = subscribeRecording(room || "session", localActor || "You");
        startRef.current = performance.now();
        setEventCount(0);
        setElapsed(0);
        setRecordingLive(true);
        // Surface the live recording OUTSIDE this dialog too (the
        // Collaborate menu's item reads this event to show its "is
        // recording" hint) — the dialog is only one window onto the
        // recorder, not its owner.
        try {
            window.dispatchEvent(new CustomEvent("praxam:replay-recording", {detail: {on: true}}));
        } catch {
            /* best-effort */
        }
    };
    const stopRecording = (keep: boolean) => {
        const handle = recorderRef.current;
        if (!handle) return;
        recorderRef.current = null;
        setRecordingLive(false);
        try {
            window.dispatchEvent(new CustomEvent("praxam:replay-recording", {detail: {on: false}}));
        } catch {
            /* best-effort */
        }
        if (keep) {
            const sealed = handle.finish();
            if (sealed.events.length > 0) {
                setRecording(sealed);
                setTime(0);
                setPlaying(false);
            }
        } else {
            handle.cancel();
        }
    };

    // Export the sealed recording under the passphrase.
    const exportRecording = async () => {
        if (!recording) return;
        setBusy(true);
        setNotice("");
        try {
            const envelope = await encryptRecording(recording, passphrase);
            const blob = new Blob([JSON.stringify(envelope, null, 2)], {type: "application/json"});
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `praxam-session-replay-${recording.room || "session"}.enc.json`;
            a.click();
            URL.revokeObjectURL(url);
            setPassphrase("");
        } catch {
            // The passphrase guard already gates <8 chars; this path is
            // a missing WebCrypto context — said plainly, not silently.
            setNotice("export");
        } finally {
            setBusy(false);
        }
    };

    // Export the picture track as a plain WebM video (plays anywhere —
    // no Praxam, no passphrase). Renders in REAL TIME; the button says
    // so while it runs and the progress rides the busy notice.
    const exportWebm = async () => {
        if (!recording) return;
        setBusy(true);
        setNotice("");
        try {
            const blob = await exportReplayWebm(recording, {
                onProgress: (fraction) => setWebmProgress(Math.round(fraction * 100)),
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `praxam-session-replay-${recording.room || "session"}.webm`;
            a.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            setWebmError(err instanceof Error ? err.message : "The WebM export failed.");
        } finally {
            setBusy(false);
            setWebmProgress(0);
        }
    };

    // Export the INTERACTIVE HTML PLAYER — one self-contained page
    // (flip-book picture + transcript + embedded audio, no external
    // deps, no passphrase). The heavy halves are decoded HERE (frames
    // to data URLs the same way the guest popups decode them, audio
    // chunks joined in seq order) and the pure builder assembles the
    // page with its caps applied.
    const exportInteractiveHtml = async () => {
        if (!recording) return;
        setBusy(true);
        setNotice("");
        setHtmlError(null);
        setHtmlNote(null);
        try {
            // The picture: every recorded frame, decoded to a data URL.
            const cssCache = new Map<string, string>();
            const frames: HtmlPlayerFrame[] = [];
            for (const event of frameEvents) {
                const payload = event.frame as ReplayFramePayload;
                const url = await decodeFrameToDataUrl(payload, cssCache);
                if (url) frames.push({at: event.at, url});
            }
            // The sound: the audio chunks joined in seq order into one
            // base64 body (the same byte stream the MediaSource player
            // feeds — chunk order IS the stream).
            const audio = assembleAudioBase64(recording);
            const result = BuildInteractiveHtmlPlayer({recording, frames, audio});
            const blob = new Blob([result.html], {type: "text/html"});
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `praxam-session-replay-${recording.room || "session"}.html`;
            a.click();
            URL.revokeObjectURL(url);
            setHtmlNote(result.note ?? null);
        } catch (err) {
            setHtmlError(err instanceof Error ? err.message : "The HTML export failed.");
        } finally {
            setBusy(false);
        }
    };

    // Import a sealed recording file.
    const importRecording = async (file: File) => {
        setBusy(true);
        setNotice("");
        try {
            const parsed = JSON.parse(await file.text()) as EncryptedRecordingFile;
            const restored = await decryptRecording(parsed, importPass);
            setRecording(restored);
            setTime(0);
            setPlaying(false);
            setImportPass("");
        } catch {
            // Wrong passphrase or not a Praxam replay file at all — the
            // inline message says which door to try.
            setNotice("import");
        } finally {
            setBusy(false);
        }
    };

    // Narrative events — everything EXCEPT the frame track (frames are
    // the watched picture below, never log/tracks noise).
    const narrativeEvents = React.useMemo(
        () => (recording ? recording.events.filter((e) => e.kind !== "frame") : []),
        [recording]
    );
    const tracks = recording ? tracksOf({...recording, events: narrativeEvents}) : [];
    const atTime = recording ? eventsAt({...recording, events: narrativeEvents}, time) : [];
    const latest = recording ? latestPerActor({...recording, events: narrativeEvents}, time) : [];
    // The recorded voice-transcript lines (the opt-in local STT of the
    // voice channel), in spoken order.
    const transcriptEvents = React.useMemo(
        () => (recording ? recording.events.filter((e) => e.kind === "transcript") : []),
        [recording]
    );
    // ── The FRAME TRACK (the recorded picture). ────────────────────
    // Frame events render as the WATCHED picture: the newest frame
    // at/below the scrub point, decoded exactly the way a guest popup
    // decodes a live one (inflate → CSS-channel cache → stitch →
    // blob/data URL). A plain per-render filter (the track is capped
    // at MAX_REPLAY_FRAMES — the walk is cheap and the compiler
    // preserves nothing to lose).
    const frameEvents = recording ? recording.events.filter((e) => e.kind === "frame" && e.frame) : [];
    // The newest frame at/below the scrub point — a plain per-render
    // scan of the capped track; the returned ELEMENT reference is
    // stable across renders, so the decode effect's dep only fires on
    // a real frame change.
    const frameAtTime = (() => {
        let best: (typeof frameEvents)[number] | null = null;
        for (const e of frameEvents) {
            if (e.at <= time) best = e;
        }
        return best;
    })();
    const cssByHashRef = React.useRef(new Map<string, string>());
    const [frameUrl, setFrameUrl] = React.useState<string | null>(null);
    React.useEffect(() => {
        let cancelled = false;
        const payload = frameAtTime?.frame as ReplayFramePayload | undefined;
        if (!payload) {
            setFrameUrl(null);
            return;
        }
        void (async () => {
            try {
                let text = payload.enc === "z" ? (await decompressFrameText(payload.data)) ?? payload.data : payload.data;
                if (payload.styleHash) {
                    if (payload.cssData) {
                        const css = payload.enc === "z" ? await decompressFrameText(payload.cssData) : payload.cssData;
                        if (css) cssByHashRef.current.set(payload.styleHash, css);
                    }
                    const css = cssByHashRef.current.get(payload.styleHash);
                    if (css) text = stitchFrameCss(text, css);
                }
                if (payload.fmt === "jpeg") {
                    const url = text.startsWith("data:") ? text : `data:image/jpeg;base64,${text}`;
                    if (!cancelled) setFrameUrl(url);
                } else {
                    const url = URL.createObjectURL(new Blob([text], {type: "image/svg+xml;charset=utf-8"}));
                    if (!cancelled) setFrameUrl(url);
                    else URL.revokeObjectURL(url);
                }
            } catch {
                if (!cancelled) setFrameUrl(null);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [frameAtTime]);
    // Revoke the previous blob URL when a NEW one lands (the frame on
    // screen is always the one being displayed — never yanked early).
    const prevFrameUrlRef = React.useRef<string | null>(null);
    React.useEffect(() => {
        const prev = prevFrameUrlRef.current;
        if (prev && prev !== frameUrl && prev.startsWith("blob:")) {
            URL.revokeObjectURL(prev);
        }
        prevFrameUrlRef.current = frameUrl;
    }, [frameUrl]);
    // …and the LAST one dies with the dialog: without this unmount
    // release the final frame's blob URL stays pinned in the browser's
    // object-URL table after close (the swap effect above only runs on
    // a frame CHANGE, never on teardown).
    React.useEffect(() => () => {
        const last = prevFrameUrlRef.current;
        if (last && last.startsWith("blob:")) URL.revokeObjectURL(last);
    }, []);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[88vh] w-[min(58rem,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(58rem,96vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <History className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Session Replay Studio
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        Record a live collaboration session as an encrypted event log, then replay it with
                        timeline scrubbing and per-participant tracks — the pairing session as a rewatchable
                        artifact.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                    {/* ── The record controls. ─────────────────────── */}
                    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border/60 bg-card px-3.5 py-2.5">
                        {recordingLive ? (
                            <>
                                <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-red-600 dark:text-red-400">
                                    <Circle className="size-3 animate-pulse fill-current" aria-hidden="true"/>
                                    Recording {room ? `room ${room}` : "the session"}…
                                    <span className="ml-1.5 font-normal text-muted-foreground">
                                        (it keeps running when this dialog is closed)
                                    </span>
                                </span>
                                <span className="text-[11.5px] tabular-nums text-muted-foreground">
                                    {eventCount} events · {formatTimecode(elapsed)}
                                </span>
                                <Button
                                    type="button"
                                    size="sm"
                                    className="ml-auto h-8 gap-1.5 px-3 text-[12px]"
                                    onClick={() => stopRecording(true)}
                                >
                                    <Radio className="size-3.5"/>
                                    Stop &amp; load
                                </Button>
                            </>
                        ) : (
                            <>
                                <span className="text-[12.5px] text-muted-foreground">
                                    Record the live session&apos;s events — actions, edits, carets, terminal
                                    output — while collaboration runs. The recording survives closing
                                    this dialog; reopen it to stop &amp; load.
                                </span>
                                <Button
                                    type="button"
                                    size="sm"
                                    className="ml-auto h-8 gap-1.5 px-3 text-[12px]"
                                    onClick={startRecording}
                                >
                                    <Circle className="size-3.5"/>
                                    Start recording
                                </Button>
                            </>
                        )}
                    </div>

                    {/* ── The replay surface. ─────────────────────── */}
                    {recording ? (
                        <div className="flex flex-col gap-3.5">
                            {/* The transport: play/pause, the scrubber, the speed. */}
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!playing && time >= recording.durationMs) setTime(0);
                                        setPlaying((v) => !v);
                                    }}
                                    aria-label={playing ? "Pause the replay" : "Play the replay"}
                                    className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border transition-colors hover:bg-accent"
                                >
                                    {playing ? <Pause className="size-4"/> : <Play className="size-4"/>}
                                </button>
                                <input
                                    type="range"
                                    min={0}
                                    max={Math.max(1, Math.round(recording.durationMs))}
                                    value={Math.round(time)}
                                    onChange={(e) => {
                                        setPlaying(false);
                                        setTime(Number(e.target.value));
                                    }}
                                    aria-label="The replay timeline"
                                    className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-muted accent-emerald-600"
                                />
                                <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-muted-foreground">
                                    {formatTimecode(time)} / {formatTimecode(recording.durationMs)}
                                </span>
                                <div className="flex shrink-0 items-center gap-1 rounded-lg border border-border p-0.5" role="group" aria-label="Playback speed">
                                    {SPEEDS.map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            onClick={() => setSpeed(s)}
                                            aria-pressed={speed === s}
                                            className={cn(
                                                "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                                                speed === s ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-background/60"
                                            )}
                                        >
                                            {s}x
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* ── The recorded picture — the frame track. ──
                                The newest frame at/below the playhead, decoded
                                like a guest popup decodes a live one; the
                                scrubber scrubs the PICTURE with the story. */}
                            <div className="flex flex-col gap-1.5">
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    The picture at {formatTimecode(time)} — {frameEvents.length > 0 ? `${frameEvents.length} recorded frames` : "no frame track in this recording"}
                                </span>
                                <div className="relative overflow-hidden rounded-xl border border-border/60 bg-muted/10">
                                    {frameUrl ? (
                                        <img
                                            src={frameUrl}
                                            alt="The mirrored host frame at the replay playhead"
                                            className="block max-h-72 w-full bg-white object-contain object-top"
                                        />
                                    ) : (
                                        <div className="flex h-32 items-center justify-center text-[12px] text-muted-foreground">
                                            {frameEvents.length > 0 ? "Scrub forward past the first recorded frame." : "The recording carries the event log only — enable the remote display while recording to capture frames."}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="grid gap-3.5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                                {/* The per-participant tracks. */}
                                <div className="flex flex-col gap-2">
                                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        Participants — {tracks.length}
                                    </span>
                                    {tracks.map((track) => {
                                        const trackLatest = track.events.filter((e) => e.at <= time).slice(-1)[0];
                                        return (
                                            <div key={track.actor} className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-card px-3 py-2.5">
                                                <span
                                                    className="size-3 shrink-0 rounded-full"
                                                    style={{backgroundColor: track.color ?? "#10b981"}}
                                                    aria-hidden="true"
                                                />
                                                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                                    <span className="truncate text-[12.5px] font-semibold">{track.actor}</span>
                                                    <span className="truncate text-[11px] text-muted-foreground">
                                                        {trackLatest ? trackLatest.label : "not yet active"} · {track.events.length} events
                                                    </span>
                                                </div>
                                                {/* The track's event tick marks along a mini-strip. */}
                                                <span className="relative hidden h-6 w-24 shrink-0 overflow-hidden rounded-md border border-border/50 bg-muted/30 sm:block" aria-hidden="true">
                                                    {track.events.map((e, i) => (
                                                        <span
                                                            key={i}
                                                            className="absolute top-0 h-full w-0.5 opacity-70"
                                                            style={{
                                                                left: `${(e.at / Math.max(1, recording.durationMs)) * 100}%`,
                                                                backgroundColor: e.at <= time ? (track.color ?? "#10b981") : "currentColor",
                                                                color: "var(--muted-foreground)",
                                                            }}
                                                        />
                                                    ))}
                                                    {/* The scrub line. */}
                                                    <span
                                                        className="absolute top-0 h-full w-px bg-foreground"
                                                        style={{left: `${(time / Math.max(1, recording.durationMs)) * 100}%`}}
                                                    />
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* The event log at the scrub point. */}
                                <div className="flex min-h-0 flex-col gap-2">
                                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        The log at {formatTimecode(time)} — {atTime.length} events
                                    </span>
                                    <div className="flex max-h-72 min-h-32 flex-col gap-1 overflow-y-auto rounded-xl border border-border/60 bg-muted/10 p-2.5" role="log" aria-label="The replayed events at the scrub point">
                                        {atTime.length === 0 ? (
                                            <span className="text-[12px] text-muted-foreground">Scrub forward to watch the session unfold.</span>
                                        ) : (
                                            atTime.slice(-40).reverse().map((event, i) => (
                                                <div key={i} className="flex items-center gap-2 text-[11.5px]">
                                                    <span className="w-11 shrink-0 font-mono tabular-nums text-muted-foreground">
                                                        {formatTimecode(event.at)}
                                                    </span>
                                                    <span className="size-2 shrink-0 rounded-full" style={{backgroundColor: event.color ?? "#10b981"}} aria-hidden="true"/>
                                                    <span className="truncate font-medium">{event.actor}</span>
                                                    <span className="truncate text-muted-foreground">{event.label}</span>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                    {/* The "what each actor was doing" snapshot. */}
                                    {latest.length > 0 && (
                                        <p className="text-[11.5px] text-muted-foreground">
                                            At this moment: {latest.map((e) => `${e.actor} — ${e.label}`).join(" · ")}.
                                        </p>
                                    )}
                                </div>
                                {/* The TRANSCRIPT — the recorded voice-channel
                                    utterances (opt-in local STT), time-aligned
                                    with the timeline: the line the playhead is
                                    passing glows, so a replayed session can be
                                    READ, not just watched. */}
                                {transcriptEvents.length > 0 && (
                                    <div className="flex min-h-0 flex-col gap-2">
                                        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            <Captions className="size-3" aria-hidden="true"/>
                                            Transcript — {transcriptEvents.length} lines (time-aligned)
                                        </span>
                                        <div
                                            className="flex max-h-56 min-h-24 flex-col gap-1 overflow-y-auto rounded-xl border border-border/60 bg-muted/10 p-2.5"
                                            role="log"
                                            aria-label="The time-aligned voice transcript of the session"
                                        >
                                            {transcriptEvents.map((event, i) => {
                                                const spoken = event.at <= time;
                                                const active =
                                                    spoken &&
                                                    (i === transcriptEvents.length - 1 ||
                                                        transcriptEvents[i + 1]!.at > time);
                                                return (
                                                    <div
                                                        key={i}
                                                        className={cn(
                                                            "flex items-start gap-2 rounded-md px-1 py-0.5 text-[11.5px] transition-colors",
                                                            active && "bg-emerald-500/10",
                                                            !spoken && "opacity-40"
                                                        )}
                                                    >
                                                        <span className="w-11 shrink-0 font-mono tabular-nums text-muted-foreground">
                                                            {formatTimecode(event.at)}
                                                        </span>
                                                        <span className="size-2 shrink-0 translate-y-1 rounded-full" style={{backgroundColor: event.color ?? "#0ea5e9"}} aria-hidden="true"/>
                                                        <span className="shrink-0 font-medium text-icon-info dark:text-icon-info">{event.actor}:</span>
                                                        <span className="min-w-0 break-words text-muted-foreground">{event.label}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* The export row. */}
                            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-card px-3.5 py-2.5">
                                <div className="flex min-w-44 flex-1 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1">
                                    <KeyRound className="size-3 shrink-0 text-muted-foreground" aria-hidden="true"/>
                                    <input
                                        type="password"
                                        value={passphrase}
                                        onChange={(e) => setPassphrase(e.target.value)}
                                        placeholder="Passphrase (8+ chars) to seal the export…"
                                        aria-label="The passphrase for exporting the encrypted recording"
                                        className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                                    />
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1.5 text-xs"
                                    disabled={busy || passphrase.length < 8}
                                    onClick={() => void exportRecording()}
                                >
                                    <Download className="size-3"/>
                                    Export encrypted
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1.5 text-xs"
                                    disabled={busy}
                                    title="Render the recorded picture track as a plain .webm video — plays in any video player, no passphrase, no Praxam. Renders in real time (a 4-minute session takes about 4 minutes)."
                                    onClick={() => void exportWebm()}
                                >
                                    <Video className="size-3"/>
                                    {webmProgress > 0 ? `Rendering WebM… ${webmProgress}%` : "Export WebM"}
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1.5 text-xs"
                                    disabled={busy}
                                    title="One self-contained .html page — the flip-book picture player (play/pause, scrubber, frame counter), the transcript and the recorded sound embedded as base64, playable in any browser with no Praxam and no passphrase. Caps: at most 2,000 frames (longer recordings sample every Nth frame, and the page's info line says so) and a 25 MB page budget (the audio is dropped first, with a note, when the page would exceed it)."
                                    onClick={() => void exportInteractiveHtml()}
                                >
                                    <History className="size-3"/>
                                    Export interactive HTML
                                </Button>
                                <span className="text-[10.5px] text-muted-foreground">
                                    {recording.events.length} events · room {recording.room || "session"} · AES-GCM sealed
                                </span>
                            </div>
                            {webmError && (
                                <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-red-600 dark:text-red-400" role="alert">
                                    {webmError}
                                </p>
                            )}
                            {htmlError && (
                                <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-red-600 dark:text-red-400" role="alert">
                                    {htmlError}
                                </p>
                            )}
                            {htmlNote && (
                                <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-emerald-700 dark:text-emerald-300" role="status">
                                    Interactive HTML exported — {htmlNote}
                                </p>
                            )}
                            {notice === "export" && (
                                <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-red-600 dark:text-red-400" role="alert">
                                    Could not seal the export — this browser context has no WebCrypto (an insecure
                                    http:// page). Reopen Praxam on localhost or https, then export again.
                                </p>
                            )}
                        </div>
                    ) : (
                        /* The empty state: import a sealed recording. */
                        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border/60 p-6 text-center">
                            <History className="size-6 text-muted-foreground" aria-hidden="true"/>
                            <p className="text-[13px] font-medium">No recording loaded</p>
                            <p className="max-w-md text-[12px] leading-relaxed text-muted-foreground">
                                Start a recording while a collaboration session runs, then stop &amp; load it —
                                or import a previously exported encrypted replay below.
                            </p>
                            {notice === "import" && (
                                <p className="max-w-md rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-red-600 dark:text-red-400" role="alert">
                                    Could not open that file — the passphrase is wrong, or it is not a Praxam
                                    session replay. Check the passphrase and the file, then try again.
                                </p>
                            )}
                            <div className="flex flex-wrap items-center justify-center gap-2">
                                <div className="flex min-w-44 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1">
                                    <KeyRound className="size-3 shrink-0 text-muted-foreground" aria-hidden="true"/>
                                    <input
                                        type="password"
                                        value={importPass}
                                        onChange={(e) => setImportPass(e.target.value)}
                                        placeholder="The export passphrase…"
                                        aria-label="The passphrase for importing an encrypted recording"
                                        className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                                    />
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1.5 text-xs"
                                    disabled={busy || importPass.length < 8}
                                    onClick={() => importRef.current?.click()}
                                >
                                    <Upload className="size-3"/>
                                    Import encrypted replay
                                </Button>
                                <input
                                    ref={importRef}
                                    type="file"
                                    accept="application/json,.json"
                                    className="hidden"
                                    onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) void importRecording(f);
                                        e.target.value = "";
                                    }}
                                />
                            </div>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
