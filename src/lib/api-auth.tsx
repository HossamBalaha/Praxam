"use client";

/**
 * Client half of the API token guard (see src/proxy.ts).
 *
 * When the server is started with APP_ACCESS_TOKEN set, every /api
 * call must carry `Authorization: Bearer <token>`. Instead of touching
 * ~150 fetch call sites, we patch window.fetch once: same-origin /api
 * requests get the header attached automatically when a token is
 * stored, and a 401 with `tokenRequired` opens the prompt dialog
 * (ApiTokenPrompt, rendered once from page.tsx).
 *
 * The token lives in localStorage under "praxam.api-token" — on the
 * CLIENT only, like every other client setting. The server never
 * stores it; it just compares.
 */
import * as React from "react";

const TOKEN_KEY = "praxam.api-token";

export function getApiToken(): string {
    try {
        return window.localStorage.getItem(TOKEN_KEY) ?? "";
    } catch {
        return "";
    }
}

export function setApiToken(token: string): void {
    try {
        if (token) window.localStorage.setItem(TOKEN_KEY, token);
        else window.localStorage.removeItem(TOKEN_KEY);
    } catch {
        /* ignore */
    }
}

/** Event fired when the API answers 401 tokenRequired. */
export const API_TOKEN_REQUIRED_EVENT = "praxam:api-token-required";

/**
 * Decorate one SSE stream URL with a single-use ticket under token
 * mode (residual). EventSource cannot send the Authorization
 * header, so the terminal / preview streams 401 when a token is set;
 * this mints a one-shot ticket from POST /api/stream-ticket (a normal
 * fetch that CAN carry the header) and appends `?ticket=…`.
 *
 * Fail-soft by contract: no stored token (localhost default), a failed
 * mint or a malformed response all return the URL UNCHANGED — today's
 * behavior. SSR-safe (no window → plain URL).
 */
export async function withStreamTicket(url: string): Promise<string> {
    let token = "";
    try {
        if (typeof window === "undefined") return url;
        token = getApiToken();
    } catch {
        return url;
    }
    if (!token) return url; // not in token mode — nothing to mint
    try {
        const res = await fetch("/api/stream-ticket", {
            method: "POST",
            // Attached explicitly: the fetch patch may not be installed
            // yet when a panel attaches its stream.
            headers: {Authorization: `Bearer ${token}`},
        });
        if (!res.ok) return url;
        const data = (await res.json()) as {ticket?: unknown};
        if (typeof data.ticket !== "string" || !data.ticket) return url;
        return `${url}${url.includes("?") ? "&" : "?"}ticket=${encodeURIComponent(data.ticket)}`;
    } catch {
        return url; // offline / 401 / aborted — the plain URL is today's behavior
    }
}

let installed = false;

/** The reconnect policy of the ticketed stream wrapper below. */
const STREAM_RECONNECT_BASE_MS = 1_000;
const STREAM_RECONNECT_MAX_MS = 15_000;
const STREAM_RECONNECT_MAX_ATTEMPTS = 12;

/** A ticketed, RECONNECT-AWARE replacement for `new EventSource(url)`
 *  on the API's SSE streams (the terminal / preview / diagnostics
 *  surfaces).
 *
 *  THE GAP THIS CLOSES (the "EventSource Authorization header" item):
 *  under token mode every stream URL carries a SINGLE-USE ticket, so the
 *  browser's built-in auto-reconnect — which replays the SAME consumed
 *  URL — can only ever 401. A stream that dropped mid-session (network
 *  blip, server restart) used to go dark permanently in exactly the
 *  hardened deployments the token protects. The wrapper CLOSES the
 *  native reconnect and owns the loop itself: every re-open mints a
 *  FRESH ticket, retries with capped exponential backoff (1 s → 15 s,
 *  12 attempts), and resets the counter on every successful open.
 *  Handlers (onmessage/onopen/onerror + addEventListener) assigned by
 *  the caller are forwarded to every replacement instance, so consumer
 *  code keeps the plain-EventSource shape.
 *
 *  SSR-safe: on a missing window it degrades to an always-closed stub. */
export function OpenTicketedEventSource(url: string): EventSource {
    if (typeof window === "undefined" || typeof EventSource === "undefined") {
        return {readyState: 2, close: () => undefined} as unknown as EventSource;
    }
    // The caller-registered handlers, forwarded to every live instance.
    let onMessage: ((this: EventSource, ev: MessageEvent) => void) | null = null;
    let onOpen: ((this: EventSource, ev: Event) => void) | null = null;
    let onError: ((this: EventSource, ev: Event) => void) | null = null;
    const namedListeners = new Map<string, Set<(ev: MessageEvent) => void>>();
    let live: EventSource | null = null;
    let closedByCaller = false;
    let attempts = 0;
    let reconnectTimer: number | null = null;

    const scheduleReconnect = () => {
        if (closedByCaller) return;
        attempts += 1;
        if (attempts > STREAM_RECONNECT_MAX_ATTEMPTS) return; // give up quietly — the last onerror already fired
        const delay = Math.min(STREAM_RECONNECT_MAX_MS, STREAM_RECONNECT_BASE_MS * 2 ** (attempts - 1));
        reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            void open();
        }, delay);
    };

    const open = async (): Promise<void> => {
        const ticketed = await withStreamTicket(url);
        if (closedByCaller) return;
        const es = new EventSource(ticketed);
        live = es;
        // Every handler goes through stable wrappers so a replacement
        // instance picks up the SAME caller behavior.
        es.onmessage = function (this: EventSource, ev: MessageEvent) {
            if (onMessage) onMessage.call(this, ev);
        };
        es.onopen = function (this: EventSource, ev: Event) {
            attempts = 0; // a successful open resets the backoff ladder.
            if (onOpen) onOpen.call(this, ev);
        };
        es.onerror = function (this: EventSource, ev: Event) {
            // Own the reconnect: the native one would replay a consumed
            // ticket (or hammer a dead session) — close first, re-mint on
            // the next attempt.
            es.close();
            if (live === es) live = null;
            if (onError) onError.call(this, ev);
            scheduleReconnect();
        };
        for (const [type, listeners] of namedListeners) {
            for (const listener of listeners) {
                es.addEventListener(type, listener as EventListener);
            }
        }
    };

    void open();

    // A minimal EventSource-compatible surface (the consumers only use
    // the three handlers, addEventListener and close).
    const handle = {
        get readyState(): number {
            return live?.readyState ?? 2;
        },
        close(): void {
            closedByCaller = true;
            if (reconnectTimer !== null) {
                window.clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            live?.close();
            live = null;
        },
        set onmessage(handler: ((this: EventSource, ev: MessageEvent) => void) | null) {
            onMessage = handler;
        },
        get onmessage(): ((this: EventSource, ev: MessageEvent) => void) | null {
            return onMessage;
        },
        set onopen(handler: ((this: EventSource, ev: Event) => void) | null) {
            onOpen = handler;
        },
        get onopen(): ((this: EventSource, ev: Event) => void) | null {
            return onOpen;
        },
        set onerror(handler: ((this: EventSource, ev: Event) => void) | null) {
            onError = handler;
        },
        get onerror(): ((this: EventSource, ev: Event) => void) | null {
            return onError;
        },
        addEventListener(type: string, listener: (ev: MessageEvent) => void): void {
            const set = namedListeners.get(type) ?? new Set<(ev: MessageEvent) => void>();
            set.add(listener);
            namedListeners.set(type, set);
            live?.addEventListener(type, listener as EventListener);
        },
        removeEventListener(type: string, listener: (ev: MessageEvent) => void): void {
            namedListeners.get(type)?.delete(listener);
            live?.removeEventListener(type, listener as EventListener);
        },
        dispatchEvent(event: Event): boolean {
            return live ? live.dispatchEvent(event) : false;
        },
        get url(): string {
            return live?.url ?? url;
        },
        get withCredentials(): boolean {
            return live?.withCredentials ?? false;
        },
    } as unknown as EventSource;
    return handle;
}

/** Patch window.fetch once (idempotent). Import-side-effect free —
 *  page.tsx calls this in a useEffect. */
export function installApiAuth(): void {
    if (installed || typeof window === "undefined") return;
    installed = true;

    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
            typeof input === "string"
                ? input
                : input instanceof URL
                    ? input.toString()
                    : input.url;
        const isApiCall =
            url.startsWith("/api/") ||
            (url.startsWith(window.location.origin) &&
                new URL(url, window.location.origin).pathname.startsWith("/api/"));

        const attachHeader = isApiCall && getApiToken();
        const finalInit: RequestInit = attachHeader
            ? {
                ...(init ?? {}),
                headers: {
                    ...((init?.headers as Record<string, string>) ?? {}),
                    Authorization: `Bearer ${getApiToken()}`,
                },
            }
            : (init ?? {});

        const res = await original(input, finalInit);

        if (
            res.status === 401 &&
            isApiCall &&
            // Only react to the guard's structured 401, not unrelated 401s
            // (e.g. an upstream AI provider failing through a proxy route).
            res.headers.get("content-type")?.includes("application/json")
        ) {
            try {
                const clone = res.clone();
                const body = await clone.json();
                if (body?.tokenRequired) {
                    window.dispatchEvent(new CustomEvent(API_TOKEN_REQUIRED_EVENT));
                }
            } catch {
                /* not JSON — ignore */
            }
        }
        return res;
    };
}

/** Dialog shown when the API demands a token. Lets the user paste it
 * once; stored and every subsequent fetch carries it. */
export function ApiTokenPrompt() {
    const [open, setOpen] = React.useState(false);
    const [value, setValue] = React.useState("");
    const inputRef = React.useRef<HTMLInputElement>(null);

    React.useEffect(() => {
        installApiAuth();
        const onRequired = () => {
            setOpen(true);
            // Prefill whatever is stored (maybe the user is fixing a stale
            // token after a server-side rotation).
            setValue(getApiToken());
            requestAnimationFrame(() => inputRef.current?.focus());
        };
        window.addEventListener(API_TOKEN_REQUIRED_EVENT, onRequired);
        return () => window.removeEventListener(API_TOKEN_REQUIRED_EVENT, onRequired);
    }, []);

    if (!open) return null;

    const save = () => {
        setApiToken(value.trim());
        setOpen(false);
        // The failed requests are gone; reload cleanly retries the page's
        // initial API calls with the new header.
        window.location.reload();
    };

    return (
        <div
            className="fixed inset-0 z-[999] flex items-center justify-center bg-black/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="API access token required"
        >
            <div className="w-full max-w-md rounded-lg border border-border bg-background p-6 shadow-xl">
                <h2 className="text-base font-semibold">Access token required</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                    This Praxam server is protected by an access token. Paste the
                    token that the server was started with
                    (<code className="rounded bg-muted px-1">APP_ACCESS_TOKEN</code>)
                    — it is stored in this browser only.
                </p>
                <input
                    ref={inputRef}
                    type="password"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") save();
                        if (e.key === "Escape") setOpen(false);
                    }}
                    placeholder="Paste the access token…"
                    className="mt-4 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
                <div className="mt-4 flex justify-end gap-2">
                    <button
                        onClick={() => setOpen(false)}
                        className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={save}
                        disabled={!value.trim()}
                        className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
                    >
                        Save &amp; reload
                    </button>
                </div>
            </div>
        </div>
    );
}
