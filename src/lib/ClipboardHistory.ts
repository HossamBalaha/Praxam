"use client";

/**
 * ClipboardHistory — the app-wide COPY history store , the
 * Windows Win+V feature brought into the IDE.
 *
 * Every text copy the user makes is recorded — user selections (the
 * document `copy` event: Ctrl+C, context-menu Copy, Edit ▸ Copy) AND
 * the ~40 programmatic copy sites (copy path, copy output, copy as
 * Markdown…) through ONE central patch of navigator.clipboard.writeText
 * installed by InitClipboardHistory (no call site changes needed).
 *
 * The store is pure data + localStorage persistence:
 *   ▸ entries: {id, text, recordedAt, source} — newest first;
 *   ▸ deduped: re-copying the same text moves the entry back to the
 *     top with a fresh stamp (never a duplicate row);
 *   ▸ capped per entry (64 KB) and in total (the configurable
 *     clipboardHistoryMax, Settings ▸ History);
 *   ▸ gated by the clipboardHistoryEnabled setting (recordings are
 *     skipped entirely while off — nothing touches the disk);
 *   ▸ the storage key is praxam.clipboardHistory (plain localStorage,
 *     text only — the settings row says so explicitly).
 *
 * The UI (ClipboardHistoryDialog) reads through GetClipboardHistory()
 * and subscribes through SubscribeClipboardHistory (plus the
 * praxam:clipboard-changed window event for anything else that wants
 * to react).
 */

import {loadSettings} from "@/lib/settings";

/** The recorded-clipboard entry shape (one row in the dialog). */
export interface ClipboardHistoryItem {
    /** Stable unique id (a monotonic counter + timestamp). */
    id: string;
    /** The copied text (capped at ENTRY_TEXT_CAP bytes). */
    text: string;
    /** Wall-clock ms when the entry was (re)recorded. */
    recordedAt: number;
    /** Where the copy came from — "selection" (user copy) or "app"
     *  (a programmatic writeText call). */
    source: "selection" | "app";
    /** True when the text LOOKS like a secret (API key prefix, private
     *  key block, high-entropy token, card-shaped number) — the dialog
     *  renders it MASKED until explicitly revealed ("clipboard history
     *  retains sensitive values with no expiry or redaction"). */
    sensitive?: boolean;
}

/** The localStorage key the history persists under. */
const STORAGE_KEY = "praxam.clipboardHistory";

/** Per-entry text cap — a giant terminal dump never floods the store. */
const ENTRY_TEXT_CAP = 64 * 1024;

/** The loaded history (newest first) — lazily hydrated from storage. */
let items: ClipboardHistoryItem[] | null = null;

/** Monotonic id counter (seeded from the newest stored entry). */
let idCounter = 0;

/** The change listeners (the dialog + anything else interested). */
const listeners = new Set<() => void>();

/** Load the history from localStorage once ( SSR-safe no-op). */
function ensureLoaded(): ClipboardHistoryItem[] {
    if (items !== null) return items;
    // Start empty until the first successful storage read.
    items = [];
    if (typeof window === "undefined") return items;
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as ClipboardHistoryItem[];
            if (Array.isArray(parsed)) {
                // Keep only well-formed entries (defensive against a
                // corrupted or hand-edited store).
                items = parsed.filter(
                    (entry) => typeof entry?.text === "string" && typeof entry?.recordedAt === "number"
                );
            }
        }
    } catch {
        /* unreadable / corrupted — an empty store is fine. */
    }
    // Seed the id counter past every stored id.
    for (const entry of items) {
        const numeric = Number(entry.id.split("-")[0]);
        if (Number.isFinite(numeric) && numeric > idCounter) idCounter = numeric;
    }
    return items;
}

/** Persist the store (best-effort — quota errors are swallowed). */
function persist(): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items ?? []));
    } catch {
        /* over quota — the in-memory store keeps working. */
    }
}

/** Notify every listener + broadcast the window event. */
function notifyChanged(): void {
    for (const listener of listeners) listener();
    if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("praxam:clipboard-changed"));
    }
}

/** Read the history settings live (enable + max items + the
 *  full capture set: minimum entry size, duplicate policy and whether
 *  programmatic app copies record) through the SAME cached loader the
 *  rest of the app uses. */
function readSettings(): {
    enabled: boolean;
    max: number;
    minChars: number;
    dedupe: "top" | "keep";
    recordAppCopies: boolean;
} {
    try {
        const settings = loadSettings();
        return {
            enabled: settings.clipboardHistoryEnabled !== false,
            max: Number.isFinite(settings.clipboardHistoryMax) && settings.clipboardHistoryMax > 0
                ? settings.clipboardHistoryMax
                : 50,
            minChars: Number.isFinite(settings.clipboardHistoryMinChars) && settings.clipboardHistoryMinChars > 0
                ? settings.clipboardHistoryMinChars
                : 1,
            // An unknown persisted value falls back to the default policy.
            dedupe: settings.clipboardHistoryDedupe === "keep" ? "keep" : "top",
            recordAppCopies: settings.clipboardRecordAppCopies !== false,
        };
    } catch {
        /* unreadable — the defaults below apply. */
    }
    return {enabled: true, max: 50, minChars: 1, dedupe: "top", recordAppCopies: true};
}

/** Record one copied text (the shared entry point for both capture
 *  paths). No-op while the feature is disabled; a re-copy of the newest
 *  text refreshes its stamp instead of duplicating. full
 *  settings round: copies shorter than the configured minimum size are
 *  skipped, programmatic (app) copies can be excluded entirely, and the
 *  duplicate policy decides whether a re-copy REORDERS the list
 *  ("top", the Windows behavior) or only refreshes the stamp
 *  ("keep" — a stable order). */
/** Secret-shape heuristics — known provider key prefixes, PEM private
 *  key blocks, Luhn-valid card numbers, and long high-entropy tokens.
 *  A POSITIVE is masked in the UI (the full text still pastes — the
 *  user copied it on purpose); a false positive only costs a reveal
 *  click. */
export function LooksSensitiveClipboardText(text: string): boolean {
    const t = text.trim();
    if (t.length === 0) return false;
    // PEM private keys.
    if (/-----BEGIN (RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/.test(t)) return true;
    // Known provider key prefixes.
    if (/^(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|AI[0-9A-Za-z-]{30,})/.test(t)) return true;
    // Luhn-valid card-shaped numbers (13-19 digits, spaces/dashes ok).
    const digits = t.replace(/[\s-]/g, "");
    if (/^\d{13,19}$/.test(digits)) {
        let sum = 0;
        let alt = false;
        for (let i = digits.length - 1; i >= 0; i--) {
            let d = digits.charCodeAt(i) - 48;
            if (alt) {
                d *= 2;
                if (d > 9) d -= 9;
            }
            sum += d;
            alt = !alt;
        }
        if (sum % 10 === 0) return true;
    }
    // Long single-token high-entropy strings (a password-manager paste).
    if (t.length >= 24 && !/\s/.test(t) && /^[A-Za-z0-9+/_=-]+$/.test(t)) {
        const classes = (/[a-z]/.test(t) ? 1 : 0) + (/[A-Z]/.test(t) ? 1 : 0) + (/[0-9]/.test(t) ? 1 : 0) + (/[^A-Za-z0-9]/.test(t) ? 1 : 0);
        if (classes >= 3) return true;
    }
    return false;
}

/** Time-based expiry — sensitive entries older than TTL_MINUTES drop on
 *  read/capture; ordinary entries expire after a day (the history is a
 *  clipboard, not a vault: "clipboard history retains sensitive values
 *  with no expiry or redaction"). */
const SENSITIVE_TTL_MS = 30 * 60 * 1000;
const ORDINARY_TTL_MS = 24 * 60 * 60 * 1000;

function PruneExpired(store: ClipboardHistoryItem[]): boolean {
    if (store.length === 0) return false;
    const now = Date.now();
    const kept = store.filter((entry) => {
        const ttl = entry.sensitive === true ? SENSITIVE_TTL_MS : ORDINARY_TTL_MS;
        return now - entry.recordedAt < ttl;
    });
    if (kept.length === store.length) return false;
    store.length = 0;
    store.push(...kept);
    return true;
}

export function RecordClipboardText(text: string, source: "selection" | "app"): void {
    // Only real text records.
    if (typeof text !== "string" || text.length === 0) return;
    // Respect the enable switch + the capture policy on EVERY capture
    // (flipping a setting off stops that path immediately — no restart
    // needed).
    const {enabled, max, minChars, dedupe, recordAppCopies} = readSettings();
    if (!enabled) return;
    // The app-copy toggle: tool-button copies (copy path, copy output…)
    // are excludable so they never clutter the history.
    if (source === "app" && !recordAppCopies) return;
    const store = ensureLoaded();
    // Cap giant entries so one huge dump cannot flood the store.
    const capped = text.length > ENTRY_TEXT_CAP ? text.slice(0, ENTRY_TEXT_CAP) : text;
    // The minimum-size filter applies AFTER capping (the configured
    // length is in characters of the recorded text).
    if (capped.length < minChars) return;
    // A re-copy of the NEWEST entry refreshes its stamp and position.
    if (store.length > 0 && store[0].text === capped) {
        store[0].recordedAt = Date.now();
        store[0].source = source;
    } else {
        // A re-copy of an OLDER entry follows the duplicate policy.
        const existingIndex = store.findIndex((entry) => entry.text === capped);
        if (existingIndex > 0) {
            if (dedupe === "keep") {
                // KEEP the original position — only the stamp refreshes, so
                // the list order stays stable while re-pasting snippets.
                store[existingIndex].recordedAt = Date.now();
                store[existingIndex].source = source;
            } else {
                const [existing] = store.splice(existingIndex, 1);
                existing.recordedAt = Date.now();
                existing.source = source;
                store.unshift(existing);
            }
        } else {
            // A fresh entry lands on top.
            idCounter += 1;
            store.unshift({
                id: `${idCounter}-${Date.now()}`,
                text: capped,
                recordedAt: Date.now(),
                source,
                sensitive: LooksSensitiveClipboardText(capped) || undefined,
            });
        }
    }
    // Enforce the configured size cap (oldest entries fall off), then the
    // time-based expiry.
    if (store.length > max) store.length = max;
    PruneExpired(store);
    persist();
    notifyChanged();
}

/** The current history (newest first) — a defensive copy. READS PRUNE TOO:
 *  expiry used to run only on capture, so a stale/sensitive entry lingered
 *  in the open dialog and in localStorage until the NEXT copy event — the
 *  30-minute tooltip for sensitive values was not honored if no further
 *  copy happened. A prune that actually drops entries persists. */
export function GetClipboardHistory(): ClipboardHistoryItem[] {
    const store = ensureLoaded();
    if (PruneExpired(store)) persist();
    return [...store];
}

/** Remove one entry by id. */
export function RemoveClipboardHistoryItem(id: string): void {
    const store = ensureLoaded();
    const index = store.findIndex((entry) => entry.id === id);
    if (index >= 0) {
        store.splice(index, 1);
        persist();
        notifyChanged();
    }
}

/** Clear the WHOLE history (the settings row's Clear button). */
export function ClearClipboardHistory(): void {
    ensureLoaded().length = 0;
    persist();
    notifyChanged();
}

/* ── THE NUMBERED CLIPBOARD RING (parity with the desktop editor's "paste 0..9")
 * ── the 10 most-recent entries get STABLE slot numbers (9 = newest …
 * 0 = oldest-in-ring); Ctrl/Cmd+Shift+V <digit> pastes slot N directly
 * (the history DIALOG stays for browsing; the ring is the keyboard
 * path). Slots are derived from the current order — newest first, so
 * slot 9 is always the LAST copy and a new copy shifts every slot. */
export const CLIPBOARD_RING_SIZE = 10;

/** The ring view of the current history: index 0..9 → the entry in
 *  that slot (newest-first store order maps to slots 9..0 so the
 *  NEWEST copy is the HIGHEST slot — pressing the ring slot you just
 *  used keeps working while older copies slide down). Pure. */
export function ClipboardRingSlots(items: readonly ClipboardHistoryItem[]): Array<ClipboardHistoryItem | null> {
    const slots: Array<ClipboardHistoryItem | null> = new Array(CLIPBOARD_RING_SIZE).fill(null);
    const recent = items.slice(0, CLIPBOARD_RING_SIZE);
    recent.forEach((entry, i) => {
        // Store order is NEWEST-first; slot = CLIPBOARD_RING_SIZE - 1 - i
        // puts the newest at slot 9 (the "0" key stays the ring's tail).
        slots[CLIPBOARD_RING_SIZE - 1 - i] = entry;
    });
    return slots;
}

/** Resolve the entry a ring paste (0..9) would insert — null when the
 *  slot is empty. Pure (unit-tested). */
export function ClipboardRingEntry(items: readonly ClipboardHistoryItem[], slot: number): ClipboardHistoryItem | null {
    if (!Number.isInteger(slot) || slot < 0 || slot >= CLIPBOARD_RING_SIZE) return null;
    return ClipboardRingSlots(items)[slot];
}

/** Subscribe to store changes. Returns the unsubscribe function. */
export function SubscribeClipboardHistory(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** True once InitClipboardHistory installed the capture hooks. */
let initialized = false;

/**
 * Reset the store's module state for tests — drops the in-memory items,
 * re-seeds the id counter, clears the subscribers and forgets the
 * InitClipboardHistory latch, so the next read re-hydrates from
 * localStorage (exactly a fresh page load).
 *
 * Mirrors the pyright-lsp reset-for-tests pattern: `bun test` runs every
 * test file in ONE shared process (one module instance), so suites
 * cannot rely on vi.resetModules() re-importing this module — vitest
 * implements it, bun:test does not. The clipboard-history suite calls
 * this in beforeEach instead.
 */
export function ResetClipboardHistoryForTests(): void {
    items = null;
    idCounter = 0;
    initialized = false;
    listeners.clear();
}

/** Install the capture hooks — call ONCE from the app shell (client).
 *  Idempotent: a second call is a no-op (Hot Module Reload safe).
 *
 *  Two hooks cover every copy path in the app:
 *    1. the document `copy` EVENT (capture phase) — every user copy
 *       (Ctrl+C, context menu, Edit ▸ Copy's execCommand) fires it with
 *       the selection as the payload;
 *    2. a wrapper around navigator.clipboard.writeText — every
 *       programmatic copy (copy path, copy output, copy as Markdown…)
 *       flows through it, recorded without touching the ~40 call sites.
 *  Neither hook alters behavior: the copy itself always proceeds
 *  exactly as before. */
export function InitClipboardHistory(): void {
    if (initialized || typeof window === "undefined") return;
    initialized = true;

    // 1) User copies: the capture-phase copy event (guarded — a DOM-less
    //    environment such as SSR or the node test runner skips it).
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener(
            "copy",
            () => {
                try {
                    const selection = window.getSelection();
                    const text = selection ? selection.toString() : "";
                    if (text) RecordClipboardText(text, "selection");
                } catch {
                    /* a selection API failure never blocks the copy. */
                }
            },
            true
        );
    }

    // 2) Programmatic copies: wrap writeText (record, then delegate).
    const clipboard = navigator.clipboard;
    if (clipboard && typeof clipboard.writeText === "function") {
        const originalWriteText = clipboard.writeText.bind(clipboard);
        clipboard.writeText = (text: string): Promise<void> => {
            // Record first (a failed copy still leaves the user's intent
            // in the history — harmless and usually what they want).
            RecordClipboardText(text, "app");
            return originalWriteText(text);
        };
    }
}
