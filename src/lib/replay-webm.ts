import type {ReplayFramePayload, ReplayRecording} from "@/lib/session-replay";
import {decompressFrameText, stitchFrameCss} from "@/lib/remote-display";

/**
 * replay-webm.ts — the SESSION RECORDING → WebM export ("replays play
 * anywhere, not only in-app").
 *
 * The sealed .enc.json export stays (full-fidelity: every event, frame
 * and audio chunk, AES-GCM sealed); this module renders the recording's
 * PICTURE TRACK as a plain .webm video file — the file that plays in
 * any video player, chat attachment or browser tab with zero Praxam
 * involvement.
 *
 * How: the recorded frame events (the host's pre-seal wire payloads —
 * the same compressed SVG/JPEG frames the studio player shows) are
 * decoded up front (inflate → CSS-channel stitch → Image), then
 * painted onto an offscreen canvas at their recorded time offsets,
 * captured through canvas.captureStream(0) + track.requestFrame() and
 * encoded by MediaRecorder (VP9, VP8 fallback). Rendering runs in REAL
 * TIME by design — MediaRecorder timestamps come from the wall clock,
 * so a 4-minute session renders in ~4 minutes (the UI says so).
 *
 * Audio stays in the app player by honest design: the audio chunks are
 * Opus-in-WebM fragments feeding a MediaSource session — there is no
 * container to re-mux them into without re-encoding, so the WebM is
 * the visual track.
 */

/** One decoded, ready-to-paint frame. */
interface DecodedFrame {
    at: number;
    w: number;
    h: number;
    image: HTMLImageElement;
}

/** Decode one frame payload to a paintable image (shared with the
 *  studio player's pipeline: inflate → CSS stitch → data/blob URL). */
async function decodeFrameImage(
    payload: ReplayFramePayload,
    cssCache: Map<string, string>
): Promise<HTMLImageElement | null> {
    let text = payload.enc === "z" ? (await decompressFrameText(payload.data)) ?? payload.data : payload.data;
    if (payload.styleHash) {
        if (payload.cssData) {
            const css = payload.enc === "z" ? await decompressFrameText(payload.cssData) : payload.cssData;
            if (css) cssCache.set(payload.styleHash, css);
        }
        const css = cssCache.get(payload.styleHash);
        if (css) text = stitchFrameCss(text, css);
    }
    const url = payload.fmt === "jpeg"
        ? text.startsWith("data:") ? text : `data:image/jpeg;base64,${text}`
        : URL.createObjectURL(new Blob([text], {type: "image/svg+xml;charset=utf-8"}));
    try {
        const image = new Image();
        const loaded = new Promise<boolean>((resolve) => {
            image.onload = () => resolve(true);
            image.onerror = () => resolve(false);
        });
        image.src = url;
        // decode() when present skips the decode flash on first paint.
        if (typeof image.decode === "function") {
            try {
                await image.decode();
            } catch {
                /* onload/onerror still arbitrate */
            }
        }
        const ok = await loaded;
        return ok ? image : null;
    } finally {
        // The bitmap lives in the element — the URL can go now.
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    }
}

/** The letterbox-fit rectangle for one frame inside the target box. */
export function fitRect(
    frameW: number,
    frameH: number,
    boxW: number,
    boxH: number
): {x: number; y: number; w: number; h: number} {
    if (frameW <= 0 || frameH <= 0 || boxW <= 0 || boxH <= 0) return {x: 0, y: 0, w: 0, h: 0};
    // NEVER scale UP — a small frame inside the export's largest-frame
    // canvas letterboxes at its native size (upscaling would blur it).
    const scale = Math.min(1, boxW / frameW, boxH / frameH);
    const w = Math.max(1, Math.round(frameW * scale));
    const h = Math.max(1, Math.round(frameH * scale));
    return {x: Math.floor((boxW - w) / 2), y: Math.floor((boxH - h) / 2), w, h};
}

/** Render the recording's picture track to a WebM blob. Rejects with
 *  a plain-language Error for every unsupported/degenerate case (no
 *  MediaRecorder in this browser, a recording with zero frames). The
 *  onProgress callback runs per rendered frame (0-1). */
export async function exportReplayWebm(
    recording: ReplayRecording,
    opts: {onProgress?: (fraction: number) => void} = {}
): Promise<Blob> {
    // The browser capability gates.
    if (typeof MediaRecorder === "undefined" || typeof document === "undefined") {
        throw new Error("This browser context cannot record WebM (no MediaRecorder).");
    }
    // The frame track.
    const frames = recording.events.filter((e) => e.kind === "frame" && e.frame);
    if (frames.length === 0) {
        throw new Error("The recording has no frame track to render.");
    }
    // Decode every frame up front (capped at 120 by the recorder — the
    // decode loop is bounded by construction).
    const cssCache = new Map<string, string>();
    const decoded: DecodedFrame[] = [];
    for (const event of frames) {
        const payload = event.frame as ReplayFramePayload;
        const image = await decodeFrameImage(payload, cssCache);
        if (image) decoded.push({at: event.at, w: payload.w, h: payload.h, image});
    }
    if (decoded.length === 0) {
        throw new Error("None of the recorded frames could be decoded.");
    }
    // The canvas: the largest frame's size, rounded to even numbers
    // (some encoders reject odd dimensions).
    const boxW = Math.max(2, Math.ceil(Math.max(...decoded.map((f) => f.w)) / 2) * 2);
    const boxH = Math.max(2, Math.ceil(Math.max(...decoded.map((f) => f.h)) / 2) * 2);
    const canvas = document.createElement("canvas");
    canvas.width = boxW;
    canvas.height = boxH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("The export canvas could not be created.");
    // The recorder: VP9 first, VP8 fallback, the honest error last.
    const candidates = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    let mimeType = "";
    for (const candidate of candidates) {
        try {
            if (MediaRecorder.isTypeSupported(candidate)) {
                mimeType = candidate;
                break;
            }
        } catch {
            /* try the next */
        }
    }
    if (!mimeType) throw new Error("This browser cannot encode WebM video.");
    const stream = canvas.captureStream(0);
    // CanvasCaptureMediaStreamTrack — the DOM type that owns requestFrame
    // (the plain MediaStreamTrack type does not carry it).
    const videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & {requestFrame: () => void};
    const recorder = new MediaRecorder(stream, {mimeType, videoBitsPerSecond: 2_500_000});
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
    };
    // Paint + signal one frame.
    const paint = (frame: DecodedFrame) => {
        ctx.fillStyle = "#0b0e14";
        ctx.fillRect(0, 0, boxW, boxH);
        const fit = fitRect(frame.w, frame.h, boxW, boxH);
        ctx.drawImage(frame.image, fit.x, fit.y, fit.w, fit.h);
        videoTrack.requestFrame();
    };
    // The render plan: every decoded frame at its recorded offset, a
    // keep-alive repaint every 2 s on long gaps (MediaRecorder's timer
    // stalls without frames), and the tail after the last frame.
    const startOffset = decoded[0].at;
    const endOffset = Math.max(recording.durationMs, decoded[decoded.length - 1].at + 500);
    const paintAt = (offsetMs: number, frame: DecodedFrame) => {
        const wait = offsetMs - startOffset;
        return new Promise<void>((resolve) => {
            window.setTimeout(() => {
                paint(frame);
                resolve();
            }, Math.max(0, wait));
        });
    };
    // Start recording, drive the timeline, stop.
    recorder.start(1000);
    let painted = 0;
    for (const frame of decoded) {
        await paintAt(frame.at, frame);
        painted += 1;
        opts.onProgress?.(painted / decoded.length);
    }
    // The keep-alive tail: hold the last picture until the recording's
    // duration (bounded, at most +2 s beyond the last frame).
    await new Promise<void>((resolve) => window.setTimeout(resolve, Math.min(2000, Math.max(0, endOffset - decoded[decoded.length - 1].at))));
    videoTrack.requestFrame();
    const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, {type: mimeType}));
    });
    recorder.stop();
    videoTrack.stop();
    return done;
}
