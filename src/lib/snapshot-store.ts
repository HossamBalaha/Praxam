/**
 * Server-side snapshot store — the SHORT-LINK half of the Publish
 * Snapshot flow (the "make it like bitly or a Google shortener" fix).
 *
 * The self-contained share link packs the whole workspace into the
 * URL hash (#praxam=…), which works with no server at all — but real
 * snapshots are thousands of characters, read terribly in a chat, and
 * can never fit a QR code. When Praxam runs its own server (the
 * default: dev, production, desktop), publishing ALSO stores the
 * validated payload once and hands back a short code:
 *
 *   http://192.168.1.5:3333/s/Ab3xY9kQ
 *
 * — the /s/<code> route loads the stored payload and redirects to
 * /ide#praxam=<payload>, so the boot side restores it exactly like a
 * full link. The long self-contained link stays available in the
 * share sheet as the offline fallback (static hosting, no server).
 *
 * Storage: <praxam home>/.snapshots/<code>.json (one JSON file per
 * snapshot, atomic temp-file writes, 0600) — the same ~/.praxam
 * convention the AI keyring uses. A capped LRU (oldest mtime evicted)
 * keeps marathon use from growing the directory without bound.
 *
 * Server-only module (node:fs / node:crypto / node:zlib); the client
 * only ever sees the code through the API response.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {randomInt} from "node:crypto";
import {inflateRawSync} from "node:zlib";
import {parseSnapshotJson, parseSnapshotPayload} from "@/lib/snapshot-link";

/** The snapshots root (~/.praxam/snapshots unless overridden). */
function snapshotsDir(): string {
    const override = process.env.PRAXAM_KEYRING_DIR;
    const home = override && override.trim() ? override.trim() : path.join(os.homedir(), ".praxam");
    return path.join(home, "snapshots");
}

/** How many stored snapshots are kept before the oldest is evicted. */
export const MAX_STORED_SNAPSHOTS = 500;

/** The hard payload ceiling a stored snapshot may carry (chars). The
 * share codec caps content at 1.5 MB; base64 inflates by 4/3, so 2.2 M
 * chars covers the worst legal plain form with headroom. */
export const MAX_PAYLOAD_CHARS = 2_200_000;

/** The code alphabet — bitly-style: unambiguous base62 (no 0/O, 1/l,
 * I), so codes stay readable when spoken or retyped. */
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Code length — 62^8 ≈ 1.6 × 10^13 codes; guessing one is hopeless. */
const CODE_LENGTH = 8;

/** A valid code shape: exactly 8 chars of the alphabet above. */
export function isValidSnapshotCode(code: string): boolean {
    if (typeof code !== "string" || code.length !== CODE_LENGTH) return false;
    for (const ch of code) {
        if (!CODE_ALPHABET.includes(ch)) return false;
    }
    return true;
}

/**
 * Validate a payload exactly the way the boot side will consume it:
 * the plain form (plain base64 of the JSON document) parses fully; the
 * compressed form (`C` + base64 of raw-DEFLATED JSON) inflates and then
 * parses the same way. Anything malformed → null (the store refuses
 * it). Full validation means a stored snapshot can NEVER redirect the
 * /s/ route into a boot-time parse error.
 */
export function validateSnapshotPayload(payload: string): string | null {
    if (typeof payload !== "string" || payload.length === 0) return null;
    if (payload.length > MAX_PAYLOAD_CHARS) return null;
    try {
        if (payload.startsWith("C")) {
            // The compressed v2 form: inflate the base64 body and parse
            // the JSON document (the same validation parseSnapshotJson
            // applies to the plain form).
            const base64 = payload.slice(1).replace(/-/g, "+").replace(/_/g, "/");
            const inflated = inflateRawSync(Buffer.from(base64, "base64"));
            const parsed = parseSnapshotJson(inflated.toString("utf8"));
            return parsed ? payload : null;
        }
        return parseSnapshotPayload(payload) ? payload : null;
    } catch {
        return null;
    }
}

/** Generate a fresh code (collision-checked by the caller). */
function newCode(): string {
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
    }
    return code;
}

/** The stored document shape (v1). */
interface StoredSnapshot {
    v: 1;
    name: string;
    payload: string;
    savedAt: number;
}

/** Read one stored snapshot by code (null when absent/corrupt). */
export function loadSnapshot(code: string): StoredSnapshot | null {
    if (!isValidSnapshotCode(code)) return null;
    const file = path.join(snapshotsDir(), `${code}.json`);
    try {
        const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as StoredSnapshot;
        if (
            parsed &&
            parsed.v === 1 &&
            typeof parsed.name === "string" &&
            typeof parsed.payload === "string" &&
            typeof parsed.savedAt === "number"
        ) {
            return parsed;
        }
        return null;
    } catch {
        return null;
    }
}

/** Store a validated payload under a fresh code. Returns the code, or
 * null when the disk refuses (read-only home, full disk, …) — the
 * caller falls back to the long self-contained link. The name is
 * trimmed/clamped the same way the codec clamps it. */
export function saveSnapshot(name: string, payload: string): string | null {
    const cleanName = (typeof name === "string" ? name : "").trim().slice(0, 80);
    try {
        const dir = snapshotsDir();
        fs.mkdirSync(dir, {recursive: true});
        // The LRU sweep first: with MAX_STORED_SNAPSHOTS or more files,
        // evict the oldest-modified until we are under the cap.
        try {
            const entries = fs
                .readdirSync(dir)
                .filter((f) => f.endsWith(".json"))
                .map((f) => {
                    const full = path.join(dir, f);
                    return {full, mtime: fs.statSync(full).mtimeMs};
                })
                .sort((a, b) => a.mtime - b.mtime);
            const excess = entries.length - (MAX_STORED_SNAPSHOTS - 1);
            for (let i = 0; i < excess; i++) {
                fs.rmSync(entries[i].full, {force: true});
            }
        } catch {
            /* the sweep is best-effort — a failed stat must not block the save */
        }
        // Collision-checked write: 8 tries, then give up (the odds of
        // two collisions in 1.6 × 10^13 are ~zero anyway).
        for (let attempt = 0; attempt < 8; attempt++) {
            const code = newCode();
            const file = path.join(dir, `${code}.json`);
            if (fs.existsSync(file)) continue;
            const doc: StoredSnapshot = {
                v: 1,
                name: cleanName || "shared snapshot",
                payload,
                savedAt: Date.now(),
            };
            // Atomic write: temp file + rename, 0600 like the keyring.
            const tmp = `${file}.tmp-${Date.now()}-${process.pid}`;
            fs.writeFileSync(tmp, JSON.stringify(doc), {mode: 0o600});
            fs.renameSync(tmp, file);
            try {
                fs.chmodSync(file, 0o600);
            } catch {
                /* best-effort tightening */
            }
            return code;
        }
        return null;
    } catch {
        return null;
    }
}
