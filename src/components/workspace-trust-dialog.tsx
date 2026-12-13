"use client";

/**
 * workspace-trust-dialog.tsx — the Workspace Trust gate (VS Code parity).
 *
 * A workspace starts RESTRICTED: every code-execution surface (Run,
 * Debug, the console kernel, pip install) checks
 * workspaceAllowsExecution(root) first and, when the workspace is not
 * trusted, opens THIS dialog instead of executing. Browsing, editing
 * and Git stay open — restricted mode gates EXECUTION only.
 *
 * The hook + dialog pair:
 *   const trust = useWorkspaceTrust();
 *   ... if (!trust.allowExecution()) { trust.open(); return; }
 * `allowExecution()` is false while the root is undecided/restricted;
 * after a decision the praxam:trust-changed event re-renders every
 * consumer and the retried action goes through.
 *
 * The dialog auto-opens once per undecided workspace per session —
 * unless the user dismissed it ("later"/Esc) within the last 24h
 * (TRUST_DISMISSAL_COOLDOWN_MS, #67): dismissals are PERSISTED per
 * root, a fresh decision clears them, and a manual open (a gate
 * failure, Settings ▸ Review) is never blocked by the cooldown.
 *
 * Project identity (#68): /api/workspace-info also reports the
 * `.praxam/project-id` file's content. Decisions are recorded under
 * BOTH keys (path + project identity) so a moved/cloned folder keeps
 * its trust; a folder that arrives undecided at a NEW path with a
 * known identity ADOPTS the identity's decision (one-time toast).
 * Identity is best-effort — a brand-new folder mints one lazily at
 * decision time; nothing identity-related ever gates the decision.
 *
 * Every decision, dismissal and adoption lands in the capped audit
 * log (readTrustLog, #71); the dialog surfaces the last few entries
 * as a muted "Recent decisions" list. All chrome strings come from
 * the i18n dictionary (EN + AR, #92).
 *
 * Cross-component OPEN BRIDGE (#69): only the page.tsx-mounted
 * <WorkspaceTrustDialog/> actually renders a dialog — every other
 * surface (the restricted-mode terminal notice, future gates) opens
 * it by dispatching the window CustomEvent "praxam:open-trust-dialog"
 * (no detail needed) — see OPEN_TRUST_DIALOG_EVENT below.
 */
import * as React from "react";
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
import {Lock, ShieldCheck, ShieldQuestion} from "lucide-react";
import {useChromeLanguage} from "@/lib/i18n-react";
import {useToast} from "@/hooks/use-toast";
import {
    adoptProjectTrust,
    getTrustDismissal,
    getWorkspaceTrustStatus,
    isDismissalInCooldown,
    isValidProjectId,
    linkWorkspaceTrustProject,
    readTrustLog,
    recordTrustDismissal,
    setWorkspaceTrust,
    syncWorkspaceTrustToServer,
    TRUST_LOG_DIALOG_ROWS,
    type TrustLogEntry,
    type WorkspaceTrustStatus,
} from "@/lib/workspace-trust";

/** Window event that opens the (page-mounted) trust dialog from ANY
 *  component — `window.dispatchEvent(new CustomEvent(OPEN_TRUST_DIALOG_EVENT))`,
 *  no detail needed. The rendered WorkspaceTrustDialog listens for it
 *  (#69's restricted-mode terminal notice uses it; the hook's own
 *  open() only reaches ITS instance's state, which renders nothing
 *  outside the page). */
export const OPEN_TRUST_DIALOG_EVENT = "praxam:open-trust-dialog";

export interface WorkspaceTrustView {
    /** The resolved project root (null until /api/workspace-info lands). */
    root: string | null;
    /**
     * The stable project identity (`.praxam/project-id`), null when the
     * folder has none yet (#68).
     */
    projectId: string | null;
    status: WorkspaceTrustStatus | "loading";
    /** True only when trusted — the gate every executor calls. */
    allowExecution: () => boolean;
    /** Open the dialog (a gate failure, or Settings ▸ Review). */
    open: () => void;
    /** Close without deciding (a "later" dismissal — persisted, #67). */
    dismiss: () => void;
    /** The dialog's open flag. */
    dialogOpen: boolean;
    /** Record a decision (the dialog calls this; Settings can too). */
    decide: (trusted: boolean) => void;
}

/** Options for useWorkspaceTrust — see `tourActive`. */
export interface UseWorkspaceTrustOptions {
    /**
     * The first-launch tour is currently showing. The trust dialog's
     * AUTO-OPEN defers while it is true (the tour renders ABOVE the
     * trust modal by design; auto-opening the z-50 dialog under the
     * z-[200] walkthrough painted both prompts stacked mid-question —
     * the "messy together" report). Manual opens (a gate failure,
     * Settings ▸ Review) are NEVER deferred: a security gate must
     * always be able to interrupt the tour.
     */
    tourActive?: boolean;
}

/** Fetch the root + project identity once, keep the status live via
 *  praxam:trust-changed. */
export function useWorkspaceTrust(options: UseWorkspaceTrustOptions = {}): WorkspaceTrustView {
    const [root, setRoot] = React.useState<string | null>(null);
    const [projectId, setProjectId] = React.useState<string | null>(null);
    const [status, setStatus] = React.useState<WorkspaceTrustStatus | "loading">("loading");
    const [dialogOpen, setDialogOpen] = React.useState(false);
    const autoOpenedRef = React.useRef(false);
    const adoptedRef = React.useRef(false);
    const {toast} = useToast();
    const {t} = useChromeLanguage();

    React.useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const res = await fetch("/api/workspace-info");
                if (!res.ok) return;
                const data = (await res.json()) as { root?: string; projectId?: string | null };
                if (cancelled) return;
                if (typeof data.root === "string" && data.root) {
                    setRoot(data.root);
                    // #90 — re-sync the standing decision to the server
                    // once per boot (the in-memory mirror is volatile; a
                    // restart would otherwise forget a "Keep restricted").
                    const standing = getWorkspaceTrustStatus(data.root);
                    if (standing !== "undecided") {
                        syncWorkspaceTrustToServer(data.root, standing === "trusted");
                    }
                }
                // The identity is best-effort — absent/invalid is fine.
                if (isValidProjectId(data.projectId)) {
                    setProjectId(data.projectId);
                }
            } catch {
                /* offline — stays "loading"; gates stay closed */
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    React.useEffect(() => {
        if (!root) return;
        const sync = () => setStatus(getWorkspaceTrustStatus(root));
        sync();
        window.addEventListener("praxam:trust-changed", sync);
        return () => window.removeEventListener("praxam:trust-changed", sync);
    }, [root]);

    // #68 — the folder moved/renamed/cloned (new path, same
    // `.praxam/project-id`): when the path key is undecided but the
    // identity carries a decision, adopt it once and toast. Runs once
    // per identity; the storage-level check inside adoptProjectTrust
    // keeps multiple hook instances (page + pip-install button) from
    // double-adopting.
    React.useEffect(() => {
        if (!root || !projectId || adoptedRef.current) return;
        adoptedRef.current = true;
        try {
            if (adoptProjectTrust(root, projectId)) {
                toast({title: t("trustRestoredNotice")});
            }
        } catch {
            /* identity is best-effort — never gates anything */
        }
    }, [root, projectId, toast, t]);

    // Auto-open exactly once per undecided workspace per session —
    // unless a dismissal younger than 24h is cooling down (#67).
    // Manual opens (gates, Settings ▸ Review) bypass the cooldown.
    // TOUR-FIRST SEQUENCING: while the first-launch tour is on screen
    // (the page's tourActive option) the auto-open DEFERS — the tour
    // renders above the trust modal by design, so the prompt waits
    // until the tour closes (finished or skipped), then opens. The
    // deferral re-arms whenever the tour is still up; it is a pure
    // re-check, so a tour that never ends cannot wedge the prompt
    // (the effect re-runs on every tourActive change and fires the
    // moment it flips false — including on a later page load whose
    // tour was already done).
    const tourActiveRef = React.useRef(options.tourActive === true);
    tourActiveRef.current = options.tourActive === true;
    React.useEffect(() => {
        if (status === "undecided" && root && !autoOpenedRef.current) {
            if (tourActiveRef.current) return; // the tour owns the screen first
            autoOpenedRef.current = true;
            if (!isDismissalInCooldown(getTrustDismissal(root), Date.now())) {
                setDialogOpen(true);
            }
        }
    }, [status, root, options.tourActive]);

    const allowExecution = React.useCallback(() => {
        if (!root) return false;
        return getWorkspaceTrustStatus(root) === "trusted";
    }, [root]);

    const decide = React.useCallback(
        (trusted: boolean) => {
            if (!root) return;
            // Record immediately under the path key (+ the project key
            // when the identity is already known). Identity is
            // best-effort and never gates the decision itself.
            setWorkspaceTrust(root, trusted, projectId ?? undefined);
            setDialogOpen(false);
            window.dispatchEvent(new CustomEvent("praxam:trust-decided", {detail: {trusted}}));
            // Brand-new folder (no identity yet): mint one now so this
            // decision ALSO travels with the folder from here on (#68).
            if (!projectId) {
                void (async () => {
                    try {
                        const res = await fetch("/api/project-identity", {method: "POST"});
                        if (!res.ok) return;
                        const data = (await res.json()) as { ok?: boolean; projectId?: string };
                        if (data.ok && isValidProjectId(data.projectId)) {
                            linkWorkspaceTrustProject(root, data.projectId);
                        }
                    } catch {
                        /* offline — the path-keyed decision stands */
                    }
                })();
            }
        },
        [root, projectId]
    );

    const dismiss = React.useCallback(() => {
        // Persist the "later" per root (#67) — the auto-open stays
        // quiet for the cooldown window; a decision clears it. Only an
        // UNDECIDED prompt can be dismissed: the footer buttons run
        // decide() first (Radix order: onClick, then onOpenChange), so
        // this guard keeps a "Keep restricted"/"Trust" click from also
        // logging a dismissal.
        if (root && getWorkspaceTrustStatus(root) === "undecided") {
            recordTrustDismissal(root);
        }
        setDialogOpen(false);
    }, [root]);

    return {
        root,
        projectId,
        status,
        allowExecution,
        open: () => setDialogOpen(true),
        dismiss,
        dialogOpen,
        decide,
    };
}

/** Compact relative time for the audit rows — "5 minutes ago" /
 *  "قبل ٥ دقائق" via the platform formatter (no dictionary drift). */
function relativeTime(iso: string, lang: string, now: number = Date.now()): string {
    const then = Date.parse(iso);
    if (!Number.isFinite(then)) return "";
    const diffSec = Math.round((then - now) / 1000);
    const rtf = new Intl.RelativeTimeFormat(lang, {numeric: "auto"});
    const abs = Math.abs(diffSec);
    if (abs < 60) return rtf.format(diffSec, "second");
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
    return rtf.format(Math.round(diffSec / 86400), "day");
}

/** Truncate a long root path head+tail (drive AND folder stay visible). */
function truncateRoot(root: string, max = 32): string {
    if (root.length <= max) return root;
    return `${root.slice(0, 17)}…${root.slice(-11)}`;
}

/** Render the trust body with the {root} placeholder split out into
 * its own WRAPPED span. The raw `.replace()` used to inject a long
 * Windows path (C:\Users\…\deep\project) as ONE unbreakable token
 * — backslashes offer CSS no line-break opportunity, so the path
 * pushed the paragraph past the dialog edge and outside the window
 * (the "path is getting outside the window" report). `break-all`
 * wraps at ANY character, the mono styling marks it as a path, and
 * the title keeps the full string for hover/copy. */
function TrustBodyWithRoot({template, root, fallback}: {template: string; root: string | null; fallback: string}) {
    const parts = template.split("{root}");
    if (parts.length !== 2) {
        // No placeholder in this locale's template — render as-is.
        return <p>{template}</p>;
    }
    return (
        <p className="break-words">
            {parts[0]}
            <span
                className="break-all rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground"
                title={root ?? undefined}
            >
                {root ?? fallback}
            </span>
            {parts[1]}
        </p>
    );
}

/** The dialog itself — render once near the page root. */
export function WorkspaceTrustDialog({view}: {view: WorkspaceTrustView}) {
    const {t, lang} = useChromeLanguage();
    const [recent, setRecent] = React.useState<TrustLogEntry[]>([]);

    // #69 bridge — the page-mounted instance also opens on the window
    // event (see OPEN_TRUST_DIALOG_EVENT). A ref keeps the listener
    // registered ONCE per mount instead of per parent render, and the
    // cleanup guards StrictMode's double-effect against a double
    // registration.
    const openRef = React.useRef(view.open);
    openRef.current = view.open;
    React.useEffect(() => {
        const onOpenRequest = () => openRef.current();
        window.addEventListener(OPEN_TRUST_DIALOG_EVENT, onOpenRequest);
        return () => window.removeEventListener(OPEN_TRUST_DIALOG_EVENT, onOpenRequest);
    }, []);

    // Refresh the muted "Recent decisions" audit rows whenever the
    // dialog opens (#71) — compact, never dominating the dialog.
    React.useEffect(() => {
        if (!view.dialogOpen) return;
        try {
            setRecent(readTrustLog().slice(0, TRUST_LOG_DIALOG_ROWS));
        } catch {
            setRecent([]);
        }
    }, [view.dialogOpen]);

    return (
        <AlertDialog open={view.dialogOpen} onOpenChange={(o) => (o ? view.open() : view.dismiss())}>
            <AlertDialogContent data-tutorial="workspace-trust" aria-label={t("trustDialogAria")}>
                <AlertDialogHeader>
                    <AlertDialogTitle className="flex items-center gap-2">
                        <ShieldQuestion className="size-5 text-amber-500"/>
                        {t("trustTitle")}
                    </AlertDialogTitle>
                    <AlertDialogDescription asChild>
                        <div className="space-y-2 text-left">
                            <TrustBodyWithRoot
                                template={t("trustBody")}
                                root={view.root}
                                fallback={t("trustCurrentProject")}
                            />
                            <div className="rounded-md border p-2 space-y-1.5 text-xs">
                                <p className="flex items-center gap-1.5 font-medium">
                                    <Lock className="size-3.5 text-amber-500"/>
                                    {t("trustRestrictedMode")}
                                </p>
                                <p className="text-muted-foreground">
                                    {t("trustRestrictedBody")}
                                </p>
                                <p className="flex items-center gap-1.5 font-medium pt-1">
                                    <ShieldCheck className="size-3.5 text-emerald-500"/>
                                    {t("trustFullExecution")}
                                </p>
                                <p className="text-muted-foreground">
                                    {t("trustFullBody")}
                                </p>
                            </div>
                            {recent.length > 0 && (
                                <div className="rounded-md border p-2 space-y-1 text-xs text-muted-foreground">
                                    <p className="font-medium">{t("trustRecentDecisions")}</p>
                                    <ul className="space-y-0.5">
                                        {recent.map((row, i) => (
                                            <li
                                                key={`${row.root}|${row.at}|${i}`}
                                                className="flex items-center gap-1.5 tabular-nums"
                                            >
                                                <span className="shrink-0">{relativeTime(row.at, lang)}</span>
                                                <span aria-hidden="true">·</span>
                                                <span className="shrink-0">
                                                    {row.source === "dismissal"
                                                        ? t("trustLogDismissed")
                                                        : row.trusted
                                                            ? t("trustLogTrusted")
                                                            : t("trustLogRestricted")}
                                                </span>
                                                <span aria-hidden="true">·</span>
                                                <span className="truncate" title={row.root}>
                                                    {truncateRoot(row.root)}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel
                        onClick={() => {
                            view.decide(false);
                        }}
                    >
                        {t("trustKeepRestricted")}
                    </AlertDialogCancel>
                    <AlertDialogAction
                        onClick={() => {
                            view.decide(true);
                        }}
                    >
                        {t("trustWorkspace")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
