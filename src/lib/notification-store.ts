/**
 * notification-store — the persisted notification center's store: the
 * notification history (errors, run completions, background task ends)
 * mirrored from the toast pipeline, plus the read marker the bell's
 * unread dots derive from.
 *
 * STORAGE — IndexedDB (lib/idb-kv, the same total never-throws mirror
 * the per-file undo timeline uses) holds the history under one
 * versioned record: { items, lastReadAt, retention }. The retention
 * policy is persisted WITH the items and configurable — "all" keeps
 * everything, "count" keeps the newest `max` (the default: the newest
 * 500); every save prunes per policy, so the record never outgrows the
 * choice. localStorage was the pre-IndexedDB home: its items are
 * migrated ONCE on first hydrate (read the old key, merge, then remove
 * it — the removal waits until the merged record reached IndexedDB).
 *
 * THE LOAD PATH — IndexedDB is async, so the store boots in an empty
 * in-memory state (`hydrating: true`) and hydration lands once per
 * session: getSnapshot/subscribe kick it, subscribers fire again when
 * it completes. Mutations that arrive while it is in flight are held
 * and replayed on top of the landed state — a push joins the stored
 * history, a Clear wipes it, and nothing shows half-hydrated.
 *
 * FOCUS SUPPRESSION — while a pomodoro FOCUS block is counting down
 * (lib/focus-state), the gate drops incoming notifications into the
 * session-scoped suppressedCount instead of the history (breaks let
 * everything through); the panel surfaces "N hidden during focus" so
 * the drops are counted, never silently lost. The gate is configurable
 * through SetNotificationFocusGate.
 *
 * THE MIRROR — the toast pipeline's emission point
 * (use-toast.ts toast()) offers subscribeToToastEmissions; the
 * notification-center module registers mirrorToastToNotifications as a
 * module-level tap, so every toast the app fires lands here with a
 * kind inferred from its variant + title. The tap is invoked AFTER the
 * toast's dispatch, so the rendering pipeline is untouched.
 */
import * as React from "react";
import {STORAGE_PREFIX} from "@/lib/config";
import {IdbAvailable, IdbGet, IdbSet} from "@/lib/idb-kv";
import {getFocusTimerState} from "@/lib/focus-state";

/** The notification's kind — drives the row icon. */
export type NotificationKind = "error" | "run" | "task" | "info";

/** One persisted notification. */
export interface NotificationItem {
    id: string;
    kind: NotificationKind;
    title: string;
    detail?: string;
    /** Epoch ms. */
    at: number;
}

/** The retention policy — persisted with the items it prunes. */
export interface NotificationRetention {
    /** "all" keeps everything; "count" keeps the newest `max`. */
    mode: "all" | "count";
    /** How many to keep in "count" mode (0 in "all" mode). */
    max: number;
}

/** What the IndexedDB record holds — the persist() payload's shape. */
interface PersistedNotificationRecord {
    items: NotificationItem[];
    lastReadAt: number;
    retention: NotificationRetention;
}

/** The rendered snapshot — the persisted fields plus session-only ones. */
export interface NotificationState {
    items: NotificationItem[];
    /** Epoch ms of the last "seen" moment — items with at > lastReadAt
     *  are unread (the bell's dots + count). */
    lastReadAt: number;
    /** The active retention policy (persisted with the items). */
    retention: NotificationRetention;
    /** Notifications the focus gate dropped this session. */
    suppressedCount: number;
    /** True until the one-shot IndexedDB load has landed. */
    hydrating: boolean;
}

/** The legacy localStorage record the pre-IndexedDB store wrote (the migration's source key). */
export const NOTIFICATIONS_KEY = `${STORAGE_PREFIX}.notifications.v1`;

/** The IndexedDB record: {items, lastReadAt, retention}. */
export const NOTIFICATIONS_IDB_KEY = `${STORAGE_PREFIX}.notifications.idb.v1`;

/** The default retention — keep the newest 500 notifications. */
export const DEFAULT_NOTIFICATION_RETENTION: NotificationRetention = {mode: "count", max: 500};

/** The boot snapshot — what consumers see before hydration lands (and the server's forever). */
const BOOT_STATE: NotificationState = {items: [], lastReadAt: 0, retention: DEFAULT_NOTIFICATION_RETENTION, suppressedCount: 0, hydrating: true};

/** Per-module-load stamp — notification ids stay unique across reloads
 *  (the toast pipeline reuses its numeric ids every session) while a
 *  same-id re-arrival within the session still replaces its row. */
const sessionStamp = Math.random().toString(36).slice(2, 10);

/* ── The module store (an external store — the footer chip pattern) ── */

let state: NotificationState = BOOT_STATE;
let hydratePromise: Promise<void> | null = null;
/** Mutations held while hydration is in flight — replayed on top of the landed state. */
let pendingMutations: Array<() => void> = [];
const listeners = new Set<() => void>();

function notify(): void {
    for (const listener of listeners) {
        try {
            listener();
        } catch {
            /* a dead listener never blocks the rest */
        }
    }
}

/* ── Pure storage helpers (all injectable + unit-tested) ──────────── */

/** Prune `items` (newest-first) down to what `policy` keeps — pure over any injected list. */
export function pruneNotificationItems(items: readonly NotificationItem[], policy: NotificationRetention): NotificationItem[] {
    if (policy.mode === "all") return [...items];
    return items.slice(0, Math.max(0, Math.floor(policy.max)));
}

/** Coerce an unknown JSON value into a valid policy — anything off reads as the default. */
export function sanitizeNotificationRetention(raw: unknown): NotificationRetention {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {...DEFAULT_NOTIFICATION_RETENTION};
    const obj = raw as {mode?: unknown; max?: unknown};
    if (obj.mode === "all") return {mode: "all", max: 0};
    if (obj.mode !== "count" || typeof obj.max !== "number" || !Number.isFinite(obj.max) || obj.max < 0) return {...DEFAULT_NOTIFICATION_RETENTION};
    return {mode: "count", max: Math.floor(obj.max)};
}

/** Coerce one unknown JSON value into the strict item schema — malformed rows drop, the rest survive. */
export function parseNotificationItems(raw: unknown): NotificationItem[] {
    if (!Array.isArray(raw)) return [];
    const KINDS: readonly string[] = ["error", "run", "task", "info"];
    return raw
        .filter((x): x is Record<string, unknown> => {
            if (!x || typeof x !== "object") return false;
            const rec = x as Record<string, unknown>;
            return (
                typeof rec.id === "string"
                && typeof rec.title === "string"
                && typeof rec.at === "number"
                && Number.isFinite(rec.at)
                && rec.at > 0
            );
        })
        .map((x) => ({
            id: x.id as string,
            kind: (KINDS.includes(x.kind as string) ? x.kind : "info") as NotificationKind,
            title: x.title as string,
            detail: typeof x.detail === "string" ? x.detail : undefined,
            at: x.at as number,
        }));
}

/** Union item groups into one newest-first list — earlier groups win id collisions. Pure. */
export function mergeNotificationItems(groups: readonly (readonly NotificationItem[])[]): NotificationItem[] {
    const seen = new Set<string>();
    const out: NotificationItem[] = [];
    for (const group of groups) {
        for (const item of group) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
            out.push(item);
        }
    }
    out.sort((a, b) => b.at - a.at);
    return out;
}

/* ── Persistence (IndexedDB, best-effort, pruned per policy) ─────── */

/** Serialize the current record (pruned per policy) — pure over the state. */
function buildRecord(): PersistedNotificationRecord {
    return {
        items: pruneNotificationItems(state.items, state.retention),
        lastReadAt: state.lastReadAt,
        retention: state.retention,
    };
}

/** Write the record to IndexedDB — never rejects, resolves when the store settled. */
async function persistRecord(): Promise<void> {
    if (typeof window === "undefined") return;
    await IdbSet(NOTIFICATIONS_IDB_KEY, JSON.stringify(buildRecord()));
}

/** Persist now (fire-and-forget — the in-session store works even when IndexedDB is blocked). */
function persist(): void {
    void persistRecord();
}

/** Read + parse the legacy localStorage record — null when absent or unreadable. */
function readLegacyLocalStorage(): {items: NotificationItem[]; lastReadAt: number} | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.localStorage.getItem(NOTIFICATIONS_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        const obj = parsed as {items?: unknown; lastReadAt?: unknown};
        const lastReadAt =
            typeof obj.lastReadAt === "number" && Number.isFinite(obj.lastReadAt) ? obj.lastReadAt : 0;
        return {items: parseNotificationItems(obj.items), lastReadAt};
    } catch {
        return null;
    }
}

/** Remove the legacy localStorage key — only called after the merged record reached IndexedDB. */
function removeLegacyKey(): void {
    try {
        window.localStorage.removeItem(NOTIFICATIONS_KEY);
    } catch {
        /* blocked storage — the next hydrate retries the migration */
    }
}

/* ── Hydration (one async load per session) ──────────────────────── */

/** The one-shot load: IndexedDB record + the legacy migration, then the merged state lands. */
async function hydrateFromStorage(): Promise<void> {
    if (typeof window === "undefined") {
        // SSR / a realm with no window — nothing to load, the boot state stands.
        state = {...state, hydrating: false};
        notify();
        return;
    }
    // The IndexedDB record — absent (first run), blocked or corrupt all read as empty.
    let loadedItems: NotificationItem[] = [];
    let loadedLastReadAt = 0;
    let retention = state.retention;
    const raw = await IdbGet(NOTIFICATIONS_IDB_KEY);
    if (raw) {
        try {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                const obj = parsed as {items?: unknown; lastReadAt?: unknown; retention?: unknown};
                loadedItems = parseNotificationItems(obj.items);
                if (typeof obj.lastReadAt === "number" && Number.isFinite(obj.lastReadAt)) loadedLastReadAt = obj.lastReadAt;
                retention = sanitizeNotificationRetention(obj.retention);
            }
        } catch {
            /* corrupt record — the empty store stands */
        }
    }
    // LEGACY MIGRATION — the localStorage items merge in once; the old
    // key dies only after the merged record reached IndexedDB (a realm
    // without indexedDB keeps the key, so nothing is ever lost).
    const legacy = readLegacyLocalStorage();
    if (legacy) {
        loadedItems = mergeNotificationItems([loadedItems, legacy.items]);
        loadedLastReadAt = Math.max(loadedLastReadAt, legacy.lastReadAt);
    }
    // Land the stored state, replay the mutations held in flight (they
    // were captured against the boot state and apply on top of it).
    state = {
        ...state,
        items: loadedItems,
        lastReadAt: Math.max(state.lastReadAt, loadedLastReadAt),
        retention,
    };
    const replay = pendingMutations;
    pendingMutations = [];
    for (const mutate of replay) mutate();
    state = {...state, hydrating: false};
    // Persist only when this hydrate actually changed the record — a
    // migrated legacy set or a replayed mutation needs the write; an
    // untouched record is not re-created from nothing.
    if (legacy !== null || replay.length > 0) await persistRecord();
    if (legacy !== null && IdbAvailable()) removeLegacyKey();
    notify();
}

/** Kick the one-shot hydrate (idempotent) — resolves when the stored state has landed. */
export function hydrateNotifications(): Promise<void> {
    if (!hydratePromise) {
        hydratePromise = hydrateFromStorage().catch(() => {
            // A hydration that somehow threw never wedges the store — the
            // boot state stands and the held mutations still replay onto it.
            const replay = pendingMutations;
            pendingMutations = [];
            for (const mutate of replay) mutate();
            state = {...state, hydrating: false};
            persist();
            notify();
        });
    }
    return hydratePromise;
}

/** Apply a mutation now, or hold it until the hydrate lands (then persist + notify once). */
function applyMutation(mutate: () => void, persistAfter = true): void {
    if (state.hydrating) {
        pendingMutations.push(mutate);
        return;
    }
    mutate();
    if (persistAfter) persist();
    notify();
}

/** Read the current state (useSyncExternalStore's getSnapshot) — the boot state until hydration lands. */
export function getNotificationState(): NotificationState {
    void hydrateNotifications();
    return state;
}

/** The server snapshot — the eternal boot state. */
export function getNotificationStateForServer(): NotificationState {
    return BOOT_STATE;
}

/** Subscribe helper for useSyncExternalStore — the hydrate's landing reaches the subscriber. */
export function subscribeNotifications(listener: () => void): () => void {
    listeners.add(listener);
    void hydrateNotifications();
    return () => listeners.delete(listener);
}

/** The React hook — re-renders the caller on every store change. */
export function useNotificationState(): NotificationState {
    return React.useSyncExternalStore(subscribeNotifications, getNotificationState, getNotificationStateForServer);
}

/* ── Focus-block suppression (the Pomodoro integration) ──────────── */

/** The suppression gate's knobs — `enabled: false` lets every notification through. */
export interface NotificationFocusGate {
    enabled: boolean;
}

/** The gate's default: drop history writes while focus blocks run. */
const DEFAULT_FOCUS_GATE: NotificationFocusGate = {enabled: true};
let focusGate: NotificationFocusGate = DEFAULT_FOCUS_GATE;

/** True while the store should DROP incoming notifications — a RUNNING focus phase (breaks let everything through). */
export function ShouldSuppressNotificationsNow(): boolean {
    if (!focusGate.enabled) return false;
    const snap = getFocusTimerState();
    return snap.mode === "running" && snap.phase === "focus";
}

/** Configure the gate (the focus settings surface's wiring point). */
export function SetNotificationFocusGate(gate: Partial<NotificationFocusGate>): void {
    focusGate = {...focusGate, ...gate};
}

/* ── Store mutations ─────────────────────────────────────────────── */

/** Record one notification (newest first, pruned per the retention policy).
 *  A focus-suppressed arrival counts and returns null instead of the item. */
export function pushNotification(
    item: Omit<NotificationItem, "at"> & { at?: number }
): NotificationItem | null {
    void hydrateNotifications();
    if (ShouldSuppressNotificationsNow()) {
        // Dropped, not lost — the counter is the honest trace.
        applyMutation(() => {
            state = {...state, suppressedCount: state.suppressedCount + 1};
        }, false);
        return null;
    }
    const full: NotificationItem = {...item, at: item.at ?? Date.now()};
    // Newest first; a same-id re-arrival replaces its older row.
    applyMutation(() => {
        state = {
            ...state,
            items: pruneNotificationItems([full, ...state.items.filter((x) => x.id !== full.id)], state.retention),
        };
    });
    return full;
}

/** Change how much history the store keeps (the panel's Select) — prunes immediately and persists. */
export function setNotificationRetention(retention: NotificationRetention): void {
    void hydrateNotifications();
    const next = sanitizeNotificationRetention(retention);
    applyMutation(() => {
        state = {...state, retention: next, items: pruneNotificationItems(state.items, next)};
    });
}

/** Mark every current item read (opening the panel / the button). */
export function markAllNotificationsRead(): void {
    void hydrateNotifications();
    applyMutation(() => {
        state = {...state, lastReadAt: Date.now()};
    });
}

/** Empty the list (the panel's Clear) — also resets the focus-suppression counter. */
export function clearNotifications(): void {
    void hydrateNotifications();
    applyMutation(() => {
        state = {items: [], lastReadAt: Date.now(), retention: state.retention, suppressedCount: 0, hydrating: state.hydrating};
    });
}

/** Reset for tests — un-hydrate, empty the store, restore the default retention + gate. */
export function resetNotificationStoreForTests(): void {
    state = BOOT_STATE;
    hydratePromise = null;
    pendingMutations = [];
    focusGate = DEFAULT_FOCUS_GATE;
}

/* ── Toast → notification mapping ────────────────────────────────── */

/** Infer the notification kind from a toast's variant + title. Pure. */
export function notificationKindForToast(t: {
    variant?: string | null;
    title?: unknown;
}): NotificationKind {
    // Failures keep their red icon even when they are run/batch failures.
    if (t.variant === "destructive") return "error";
    const title = typeof t.title === "string" ? t.title : "";
    // Run outcomes ("Run complete", "Ran with warnings", …).
    if (/^(run|ran)\b/i.test(title)) return "run";
    // Background work ends (batch results, scheduled firings, tasks).
    if (/^(batch|scheduled|task|background)\b/i.test(title)) return "task";
    return "info";
}

/** The emission tap — mirror one emitted toast into the store. */
export function mirrorToastToNotifications(t: {
    id?: string;
    variant?: string | null;
    title?: unknown;
    description?: unknown;
}): void {
    if (typeof t.title !== "string") return; // nothing readable to show
    const base = typeof t.id === "string" && t.id ? t.id : `anon-${Date.now()}`;
    pushNotification({
        id: `notification-${base}-${sessionStamp}`,
        kind: notificationKindForToast(t),
        title: t.title,
        detail: typeof t.description === "string" ? t.description : undefined,
    });
}

/* ── The compact relative timestamps the panel renders ────────────── */

/** "just now" / "N m ago" / "N h ago" / "N d ago" — pure. */
export function compactRelativeTime(at: number, now: number = Date.now()): string {
    const diff = now - at;
    if (diff < 60_000) return "just now";
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} m ago`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} h ago`;
    return `${Math.floor(diff / 86_400_000)} d ago`;
}
