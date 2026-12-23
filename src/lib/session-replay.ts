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
            // THE AUDIO TRACK — every screen-share chunk the host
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
            // THE POINTER TRACK — the host's live cursor between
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

/* ── The INTERACTIVE HTML export (the self-contained player) ─────── */

/** The flip-book frame cap — beyond it the player samples every Nth
 *  frame and says so in its info line. */
export const MAX_HTML_PLAYER_FRAMES = 2_000;

/** The whole page's character budget — the audio track is the first
 *  thing dropped (with a note) when the page would exceed it. */
export const HTML_PLAYER_BUDGET_BYTES = 25 * 1024 * 1024;

/** One decoded, ready-to-embed frame (a data URL the caller built —
 *  the studio decodes payloads exactly the way the guest popups do). */
export interface HtmlPlayerFrame {
    /** The frame's ms offset from the recording's start. */
    at: number;
    /** The paintable image as a data: URL (SVG or JPEG). */
    url: string;
}

/** The builder's input — the decrypted recording plus the pieces the
 *  pure builder cannot produce itself (frame decoding and the audio
 *  concatenation are async/browser work; the studio does them). */
export interface InteractiveHtmlPlayerInput {
    recording: ReplayRecording;
    /** The decoded frame timeline (the caller owns decompression). */
    frames: HtmlPlayerFrame[];
    /** The concatenated audio track as one base64 body (the chunks in
     *  seq order, decoded and re-joined) — null when there is none. */
    audio?: {mime: string; base64: string} | null;
    /** The page budget override (tests inject tight budgets; the
     *  default is HTML_PLAYER_BUDGET_BYTES). */
    budgetBytes?: number;
}

/** The builder's result — the page plus the honest note about any
 *  cap that clipped the export (nothing is dropped silently). */
export interface InteractiveHtmlPlayerResult {
    html: string;
    note?: string;
}

/** Stride-sample a frame list: every stride-th frame plus always the
 *  last one — a sampled timeline keeps its tail. Pure. */
function sampleFramesByStride(frames: HtmlPlayerFrame[], stride: number): HtmlPlayerFrame[] {
    if (stride <= 1) return frames;
    const out: HtmlPlayerFrame[] = [];
    for (let i = 0; i < frames.length; i += stride) {
        out.push(frames[i]);
    }
    const last = frames[frames.length - 1];
    if (last && out[out.length - 1] !== last) out.push(last);
    return out;
}

/** HTML-escape the handful of characters that matter in text nodes and
 *  attribute values — the page's static labels. Pure. */
function escapeHtml(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Serialize one payload for embedding inside the page's <script> —
 *  JSON with every `</` JSON-escaped (`\/` is a legal JSON escape), so
 *  a transcript line or frame payload can never close the tag early
 *  or smuggle markup. Pure. */
function jsonForScript(value: unknown): string {
    return JSON.stringify(value).replace(/<\//g, "<\\/");
}

/**
 * Build the self-contained INTERACTIVE HTML PLAYER for one recording
 * (the "Export interactive HTML" option): a single .html file with
 * ZERO external dependencies — the decoded frame timeline embedded as
 * a flip-book <img> player (play/pause, scrubber, frame counter), the
 * transcript track highlighted as the playhead passes, and the audio
 * as an embedded base64 data: URL <audio> element when present.
 *
 * Caps, applied honestly and always surfaced in the page's info line
 * and the returned note: at most MAX_HTML_PLAYER_FRAMES frames (more
 * sample every Nth frame), and a total page budget of
 * HTML_PLAYER_BUDGET_BYTES characters — the audio drops first, then
 * the frame stride doubles until the page fits. Pure.
 */
export function BuildInteractiveHtmlPlayer(input: InteractiveHtmlPlayerInput): InteractiveHtmlPlayerResult {
    const recording = input.recording;
    const budget = input.budgetBytes ?? HTML_PLAYER_BUDGET_BYTES;
    const notes: string[] = [];
    // FRAME SAMPLING — keep at most the cap, every Nth frame, tail
    // preserved; the info line says exactly what was thinned.
    const totalFrames = input.frames.length;
    let stride = Math.ceil(totalFrames / MAX_HTML_PLAYER_FRAMES) || 1;
    if (totalFrames > MAX_HTML_PLAYER_FRAMES) {
        notes.push(`The recording holds ${totalFrames.toLocaleString("en-US")} frames — the player samples every ${stride}${stride === 2 ? "nd" : stride === 3 ? "rd" : "th"} frame (the last frame is always kept).`);
    }
    let frames = sampleFramesByStride(input.frames, stride);
    // The tracks the page carries.
    const transcript = recording.events.filter((e) => e.kind === "transcript").map((e) => ({at: e.at, actor: e.actor, color: e.color ?? "#0ea9e9", label: e.label}));
    const startedAt = Number.isFinite(recording.startedAt) ? recording.startedAt : 0;
    const audio = input.audio && input.audio.base64.length > 0 ? input.audio : null;
    const audioMime = audio && audio.mime.length > 0 ? audio.mime : "audio/webm";
    // The audio's SELF-CONTAINED data: URL — the <audio> element rides
    // it directly (the base64 body is attribute-safe by construction;
    // the recorded mime is entity-escaped on the way in).
    const audioUrl = audio ? `data:${audioMime};base64,${audio.base64}` : "";
    /** The budget's honest label — "25 MB" for the default, the exact
     *  byte count for a tighter injected budget. */
    const budgetLabel = budget >= 1024 * 1024 ? `${Math.round(budget / (1024 * 1024))} MB` : `${budget.toLocaleString("en-US")}-byte`;
    /** Assemble the page for the current frame stride + audio pick. */
    const buildPage = (withAudio: boolean): string => {
        const shownFrames = frames.map((f) => ({at: f.at, url: f.url}));
        const data = {
            durationMs: Math.max(1, Math.round(recording.durationMs)),
            room: recording.room,
            startedAt,
            frames: shownFrames,
            transcript,
        };
        // The info line — the honest caps the export applied.
        const frameInfo = totalFrames > shownFrames.length
            ? `${shownFrames.length.toLocaleString("en-US")} of ${totalFrames.toLocaleString("en-US")} frames (sampled)`
            : `${shownFrames.length.toLocaleString("en-US")} frame${shownFrames.length === 1 ? "" : "s"}`;
        const audioInfo = audio ? (withAudio ? "audio embedded" : "audio dropped (page budget)") : "no audio track";
        const title = `Praxam session replay — ${recording.room || "session"}`;
        const head =
            "<!DOCTYPE html>\n" +
            "<html lang=\"en\">\n" +
            "<head>\n" +
            "<meta charset=\"utf-8\">\n" +
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n" +
            "<title>" + escapeHtml(title) + "</title>\n" +
            "<style>\n" +
            "body{margin:0;font:14px/1.5 system-ui,-apple-system,sans-serif;background:#0b0e14;color:#e6e9ef}\n" +
            "main{max-width:960px;margin:0 auto;padding:20px}\n" +
            "h1{font-size:18px;margin:0 0 4px}\n" +
            ".info{font-size:12px;color:#8b93a3;margin:0 0 14px}\n" +
            ".stage{position:relative;background:#fff;border-radius:10px;overflow:hidden;border:1px solid #2a3142}\n" +
            ".stage img{display:block;width:100%;height:auto;min-height:120px;object-fit:contain;object-position:top}\n" +
            ".stage .placeholder{display:flex;align-items:center;justify-content:center;height:160px;color:#667;font-size:13px}\n" +
            ".controls{display:flex;align-items:center;gap:10px;margin:10px 0;padding:10px;background:#151a26;border-radius:10px;border:1px solid #2a3142}\n" +
            "button{font:inherit;padding:6px 14px;border-radius:8px;border:1px solid #3a4358;background:#1c2233;color:#e6e9ef;cursor:pointer}\n" +
            "button:hover{background:#232b40}\n" +
            "input[type=range]{flex:1;accent-color:#10b981}\n" +
            ".counter{font-variant-numeric:tabular-nums;font-size:12px;color:#8b93a3;white-space:nowrap}\n" +
            "audio{width:100%;margin:0 0 14px}\n" +
            "h2{font-size:13px;margin:18px 0 6px;color:#aab3c5;text-transform:uppercase;letter-spacing:0.08em}\n" +
            "#transcript{list-style:none;margin:0;padding:8px 10px;background:#151a26;border-radius:10px;border:1px solid #2a3142;max-height:280px;overflow-y:auto;font-size:13px}\n" +
            "#transcript li{display:flex;gap:8px;padding:3px 6px;border-radius:6px;color:#aab3c5}\n" +
            "#transcript li .t{font-variant-numeric:tabular-nums;color:#66718a;white-space:nowrap}\n" +
            "#transcript li .who{white-space:nowrap;font-weight:600}\n" +
            "#transcript li.active{background:rgba(16,185,129,0.14);color:#e6e9ef}\n" +
            "#transcript li.future{opacity:0.45}\n" +
            "</style>\n" +
            "</head>\n" +
            "<body>\n" +
            "<main>\n" +
            "<h1>" + escapeHtml(title) + "</h1>\n" +
            "<p class=\"info\">" + escapeHtml(frameInfo) + " · duration " + escapeHtml(formatTimecode(recording.durationMs)) + " · " + escapeHtml(audioInfo) + " · recorded " + escapeHtml(new Date(startedAt).toISOString()) + "</p>\n" +
            "<div class=\"stage\"><img id=\"frame\" alt=\"The recorded host frame at the playhead\" hidden><div id=\"placeholder\" class=\"placeholder\">Scrub forward past the first recorded frame.</div></div>\n" +
            "<div class=\"controls\">\n" +
            "<button id=\"play\" type=\"button\" aria-label=\"Play or pause the replay\">Play</button>\n" +
            "<input id=\"scrub\" type=\"range\" min=\"0\" max=\"" + data.durationMs + "\" value=\"0\" aria-label=\"The replay timeline\">\n" +
            "<span id=\"clock\" class=\"counter\">0:00 / " + escapeHtml(formatTimecode(recording.durationMs)) + "</span>\n" +
            "<span id=\"count\" class=\"counter\">– / –</span>\n" +
            "</div>\n" +
            (withAudio && audio ? "<audio id=\"audio\" controls preload=\"auto\" src=\"" + escapeHtml(audioUrl) + "\"></audio>\n" : "") +
            (transcript.length > 0
                ? "<h2>Transcript</h2>\n<ol id=\"transcript\" aria-label=\"The session transcript\"></ol>\n"
                : "") +
            "<script>\n" +
            "const DATA = " + jsonForScript(data) + ";\n" +
            "(() => {\n" +
            "    const frame = document.getElementById('frame');\n" +
            "    const placeholder = document.getElementById('placeholder');\n" +
            "    const scrub = document.getElementById('scrub');\n" +
            "    const playBtn = document.getElementById('play');\n" +
            "    const clock = document.getElementById('clock');\n" +
            "    const count = document.getElementById('count');\n" +
            "    const list = document.getElementById('transcript');\n" +
            "    const audioEl = document.getElementById('audio');\n" +
            "    let t = 0, playing = false, raf = 0, lastTick = 0;\n" +
            "    const fmt = (ms) => Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');\n" +
            "    for (const line of DATA.transcript) {\n" +
            "        const li = document.createElement('li');\n" +
            "        const tEl = document.createElement('span'); tEl.className = 't'; tEl.textContent = fmt(line.at);\n" +
            "        const who = document.createElement('span'); who.className = 'who'; who.style.color = line.color; who.textContent = line.actor + ':';\n" +
            "        const body = document.createElement('span'); body.textContent = line.label;\n" +
            "        li.append(tEl, who, body); list && list.appendChild(li);\n" +
            "    }\n" +
            "    const render = () => {\n" +
            "        let idx = -1;\n" +
            "        for (let i = 0; i < DATA.frames.length; i++) { if (DATA.frames[i].at <= t) idx = i; else break; }\n" +
            "        if (idx < 0) { frame.hidden = true; placeholder.hidden = false; count.textContent = '– / ' + DATA.frames.length; }\n" +
            "        else { frame.hidden = false; placeholder.hidden = true; frame.src = DATA.frames[idx].url; count.textContent = (idx + 1) + ' / ' + DATA.frames.length; }\n" +
            "        clock.textContent = fmt(t) + ' / ' + fmt(DATA.durationMs);\n" +
            "        scrub.value = String(Math.round(t));\n" +
            "        if (list) {\n" +
            "            const items = list.children;\n" +
            "            for (let i = 0; i < DATA.transcript.length; i++) {\n" +
            "                const spoken = DATA.transcript[i].at <= t;\n" +
            "                const active = spoken && (i === DATA.transcript.length - 1 || DATA.transcript[i + 1].at > t);\n" +
            "                items[i].classList.toggle('active', active);\n" +
            "                items[i].classList.toggle('future', !spoken);\n" +
            "            }\n" +
            "        }\n" +
            "    };\n" +
            "    const step = (now) => {\n" +
            "        t = Math.min(DATA.durationMs, t + (now - lastTick));\n" +
            "        lastTick = now;\n" +
            "        render();\n" +
            "        if (t >= DATA.durationMs) { pause(); return; }\n" +
            "        raf = requestAnimationFrame(step);\n" +
            "    };\n" +
            "    function pause() { playing = false; playBtn.textContent = 'Play'; cancelAnimationFrame(raf); audioEl && audioEl.pause(); }\n" +
            "    function play() {\n" +
            "        if (t >= DATA.durationMs) t = 0;\n" +
            "        playing = true; playBtn.textContent = 'Pause'; lastTick = performance.now();\n" +
            "        if (audioEl) { try { audioEl.currentTime = t / 1000; audioEl.play(); } catch (e) { /* seek/play unsupported — the picture still runs */ } }\n" +
            "        raf = requestAnimationFrame(step);\n" +
            "    }\n" +
            "    playBtn.addEventListener('click', () => (playing ? pause() : play()));\n" +
            "    scrub.addEventListener('input', () => {\n" +
            "        pause();\n" +
            "        t = Number(scrub.value);\n" +
            "        if (audioEl) { try { audioEl.currentTime = t / 1000; } catch (e) { /* best-effort sync */ } }\n" +
            "        render();\n" +
            "    });\n" +
            "    render();\n" +
            "})();\n" +
            "</script>\n" +
            "</main>\n" +
            "</body>\n</html>";
        return head;
    };
    // BUDGET — the audio drops first (with a note), then the frame
    // stride doubles until the page fits its budget.
    let audioDropped = false;
    let html = buildPage(true);
    if (audio && html.length > budget) {
        notes.push(`The audio track was dropped: with it embedded the page would exceed the ${budgetLabel} budget.`);
        audioDropped = true;
        html = buildPage(false);
    }
    while (html.length > budget && frames.length > 1) {
        stride *= 2;
        const thinned = sampleFramesByStride(input.frames, stride);
        // No further progress possible — the stride already spans the
        // whole timeline (the two-frame floor: first + last). The page's
        // fixed shell alone is what exceeds the budget now; keep the
        // floor instead of looping forever, and say so.
        if (thinned.length === frames.length) {
            notes.push(`The frame timeline was held at ${frames.length} frames — the page's fixed player shell alone would not fit the ${budgetLabel} budget, so no further sampling could shrink it.`);
            break;
        }
        notes.push(`The frame timeline was further sampled (every ${stride}${stride === 2 ? "nd" : stride === 3 ? "rd" : "th"} frame) to fit the ${budgetLabel} budget.`);
        frames = thinned;
        html = buildPage(!audioDropped);
    }
    return notes.length > 0 ? {html, note: notes.join(" ")} : {html};
}
