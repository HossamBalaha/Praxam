/**
 * The SESSION REPLAY STUDIO engine — records any live collaboration
 * session as an encrypted event log and replays it later with
 * timeline scrubbing and per-participant tracks, turning every
 * pairing session into a rewatchable teaching artifact.
 *
 * Three pure halves (all unit-tested, no DOM beyond the window
 * events the recorder subscribes to):
 *
 *  1. The EVENT MODEL — one ReplayEvent per observable collab moment
 *     (join/leave, cursor moves, selections, edits, file opens, menu
 *     actions, terminal output), stamped with the actor and a
 *     monotonic ms offset from the recording's start.
 *
 *  2. The RECORDER — subscribeRecording() attaches the window
 *     listeners (the very events the IDE already broadcasts:
 *     praxam:collab-action, praxam:collab-buffer, praxam:collab-cursor,
 *     praxam:collab-peer-buffer, praxam:collab-peer-terminal,
 *     praxam:collab-peer-action, praxam:collab-peer-join,
 *     praxam:collab-peer-leave, praxam:collab-mirror) and accumulates
 *     a bounded event log through the returned handle; unsubscribe
 *     stops it. The recording is sealed with the shared E2E envelope
 *     (lib/e2e-crypto) — the exported file is ciphertext + salt + IV,
 *     nothing else.
 *
 *  3. The TIMELINE MATH — the state of every track at time t (for
 *     scrubbing), per-participant track summaries, and the human
 *     timecodes the scrubber paints.
 */

import {decryptJson, encryptJson, type EncryptedEnvelope} from "@/lib/e2e-crypto";

/** The event kinds the studio records. */
export type ReplayEventKind =
    | "join"
    | "leave"
    | "cursor"
    | "selection"
    | "edit"
    | "action"
    | "terminal"
    | "file"
    /* Voice transcripts — the opt-in LOCAL speech-to-text of the
     * voice channel (lib/voice-transcript): time-aligned utterances
     * so a replayed session can be READ, not just watched. */
    | "transcript"
    /* MIRRORED HOST FRAMES — the remote display's own outgoing frames
     * (the pre-seal wire payload, dispatched per ship by the host
     * engine as praxam:collab-frame-sent). Sampled at ≥ the spacing
     * below and capped, so a replay carries a WATCHABLE picture track
     * ("WebRTC-style frame recording for Session Replay" — the DOM
     * engine's vector frames, not a pixel-video stream). */
    | "frame"
    /* SCREEN-SHARE AUDIO — the recorder's Opus chunks (the pre-seal
     * base64 payload, dispatched per ship as praxam:collab-audio-sent).
     * Replays used to carry pictures only; the audio track replays the
     * session's sound alongside the picture (sampled per chunk, capped
     * by the same memory budget). */
    | "audio"
    /* The HOST's live pointer trail between frames (frame coordinates)
     * — replayed sessions show the owner's cursor movement on the
     * static frame stretches. */
    | "pointer";

/** One recorded collab moment. */
export interface ReplayEvent {
    /** Monotonic ms offset from the recording's start. */
    at: number;
    /** The actor's display name. */
    actor: string;
    /** The actor's palette color (the track color). */
    color?: string;
    kind: ReplayEventKind;
    /** One human-readable line ("opened the Run menu"). */
    label: string;
    /** kind === "frame" only — the frame's PRE-SEAL wire payload
     * (already compressed when the wire used enc "z"); the studio's
     * player decodes it with the same helpers the guest popups use. */
    frame?: ReplayFramePayload;
    /** kind === "audio" only — one MediaRecorder chunk's PRE-SEAL
     * base64 body + its mimeType; the player feeds the chunks into a
     * MediaSource in seq order for the replay's sound track. */
    audio?: {mime: string; seq: number; data: string};
    /** kind === "pointer" only — the host cursor's frame-space
     * position (inside=false hides it); the player paints the owner's
     * arrow between frames. */
    pointer?: {x: number; y: number; inside: boolean};
}

/** The recorded frame payload (mirror of the relay's wire shape). */
export interface ReplayFramePayload {
    fmt: "svg" | "jpeg";
    enc: "z" | "p";
    w: number;
    h: number;
    data: string;
    cssData?: string;
    styleHash?: string;
}

/** A whole recorded session. */
export interface ReplayRecording {
    format: "praxam-session-replay";
    /** When recording started (wall clock). */
    startedAt: number;
    /** Total duration in ms (stamped at finish). */
    durationMs: number;
    /** The room code the session ran in. */
    room: string;
    /** Every recorded event, ordered by time. */
    events: ReplayEvent[];
}

/** The recorder handle — accumulate + finish or cancel. */
export interface ReplayRecorder {
    /** Stop recording and produce the recording. */
    finish: () => ReplayRecording;
    /** Drop the recording entirely. */
    cancel: () => void;
    /** How many events have been captured so far. */
    count: () => number;
}

/** The recording's hard event cap (memory guard for marathon
 *  sessions — the log is capped, the studio replays the tail). */
export const MAX_REPLAY_EVENTS = 5_000;
/** Frame-track sampling: at most one recorded frame per spacing window
 *  (the recorded picture advances ~1.4 fps — enough to follow the story
 *  without the frames crowding the event log or the sealed export). */
export const REPLAY_FRAME_MIN_SPACING_MS = 700;
/** The frame track's hard cap (a memory guard of its own). */
export const MAX_REPLAY_FRAMES = 120;
/** The audio track's chunk budget (the newest win — see the recorder). */
export const MAX_REPLAY_AUDIO_CHUNKS = 1_200;
/** The pointer track's sampling window (ms) — one recorded position per
 *  window, the newest wins (a cursor trail, not a 60 Hz log). */
export const REPLAY_POINTER_MIN_SPACING_MS = 120;

/** Index of the LAST frame event in the log (−1 when none). Pure. */
export function findLastFrameIndex(events: readonly ReplayEvent[]): number {
    for (let i = events.length - 1; i >= 0; i--) {
        if (events[i].kind === "frame") return i;
    }
    return -1;
}

/** Index of the FIRST frame event in the log (−1 when none). Pure. */
export function findFirstFrameIndex(events: readonly ReplayEvent[]): number {
    for (let i = 0; i < events.length; i++) {
        if (events[i].kind === "frame") return i;
    }
    return -1;
}

/** How many frame events the log currently holds. Pure. */
export function countFrames(events: readonly ReplayEvent[]): number {
    let n = 0;
    for (const e of events) if (e.kind === "frame") n += 1;
    return n;
}


/** Start recording the window's collab events. The listeners detach
 *  on finish/cancel — a subscriber leak is impossible by design. */
export function subscribeRecording(room: string, localActor: string): ReplayRecorder {
    const startedAt = Date.now();
    const events: ReplayEvent[] = [];
    const start = performance.now();
    // Every kind's label is derived from its event detail below.
    const handlers: Array<{type: string; fn: EventListener}> = [
        {
            // The remote-display era: the local label channel — the
            // page's collabMirror()/collabAction() surface-change lines
            // ("opened Notes.txt", "opened the File menu").
            type: "praxam:collab-action",
            fn: (e) => {
                const d = (e as CustomEvent<{label?: string}>).detail ?? {};
                if (d.label) events.push({at: performance.now() - start, actor: localActor, kind: "action", label: d.label});
            },
        },
        {
            type: "praxam:collab-peer-action",
            fn: (e) => {
                const d = (e as CustomEvent<{user?: string; color?: string; label?: string}>).detail ?? {};
                if (d.user && d.label) {
                    events.push({
                        at: performance.now() - start,
                        actor: d.user,
                        color: d.color,
                        kind: "action",
                        label: d.label,
                    });
                }
            },
        },
        {
            // Peer roster changes — the join/leave moments the timeline's
            // participant tracks are anchored on (dispatched by
            // CollabSession when the SSE roster frames arrive).
            type: "praxam:collab-peer-join",
            fn: (e) => {
                const d = (e as CustomEvent<{user?: string; color?: string}>).detail ?? {};
                if (d.user) {
                    events.push({
                        at: performance.now() - start,
                        actor: d.user,
                        color: d.color,
                        kind: "join",
                        label: "joined the session",
                    });
                }
            },
        },
        {
            type: "praxam:collab-peer-leave",
            fn: (e) => {
                const d = (e as CustomEvent<{user?: string; color?: string}>).detail ?? {};
                if (d.user) {
                    events.push({
                        at: performance.now() - start,
                        actor: d.user,
                        color: d.color,
                        kind: "leave",
                        label: "left the session",
                    });
                }
            },
        },
        {
            // THE FRAME TRACK — every frame the HOST engine ships rides a
            // window event (collab-session's shipFrame dispatches it with
            // the PRE-SEAL payload). The recorder SAMPLES: one frame per
            // spacing window, always the newest (a skipped frame's state
            // is superseded by the next recorded one), and the frame count
            // is capped by dropping the OLDEST frame events — a long
            // session keeps its tail (the recent minutes), the same
            // policy the event cap applies to the whole log.
            type: "praxam:collab-frame-sent",
            fn: (e) => {
                const d = (e as CustomEvent<Partial<ReplayFramePayload>>).detail ?? {};
                if (typeof d.data !== "string" || d.data.length === 0) return;
                if ((d.fmt !== "svg" && d.fmt !== "jpeg") || (d.enc !== "z" && d.enc !== "p")) return;
                const at = performance.now() - start;
                const frameEvent: ReplayEvent = {
                    at,
                    actor: localActor,
                    kind: "frame",
                    label: `frame ${d.w ?? 0}×${d.h ?? 0}`,
                    frame: {
                        fmt: d.fmt,
                        enc: d.enc,
                        w: typeof d.w === "number" ? d.w : 0,
                        h: typeof d.h === "number" ? d.h : 0,
                        data: d.data,
                        ...(typeof d.cssData === "string" && d.cssData.length > 0 ? {cssData: d.cssData} : {}),
                        ...(typeof d.styleHash === "string" && d.styleHash.length > 0 ? {styleHash: d.styleHash} : {}),
                    },
                };
                // Sampling — replace a frame recorded inside the spacing
                // window (the newest state wins), else append.
                const lastFrameIdx = findLastFrameIndex(events);
                if (lastFrameIdx >= 0 && at - events[lastFrameIdx].at < REPLAY_FRAME_MIN_SPACING_MS) {
                    events[lastFrameIdx] = frameEvent;
                    return;
                }
                events.push(frameEvent);
                // Frame cap — drop the OLDEST frames when exceeded.
                let frames = countFrames(events);
                while (frames > MAX_REPLAY_FRAMES) {
                    const firstFrame = findFirstFrameIndex(events);
                    if (firstFrame < 0) break;
                    events.splice(firstFrame, 1);
                    frames -= 1;
                }
            },
        },
        {
            // THE AUDIO TRACK (#14) — every screen-share chunk the host
            // engine ships rides a window event with its pre-seal base64
            // body. Capped: the newest MAX_REPLAY_AUDIO chunks are kept
            // (a long session keeps its tail, matching the frame cap's
            // policy).
            type: "praxam:collab-audio-sent",
            fn: (e) => {
                const d = (e as CustomEvent<{mime?: string; seq?: number; data?: string}>).detail ?? {};
                if (typeof d.data !== "string" || d.data.length === 0) return;
                if (typeof d.mime !== "string" || typeof d.seq !== "number") return;
                events.push({
                    at: performance.now() - start,
                    actor: localActor,
                    kind: "audio",
                    label: `audio chunk ${d.seq}`,
                    audio: {mime: d.mime, seq: d.seq, data: d.data},
                });
                // Audio cap — keep the newest chunks only.
                let audioCount = 0;
                for (const ev of events) if (ev.kind === "audio") audioCount += 1;
                while (audioCount > MAX_REPLAY_AUDIO_CHUNKS) {
                    const idx = events.findIndex((ev) => ev.kind === "audio");
                    if (idx < 0) break;
                    events.splice(idx, 1);
                    audioCount -= 1;
                }
            },
        },
        {
            // THE POINTER TRACK (#14) — the host's live cursor between
            // frames (sampled at the spacing below; the newest position
            // inside a window replaces the previous one).
            type: "praxam:collab-pointer-sent",
            fn: (e) => {
                const d = (e as CustomEvent<{x?: number; y?: number; inside?: boolean}>).detail ?? {};
                if (typeof d.x !== "number" || typeof d.y !== "number") return;
                const at = performance.now() - start;
                const pointerEvent: ReplayEvent = {
                    at,
                    actor: localActor,
                    kind: "pointer",
                    label: d.inside === false ? "pointer left the region" : "pointer",
                    pointer: {x: d.x, y: d.y, inside: d.inside !== false},
                };
                // Sampling — replace a pointer recorded inside the spacing
                // window (the newest position wins), else append.
                for (let i = events.length - 1; i >= 0; i--) {
                    if (events[i].kind !== "pointer") continue;
                    if (at - events[i].at < REPLAY_POINTER_MIN_SPACING_MS) events[i] = pointerEvent;
                    else events.push(pointerEvent);
                    return;
                }
                events.push(pointerEvent);
            },
        },
    ];
    for (const h of handlers) window.addEventListener(h.type, h.fn);
    const detach = () => {
        for (const h of handlers) window.removeEventListener(h.type, h.fn);
    };
    const cap = () => {
        if (events.length > MAX_REPLAY_EVENTS) events.splice(0, events.length - MAX_REPLAY_EVENTS);
    };
    return {
        count: () => events.length,
        finish: () => {
            detach();
            cap();
            return {
                format: "praxam-session-replay",
                startedAt,
                durationMs: Math.max(0, performance.now() - start),
                room,
                events: [...events].sort((a, b) => a.at - b.at),
            };
        },
        cancel: detach,
    };
}

/** Seal a recording under a passphrase (the exported file). */
export async function encryptRecording(
    recording: ReplayRecording,
    passphrase: string
): Promise<EncryptedEnvelope> {
    return encryptJson(recording, passphrase, "praxam-session-replay");
}

/** The exported recording file's shape (the shared envelope). */
export type EncryptedRecordingFile = EncryptedEnvelope;

/** Open an exported recording file. */
export async function decryptRecording(
    envelope: EncryptedEnvelope,
    passphrase: string
): Promise<ReplayRecording> {
    const parsed = await decryptJson<ReplayRecording>(envelope, passphrase, "praxam-session-replay");
    if (!Array.isArray(parsed?.events)) throw new Error("The file holds no replay events.");
    return {
        format: "praxam-session-replay",
        startedAt: parsed.startedAt ?? Date.now(),
        durationMs: parsed.durationMs ?? 0,
        room: parsed.room ?? "",
        events: parsed.events.filter(
            (e) => typeof e?.at === "number" && typeof e?.label === "string"
        ),
    };
}

/** One participant's track. */
export interface ReplayTrack {
    actor: string;
    color?: string;
    events: ReplayEvent[];
}

/** Split a recording's events into per-participant tracks (ordered
 *  by first appearance — the join order). */
export function tracksOf(recording: ReplayRecording): ReplayTrack[] {
    const order: string[] = [];
    const map = new Map<string, ReplayTrack>();
    for (const event of recording.events) {
        let track = map.get(event.actor);
        if (!track) {
            track = {actor: event.actor, color: event.color, events: []};
            map.set(event.actor, track);
            order.push(event.actor);
        }
        // Keep the first non-undefined color as the track's color.
        if (!track.color && event.color) track.color = event.color;
        track.events.push(event);
    }
    return order.map((actor) => map.get(actor)!);
}

/** The events visible at scrub-time t (all events with at <= t), the
 *  state the timeline snapshot paints. */
export function eventsAt(recording: ReplayRecording, tMs: number): ReplayEvent[] {
    return recording.events.filter((e) => e.at <= tMs);
}

/** The latest event per actor at time t — the "what each participant
 *  was doing" snapshot. */
export function latestPerActor(recording: ReplayRecording, tMs: number): ReplayEvent[] {
    const last = new Map<string, ReplayEvent>();
    for (const e of recording.events) {
        if (e.at <= tMs) last.set(e.actor, e);
    }
    return [...last.values()].sort((a, b) => b.at - a.at);
}

/** A human timecode ("1m 04s") for the scrubber. */
export function formatTimecode(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
}
