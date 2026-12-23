/**
 * extensions-registry — the HOST side of the Praxam extension system.
 *
 * Design: manifest-declared, permission-scoped, Worker-sandboxed
 * mini-plugins. Each extension ships a manifest (id, permissions,
 * contributions) plus a `code` string — plain JS that runs inside a
 * classic Web Worker created from a Blob URL. The worker talks to
 * the host over a tiny RPC bridge: it posts
 * { kind:"call", fn, args, seq } and the host replies
 * { kind:"reply", seq, ok, value }. Every call is permission-checked
 * against the manifest BEFORE the host acts, so a worker can never
 * reach a capability its manifest does not declare.
 *
 * This module is pure TS (no React): a tiny subscribe store
 * (getExtensionState / subscribeExtensions) lets the ExtensionsPanel
 * re-render on state changes — the same store shape
 * src/hooks/use-toast.ts uses for toasts.
 *
 * Storage keys (all under STORAGE_PREFIX from ./config):
 *   `${STORAGE_PREFIX}.extensions.enabled` — the EnabledMap
 *   `${STORAGE_PREFIX}.extensions.installed` — installed plugin manifests
 *   `${STORAGE_PREFIX}.ext.<id>`            — per-extension JSON bag (64 KB cap)
 *
 * The receipt HISTORY doc (`${STORAGE_PREFIX}.extension-receipt-log`)
 * lives in ./extension-receipt-log.ts — install/uninstall write to it
 * from here.
 */

import {STORAGE_PREFIX} from "./config";
import {withInstallReceipt} from "@/lib/extension-integrity";
import {appendReceiptEntry, lastReceiptDigest} from "@/lib/extension-receipt-log";
import {
    buildWorkerSource,
    type HostInvokeMessage,
    type HostReplyMessage,
    type RpcFn,
    type WorkerCallMessage,
    type WorkerToHostMessage,
} from "./extensions-worker";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

/** Permission names an extension can declare in its manifest. */
export type ExtensionPermission =
    | "commands"
    | "statusbar"
    | "notify"
    | "clipboard"
    | "editor.insertText"
    | "storage";

export interface ExtensionManifest {
    /** Stable machine id, e.g. "word-count". */
    id: string;
    /** Human name, e.g. "Word Count". */
    name: string;
    description: string;
    author?: string;
    permissions: ExtensionPermission[];
    contributions: {
        commands?: Array<{ id: string; title: string; when?: string }>;
        statusBar?: Array<{ id: string; text: string; tooltip?: string; when?: string }>;
        snippets?: Array<{ label: string; body: string; language?: string }>;
        /** dark/light class presets — declared only, no runtime effect yet. */
        themes?: Array<{ id: string; label: string }>;
    };
    /** Worker-side JS source (plain script, no imports — the host wraps
     * it in the RPC runtime IIFE; see ./extensions-worker.ts). */
    code: string;
    /** The install-time integrity receipt (SHA-256 over the canonical
     * record — see lib/extension-integrity.ts). Optional: manifests
     * installed before v0.4.0 carry none (the panel shows "unsigned"). */
    integrity?: string;
}

export interface EnabledMap {
    [id: string]: boolean;
}

/** One queued notification pushed by an extension via the RPC. */
export interface ExtensionNotification {
    /** Monotonic counter — stable React keys for the queue. */
    seq: number;
    extId: string;
    extName: string;
    title?: string;
    text: string;
    /** Unix ms when the host received the notify RPC. */
    at: number;
}

/** One line in the Test tab's live output console. */
export interface TestLogEntry {
    seq: number;
    at: number;
    kind: "notify" | "statusbar" | "log" | "storage" | "insertText" | "system";
    text: string;
}

/** The whole observable host state (immutable snapshots — mutations
 * produce new objects so useSyncExternalStore sees a fresh
 * reference). */
export interface ExtensionState {
    running: Array<{ id: string; name: string }>;
    commands: Array<{ extId: string; extName: string; commandId: string; title: string }>;
    statusBar: Array<{ extId: string; id: string; text: string; tooltip?: string }>;
    notifications: ExtensionNotification[];
    /** Test mode — the extension under test (null when idle). */
    testActive: string | null;
    /** Test mode — the ring-buffered output console (newest last). */
    testLog: TestLogEntry[];
    /** Test mode — the live status-bar text and the storage dump. */
    testStatus: {statusbar: string | null; storage: Record<string, string>};
    /** Recent host-side log lines per extension id (cap 200). */
    logs: Record<string, string[]>;
}

/**
 * The provider the host app wires so extensions can read the active
 * editor. Defaults to empty strings until setDocumentProvider is
 * called (the host wiring agent installs the real one).
 */
export interface DocumentProvider {
    getDocument(): string;

    getSelection(): string;
}

/** Window event the host app listens for so extensions can insert
 * text into the editor (detail: { text }). */
export const EXTENSION_INSERT_TEXT_EVENT = "praxam:extension-insert-text";

/* ------------------------------------------------------------------ */
/*  Storage keys + persistence                                         */
/* ------------------------------------------------------------------ */

const ENABLED_KEY = `${STORAGE_PREFIX}.extensions.enabled`;
/** Per-extension storage quota (serialized JSON length in chars). */
const STORAGE_LIMIT = 64 * 1024;
/** Cap of the notification queue — a chatty extension must not grow it forever. */
const NOTIFICATION_CAP = 20;

/** localStorage key for one extension's JSON storage bag. */
export function extensionStorageKey(extId: string): string {
    return `${STORAGE_PREFIX}.ext.${extId}`;
}

/** Load the enabled map. Defaults to every builtin enabled; a stored
 * map only overrides ids it explicitly knows about (so newly added
 * builtins start enabled). Server-side call → all defaults. */
export function loadEnabled(): EnabledMap {
    const map: EnabledMap = {};
    for (const ext of BUILTIN_EXTENSIONS) map[ext.id] = true;
    if (typeof window === "undefined") return map;
    try {
        const raw = window.localStorage.getItem(ENABLED_KEY);
        if (!raw) return map;
        const parsed: unknown = JSON.parse(raw);
        if (parsed !== null && typeof parsed === "object") {
            const stored = parsed as Record<string, unknown>;
            for (const ext of BUILTIN_EXTENSIONS) {
                const value = stored[ext.id];
                if (typeof value === "boolean") map[ext.id] = value;
            }
        }
    } catch {
        // Corrupt JSON → fall back to defaults.
    }
    return map;
}

/** Persist the enabled map. No-op on the server. */
export function saveEnabled(map: EnabledMap): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(ENABLED_KEY, JSON.stringify(map));
    } catch {
        // Quota/private-mode failures must not break toggling.
    }
}

/* ------------------------------------------------------------------ */
/*  Installed plugins (user-installed manifests, the desktop editor/a full Python IDE-style) */
/* ------------------------------------------------------------------ */

/** Storage key for the installed-plugin manifest list (JSON array). */
const INSTALLED_KEY = `${STORAGE_PREFIX}.extensions.installed`;
/** Total cap on the serialized installed-plugin list (512 KB). */
const INSTALLED_TOTAL_LIMIT = 512 * 1024;
/** Per-plugin cap: manifest JSON must stay under this (128 KB). */
const PLUGIN_MANIFEST_LIMIT = 128 * 1024;
/** Longest accepted length for the short text fields. */
const PLUGIN_TEXT_LIMIT = 400;

/** The permission universe an installed plugin may declare (the same
 *  set the host enforces per RPC). */
const KNOWN_PERMISSIONS: ReadonlySet<string> = new Set([
    "commands",
    "statusbar",
    "notify",
    "clipboard",
    "editor.insertText",
    "storage",
]);

export type PluginValidation =
    | { ok: true; manifest: ExtensionManifest }
    | { ok: false; error: string };

/**
 * Validate an untrusted plugin manifest (from a picked file or pasted
 * JSON) BEFORE anything is stored or executed — the same
 * manifest-declared, permission-scoped, Worker-sandboxed model the
 * builtins follow, plus strict shape/size checks so a broken or
 * oversized manifest never reaches the worker builder. Pure — unit
 * tests pin every branch.
 */
export function validatePluginManifest(candidate: unknown): PluginValidation {
    if (
        typeof candidate !== "object" ||
        typeof candidate === "function" ||
        candidate === null ||
        Array.isArray(candidate)
    ) {
        return {ok: false, error: "The plugin file must be a single JSON manifest object."};
    }
    const m = candidate as Record<string, unknown>;
    // id — a stable machine id, kebab/snake/dot style.
    if (typeof m.id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(m.id)) {
        return {ok: false, error: `Invalid plugin "id" — expected 2–64 chars of letters, digits, ".", "_" or "-" (e.g. "my-plugin").`};
    }
    if (BUILTIN_EXTENSIONS.some((b) => b.id === m.id)) {
        return {ok: false, error: `"${m.id}" is a built-in extension's id — pick a different id for the installed plugin.`};
    }
    if (typeof m.name !== "string" || m.name.trim().length === 0 || m.name.length > PLUGIN_TEXT_LIMIT) {
        return {ok: false, error: `Invalid plugin "name" — a non-empty label of at most ${PLUGIN_TEXT_LIMIT} characters.`};
    }
    if (typeof m.description !== "string" || m.description.length > PLUGIN_TEXT_LIMIT) {
        return {ok: false, error: `Invalid plugin "description" — a string of at most ${PLUGIN_TEXT_LIMIT} characters.`};
    }
    // author — optional short string.
    if (m.author !== undefined && (typeof m.author !== "string" || m.author.length > PLUGIN_TEXT_LIMIT)) {
        return {ok: false, error: `Invalid plugin "author" — a string of at most ${PLUGIN_TEXT_LIMIT} characters, or omit it.`};
    }
    // permissions — every entry must be a known capability.
    if (!Array.isArray(m.permissions)) {
        return {ok: false, error: `Invalid plugin "permissions" — an array (empty when the plugin needs none).`};
    }
    for (const p of m.permissions) {
        if (typeof p !== "string" || !KNOWN_PERMISSIONS.has(p)) {
            return {ok: false, error: `Unknown permission "${String(p)}" — allowed: commands, statusbar, notify, clipboard, editor.insertText, storage.`};
        }
    }
    // code — the worker-side JS source.
    if (typeof m.code !== "string" || m.code.trim().length === 0) {
        return {ok: false, error: `Invalid plugin "code" — the worker-side JavaScript source string (empty is not a plugin).`};
    }
    if (m.code.length > PLUGIN_MANIFEST_LIMIT) {
        return {ok: false, error: `The plugin's code is too large (${m.code.length} chars > ${PLUGIN_MANIFEST_LIMIT}).`};
    }
    // contributions — strictly shaped when present.
    const c = (m.contributions ?? {}) as Record<string, unknown>;
    if (typeof c !== "object" || c === null || Array.isArray(c)) {
        return {ok: false, error: `Invalid plugin "contributions" — an object (or omit it).`};
    }
    const shapeError = validateContributions(c);
    if (shapeError) return {ok: false, error: shapeError};
    const manifest: ExtensionManifest = {
        id: m.id,
        name: m.name,
        description: m.description,
        ...(typeof m.author === "string" ? {author: m.author} : {}),
        permissions: m.permissions as ExtensionPermission[],
        contributions: {
            ...(Array.isArray(c.commands) ? {commands: c.commands} : {}),
            ...(Array.isArray(c.statusBar) ? {statusBar: c.statusBar} : {}),
            ...(Array.isArray(c.snippets) ? {snippets: c.snippets} : {}),
        },
        code: m.code,
        // Carry a stored install-time receipt through re-validation
        // (loadInstalledPlugins re-validates on every load — dropping
        // it here would flag every persisted plugin as "unsigned").
        ...(typeof m.integrity === "string" && m.integrity.length === 64 ? {integrity: m.integrity} : {}),
    };
    return {ok: true, manifest};
}

/** Shape-check the declared contributions (best-effort: obviously wrong
 *  entries are rejected; subtle ones surface in the worker's runtime). */
function validateContributions(c: Record<string, unknown>): string | null {
    const entries = (list: unknown, field: string): string | null => {
        if (list === undefined) return null;
        if (!Array.isArray(list)) return `Invalid "${field}" — an array of entries, or omit it.`;
        for (const e of list) {
            if (typeof e !== "object" || e === null || Array.isArray(e)) {
                return `Invalid "${field}" — every entry must be an object.`;
            }
        }
        return null;
    };
    for (const field of ["commands", "statusBar", "snippets"]) {
        const err = entries(c[field], field);
        if (err) return err;
    }
    if (c.themes !== undefined) {
        return `Invalid "themes" — theme contributions are declared-only and not accepted from installed plugins.`;
    }
    return null;
}

/** Load the installed plugin manifests (invalid entries are dropped —
 *  they cannot run anyway, and silently keeping them would just waste
 *  the storage quota). Server-side call → empty list. */
export function loadInstalledPlugins(): ExtensionManifest[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(INSTALLED_KEY);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const out: ExtensionManifest[] = [];
        for (const entry of parsed) {
            const verdict = validatePluginManifest(entry);
            if (verdict.ok) out.push(verdict.manifest);
        }
        return out;
    } catch {
        return [];
    }
}

/** Persist the installed list under the total cap. Returns an error
 *  message on failure (quota or cap) — a failing write leaves the
 *  previous list intact. */
function saveInstalledPlugins(list: ExtensionManifest[]): {ok: true} | {ok: false; error: string} {
    if (typeof window === "undefined") {
        return {ok: false, error: "Plugins install in the browser only."};
    }
    try {
        const serialized = JSON.stringify(list);
        if (serialized.length > INSTALLED_TOTAL_LIMIT) {
            return {
                ok: false,
                error: `The installed-plugin list would exceed its ${INSTALLED_TOTAL_LIMIT}-character budget — uninstall one first.`,
            };
        }
        window.localStorage.setItem(INSTALLED_KEY, serialized);
        return {ok: true};
    } catch (err) {
        return {ok: false, error: `Could not persist the plugin: ${err instanceof Error ? err.message : String(err)}`};
    }
}

/** The result of an install attempt — {ok, error?} (+ the manifest on
 *  success so the caller can show what landed). */
export interface PluginInstallResult {
    ok: boolean;
    error?: string;
    manifest?: ExtensionManifest;
}

/**
 * Install a plugin: validate the untrusted manifest, persist it in the
 * installed list, ENABLE it, and immediately start it in its sandboxed
 * worker — "install a plugin and it automatically handles that": the
 * plugin's code is injected into the working process (the Worker host)
 * the moment the install lands, with only the manifest-declared
 * permissions granted. Re-installing the same id REPLACES the previous
 * version (stop old → save new → start new).
 */
export async function installPlugin(candidate: unknown): Promise<PluginInstallResult> {
    if (typeof window === "undefined") {
        return {ok: false, error: "Plugins install in the browser only."};
    }
    const verdict = validatePluginManifest(candidate);
    if (!verdict.ok) {
        return {ok: false, error: verdict.error};
    }
    // Attach the integrity receipt BEFORE persisting (async digest —
    // installPlugin is already async): the panel compares the stored
    // receipt against a LIVE recompute, flagging any later drift.
    const manifest = await withInstallReceipt(verdict.manifest);
    // Re-install = replace: stop any previous worker with this id first.
    if (running.has(manifest.id)) {
        stopExtension(manifest.id);
    }
    const current = loadInstalledPlugins();
    const next = [
        ...current.filter((p) => p.id !== manifest.id),
        manifest,
    ];
    const saved = saveInstalledPlugins(next);
    if (!saved.ok) {
        return {ok: false, error: saved.error};
    }
    // Receipt history: every install is recorded — a reinstall
    // that silently replaces the previous receipt stays visible here.
    appendReceiptEntry({
        id: manifest.id,
        digest: manifest.integrity,
        verdict: "install",
        ...(current.some((p) => p.id === manifest.id) ? {note: "Replaced a previous install"} : {}),
    });
    // Enabled by default: enabled map + immediate sandboxed start.
    saveEnabled({...loadEnabled(), [manifest.id]: true});
    try {
        await startExtension(manifest);
    } catch (err) {
        return {
            ok: false,
            error: `The plugin was saved but failed to start: ${err instanceof Error ? err.message : String(err)}`,
            manifest,
        };
    }
    return {ok: true, manifest};
}

/**
 * Uninstall a plugin: stop its worker, remove it from the installed
 * list, drop its enabled flag and purge its per-extension storage bag.
 */
export function uninstallPlugin(id: string): void {
    if (typeof window === "undefined") return;
    if (running.has(id)) {
        stopExtension(id);
    }
    const current = loadInstalledPlugins();
    const known = current.find((p) => p.id === id);
    const remaining = current.filter((p) => p.id !== id);
    // Receipt history: the uninstall is recorded with the
    // last-known digest (the stored receipt, else the last logged one).
    if (known) {
        appendReceiptEntry({
            id,
            digest: known.integrity ?? lastReceiptDigest(id),
            verdict: "uninstall",
        });
    }
    // Best-effort persist: on quota the list stays as-is (the plugin is
    // already stopped and purged from the enabled map below).
    saveInstalledPlugins(remaining);
    const map = {...loadEnabled()};
    delete map[id];
    saveEnabled(map);
    try {
        window.localStorage.removeItem(extensionStorageKey(id));
    } catch { /* nothing to purge */
    }
}

/* ------------------------------------------------------------------ */
/*  The subscribe store (no React — mirrors use-toast's listener set)  */
/* ------------------------------------------------------------------ */

let state: ExtensionState = {
    running: [],
    commands: [],
    statusBar: [],
    notifications: [],
    testActive: null,
    testLog: [],
    testStatus: {statusbar: null, storage: {}},
    logs: {},
};

const listeners = new Set<() => void>();

function setState(mutate: (current: ExtensionState) => ExtensionState): void {
    const next = mutate(state);
    // No-op guard (flicker fix): when a mutation returns the
    // SAME reference (an identical status-bar re-registration, for
    // instance), skip the emit entirely — no listener runs, no
    // re-render, no chip flicker.
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
}

/** Status-bar merge that KEEPS THE POSITION of an existing chip
 * (footer-flicker fix). The old merge filtered the item out
 * and APPENDED it back, so the 1 s clock and the 2 s word-count kept
 * swapping places on every poll. Now an existing (extId, id) row is
 * updated IN PLACE; an identical text+tooltip update returns the
 * SAME array reference so the store can skip the emit, and a NEW
 * item appends at the end (first registration order wins). Pure +
 * exported for the unit tests. */
export function mergeStatusBarItem(
    current: Array<{extId: string; id: string; text: string; tooltip?: string}>,
    extId: string,
    id: string,
    text: string,
    tooltip?: string
): typeof current {
    const idx = current.findIndex((b) => b.extId === extId && b.id === id);
    if (idx === -1) {
        return [...current, {extId, id, text, tooltip}];
    }
    const existing = current[idx];
    if (existing.text === text && existing.tooltip === tooltip) return current;
    const next = current.slice();
    next[idx] = {...existing, text, tooltip};
    return next;
}

/** Current snapshot (referentially stable between mutations). */
export function getExtensionState(): ExtensionState {
    return state;
}

/** Subscribe to store mutations; returns the unsubscribe function. */
export function subscribeExtensions(callback: () => void): () => void {
    listeners.add(callback);
    return () => {
        listeners.delete(callback);
    };
}

let notificationSeq = 0;

function pushNotification(ext: ExtensionManifest, text: string, title: string | undefined): void {
    setState((s) => ({
        ...s,
        // Newest first, hard cap of 20.
        notifications: [
            {seq: ++notificationSeq, extId: ext.id, extName: ext.name, title, text, at: Date.now()},
            ...s.notifications,
        ].slice(0, NOTIFICATION_CAP),
    }));
}

/** Empty the notification queue (the panel's Clear button). */
export function clearExtensionNotifications(): void {
    setState((s) => ({...s, notifications: []}));
}

/** Host-side diagnostics logger — the RPC `log` fn and worker errors
 * all land here, prefixed so the console line is attributable. Every
 * line is ALSO appended to a per-extension ring buffer in the store
 * (cap 200) so the Manage tab can preview recent output per card,
 * and to the test console while that extension is under test. */
function logLine(ext: ExtensionManifest, ...parts: unknown[]): void {
    const line = parts
        .map((part) => (part instanceof Error ? part.message : String(part)))
        .join(" ");
    console.info(`[ext:${ext.name}]`, line);
    setState((s) => ({
        ...s,
        logs: {...s.logs, [ext.id]: appendCapped(s.logs[ext.id] ?? [], line, LOG_LINES_CAP)},
    }));
    if (testSessionFor(ext.id) !== null) {
        pushTestEntry("log", line);
    }
}

/* ------------------------------------------------------------------ */
/*  Document provider (wired by the host app)                          */
/* ------------------------------------------------------------------ */

let documentProvider: DocumentProvider = {
    getDocument: () => "",
    getSelection: () => "",
};

/** Install the real document/selection source (defaults to empty
 * strings so getDocument/getSelection never throw pre-wiring). */
export function setDocumentProvider(provider: DocumentProvider): void {
    documentProvider = provider;
}

/** The provider the host app wires so extensions can ask whether a
 * text editor is open BEFORE inserting (Say hello greets without an
 * editor; lorem ipsum explains what to open instead of the page-level
 * "no editor open" watchdog having to say it). Defaults to false until
 * setEditorAvailabilityProvider is called — an extension that ignores
 * the answer and inserts anyway still rides the page's watchdog, so
 * no extension can ever hang on a missing editor. */
let editorAvailabilityProvider: () => boolean = () => false;

/** Wire the editor-availability probe (the host page installs the real
 *  one — true while the open file can receive plugin text). */
export function setEditorAvailabilityProvider(provider: () => boolean): void {
    editorAvailabilityProvider = provider;
}

/* ------------------------------------------------------------------ */
/*  Permission policy                                                 */
/* ------------------------------------------------------------------ */

/**
 * Host-side capability policy: which manifest permission each RPC
 * entry point requires. `log` is always allowed (diagnostics only).
 * `clipboard` is declared-but-reserved — no RPC fn uses it yet.
 * The single editor permission ("editor.insertText") gates ALL
 * editor access, reads included.
 */
const FN_PERMISSIONS: Readonly<Record<RpcFn, ExtensionPermission | undefined>> = {
    registerCommand: "commands",
    registerStatusBar: "statusbar",
    notify: "notify",
    insertText: "editor.insertText",
    hasActiveEditor: "editor.insertText",
    getDocument: "editor.insertText",
    getSelection: "editor.insertText",
    setStorage: "storage",
    getStorage: "storage",
    log: undefined,
};

/* ------------------------------------------------------------------ */
/*  Builtin first-party extensions                                    */
/* ------------------------------------------------------------------ */

/**
 * The five first-party examples. `code` is the worker-side JS each
 * one runs; it receives a global `praxam` API object whose methods
 * are RPC round-trips to this host (see ./extensions-worker.ts for
 * the runtime the code is appended to).
 */
const BUILTIN_EXTENSIONS: ExtensionManifest[] = [
    {
        id: "word-count",
        name: "Word Count",
        description:
            "Status-bar item with the live word and character count of the active file, polled from the host every two seconds.",
        author: "Praxam",
        // editor.insertText is the single editor permission — it covers reads too.
        permissions: ["statusbar", "editor.insertText"],
        contributions: {
            commands: [{id: "refresh", title: "Count words now"}],
            statusBar: [{id: "wc", text: "0 words", tooltip: "Words and characters in the active file"}],
        },
        code: String.raw`
praxam.registerStatusBar("wc", "0 words", "Words and characters in the active file");

async function refreshWordCount() {
  var doc = await praxam.getDocument();
  var words = doc.trim() ? doc.trim().split(/\s+/).length : 0;
  var chars = doc.length;
  await praxam.registerStatusBar(
    "wc",
    words + " words / " + chars + " chars",
    "Words and characters in the active file"
  );
}

praxam.onCommand("refresh", refreshWordCount);
setInterval(function () {
  refreshWordCount().catch(function () { /* host bridge hiccup — try next tick */ });
}, 2000);
refreshWordCount().catch(function () { /* ignore */ });
`,
    },
    {
        id: "hello-praxam",
        name: "Hello Praxam",
        description:
            "A command that greets you through a notification and, when a text editor is open, also inserts a comment into it at the cursor.",
        author: "Praxam",
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "hello", title: "Say hello"}],
        },
        code: String.raw`
praxam.registerCommand("hello", "Say hello", async function () {
  await praxam.notify("Hello from the hello-praxam extension.", "Hello Praxam");
  // Ask BEFORE inserting: the greeting stands on its own, so it must
  // never nag "no editor open" when nothing is open to receive text.
  var editorOpen = await praxam.hasActiveEditor();
  if (editorOpen) {
    await praxam.insertText("# Hello from hello-praxam\n");
  }
});
`,
    },
    {
        id: "selection-stats",
        name: "Selection Stats",
        description: "A command that reads the current editor selection and reports its length.",
        author: "Praxam",
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "stats", title: "Show selection stats"}],
        },
        code: String.raw`
praxam.registerCommand("stats", "Show selection stats", async function () {
  var selection = await praxam.getSelection();
  var text = selection.length > 0
    ? "Selection is " + selection.length + " characters."
    : "Nothing is selected.";
  await praxam.notify(text, "Selection stats");
});
`,
    },
    {
        id: "timestamp-statusbar",
        name: "Timestamp Status Bar",
        description:
            "Status-bar item with the current local time; the extension updates the item itself, every second.",
        author: "Praxam",
        permissions: ["statusbar"],
        contributions: {
            statusBar: [{id: "ts", text: "--:--:--", tooltip: "Current local time"}],
        },
        code: String.raw`
function pad(n) {
  return ("0" + n).slice(-2);
}

function tick() {
  var d = new Date();
  var text = pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  praxam.registerStatusBar("ts", text, "Current local time").catch(function () { /* ignore */ });
}

tick();
setInterval(tick, 1000);
`,
    },
    {
        id: "snippet-pack-basics",
        name: "Snippet Pack: Basics",
        description:
            "Three starter snippets — a file header comment, a TODO block and a print-debug scaffold. Snippets are declarative contributions, so this one barely runs any code.",
        author: "Praxam",
        permissions: [],
        contributions: {
            snippets: [
                {
                    label: "Header comment",
                    body: '# -*- coding: utf-8 -*-\n"""One-line module summary."""\n',
                    language: "python",
                },
                {
                    label: "TODO block",
                    body: "# TODO: describe the task\n#   [ ] step one\n#   [ ] step two\n",
                    language: "python",
                },
                {
                    label: "Print debug scaffold",
                    body: 'print("DEBUG:", value)\n',
                    language: "python",
                },
            ],
        },
        code: String.raw`
// Snippets are declarative manifest contributions — the worker only
// logs that it is alive.
praxam.log("loaded - snippets are contributed declaratively").catch(function () { /* ignore */ });
`,
    },
];

/** The builtin catalog (a fresh array so callers cannot mutate the
 * module's copy). */
export function listBuiltinExtensions(): ExtensionManifest[] {
    return BUILTIN_EXTENSIONS.slice();
}

/* ------------------------------------------------------------------ */
/*  Worker lifecycle                                                   */

/* ------------------------------------------------------------------ */

interface RunningEntry {
    manifest: ExtensionManifest;
    worker: Worker;
    blobUrl: string;
}

const running = new Map<string, RunningEntry>();

/** Narrow an unknown postMessage payload to the protocol union. */
function isWorkerToHostMessage(data: unknown): data is WorkerToHostMessage {
    if (typeof data !== "object" || data === null) return false;
    const kind = (data as { kind?: unknown }).kind;
    return kind === "call" || kind === "invoke-result" || kind === "ready";
}

/**
 * Start one extension: build its worker source, spawn the Worker
 * from a Blob URL (classic — the source is plain JS), seed the
 * declarative contributions into the store, and wire the RPC. The
 * returned promise resolves when the worker posts "ready" (or after
 * a 5 s fallback, so a silent worker never hangs the UI).
 */
export async function startExtension(ext: ExtensionManifest): Promise<void> {
    if (running.has(ext.id)) return; // guard double-start
    if (typeof window === "undefined" || typeof Worker === "undefined") return; // SSR / no workers

    const source = buildWorkerSource(ext);
    const blobUrl = URL.createObjectURL(new Blob([source], {type: "text/javascript"}));
    let worker: Worker;
    try {
        worker = new Worker(blobUrl, {type: "classic"});
    } catch (err) {
        URL.revokeObjectURL(blobUrl);
        logLine(ext, "failed to start worker:", err instanceof Error ? err.message : String(err));
        return;
    }

    running.set(ext.id, {manifest: ext, worker, blobUrl});
    seedContributions(ext);

    let markReady: (() => void) | null = null;
    const ready = new Promise<void>((resolve) => {
        markReady = resolve;
    });
    // Readiness fallback — a worker whose code throws synchronously
    // never posts "ready", but the UI must not wait forever.
    const readyTimer = setTimeout(() => {
        markReady?.();
    }, 5000);

    worker.onmessage = (ev: MessageEvent<unknown>): void => {
        const msg = ev.data;
        if (!isWorkerToHostMessage(msg)) return;
        switch (msg.kind) {
            case "ready":
                clearTimeout(readyTimer);
                markReady?.();
                return;
            case "call":
                handleCall(ext, worker, msg);
                return;
            case "invoke-result":
                if (!msg.ok) {
                    logLine(ext, "command failed:", msg.error ?? "unknown error");
                }
                return;
        }
    };
    worker.onerror = (ev: ErrorEvent): void => {
        logLine(ext, "worker error:", ev.message || "uncaught worker error");
        markReady?.(); // don't leave the boot wait hanging
    };

    await ready;
}

/** Stop one extension: terminate the worker, revoke its Blob URL and
 * drop its live state. Notifications stay — they are a log, not
 * live state. Unknown ids are a no-op. */
export function stopExtension(id: string): void {
    const entry = running.get(id);
    if (!entry) return;
    running.delete(id);
    try {
        entry.worker.terminate();
    } catch {
        // Already dead — nothing to do.
    }
    URL.revokeObjectURL(entry.blobUrl);
    setState((s) => ({
        ...s,
        running: s.running.filter((r) => r.id !== id),
        commands: s.commands.filter((c) => c.extId !== id),
        statusBar: s.statusBar.filter((b) => b.extId !== id),
    }));
}

/**
 * Boot every enabled extension — builtins AND installed plugins — once
 * per module lifetime: the memoized promise means concurrent/repeat
 * callers all await the same boot and the workers are never
 * double-started. Installed plugins ride the SAME enabled map, so a
 * plugin the user disabled stays disabled across reloads.
 */
let bootPromise: Promise<void> | null = null;

export function startEnabled(): Promise<void> {
    if (!bootPromise) {
        bootPromise = (async () => {
            if (typeof window === "undefined") return; // SSR
            const enabled = loadEnabled();
            const catalog = [...listBuiltinExtensions(), ...loadInstalledPlugins()];
            await Promise.all(
                catalog
                    .filter((ext) => enabled[ext.id] !== false)
                    .map((ext) => startExtension(ext))
            );
        })();
    }
    return bootPromise;
}

/**
 * Invoke a command the extension registered (posts an "invoke" to
 * the worker; its dispatch table calls the handler). Fire-and-forget
 * by design — the worker reports failures via "invoke-result" and the
 * host logs them. Not-running extensions are ignored (the UI keeps
 * their buttons disabled).
 */
export function runCommand(extId: string, commandId: string): void {
    const entry = running.get(extId);
    if (!entry) return;
    const message: HostInvokeMessage = {kind: "invoke", commandId};
    entry.worker.postMessage(message);
}

/** Seed manifest-declared commands + status-bar items into the store
 * so the UI is populated before the worker registers anything. */
function seedContributions(ext: ExtensionManifest): void {
    setState((s) => ({
        ...s,
        running: [...s.running, {id: ext.id, name: ext.name}],
        commands: [
            ...s.commands,
            ...(ext.contributions.commands ?? []).map((c) => ({
                extId: ext.id,
                extName: ext.name,
                commandId: c.id,
                title: c.title,
            })),
        ],
        statusBar: [
            ...s.statusBar,
            ...(ext.contributions.statusBar ?? []).map((b) => ({
                extId: ext.id,
                id: b.id,
                text: b.text,
                tooltip: b.tooltip,
            })),
        ],
    }));
}

/* ------------------------------------------------------------------ */
/*  RPC host implementation                                            */

/* ------------------------------------------------------------------ */

function reply(worker: Worker, seq: number, result: { ok: true; value: unknown } | { ok: false; error: string }): void {
    const message: HostReplyMessage = result.ok
        ? {kind: "reply", seq, ok: true, value: result.value ?? null}
        : {kind: "reply", seq, ok: false, error: result.error};
    worker.postMessage(message);
}

function handleCall(ext: ExtensionManifest, worker: Worker, msg: WorkerCallMessage): void {
    const required = FN_PERMISSIONS[msg.fn];
    if (required !== undefined && !ext.permissions.includes(required)) {
        reply(worker, msg.seq, {
            ok: false,
            error: `permission denied: "${msg.fn}" requires "${required}"`,
        });
        return;
    }
    try {
        reply(worker, msg.seq, {ok: true, value: implementCall(ext, msg.fn, msg.args)});
    } catch (err) {
        reply(worker, msg.seq, {ok: false, error: err instanceof Error ? err.message : String(err)});
    }
}

/** The actual host capabilities behind the RPC bridge. While a test
 * session owns the calling extension, the observable sinks (notify,
 * status bar, storage, insertText) are rerouted to the test console
 * and getDocument/getSelection answer from the test document override
 * instead of the real editor. */
function implementCall(ext: ExtensionManifest, fn: RpcFn, args: unknown[]): unknown {
    const session = testSessionFor(ext.id);
    switch (fn) {
        case "registerCommand": {
            const [commandId, title] = args;
            if (typeof commandId !== "string" || typeof title !== "string") {
                throw new Error("registerCommand(commandId: string, title: string)");
            }
            if (session) {
                pushTestEntry("system", `registered command "${commandId}" (${title})`);
                return null;
            }
            setState((s) => ({
                ...s,
                // Merge by (extId, commandId) — re-registration updates the title.
                commands: [
                    ...s.commands.filter((c) => !(c.extId === ext.id && c.commandId === commandId)),
                    {extId: ext.id, extName: ext.name, commandId, title},
                ],
            }));
            return null;
        }
        case "registerStatusBar": {
            const [id, text, tooltip] = args;
            if (typeof id !== "string" || typeof text !== "string") {
                throw new Error("registerStatusBar(id: string, text: string, tooltip?: string)");
            }
            const tip = typeof tooltip === "string" ? tooltip : undefined;
            if (session) {
                setTestStatusBar(text);
                return null;
            }
            setState((s) => ({
                ...s,
                // Merge by (extId, id) IN PLACE (flicker fix) — the
                // chip keeps its slot; an identical update is a no-op.
                statusBar: mergeStatusBarItem(s.statusBar, ext.id, id, text, tip),
            }));
            return null;
        }
        case "notify": {
            const [text, title] = args;
            if (typeof text !== "string") {
                throw new Error("notify(text: string, title?: string)");
            }
            if (session) {
                pushTestEntry(
                    "notify",
                    typeof title === "string" ? `${title}: ${text}` : text
                );
                return null;
            }
            const heading = typeof title === "string" ? title : undefined;
            pushNotification(ext, text, heading);
            return null;
        }
        case "insertText": {
            const [text] = args;
            if (typeof text !== "string") {
                throw new Error("insertText(text: string)");
            }
            // During a test the insert is captured for the console, not
            // dispatched into the real editor.
            if (session) {
                pushTestEntry("insertText", text);
                return null;
            }
            if (typeof window !== "undefined") {
                window.dispatchEvent(
                    new CustomEvent(EXTENSION_INSERT_TEXT_EVENT, {detail: {text}})
                );
            }
            return null;
        }
        case "getDocument":
            return session ? session.text : documentProvider.getDocument();
        case "hasActiveEditor":
            // The availability probe — insert-happy extensions ask first,
            // so a greeting never nags about a missing editor and an
            // insert-only plugin can explain what to open instead.
            return session ? true : editorAvailabilityProvider();
        case "getSelection":
            return session
                ? session.text.slice(session.selStart, session.selEnd)
                : documentProvider.getSelection();
        case "setStorage": {
            const [key, value] = args;
            if (typeof key !== "string") {
                throw new Error("setStorage(key: string, value: JSON)");
            }
            if (session) {
                setTestStorage(key, value);
                return null;
            }
            const bag = readStorageBag(ext.id);
            bag[key] = value === undefined ? null : value;
            writeStorageBag(ext.id, bag);
            return null;
        }
        case "getStorage": {
            const [key] = args;
            if (typeof key !== "string") {
                throw new Error("getStorage(key: string)");
            }
            if (session) {
                // The test storage dump is kept as serialized strings.
                const storedTest = state.testStatus.storage[key];
                return storedTest === undefined ? null : JSON.parse(storedTest);
            }
            const stored = readStorageBag(ext.id)[key];
            return stored === undefined ? null : stored;
        }
        case "log": {
            const [parts] = args;
            if (Array.isArray(parts)) {
                logLine(ext, ...(parts as unknown[]).map((part) => String(part)));
            } else {
                logLine(ext, String(parts));
            }
            return null;
        }
    }
}

/** Read one extension's JSON storage bag (corrupt/missing → {}). */
function readStorageBag(extId: string): Record<string, unknown> {
    if (typeof window === "undefined") return {};
    try {
        const raw = window.localStorage.getItem(extensionStorageKey(extId));
        if (!raw) return {};
        const parsed: unknown = JSON.parse(raw);
        if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
        return {};
    } catch {
        return {};
    }
}

/** Write one extension's JSON storage bag — throws when the
 * serialized size passes the 64 KB cap (the RPC reply then tells the
 * worker). */
function writeStorageBag(extId: string, bag: Record<string, unknown>): void {
    if (typeof window === "undefined") return;
    const serialized = JSON.stringify(bag);
    if (serialized.length > STORAGE_LIMIT) {
        throw new Error(`extension storage exceeds the 64 KB quota (${serialized.length} chars)`);
    }
    try {
        window.localStorage.setItem(extensionStorageKey(extId), serialized);
    } catch {
        throw new Error("extension storage is not writable (quota or private mode)");
    }
}

/* ------------------------------------------------------------------ */
/*  Ring-buffer helper                                                 */
/* ------------------------------------------------------------------ */

/** Append one entry to a capped array (oldest dropped) — returns a
 *  NEW array so the store snapshot stays immutable. */
function appendCapped<T>(list: T[], entry: T, cap: number): T[] {
    const next = [...list, entry];
    return next.length > cap ? next.slice(next.length - cap) : next;
}

/* ------------------------------------------------------------------ */
/*  Example plugins (the Examples gallery)                             */
/* ------------------------------------------------------------------ */

/** Cap of the per-extension log ring buffer (Manage tab previews). */
const LOG_LINES_CAP = 200;

/** An example plugin manifest plus the gallery-only flag that the
 *  Examples tab badges as "enabled on install". */
export type ExamplePluginManifest = ExtensionManifest & {defaultEnabled?: boolean};

/**
 * Twelve ready-to-run example manifests for the Examples gallery —
 * the same shape, validation and install path as any pasted plugin.
 * Each `code` string is written against the real praxam.* worker API
 * (see ./extensions-worker.ts). Four are flagged defaultEnabled.
 */
export const EXAMPLE_PLUGINS: ReadonlyArray<ExamplePluginManifest> = [
    {
        id: "todo-comments",
        name: "TODO Comments",
        description:
            "Scans the active document and notifies how many TODO and FIXME markers it contains.",
        author: "Praxam Examples",
        defaultEnabled: true,
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "scan", title: "Scan for TODO/FIXME"}],
        },
        code: String.raw`
praxam.registerCommand("scan", "Scan for TODO/FIXME", async function () {
  var doc = await praxam.getDocument();
  var todos = 0;
  var fixmes = 0;
  doc.split("\n").forEach(function (line) {
    if (line.indexOf("TODO") !== -1) todos += 1;
    if (line.indexOf("FIXME") !== -1) fixmes += 1;
  });
  var total = todos + fixmes;
  await praxam.notify(
    total === 0 ? "No TODO or FIXME markers found." : "TODO: " + todos + " - FIXME: " + fixmes,
    "TODO comments"
  );
});
praxam.log("todo-comments ready - run the scan command");
`,
    },
    {
        id: "timestamp-inserter",
        name: "Timestamp Inserter",
        description:
            "Inserts the current UTC timestamp in ISO 8601 format at the caret position.",
        author: "Praxam Examples",
        defaultEnabled: true,
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "insert", title: "Insert ISO timestamp"}],
        },
        code: String.raw`
praxam.registerCommand("insert", "Insert ISO timestamp", async function () {
  var editorOpen = await praxam.hasActiveEditor();
  if (!editorOpen) {
    await praxam.notify("Open a text file first (py, txt, c, md …) — the timestamp inserts at the caret of the active editor.", "Timestamp Inserter");
    return;
  }
  await praxam.insertText(new Date().toISOString() + "\n");
});
`,
    },
    {
        id: "selection-length",
        name: "Selection Length",
        description:
            "A status-bar item with the live character count of the current editor selection.",
        author: "Praxam Examples",
        defaultEnabled: true,
        permissions: ["statusbar", "editor.insertText"],
        contributions: {
            commands: [{id: "measure", title: "Measure selection now"}],
            statusBar: [{id: "sel", text: "0 chars selected", tooltip: "Length of the current selection"}],
        },
        code: String.raw`
async function refresh() {
  var selection = await praxam.getSelection();
  await praxam.registerStatusBar("sel", selection.length + " chars selected", "Length of the current selection");
}
praxam.onCommand("measure", refresh);
setInterval(function () {
  refresh().catch(function () { /* host bridge hiccup - try next tick */ });
}, 2000);
refresh().catch(function () { /* ignore */ });
`,
    },
    {
        id: "word-frequency",
        name: "Word Frequency",
        description:
            "Notifies the top-5 most frequent words of the current editor selection.",
        author: "Praxam Examples",
        defaultEnabled: true,
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "top", title: "Top-5 words in selection"}],
        },
        code: String.raw`
praxam.registerCommand("top", "Top-5 words in selection", async function () {
  var selection = await praxam.getSelection();
  var words = selection.toLowerCase().match(/[a-z']+/g) || [];
  var counts = {};
  words.forEach(function (word) {
    counts[word] = (counts[word] || 0) + 1;
  });
  var top = Object.keys(counts).sort(function (a, b) {
    return counts[b] - counts[a];
  }).slice(0, 5);
  var report = top.map(function (word) {
    return word + " (" + counts[word] + ")";
  }).join(", ");
  await praxam.notify(
    top.length === 0 ? "The selection contains no words." : report,
    "Top words"
  );
});
`,
    },
    {
        id: "lorem-ipsum",
        name: "Lorem Ipsum",
        description:
            "Inserts three paragraphs of classic placeholder text at the caret position — and when no editor is open, the host lands the text in a fresh untitled draft, so the plugin never needs a pre-opened file.",
        author: "Praxam Examples",
        permissions: ["commands", "editor.insertText"],
        contributions: {
            commands: [{id: "insert", title: "Insert 3 lorem paragraphs"}],
        },
        code: String.raw`
var PARAGRAPHS = [
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
  "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur."
];
praxam.registerCommand("insert", "Insert 3 lorem paragraphs", async function () {
  // The insert ALWAYS lands somewhere: an open text editor (python,
  // txt, c, md, html …) takes it at the caret, and with nothing open
  // the host seeds a fresh untitled draft with the text — Lorem Ipsum
  // no longer asks for a pre-opened editor (the "why does lorem ipsum
  // need an editor?" answer: it does not).
  await praxam.insertText(PARAGRAPHS.join("\n\n") + "\n");
});
`,
    },
    {
        id: "markdown-table-formatter",
        name: "Markdown Table Formatter",
        description:
            "Rebuilds the simple pipe table in the selection with aligned columns and a clean separator row.",
        author: "Praxam Examples",
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "format", title: "Format pipe table in selection"}],
        },
        code: String.raw`
function cells(row) {
  return row.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(function (cell) {
    return cell.trim();
  });
}
praxam.registerCommand("format", "Format pipe table in selection", async function () {
  var selection = await praxam.getSelection();
  var lines = selection.split("\n").filter(function (line) {
    return line.indexOf("|") !== -1;
  });
  if (lines.length < 2) {
    await praxam.notify("Select a pipe table (header row plus at least one row) first.", "Markdown tables");
    return;
  }
  var rows = lines.map(cells);
  var hasSeparator = /^[-:| ]+$/.test(lines[1]);
  var body = hasSeparator ? [rows[0]].concat(rows.slice(2)) : rows;
  var widths = [];
  body.forEach(function (row) {
    row.forEach(function (cell, i) {
      widths[i] = Math.max(widths[i] || 3, cell.length);
    });
  });
  function render(row) {
    return "| " + row.map(function (cell, i) {
      return cell + " ".repeat(widths[i] - cell.length);
    }).join(" | ") + " |";
  }
  var out = [render(body[0])];
  out.push("|" + widths.map(function (width) {
    return " " + "-".repeat(width) + " ";
  }).join("|") + "|");
  body.slice(1).forEach(function (row) {
    out.push(render(row));
  });
  var editorOpen = await praxam.hasActiveEditor();
  if (!editorOpen) {
    await praxam.notify("Open a text file first — the formatted table inserts at the caret of the active editor.", "Markdown tables");
    return;
  }
  await praxam.insertText(out.join("\n") + "\n");
  await praxam.notify("Formatted " + body.length + " table row(s) - inserted at the caret.", "Markdown tables");
});
`,
    },
    {
        id: "bracket-counter",
        name: "Bracket Counter",
        description:
            "Walks the active document and notifies whether the (), [] and {} brackets balance.",
        author: "Praxam Examples",
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "balance", title: "Check bracket balance"}],
        },
        code: String.raw`
praxam.registerCommand("balance", "Check bracket balance", async function () {
  var doc = await praxam.getDocument();
  var pairs = {"(": ")", "[": "]", "{": "}"};
  var closers = ")] }".replace(" ", "");
  var stack = [];
  for (var i = 0; i < doc.length; i += 1) {
    var ch = doc.charAt(i);
    if (pairs[ch]) stack.push(pairs[ch]);
    if (closers.indexOf(ch) !== -1) {
      if (stack.pop() !== ch) {
        await praxam.notify("Unbalanced bracket - unexpected '" + ch + "' at offset " + i + ".", "Bracket balance");
        return;
      }
    }
  }
  if (stack.length === 0) {
    await praxam.notify("All brackets are balanced.", "Bracket balance");
  } else {
    await praxam.notify(stack.length + " unclosed bracket(s) - expected " + stack.join(" "), "Bracket balance");
  }
});
`,
    },
    {
        id: "snippet-pack-markdown",
        name: "Snippet Pack: Markdown",
        description:
            "Three Markdown snippets - a table skeleton, a task list and a fenced code block. Declarative contributions, so the code barely runs.",
        author: "Praxam Examples",
        permissions: [],
        contributions: {
            snippets: [
                {label: "Table skeleton", body: "| Column A | Column B |\n| --- | --- |\n| cell | cell |\n", language: "markdown"},
                {label: "Task list", body: "- [ ] first task\n- [x] done task\n", language: "markdown"},
                {label: "Code fence", body: "```python\nprint(\"hello\")\n```\n", language: "markdown"},
            ],
        },
        code: String.raw`
// Snippets are declarative manifest contributions - the worker only
// logs that it is alive.
praxam.log("snippet-pack-markdown loaded - 3 snippets contributed").catch(function () { /* ignore */ });
`,
    },
    {
        id: "hex-color-preview",
        name: "Hex Color Preview",
        description:
            "A status-bar item that shows the last #hex color found in the active document, refreshed every two seconds.",
        author: "Praxam Examples",
        permissions: ["statusbar", "editor.insertText"],
        contributions: {
            commands: [{id: "scan", title: "Scan for hex colors"}],
            statusBar: [{id: "hex", text: "no #hex color", tooltip: "Last hex color found in the active file"}],
        },
        code: String.raw`
var HEX = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g;
async function scan() {
  var doc = await praxam.getDocument();
  var found = doc.match(HEX);
  var text = found && found.length > 0 ? found[found.length - 1] : "no #hex color";
  await praxam.registerStatusBar("hex", text, "Last hex color found in the active file");
}
praxam.onCommand("scan", scan);
setInterval(function () {
  scan().catch(function () { /* host bridge hiccup - try next tick */ });
}, 2000);
scan().catch(function () { /* ignore */ });
`,
    },
    {
        id: "line-ends-report",
        name: "Line Ends Report",
        description:
            "Notifies the line-ending mix of the active document - CRLF, LF and lone CR counts.",
        author: "Praxam Examples",
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "report", title: "Report line endings"}],
        },
        code: String.raw`
praxam.registerCommand("report", "Report line endings", async function () {
  var doc = await praxam.getDocument();
  var lf = (doc.match(/\n/g) || []).length;
  var cr = (doc.match(/\r/g) || []).length;
  var crlf = (doc.match(/\r\n/g) || []).length;
  var total = cr + (lf - crlf);
  if (total === 0) {
    await praxam.notify("The document has no line breaks.", "Line endings");
    return;
  }
  await praxam.notify(
    "CRLF: " + crlf + " - LF: " + (lf - crlf) + " - CR: " + (cr - crlf),
    "Line endings"
  );
});
`,
    },
    {
        id: "ascii-header",
        name: "ASCII Header",
        description:
            "Wraps the current selection in a classic +/- ASCII banner and inserts it at the caret.",
        author: "Praxam Examples",
        permissions: ["commands", "notify", "editor.insertText"],
        contributions: {
            commands: [{id: "banner", title: "Wrap selection in an ASCII banner"}],
        },
        code: String.raw`
praxam.registerCommand("banner", "Wrap selection in an ASCII banner", async function () {
  var selection = await praxam.getSelection();
  var text = selection.trim() || "ASCII banner";
  var bar = "+" + "-".repeat(text.length + 2) + "+";
  var editorOpen = await praxam.hasActiveEditor();
  if (!editorOpen) {
    await praxam.notify("Open a text file first (py, txt, c, md …) — the banner inserts at the caret of the active editor.", "ASCII Header");
    return;
  }
  await praxam.insertText(bar + "\n| " + text + " |\n" + bar + "\n");
});
`,
    },
    {
        id: "pomodoro-nudge",
        name: "Pomodoro Nudge",
        description:
            "Notifies a break reminder every 25 minutes while the extension runs. Terminating the worker stops the timer.",
        author: "Praxam Examples",
        permissions: ["commands", "notify"],
        contributions: {
            commands: [
                {id: "nudge-now", title: "Preview the break nudge"},
                {id: "uptime", title: "Show focus session length"},
            ],
        },
        code: String.raw`
var POMODORO_MS = 25 * 60 * 1000;
var startedAt = Date.now();
function nudge() {
  praxam.notify("25 minutes elapsed - take a short break.", "Pomodoro").catch(function () { /* ignore */ });
}
// Workers have no teardown RPC; disabling/uninstalling the extension
// terminates the worker, which clears the interval with it.
var timer = setInterval(nudge, POMODORO_MS);
praxam.registerCommand("nudge-now", "Preview the break nudge", function () {
  nudge();
  return Promise.resolve();
});
praxam.registerCommand("uptime", "Show focus session length", async function () {
  var minutes = Math.floor((Date.now() - startedAt) / 60000);
  await praxam.notify("Focus session: " + minutes + " minute(s). Timer id: " + timer, "Pomodoro");
});
praxam.log("pomodoro-nudge started - a nudge every 25 minutes");
`,
    },
];

/* ------------------------------------------------------------------ */
/*  Detailed manifest verification (the Verify tab)                    */
/* ------------------------------------------------------------------ */

/** One line of the verify-before-install report. */
export interface PluginCheck {
    id: string;
    label: string;
    ok: boolean;
    detail?: string;
}

/** The full verify report — every rule decomposed into one check. */
export interface PluginDetailedReport {
    checks: PluginCheck[];
    ok: boolean;
}

/**
 * The detailed, non-destructive sibling of validatePluginManifest:
 * the SAME rules, decomposed into one named check per line so the
 * Verify tab can render pass/fail per rule with the failing detail.
 * Never installs anything, and additionally compares ids against the
 * example gallery and the installed list.
 */
export function verifyPluginManifestDetailed(candidate: unknown): PluginDetailedReport {
    const checks: PluginCheck[] = [];
    const add = (id: string, label: string, ok: boolean, detail?: string): void => {
        checks.push(detail === undefined ? {id, label, ok} : {id, label, ok, detail});
    };
    // Shape — a single JSON object, not an array, scalar or function.
    const isObject =
        typeof candidate === "object" &&
        candidate !== null &&
        !Array.isArray(candidate) &&
        typeof candidate !== "function";
    add(
        "shape",
        "Manifest shape — a single JSON object",
        isObject,
        "The plugin must be a single JSON manifest object (not an array, string or number)."
    );
    if (!isObject) return {checks, ok: false};
    const m = candidate as Record<string, unknown>;
    // Id format — the stable machine id charset and length.
    const idOk = typeof m.id === "string" && /^[a-z0-9][a-z0-9._-]{1,63}$/i.test(m.id);
    add(
        "id",
        'id format — 2–64 chars of letters, digits, ".", "_" or "-"',
        idOk,
        'Invalid plugin "id" — expected 2–64 chars of letters, digits, ".", "_" or "-" (e.g. "my-plugin").'
    );
    // Id collisions — built-ins and examples are reserved; an already
    // installed id merely means install replaces that plugin.
    if (idOk) {
        const collision = describeIdCollision(m.id as string);
        add(
            "id-collision",
            "id uniqueness — no clash with built-ins, examples or installed plugins",
            collision === null,
            collision ?? undefined
        );
    }
    // Text fields — name/description/author presence and caps.
    const textProblem = textFieldProblem(m);
    add(
        "text",
        `Text fields — name required; name/description/author at most ${PLUGIN_TEXT_LIMIT} chars`,
        textProblem === null,
        textProblem ?? undefined
    );
    // Permissions — every entry must be one of the six known capabilities.
    const permArrayOk = Array.isArray(m.permissions);
    const unknownPerms = permArrayOk
        ? (m.permissions as unknown[]).filter((p) => typeof p !== "string" || !KNOWN_PERMISSIONS.has(p as string)).map((p) => `"${String(p)}"`)
        : [];
    const permOk = permArrayOk && unknownPerms.length === 0;
    add(
        "permissions",
        "Permissions — an array drawn from the six known capabilities",
        permOk,
        permArrayOk && unknownPerms.length > 0
            ? `Unknown permission ${unknownPerms.join(", ")} — allowed: commands, statusbar, notify, clipboard, editor.insertText, storage.`
            : 'Invalid plugin "permissions" — an array (empty allowed) whose entries are: commands, statusbar, notify, clipboard, editor.insertText, storage.'
    );
    // Code — presence plus the size cap.
    const codeOk = typeof m.code === "string" && m.code.trim().length > 0;
    const codeSizeOk = codeOk && (m.code as string).length <= PLUGIN_MANIFEST_LIMIT;
    add(
        "code",
        `Code — non-empty worker JS of at most ${PLUGIN_MANIFEST_LIMIT} chars`,
        codeOk && codeSizeOk,
        !codeOk
            ? 'Invalid plugin "code" — the worker-side JavaScript source string (empty is not a plugin).'
            : `The plugin's code is too large (${(m.code as string).length} chars > ${PLUGIN_MANIFEST_LIMIT}).`
    );
    // Contributions — strictly shaped when present, themes not accepted.
    const c = (m.contributions ?? {}) as Record<string, unknown>;
    const contributionsObject = typeof c === "object" && c !== null && !Array.isArray(c);
    const contributionsError = contributionsObject ? validateContributions(c) : null;
    add(
        "contributions",
        "Contributions — commands/statusBar/snippets arrays (themes not accepted)",
        contributionsObject && contributionsError === null,
        contributionsObject
            ? (contributionsError ?? undefined)
            : 'Invalid plugin "contributions" — an object (or omit it).'
    );
    return {checks, ok: checks.every((check) => check.ok)};
}

/** Describe a forbidden id clash (built-in / example), an installed-id
 *  note, or null when the id is free. */
function describeIdCollision(id: string): string | null {
    if (BUILTIN_EXTENSIONS.some((b) => b.id === id)) {
        return `"${id}" collides with a built-in extension's id — pick a different id.`;
    }
    if (EXAMPLE_PLUGINS.some((e) => e.id === id)) {
        return `"${id}" collides with an EXAMPLE plugin's id — install it from the Examples tab instead.`;
    }
    if (loadInstalledPlugins().some((p) => p.id === id)) {
        return `"${id}" is already installed — installing again REPLACES the previous plugin (allowed).`;
    }
    return null;
}

/** The first name/description/author rule violation, or null. */
function textFieldProblem(m: Record<string, unknown>): string | null {
    if (typeof m.name !== "string" || m.name.trim().length === 0 || m.name.length > PLUGIN_TEXT_LIMIT) {
        return `Invalid plugin "name" — a non-empty label of at most ${PLUGIN_TEXT_LIMIT} characters.`;
    }
    if (typeof m.description !== "string" || m.description.length > PLUGIN_TEXT_LIMIT) {
        return `Invalid plugin "description" — a string of at most ${PLUGIN_TEXT_LIMIT} characters.`;
    }
    if (m.author !== undefined && (typeof m.author !== "string" || m.author.length > PLUGIN_TEXT_LIMIT)) {
        return `Invalid plugin "author" — a string of at most ${PLUGIN_TEXT_LIMIT} characters, or omit it.`;
    }
    return null;
}

/* ------------------------------------------------------------------ */
/*  Test mode — the Test tab's plugin I/O harness                      */
/* ------------------------------------------------------------------ */

/** Cap of the test console ring buffer. */
const TEST_LOG_CAP = 400;

/** One live test session — the extension under test, the override
 *  document it sees, and (for pasted manifests) its own temporary
 *  worker, which is NEVER registered in `running` or persisted. */
interface TestSession {
    /** Worker ids whose RPC the harness intercepts. */
    targetIds: Set<string>;
    /** The manifest under test (the running extension's, or the
     *  validated pasted manifest re-id'd to "test.<id>"). */
    manifest: ExtensionManifest;
    /** Own temporary worker when testing a PASTED manifest (null when
     *  attached to a live running extension). */
    worker: Worker | null;
    blobUrl: string | null;
    /** The override document — getDocument()/getSelection() read this. */
    text: string;
    selStart: number;
    selEnd: number;
}

let testSession: TestSession | null = null;
let testSeq = 0;

/** The active session when this extension id is under test, else null. */
function testSessionFor(extId: string): TestSession | null {
    if (testSession === null) return null;
    return testSession.targetIds.has(extId) ? testSession : null;
}

/** Append one entry to the test console ring buffer. */
function pushTestEntry(kind: TestLogEntry["kind"], text: string): void {
    setState((s) => ({
        ...s,
        testLog: appendCapped(s.testLog, {seq: ++testSeq, at: Date.now(), kind, text}, TEST_LOG_CAP),
    }));
}

/** Record a status-bar update in the test state. */
function setTestStatusBar(text: string): void {
    setState((s) => ({
        ...s,
        testStatus: {...s.testStatus, statusbar: text},
    }));
    pushTestEntry("statusbar", `status bar -> ${text}`);
}

/** Record a storage write in the test state (serialized to string). */
function setTestStorage(key: string, value: unknown): void {
    const serialized = JSON.stringify(value === undefined ? null : value);
    setState((s) => ({
        ...s,
        testStatus: {
            ...s.testStatus,
            storage: {...s.testStatus.storage, [key]: serialized},
        },
    }));
    pushTestEntry("storage", `setStorage("${key}") = ${serialized}`);
}

/** Reset the store's test slice for a fresh session. */
function beginTestState(label: string): void {
    setState((s) => ({
        ...s,
        testActive: label,
        testLog: [{seq: ++testSeq, at: Date.now(), kind: "system", text: `Test session active: ${label}.`}],
        testStatus: {statusbar: null, storage: {}},
    }));
}

/** The result of beginning a plugin test. */
export type PluginTestResult =
    | {ok: true; extId: string; manifest: ExtensionManifest}
    | {ok: false; error: string};

/**
 * Begin a plugin test: either the id of a RUNNING extension (the
 * harness attaches to its live worker) or a raw manifest object
 * (validated first; a TEMPORARY worker is spawned under the id
 * "test.<id>" — never added to `running`, never persisted, never
 * written to localStorage). Only the chosen extension's RPC is
 * rerouted; every other extension is unaffected.
 */
export async function beginPluginTest(manifestOrId: unknown): Promise<PluginTestResult> {
    // A live extension id: attach the harness to the running worker.
    if (typeof manifestOrId === "string") {
        const entry = running.get(manifestOrId);
        if (!entry) {
            return {
                ok: false,
                error: `"${manifestOrId}" is not running — enable the extension first, or test a pasted manifest instead.`,
            };
        }
        endPluginTest();
        testSession = {
            targetIds: new Set([manifestOrId]),
            manifest: entry.manifest,
            worker: null,
            blobUrl: null,
            text: "",
            selStart: 0,
            selEnd: 0,
        };
        beginTestState(manifestOrId);
        return {ok: true, extId: manifestOrId, manifest: entry.manifest};
    }
    // A raw manifest: validate BEFORE anything runs.
    const verdict = validatePluginManifest(manifestOrId);
    if (!verdict.ok) return {ok: false, error: verdict.error};
    if (typeof window === "undefined" || typeof Worker === "undefined") {
        return {ok: false, error: "Plugin tests run in the browser only."};
    }
    endPluginTest();
    // The temporary test worker runs a re-id'd copy so its store/RPC
    // footprint can never collide with a real or installed plugin.
    const testManifest: ExtensionManifest = {...verdict.manifest, id: `test.${verdict.manifest.id}`};
    const source = buildWorkerSource(testManifest);
    const blobUrl = URL.createObjectURL(new Blob([source], {type: "text/javascript"}));
    let worker: Worker;
    try {
        worker = new Worker(blobUrl, {type: "classic"});
    } catch (err) {
        URL.revokeObjectURL(blobUrl);
        return {
            ok: false,
            error: `Could not start the test worker: ${err instanceof Error ? err.message : String(err)}`,
        };
    }
    testSession = {
        targetIds: new Set([testManifest.id]),
        manifest: testManifest,
        worker,
        blobUrl,
        text: "",
        selStart: 0,
        selEnd: 0,
    };
    worker.onmessage = (ev: MessageEvent<unknown>): void => {
        const msg = ev.data;
        if (!isWorkerToHostMessage(msg)) return;
        if (msg.kind === "call") handleCall(testManifest, worker, msg);
    };
    worker.onerror = (ev: ErrorEvent): void => {
        logLine(testManifest, "test worker error:", ev.message || "uncaught worker error");
        pushTestEntry("system", `worker error: ${ev.message || "uncaught worker error"}`);
    };
    beginTestState(verdict.manifest.id);
    return {ok: true, extId: testManifest.id, manifest: verdict.manifest};
}

/** Point the test document override (and its selection range) at new
 *  values — getDocument()/getSelection() of the tested plugin answer
 *  from here while the session is active. No-op when idle. */
export function setTestDocument(text: string, selStart: number, selEnd: number): void {
    const session = testSession;
    if (!session) return;
    const doc = typeof text === "string" ? text : "";
    const start = Number.isFinite(selStart) ? Math.max(0, Math.floor(selStart)) : 0;
    const rawEnd = Number.isFinite(selEnd) ? Math.max(start, Math.floor(selEnd)) : start;
    session.text = doc;
    session.selStart = Math.min(start, doc.length);
    session.selEnd = Math.min(rawEnd, doc.length);
}

/**
 * Invoke one command of the extension under test — the temp worker
 * for pasted manifests, the live worker for running extensions.
 * No-op when no session is active.
 */
export function runPluginTestCommand(commandId: string): void {
    const session = testSession;
    if (!session) return;
    if (session.worker) {
        const message: HostInvokeMessage = {kind: "invoke", commandId};
        session.worker.postMessage(message);
        return;
    }
    runCommand(session.manifest.id, commandId);
}

/** End the test session: terminate and dispose the temp worker, reset
 *  the store's test slice. Idempotent — a no-op when already idle. */
export function endPluginTest(): void {
    const session = testSession;
    testSession = null;
    if (session?.worker) {
        try {
            session.worker.terminate();
        } catch {
            // Already dead — nothing to do.
        }
    }
    if (session?.blobUrl) {
        URL.revokeObjectURL(session.blobUrl);
    }
    setState((s) => ({
        ...s,
        testActive: null,
        testLog: [],
        testStatus: {statusbar: null, storage: {}},
    }));
}

/** Empty the test console (the Test tab's Clear button). */
export function clearExtensionTestLog(): void {
    setState((s) => ({...s, testLog: []}));
}
