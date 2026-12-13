import {NextRequest} from "next/server";
import fs from "node:fs";
import path from "node:path";
import {getScriptsRoot, invalidateFoldersCache} from "@/lib/scripts";

/**
 * POST /api/watch-dir (Server-Sent Events stream)
 *
 * Watches the entire getScriptsRoot directory tree for filesystem changes
 * (file added / removed / renamed / modified). When any change is
 * detected, the server emits a `{type:"changed"}` SSE event so the
 * client can refresh the folder tree.
 *
 * This is the "Explorer auto-refresh" feature — when the user (or an
 * external editor, Windows Explorer, another tool) modifies the project
 * folder structure outside the app, the sidebar stays in sync without
 * requiring a manual Refresh click ("when i added using normal windows
 * files in the project, the explorer did not feel that").
 *
 * SELF-HEALING WATCHER — the previous version installed fs.watch once
 * and swallowed every subsequent error with an empty handler, so a
 * watcher that died (EPERM from a locked file, AV scanners, a network
 * drive hiccup, Linux without recursive support) went SILENT: no events
 * ever fired again until the 10-minute reconnect. Now:
 *   • every watcher error RE-ARMS the watcher after a short delay;
 *   • when recursive watching is unavailable (the per-folder fallback),
 *     subdirectories created AFTER connect are adopted too — the dir set
 *     is reconciled on every change burst AND every 30 s with ONE
 *     readdir pass (never a content poll — metadata only, cheap);
 *   • the watcher count is capped (WATCHER_CAP) so a pathological tree
 *     can never drain resources — the 10-minute reconnect still bounds
 *     everything.
 *
 * Events emitted (one per SSE message):
 * data: {"type":"watching"}\n\n
 * Emitted immediately on connect, before fs.watch is set up.
 * data: {"type":"changed"}\n\n
 * Emitted (debounced 800 ms) every time any file/folder under
 * getScriptsRoot is added, removed, or renamed.
 * data: {"type":"timeout"}\n\n
 * Emitted after the 10-minute max watch time, then the stream
 * closes. The client reconnects.
 */
export const runtime = "nodejs";
// SSE: do not buffer the response.
export const dynamic = "force-dynamic";

const MAX_WATCH_MS = 10 * 60 * 1000; // 10 min cap
const DEBOUNCE_MS = 800;
/** How often the fallback mode reconciles its watched-dir set. */
const RECONCILE_MS = 30_000;
/** Hard cap on simultaneous fs.watch handles (resource discipline). */
const WATCHER_CAP = 200;
/** Delay before a dead watcher re-arms itself. */
const REARM_DELAY_MS = 1_500;
/** Re-arms before the client is told the watcher is degraded (SMB /
 *  network-volume flakiness) and the periodic reconcile carries it. */
const REARM_NOTICE_THRESHOLD = 5;

export async function POST(_request: NextRequest) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
        start(controller) {
            let closed = false;
            const send = (obj: unknown) => {
                if (closed) return;
                try {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
                } catch {
                    closed = true;
                }
            };
            // Signal that the watcher is starting.
            send({type: "watching"});

            // Debounce: collect change events and emit a single "changed"
            // event after DEBOUNCE_MS of quiet. This prevents a burst of
            // events (e.g., from a git checkout) from causing many
            // consecutive refresh requests.
            let debounceTimer: ReturnType<typeof setTimeout> | null = null;
            // EXTERNAL-CHANGE PATHS (#39) - the client refreshed silently
            // with no indication of WHAT changed; the observed paths
            // (bounded, deduped) ride the changed event so the client can
            // say "changed: <paths>" instead of just refreshing the tree.
            const pendingPaths = new Set<string>();
            const noteChangedPath = (p: string) => {
                if (pendingPaths.size >= 8) return;
                pendingPaths.add(p);
            };
            const fireChange = (changedPath?: string) => {
                invalidateFoldersCache();
                if (changedPath) noteChangedPath(changedPath);
                if (debounceTimer) clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => {
                    debounceTimer = null;
                    send({type: "changed", paths: [...pendingPaths].slice(0, 6)});
                    pendingPaths.clear();
                }, DEBOUNCE_MS);
            };

            /* ── the self-healing watcher set ──────────────────────────
             * `mode` is "recursive" when ONE recursive fs.watch covers the
             * whole root, or "flat" when per-dir handles do. In flat mode
             * (Linux without recursive support, or a root that refused
             * recursion) new subdirectories are adopted as they appear. */
            let mode: "recursive" | "flat" = "flat";
            const watchedDirs = new Set<string>();
            const watchers = new Map<string, fs.FSWatcher>();
            let rearmTimer: ReturnType<typeof setTimeout> | null = null;
            // How many times a watcher has re-armed this connection — feeds
            // the one-shot "degraded" notice (see the error handler).
            let rearmCount = 0;

            const closeWatcher = (dir: string) => {
                const w = watchers.get(dir);
                if (!w) return;
                watchers.delete(dir);
                try {
                    w.removeAllListeners();
                    w.close();
                } catch { /* already dead */
                }
            };

            /** Install ONE watcher (recursive only for the root handle). */
            const tryWatch = (dir: string, recursive: boolean): boolean => {
                if (closed) return false;
                if (watchers.size >= WATCHER_CAP) return false;
                if (watchers.has(dir)) return true;
                try {
                    const w = fs.watch(dir, {recursive}, (_event, filename) => {
                        // The observed relative path (when the platform
                        // reports one) rides the debounced event (#39).
                        const relRoot = getScriptsRoot();
                        const observed = typeof filename === "string" ? `${dir.replace(relRoot, "") || "."}/${filename}` : dir.replace(relRoot, "") || ".";
                        fireChange(observed);
                        // In flat mode a change may have CREATED a new
                        // subdirectory — reconcile immediately (cheap).
                        if (mode === "flat") scheduleReconcile();
                    });
                    w.on("error", () => {
                        // The watcher died (EPERM / ENOENT / AV lock…) — drop
                        // it and RE-ARM after a beat instead of swallowing
                        // the death silently (the old empty handler left a
                        // zombie that never fired again).
                        closeWatcher(dir);
                        watchedDirs.delete(dir);
                        // DEGRADED NOTICE — a watcher that keeps dying
                        // (network drives / SMB are the classic case) is
                        // masked as "no events" by the reconnect ladder;
                        // after REARM_NOTICE_THRESHOLD re-arms the client
                        // is told ONCE so the user knows the periodic
                        // reconcile is the only thing keeping the tree
                        // fresh.
                        rearmCount += 1;
                        if (rearmCount === REARM_NOTICE_THRESHOLD) {
                            send({type: "degraded", mode, rearms: rearmCount});
                        }
                        if (!closed) {
                            if (rearmTimer) clearTimeout(rearmTimer);
                            rearmTimer = setTimeout(() => {
                                rearmTimer = null;
                                if (mode === "flat") scheduleReconcile();
                                else rearmRoot();
                            }, REARM_DELAY_MS);
                        }
                    });
                    watchers.set(dir, w);
                    watchedDirs.add(dir);
                    return true;
                } catch {
                    return false;
                }
            };

            const rearmRoot = () => {
                if (closed || mode !== "recursive") return;
                if (!tryWatch(getScriptsRoot(), true)) {
                    // Root refused recursion — degrade to flat mode and
                    // reconcile the whole tree once.
                    mode = "flat";
                    scheduleReconcile();
                }
            };

            /** One readdir pass that adds watchers for every not-yet-watched
             *  directory under the root (flat mode only, depth-capped).
             *  CASCADE: when this pass ADOPTED new directories, one more
             *  pass follows shortly after (bounded depth) — a brand-new
             *  empty directory created in an unwatched location used to
             *  wait the full 30 s reconcile before appearing; the
             *  follow-up covers freshly-created nested trees within
             *  ~2 s instead, still one cheap readdir pass at a time. */
            let cascadeRounds = 0;
            const reconcile = () => {
                if (closed || mode !== "flat") return;
                let adoptedNew = false;
                try {
                    const root = getScriptsRoot();
                    // BFS with an index cursor (shallow-first adoption):
                    // under the WATCHER_CAP the shallowest directories must
                    // win the budget — the old DFS (stack.pop) explored the
                    // first branch to the bottom before ever adopting the
                    // second branch's top level.
                    const queue: Array<{dir: string; depth: number}> = [{dir: root, depth: 0}];
                    let head = 0;
                    while (head < queue.length && watchers.size < WATCHER_CAP) {
                        const {dir, depth} = queue[head++];
                        if (!watchedDirs.has(dir)) {
                            if (tryWatch(dir, false)) adoptedNew = adoptedNew || dir !== root;
                        }
                        // Depth 8 — the SAME cap the folder listing walks
                        // (FOLDER_WALK_MAX_DEPTH): the old comment said "match
                        // the listing's walk cap" while the code stopped at 4,
                        // so flat-mode changes below depth 5 emitted no events
                        // and surfaced only via the 30 s reconcile.
                        // DEPTH CAP (#37) - the flat-mode walk stopped at depth 8, so folders
                        // nested deeper were silently unwatched; 12 covers realistic
                        // deeply-nested trees while keeping the walk bounded.
                        if (depth >= 12) continue;
                        let entries: fs.Dirent[];
                        try {
                            entries = fs.readdirSync(dir, {withFileTypes: true});
                        } catch {
                            continue; // unreadable — skip
                        }
                        for (const entry of entries) {
                            if (!entry.isDirectory()) continue;
                            // Same skip list spirit as listFolders — venvs /
                            // caches / build outputs are never content.
                            if (entry.name === "node_modules" || entry.name === "__pycache__" ||
                                entry.name.startsWith(".")) continue;
                            queue.push({dir: path.join(dir, entry.name), depth: depth + 1});
                        }
                    }
                    // Watchers that point at now-deleted dirs vanish via
                    // their error handlers; also prune proactively.
                    for (const dir of [...watchedDirs]) {
                        if (dir !== getScriptsRoot() && !fs.existsSync(dir)) {
                            closeWatcher(dir);
                            watchedDirs.delete(dir);
                        }
                    }
                } catch { /* root gone — the rearm timer retries */
                }
                if (adoptedNew && cascadeRounds < 3 && !closed) {
                    cascadeRounds += 1;
                    setTimeout(() => {
                        if (!closed && mode === "flat") reconcile();
                    }, 2_000);
                } else if (!adoptedNew) {
                    cascadeRounds = 0; // steady state — the cascade may re-arm later
                }
            };

            let reconcileTimer: ReturnType<typeof setTimeout> | null = null;
            const scheduleReconcile = () => {
                if (closed || reconcileTimer) return;
                reconcileTimer = setTimeout(() => {
                    reconcileTimer = null;
                    reconcile();
                }, 250);
            };

            // Try ONE recursive watcher over the root first; when the
            // platform refuses it, fall back to the flat per-dir set and
            // reconcile immediately.
            if (tryWatch(getScriptsRoot(), true)) {
                mode = "recursive";
            } else {
                mode = "flat";
                reconcile();
                // The periodic reconcile — ONE readdir pass per interval,
                // never a content poll (the resource-discipline ask).
                const interval = setInterval(() => {
                    if (closed) return;
                    scheduleReconcile();
                }, RECONCILE_MS);
                // interval handle cleared in cleanup below.
                (controller as unknown as {_reconcileInterval?: ReturnType<typeof setInterval>})._reconcileInterval = interval;
            }

            // Max watch time — close the stream after MAX_WATCH_MS so the
            // client reconnects (gets a fresh watcher + handles any new
            // folder subdirectories that were created after connect).
            const timeout = setTimeout(() => {
                send({type: "timeout"});
                cleanup();
            }, MAX_WATCH_MS);

            const cleanup = () => {
                if (closed) return;
                closed = true;
                if (debounceTimer) {
                    clearTimeout(debounceTimer);
                    debounceTimer = null;
                }
                if (rearmTimer) {
                    clearTimeout(rearmTimer);
                    rearmTimer = null;
                }
                if (reconcileTimer) {
                    clearTimeout(reconcileTimer);
                    reconcileTimer = null;
                }
                const intervalHandle = (controller as unknown as {_reconcileInterval?: ReturnType<typeof setInterval>})._reconcileInterval;
                if (intervalHandle) clearInterval(intervalHandle);
                clearTimeout(timeout);
                for (const w of watchers.values()) {
                    try {
                        w.removeAllListeners();
                        w.close();
                    } catch { /* ignore */
                    }
                }
                watchers.clear();
                watchedDirs.clear();
                try {
                    controller.close();
                } catch { /* already closed */
                }
            };

            // Store cleanup on the controller so `cancel` can use it.
            (controller as unknown as { _cleanup?: () => void })._cleanup = cleanup;
        },
        cancel(controller) {
            const c = controller as unknown as { _cleanup?: () => void };
            if (c._cleanup) c._cleanup();
        },
    });

    return new Response(stream, {
        headers: {
            // Same header set as the sibling SSE routes (watch / debug /
            // tasks) — including the explicit charset.
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            // Disable proxy buffering (nginx, Cloudflare, etc.).
            "X-Accel-Buffering": "no",
        },
    });
}
