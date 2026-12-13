/**
 * extension-receipt-log.ts — the per-plugin RECEIPT HISTORY (#55).
 *
 * The integrity receipt itself lives inside each installed plugin's
 * manifest (a single `integrity` digest, overwritten on every
 * reinstall — see lib/extension-integrity.ts), so on its own it can
 * only ever show the LATEST state. This module keeps the missing
 * history: an append-only log under
 * `${STORAGE_PREFIX}.extension-receipt-log` recording every install,
 * uninstall and panel-verification outcome per extension id, capped
 * at RECEIPT_LOG_CAP entries (oldest dropped). The Extensions panel
 * surfaces each plugin's recent entries as a "Receipt history"
 * disclosure on its card.
 *
 * Conventions follow the other localStorage docs (recent-projects,
 * console-scrollback): SSR-safe window guards, corrupt JSON degrades
 * to an empty log, and quota failures never throw.
 */
import type {VerificationReceiptOutcome} from "@/lib/extension-integrity";
import {STORAGE_PREFIX} from "@/lib/config";

/** localStorage doc holding the whole receipt history (JSON array). */
export const RECEIPT_LOG_KEY = `${STORAGE_PREFIX}.extension-receipt-log`;
/** How many entries survive — the OLDEST are dropped on append. */
export const RECEIPT_LOG_CAP = 200;
/** Longest accepted note (defensive — notes are our own strings). */
const NOTE_LIMIT = 200;

/** The verdict vocabulary of the history log: lifecycle events
 * (install/uninstall) plus the panel's verification outcomes. */
export type ReceiptLogVerdict = "install" | "verified" | "modified" | "unsigned" | "uninstall";

/** One recorded receipt event for one extension. */
export interface ExtensionReceiptEntry {
    /** The extension id the entry belongs to. */
    id: string;
    /** ISO timestamp of when the entry was recorded. */
    at: string;
    /** The SHA-256 digest in play ("" when none is known). */
    digest: string;
    verdict: ReceiptLogVerdict;
    /** Short human context, e.g. "Replaced a previous install". */
    note?: string;
}

/** The append-side shape — `at` defaults to "now" (ISO). */
export type ExtensionReceiptInput = Omit<ExtensionReceiptEntry, "at"> & {at?: string};

const KNOWN_VERDICTS: ReadonlySet<string> = new Set([
    "install",
    "verified",
    "modified",
    "unsigned",
    "uninstall",
]);

/** Coerce one untrusted record into an entry (null when malformed). */
function coerceEntry(raw: unknown): ExtensionReceiptEntry | null {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.id !== "string" || rec.id.length === 0) return null;
    if (typeof rec.at !== "string" || rec.at.length === 0) return null;
    if (typeof rec.digest !== "string") return null;
    if (typeof rec.verdict !== "string" || !KNOWN_VERDICTS.has(rec.verdict)) return null;
    const note =
        typeof rec.note === "string" && rec.note.length > 0 ? rec.note.slice(0, NOTE_LIMIT) : undefined;
    return {
        id: rec.id,
        at: rec.at,
        digest: rec.digest,
        verdict: rec.verdict as ReceiptLogVerdict,
        ...(note !== undefined ? {note} : {}),
    };
}

/** Read the whole history, oldest → newest. Damaged or missing
 * storage yields an empty log; malformed entries are dropped. */
export function readReceiptLog(): ExtensionReceiptEntry[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(RECEIPT_LOG_KEY);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const out: ExtensionReceiptEntry[] = [];
        for (const e of parsed) {
            const entry = coerceEntry(e);
            if (entry) out.push(entry);
        }
        return out;
    } catch {
        return [];
    }
}

/** One extension's entries, oldest → newest (optionally only the
 * last `limit` — the card disclosures show the most recent few). */
export function readReceiptsForExtension(id: string, limit?: number): ExtensionReceiptEntry[] {
    const mine = readReceiptLog().filter((entry) => entry.id === id);
    if (typeof limit !== "number" || Number.isNaN(limit)) return mine;
    return limit <= 0 ? [] : mine.slice(-limit);
}

/** The newest entry recorded for one extension (null when none). */
export function lastReceiptForExtension(id: string): ExtensionReceiptEntry | null {
    const mine = readReceiptsForExtension(id);
    return mine.length > 0 ? (mine[mine.length - 1] as ExtensionReceiptEntry) : null;
}

/** The digest of the newest entry for one extension ("" when none) —
 * the "last-known digest" an uninstall entry records. */
export function lastReceiptDigest(id: string): string {
    return lastReceiptForExtension(id)?.digest ?? "";
}

/** The whole history grouped per extension id (oldest → newest) —
 * one localStorage read for every card disclosure at once. */
export function groupReceiptsById(): Map<string, ExtensionReceiptEntry[]> {
    const byId = new Map<string, ExtensionReceiptEntry[]>();
    for (const entry of readReceiptLog()) {
        const list = byId.get(entry.id);
        if (list) list.push(entry);
        else byId.set(entry.id, [entry]);
    }
    return byId;
}

/** Append one entry to the history (newest last), dropping the OLDEST
 * entries past RECEIPT_LOG_CAP. Corrupt storage is replaced; quota
 * failures and malformed inputs are silent no-ops. */
export function appendReceiptEntry(input: ExtensionReceiptInput): void {
    if (typeof window === "undefined") return;
    const entry = coerceEntry({...input, at: input.at ?? new Date().toISOString()});
    if (!entry) return;
    try {
        const next = [...readReceiptLog(), entry].slice(-RECEIPT_LOG_CAP);
        window.localStorage.setItem(RECEIPT_LOG_KEY, JSON.stringify(next));
    } catch {
        /* quota — the receipt history keeps its previous state */
    }
}

/** Record a panel-verification outcome (#55): appends UNLESS the
 * extension's newest entry already says exactly the same thing (same
 * verdict AND digest) — re-opening the panel must not flood the log
 * with one "verified" per builtin per open. Installs/uninstalls
 * always append (they go through appendReceiptEntry directly).
 * Returns whether an entry was written. */
export function recordVerificationOutcome(id: string, outcome: VerificationReceiptOutcome): boolean {
    if (typeof window === "undefined") return false;
    const last = lastReceiptForExtension(id);
    if (last && last.verdict === outcome.verdict && last.digest === outcome.digest) return false;
    appendReceiptEntry({id, ...outcome});
    return true;
}

/** Format an entry's ISO timestamp for the history rows (the raw
 * string when it does not parse — never "Invalid Date"). */
export function formatReceiptTimestamp(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}
