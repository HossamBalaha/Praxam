"use client";

/**
 * notification-center — the status bar's bell: a popover panel listing
 * the notification history (errors, run completions, background task
 * ends) persisted by lib/notification-store in IndexedDB — kept per
 * the retention policy (the newest 500 by default, everything with
 * "Keep all") and mirrored from every toast the app fires.
 *
 * THE MIRROR (module-level side effect): the toast pipeline's emission
 * point (use-toast.ts toast()) exposes subscribeToToastEmissions;
 * registering mirrorToastToNotifications HERE at module scope means
 * every toast the app fires — from any component — lands in the
 * persisted store, while the toast rendering pipeline is untouched
 * (the tap runs after the toast's dispatch; a throwing tap is
 * swallowed inside the emitter).
 *
 * The panel: one row per notification with the kind's icon (red
 * CircleAlert for errors, green CircleCheck for runs, amber Activity
 * for background tasks, neutral Info for the rest), a relative
 * timestamp ("2 m ago"), an unread dot until the panel has been
 * opened / "Mark all read" clicked, and Mark all read + Clear actions
 * (Clear confirms — the store is the only history). The header carries
 * the retention Select (Keep all / Keep last 100 / 500 / 2000 — plain
 * English on purpose, this surface ships no i18n keys) and the "N
 * kept" counter reflects the IndexedDB-backed count; a focus session
 * that suppressed arrivals surfaces "N hidden during focus". The list
 * carries aria-live="polite" so new arrivals announce themselves
 * while the panel is open.
 */
import * as React from "react";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {Activity, Bell, CircleAlert, CircleCheck, Info, Trash2} from "lucide-react";
import {cn} from "@/lib/utils";
import {
    clearNotifications,
    compactRelativeTime,
    markAllNotificationsRead,
    mirrorToastToNotifications,
    type NotificationKind,
    type NotificationRetention,
    setNotificationRetention,
    useNotificationState,
} from "@/lib/notification-store";
import {subscribeToToastEmissions} from "@/hooks/use-toast";

/* ── The module-level mirror ─────────────────────────────────────────
 * Registered once at import (the notification center is mounted with
 * the status bar for the whole IDE session). The unregister function is
 * deliberately ignored — the mirror lives as long as the module. */
subscribeToToastEmissions(mirrorToastToNotifications);

/** The event the command palette (and anything else) dispatches to pop
 *  the panel open — the git-branches-open pattern. */
export const NOTIFICATIONS_OPEN_EVENT = "praxam:notifications-open";

/** The per-kind row icon + color (the app's semantic pair classes —
 *  the color-blind-safe palettes re-map these consistently). */
const KIND_META: Record<NotificationKind, { className: string; label: string }> = {
    error: {className: "text-red-500", label: "Error"},
    run: {className: "text-emerald-500", label: "Run"},
    task: {className: "text-amber-500", label: "Task"},
    info: {className: "text-muted-foreground", label: "Info"},
};

/** The retention menu's options — the value encodes the persisted policy. */
const RETENTION_OPTIONS: Array<{value: string; label: string; policy: NotificationRetention}> = [
    {value: "all", label: "Keep all", policy: {mode: "all", max: 0}},
    {value: "count:100", label: "Keep last 100", policy: {mode: "count", max: 100}},
    {value: "count:500", label: "Keep last 500", policy: {mode: "count", max: 500}},
    {value: "count:2000", label: "Keep last 2000", policy: {mode: "count", max: 2000}},
];

function KindIcon({kind}: { kind: NotificationKind }) {
    const meta = KIND_META[kind];
    const cls = cn("size-3.5 shrink-0", meta.className);
    if (kind === "error") return <CircleAlert className={cls} aria-hidden="true"/>;
    if (kind === "run") return <CircleCheck className={cls} aria-hidden="true"/>;
    if (kind === "task") return <Activity className={cls} aria-hidden="true"/>;
    return <Info className={cls} aria-hidden="true"/>;
}

/** The status bar's bell + panel. Self-sufficient: the store is an
 *  external store, so caret moves / runs / toasts re-render only this
 *  chip — never the page. */
export function NotificationCenterBell() {
    const state = useNotificationState();
    const [open, setOpen] = React.useState(false);
    const [confirmClear, setConfirmClear] = React.useState(false);
    // A 30 s clock tick while the panel is open, so the relative
    // timestamps ("2 m ago") stay honest without re-rendering a closed
    // panel.
    const [nowTick, setNowTick] = React.useState(() => Date.now());
    React.useEffect(() => {
        if (!open) return;
        setNowTick(Date.now());
        const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
        return () => window.clearInterval(id);
    }, [open]);

    // The palette (or any surface) pops the panel open by event.
    React.useEffect(() => {
        const onOpenEvt = () => setOpen(true);
        window.addEventListener(NOTIFICATIONS_OPEN_EVENT, onOpenEvt);
        return () => window.removeEventListener(NOTIFICATIONS_OPEN_EVENT, onOpenEvt);
    }, []);

    const unread = state.items.filter((i) => i.at > state.lastReadAt).length;

    // The retention Select's current value — a stored policy outside the
    // four options (a hand-edited record) renders as its own option.
    const retentionValue = state.retention.mode === "all" ? "all" : `count:${state.retention.max}`;
    const knownRetention = RETENTION_OPTIONS.some((option) => option.value === retentionValue);
    const onRetentionChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const option = RETENTION_OPTIONS.find((candidate) => candidate.value === e.target.value);
        if (option) setNotificationRetention(option.policy);
    };

    // Opening the panel marks everything seen — the unread dots clear
    // (arrivals while it stays open re-dot, and "Mark all read" clears
    // those again).
    React.useEffect(() => {
        if (open && unread > 0) markAllNotificationsRead();
    }, [open, unread]);

    return (
        <>
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        className="relative inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        title={
                            unread > 0
                                ? `Notification center — ${unread} unread`
                                : "Notification center — errors, run completions and background tasks"
                        }
                        aria-label={
                            unread > 0
                                ? `Open the notification center (${unread} unread notifications)`
                                : "Open the notification center"
                        }
                    >
                        <Bell className="size-3 shrink-0" aria-hidden="true"/>
                        {unread > 0 && (
                            <span
                                className="absolute right-0 top-0 inline-flex h-2.5 min-w-2.5 items-center justify-center rounded-full bg-red-600 px-0.5 text-[8px] font-semibold leading-none text-white"
                                aria-hidden="true"
                            >
                                {unread > 9 ? "9+" : unread}
                            </span>
                        )}
                    </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-96 p-0">
                    <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
                        <p className="text-xs font-semibold">Notifications</p>
                        <div className="flex items-center gap-2">
                            {/* RETENTION — the persisted policy's live control;
                                the tooltip explains what the history keeps. */}
                            <select
                                value={retentionValue}
                                onChange={onRetentionChange}
                                title="How much notification history to keep — the history is stored in your browser's IndexedDB"
                                aria-label="Notification history retention"
                                className="h-6 rounded border bg-background px-1 text-[10px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                                {!knownRetention && (
                                    <option value={retentionValue}>Keep last {state.retention.max}</option>
                                )}
                                {RETENTION_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>{option.label}</option>
                                ))}
                            </select>
                            {/* The kept count reflects the IndexedDB-backed
                                store — "loading…" until hydration lands. */}
                            <p className="text-[10px] text-muted-foreground" role="status">
                                {state.hydrating ? "loading…" : state.items.length === 0 ? "none yet" : `${state.items.length} kept`}
                            </p>
                        </div>
                    </div>
                    {/* The focus gate's honest trace — the arrivals it
                        dropped while a focus block ran. */}
                    {state.suppressedCount > 0 && (
                        <p className="border-b bg-muted/30 px-3 py-1 text-[10px] text-muted-foreground" role="status">
                            {state.suppressedCount.toLocaleString()} hidden during focus
                        </p>
                    )}
                    {/* aria-live="polite" — new arrivals announce themselves
                        while the panel is open (the rows below are the
                        announcements). */}
                    <ul
                        className="max-h-72 overflow-y-auto py-1"
                        aria-live="polite"
                        aria-label="Notification list"
                    >
                        {state.hydrating && (
                            <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                                Loading notification history…
                            </li>
                        )}
                        {!state.hydrating && state.items.length === 0 && (
                            <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                                No notifications yet — errors, run completions and background
                                task ends land here.
                            </li>
                        )}
                        {state.items.map((n) => {
                            const isUnread = n.at > state.lastReadAt;
                            return (
                                <li
                                    key={n.id}
                                    className={cn(
                                        "flex items-start gap-2 px-3 py-1.5",
                                        isUnread ? "bg-muted/40" : ""
                                    )}
                                    title={`${KIND_META[n.kind].label} — ${n.title}`}
                                >
                                    <span className="mt-0.5 shrink-0">
                                        <KindIcon kind={n.kind}/>
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-xs font-medium">{n.title}</p>
                                        {n.detail && (
                                            <p className="truncate text-[10px] text-muted-foreground">
                                                {n.detail}
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                        {isUnread && (
                                            <span
                                                className="size-1.5 rounded-full bg-red-500"
                                                aria-label="Unread"
                                                title="Unread"
                                            />
                                        )}
                                        <span
                                            className="whitespace-nowrap text-[10px] tabular-nums text-muted-foreground"
                                            title={new Date(n.at).toLocaleString()}
                                        >
                                            {compactRelativeTime(n.at, nowTick)}
                                        </span>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    <div className="flex items-center justify-end gap-2 border-t px-3 py-2">
                        <button
                            type="button"
                            className="text-[10px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
                            onClick={() => markAllNotificationsRead()}
                            disabled={state.items.length === 0}
                            title="Clear every unread dot"
                            aria-label="Mark all notifications read"
                        >
                            Mark all read
                        </button>
                        <button
                            type="button"
                            className="text-[10px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
                            onClick={() => setConfirmClear(true)}
                            disabled={state.items.length === 0}
                            title="Delete every stored notification"
                            aria-label="Clear all notifications"
                        >
                            Clear
                        </button>
                    </div>
                </PopoverContent>
            </Popover>

            {/* Clear is destructive (the store is the only history) — it
                confirms. */}
            <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
                <AlertDialogContent className="sm:max-w-md">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2">
                            <Trash2 className="size-5 text-destructive"/>
                            Clear all notifications?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            This permanently deletes every stored notification (errors, run
                            completions, background task ends). This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                            onClick={() => {
                                clearNotifications();
                                setConfirmClear(false);
                            }}
                        >
                            Clear all
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
