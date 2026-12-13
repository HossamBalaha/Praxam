"use client";

/**
 * extensions-panel — the tabbed "Extensions center" dialog.
 *
 * Five tabs over the SAME registry subscribe store
 * (useSyncExternalStore in src/lib/extensions-registry.ts):
 *
 *  Manage  — the original panel body: builtin cards + installed
 *            plugins + the install box + notifications + sandbox note.
 *  Examples — a gallery of EXAMPLE_PLUGINS with one-click install.
 *  Tutor   — a 7-step in-app plugin tutor with Prev/Next navigation.
 *  Verify  — verify-before-install: paste/pick a manifest, run the
 *            detailed validator, see one line per rule.
 *  Test    — a live plugin I/O console: run commands against a test
 *            document and watch notifications, status-bar updates,
 *            log lines and the storage dump — never touching the real
 *            editor or localStorage for pasted manifests.
 *
 * The panel stays a pure VIEW: it never touches Workers directly —
 * toggles call startExtension/stopExtension, buttons call runCommand,
 * and the store pushes every state change back.
 */

import * as React from "react";
import {INTEGRITY_BADGE_EXPLANATION, INTEGRITY_BADGE_GLYPH, verificationReceiptOutcome, verifyExtensionIntegrity} from "@/lib/extension-integrity";
import {type ExtensionReceiptEntry, formatReceiptTimestamp, groupReceiptsById, recordVerificationOutcome} from "@/lib/extension-receipt-log";
import {
    Activity,
    Bell,
    Check,
    ChevronLeft,
    ChevronRight,
    Copy,
    FileUp,
    FlaskConical,
    GraduationCap,
    Loader2,
    Lock,
    PackagePlus,
    Play,
    Puzzle,
    ShieldCheck,
    Sparkles,
    Trash2,
    X,
} from "lucide-react";

import {useToast} from "@/hooks/use-toast";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@/components/ui/collapsible";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Separator} from "@/components/ui/separator";
import {Skeleton} from "@/components/ui/skeleton";
import {Switch} from "@/components/ui/switch";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs";
import {Textarea} from "@/components/ui/textarea";
import {cn} from "@/lib/utils";
import {
    beginPluginTest,
    clearExtensionNotifications,
    clearExtensionTestLog,
    type EnabledMap,
    endPluginTest,
    type ExamplePluginManifest,
    EXAMPLE_PLUGINS,
    type ExtensionManifest,
    getExtensionState,
    installPlugin,
    listBuiltinExtensions,
    loadEnabled,
    loadInstalledPlugins,
    type PluginDetailedReport,
    runCommand,
    runPluginTestCommand,
    saveEnabled,
    setTestDocument,
    startEnabled,
    startExtension,
    stopExtension,
    subscribeExtensions,
    uninstallPlugin,
    verifyPluginManifestDetailed,
} from "@/lib/extensions-registry";

/** The six surfaces of the Extensions center. */
export type ExtensionsCenterTab = "manage" | "installed" | "examples" | "tutor" | "verify" | "test";

export interface ExtensionsPanelProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Which tab the dialog opens on (menu items deep-link a tab). */
    initialTab?: ExtensionsCenterTab;
}

/**
 * Permissions that reach host data or capabilities (storage, the
 * editor, the clipboard) rather than UI-only contributions — those
 * chips carry a lock icon.
 */
const SCOPED_PERMISSIONS = new Set<string>(["clipboard", "editor.insertText", "storage"]);

/** #58 — the command that regenerates the shipped integrity table. */
const REGEN_INTEGRITY_COMMAND = "node scripts/gen-extension-integrity.mjs";
/** #58 — why that command cannot run from inside the installed app. */
const REGEN_INTEGRITY_NOTE = "The integrity table ships inside the app bundle, so it can only be regenerated at build time from the source checkout.";

/** A minimal, WORKING plugin manifest used to prefill the paste box —
 *  installs as-is (a status-bar clock command) and demonstrates every
 *  manifest field in one place. */
const PLUGIN_MANIFEST_TEMPLATE = JSON.stringify(
    {
        id: "my-clock-plugin",
        name: "My Clock Plugin",
        description: "A status-bar clock — edit this template into your own plugin.",
        author: "you",
        permissions: ["statusbar"],
        contributions: {
            statusBar: [{id: "clock", text: "--:--", tooltip: "The current time (my plugin)"}],
        },
        code: String.raw`function pad(n) {
  return ("0" + n).slice(-2);
}
function tick() {
  var d = new Date();
  praxam.registerStatusBar("clock", pad(d.getHours()) + ":" + pad(d.getMinutes()), "The current time (my plugin)").catch(function () {});
}
tick();
setInterval(tick, 1000);`,
    },
    null,
    2
);

/** The Test tab's default document — a short sample with a TODO and a
 *  FIXME so the example scanners have something to find. */
const TEST_DOCUMENT_SAMPLE = `def total(prices):
    # TODO: validate the input list
    return sum(prices)

# FIXME: handle the empty-list case
`;

/** Two-letter tile monogram, e.g. "Word Count" -> "WC". */
function initials(name: string): string {
    return (
        name
            .split(/\s+/)
            .filter((word) => word.length > 0)
            .map((word) => word.charAt(0))
            .join("")
            .slice(0, 2)
            .toUpperCase()
    );
}

/** Small uppercase row label ("Commands", "Status bar", ...). */
function rowLabelClass(): string {
    return "text-[10px] uppercase tracking-wider text-muted-foreground shrink-0";
}

export function ExtensionsPanel({open, onOpenChange, initialTab}: ExtensionsPanelProps) {
    const builtins = React.useMemo(() => listBuiltinExtensions(), []);
    // Installed plugins (the user's own manifests) — the same registry
    // lifecycle as the builtins, plus install/uninstall below.
    const [installed, setInstalled] = React.useState<ExtensionManifest[]>(() => loadInstalledPlugins());
    // The full catalog the command/status-bar merge walks.
    const catalog = React.useMemo(() => [...builtins, ...installed], [builtins, installed]);
    /* ── SIGNED METADATA (registry integrity): one SHA-256 verdict per
     * extension, recomputed whenever the catalog changes. Builtins are
     * pinned against the shipped table; user plugins against their
     * install-time receipt. See lib/extension-integrity.ts. */
    const [integrityMap, setIntegrityMap] = React.useState<Record<string, "signed" | "modified" | "receipt" | "unsigned">>({});
    /* ── RECEIPT HISTORY (#55): the per-plugin log of install /
     * uninstall / verification outcomes, grouped per id for the cards. */
    const [receiptsByExt, setReceiptsByExt] = React.useState<Map<string, ExtensionReceiptEntry[]>>(() => groupReceiptsById());
    React.useEffect(() => {
        let cancelled = false;
        (async () => {
            const out: Record<string, "signed" | "modified" | "receipt" | "unsigned"> = {};
            for (const ext of catalog) {
                const isBuiltin = builtins.some((b) => b.id === ext.id);
                const v = await verifyExtensionIntegrity(ext, isBuiltin);
                out[ext.id] = v.kind === "receipt" && v.digest !== ext.integrity ? "modified" : v.kind;
                // #55 — record the outcome in the receipt history (consecutive identical outcomes are deduped inside).
                recordVerificationOutcome(ext.id, verificationReceiptOutcome(v, ext.integrity));
            }
            if (!cancelled) {
                setIntegrityMap(out);
                setReceiptsByExt(groupReceiptsById());
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [catalog, builtins]);
    // Install state: file picker + paste box + busy/error feedback.
    const [installBusy, setInstallBusy] = React.useState(false);
    const [installError, setInstallError] = React.useState<string | null>(null);
    const [installNote, setInstallNote] = React.useState<string | null>(null);
    const [pasteText, setPasteText] = React.useState("");
    const fileInputRef = React.useRef<HTMLInputElement | null>(null);
    // The active tab (menu items deep-link into Examples/Tutor/etc.).
    const [tab, setTab] = React.useState<ExtensionsCenterTab>(initialTab ?? "manage");
    // The Verify tab's shared text — the Tutor's "jump to Verify"
    // button prefills it with the template.
    const [verifyText, setVerifyText] = React.useState("");
    // The registry's subscribe store — the panel re-renders on every
    // host-side mutation (registrations, notifications, lifecycle).
    const state = React.useSyncExternalStore(
        subscribeExtensions,
        getExtensionState,
        getExtensionState
    );

    const [enabled, setEnabled] = React.useState<EnabledMap>(() => loadEnabled());
    const [booting, setBooting] = React.useState(false);
    const [busyId, setBusyId] = React.useState<string | null>(null);
    const bootedOnce = React.useRef(false);

    // Deep-link: follow initialTab whenever the dialog (re)opens.
    React.useEffect(() => {
        if (open) {
            setTab(initialTab ?? "manage");
        }
    }, [open, initialTab]);

    // Leaving the dialog ends any live plugin test session — the test
    // worker is disposed, never left running in the background.
    React.useEffect(() => {
        if (!open) {
            endPluginTest();
        }
    }, [open]);

    // Boot the enabled builtins the first time the dialog opens;
    // startEnabled is memoized per module lifetime, so re-opens are free.
    React.useEffect(() => {
        if (!open) return;
        if (bootedOnce.current) {
            setBooting(false);
            return;
        }
        let alive = true;
        setBooting(true);
        void startEnabled().finally(() => {
            bootedOnce.current = true;
            if (alive) setBooting(false);
        });
        return () => {
            alive = false;
        };
    }, [open]);

    const handleToggle = (ext: ExtensionManifest, next: boolean): void => {
        setBusyId(ext.id);
        void (async () => {
            try {
                if (next) {
                    await startExtension(ext);
                } else {
                    stopExtension(ext.id);
                }
                // Re-read persisted state (not the render closure) so rapid
                // toggles of two extensions can never clobber each other.
                const map: EnabledMap = {...loadEnabled(), [ext.id]: next};
                saveEnabled(map);
                setEnabled(map);
            } catch {
                // startExtension logs its own failure; the card state shows the rest.
            } finally {
                setBusyId((current) => (current === ext.id ? null : current));
            }
        })();
    };

    /* ── Install a plugin — from the picked .json file or the pasted
     * JSON. The manifest is VALIDATED by the registry before anything
     * is stored or executed, then persisted, enabled and STARTED in its
     * sandboxed worker (the plugin's code is injected into the working
     * process immediately — commands/status-bar items appear at once). */
    const runInstall = async (candidate: unknown, label: string) => {
        setInstallBusy(true);
        setInstallError(null);
        setInstallNote(null);
        try {
            const result = await installPlugin(candidate);
            if (!result.ok || !result.manifest) {
                setInstallError(result.error ?? "The plugin manifest was rejected.");
                return;
            }
            setInstalled(loadInstalledPlugins());
            setReceiptsByExt(groupReceiptsById());
            const map = {...loadEnabled()};
            setEnabled(map);
            setPasteText("");
            setInstallNote(
                `Installed ${result.manifest.name} (${label}) — enabled and running in its sandboxed worker.`
            );
        } finally {
            setInstallBusy(false);
        }
    };
    const handlePickFile = async (file: File | undefined) => {
        if (!file) return;
        setInstallBusy(true);
        setInstallError(null);
        setInstallNote(null);
        try {
            const text = await file.text();
            let parsed: unknown;
            try {
                parsed = JSON.parse(text);
            } catch {
                setInstallError(`The file is not valid JSON — a plugin file is a single JSON manifest object.`);
                return;
            }
            await runInstall(parsed, `from ${file.name}`);
        } catch (err) {
            setInstallError(`Could not read the file: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            setInstallBusy(false);
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };
    const handleUninstall = (id: string, name: string) => {
        uninstallPlugin(id);
        setInstalled(loadInstalledPlugins());
        setReceiptsByExt(groupReceiptsById());
        setEnabled({...loadEnabled()});
        setInstallNote(`Uninstalled ${name} — its worker stopped and its storage purged.`);
    };
    // An example landed (or replaced a previous version) — refresh the
    // Manage tab's installed list + enabled map + receipt history.
    const handleExampleInstalled = (): void => {
        setInstalled(loadInstalledPlugins());
        setReceiptsByExt(groupReceiptsById());
        setEnabled({...loadEnabled()});
    };
    // The Tutor's step-6 shortcut — open Verify prefilled with the template.
    const handleJumpToVerify = (): void => {
        setVerifyText(PLUGIN_MANIFEST_TEMPLATE);
        setTab("verify");
    };

    const runningIds = React.useMemo(
        () => new Set(state.running.map((entry) => entry.id)),
        [state.running]
    );
    const installedIds = React.useMemo(
        () => new Set(installed.map((plugin) => plugin.id)),
        [installed]
    );

    // Declared commands (always visible — buttons disabled while the
    // extension is stopped) merged with live registrations (their
    // titles win once the worker registers them).
    const commandsByExt = React.useMemo(() => {
        const map = new Map<string, Array<{ commandId: string; title: string }>>();
        for (const ext of catalog) {
            const merged = new Map<string, string>();
            for (const declared of ext.contributions.commands ?? []) {
                merged.set(declared.id, declared.title);
            }
            for (const live of state.commands) {
                if (live.extId === ext.id) merged.set(live.commandId, live.title);
            }
            const list = Array.from(merged, ([commandId, title]) => ({commandId, title}));
            if (list.length > 0) map.set(ext.id, list);
        }
        return map;
    }, [catalog, state.commands]);

    const statusBarByExt = React.useMemo(() => {
        const map = new Map<string, Array<{ id: string; text: string; tooltip?: string }>>();
        for (const item of state.statusBar) {
            const list = map.get(item.extId) ?? [];
            list.push({id: item.id, text: item.text, tooltip: item.tooltip});
            map.set(item.extId, list);
        }
        return map;
    }, [state.statusBar]);

    const handleTabChange = (value: string): void => {
        setTab(value as ExtensionsCenterTab);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="sm:max-w-3xl w-[calc(100vw-2rem)] max-h-[80vh] flex flex-col overflow-hidden gap-0 p-0">
                {/* ── FIXED TOP — title + description (settings-dialog layout:
        header strip → tab strip → scrollable body → pinned footer). */}
                <div className="shrink-0 px-6 pt-5 pb-3">
                    <DialogHeader className="gap-1.5">
                        <DialogTitle className="flex items-center gap-2">
                            <Puzzle className="size-4 text-emerald-500" aria-hidden="true"/>
                            Extensions
                        </DialogTitle>
                        <DialogDescription>
                            Extensions & plugins — manage, learn, verify and test manifest-declared,
                            permission-scoped, Worker-sandboxed mini-plugins. State persists in your
                            browser&apos;s localStorage.
                        </DialogDescription>
                    </DialogHeader>
                </div>

                {/* ── TABBED BODY — one surface per center tab. */}
                <Tabs
                    value={tab}
                    onValueChange={handleTabChange}
                    className="flex min-h-0 flex-1 flex-col"
                >
                    <div className="shrink-0 px-6 pb-2">
                        {/* Tab order = the plugin lifecycle: Manage (what
                            extensions are + the built-ins) → Examples
                            (the gallery you install from) → Installed
                            (what you have: run, uninstall) → Tutor →
                            Verify → Test I/O (learn & QA last). The
                            Extensions menu's item order matches. */}
                        <TabsList className="h-auto w-full flex-wrap justify-start">
                            <TabsTrigger value="manage" className="gap-1.5 text-xs">
                                <Puzzle className="size-3.5" aria-hidden="true"/>
                                Manage
                            </TabsTrigger>
                            <TabsTrigger value="examples" className="gap-1.5 text-xs">
                                <Sparkles className="size-3.5" aria-hidden="true"/>
                                Examples
                            </TabsTrigger>
                            <TabsTrigger value="installed" className="gap-1.5 text-xs">
                                <PackagePlus className="size-3.5" aria-hidden="true"/>
                                Installed
                                {installed.length > 0 && (
                                    <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">{installed.length}</span>
                                )}
                            </TabsTrigger>
                            <TabsTrigger value="tutor" className="gap-1.5 text-xs">
                                <GraduationCap className="size-3.5" aria-hidden="true"/>
                                Tutor
                            </TabsTrigger>
                            <TabsTrigger value="verify" className="gap-1.5 text-xs">
                                <ShieldCheck className="size-3.5" aria-hidden="true"/>
                                Verify
                            </TabsTrigger>
                            <TabsTrigger value="test" className="gap-1.5 text-xs">
                                <FlaskConical className="size-3.5" aria-hidden="true"/>
                                Test I/O
                            </TabsTrigger>
                        </TabsList>
                    </div>

                    {/* ── SCROLLABLE BODY HOST — the ONE vertical scroller all
                        six tabs share (the settings-dialog pattern): the
                        host is the flex child that carries the height
                        constraint, and each TabsContent pane flows inside
                        it. The previous per-pane `h-full overflow-y-auto`
                        divs never received a bounded height from the
                        Radix pane (its flex item could grow past the
                        dialog cap), so the pane EXPANDED instead of
                        scrolling — the "no vertical scrollbar in Manage /
                        Examples" report. Moving the scroll to this host
                        bounds it by the dialog's own max-h chain. */}
                    <div
                        className="extensions-tabs-host min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/50 [&::-webkit-scrollbar-track]:bg-transparent">

                        {/* ── MANAGE — the original panel body. */}
                        <TabsContent value="manage" className="space-y-3 outline-none">
                            <div className="space-y-3 px-6 pb-4">
                            {booting ? (
                                /* Skeleton cards while the workers boot — same metrics as
                        the real cards so the layout never jumps. */
                                <div className="space-y-3" aria-busy="true" aria-label="Starting extension workers">
                                    {builtins.map((ext) => (
                                        <div key={ext.id} className="space-y-3 rounded-lg border p-4">
                                            <div className="flex items-center gap-3">
                                                <Skeleton className="size-9 rounded-md"/>
                                                <div className="flex-1 space-y-1.5">
                                                    <Skeleton className="h-3.5 w-32"/>
                                                    <Skeleton className="h-3 w-3/4"/>
                                                </div>
                                                <Skeleton className="h-5 w-9 rounded-full"/>
                                            </div>
                                            <div className="flex gap-1.5">
                                                <Skeleton className="h-4 w-20 rounded-full"/>
                                                <Skeleton className="h-4 w-24 rounded-full"/>
                                            </div>
                                        </div>
                                    ))}
                                    <p className="py-1 text-center text-xs text-muted-foreground">
                                        Starting extension workers…
                                    </p>
                                </div>
                            ) : (
                                <>
                                    {builtins.map((ext) => (
                                        <ExtensionCard
                                            key={ext.id}
                                            ext={ext}
                                            enabled={enabled[ext.id] !== false}
                                            busy={busyId === ext.id}
                                            running={runningIds.has(ext.id)}
                                            commands={commandsByExt.get(ext.id) ?? []}
                                            statusBarItems={statusBarByExt.get(ext.id) ?? []}
                                            logs={state.logs[ext.id] ?? []}
                                            integrity={integrityMap[ext.id]}
                                            isBuiltin
                                            receipts={receiptsByExt.get(ext.id) ?? []}
                                            onToggle={handleToggle}
                                            onRun={runCommand}
                                        />
                                    ))}

                                    {/* ── Installed plugins pointer — the user's own
                            manifests live on their OWN Installed tab now
                            (Extensions ▸ Installed Plugins… deep-links
                            it); Manage keeps the built-ins and this
                            one-click jump so the old flow never
                            dead-ends. */}
                                    <Separator/>
                                    <section
                                        aria-label="Installed plugins shortcut"
                                        className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 p-3"
                                    >
                                        <PackagePlus className="size-4 text-emerald-500" aria-hidden="true"/>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-semibold">
                                                Installed plugins
                                                <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">({installed.length})</span>
                                            </p>
                                            <p className="text-[10px] text-muted-foreground">
                                                {installed.length > 0
                                                    ? "Your own manifests — enable/disable, run commands, uninstall."
                                                    : "Install one from a .json manifest file, pasted JSON, or the Examples gallery."}
                                            </p>
                                        </div>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="h-8 gap-1.5 text-xs"
                                            onClick={() => setTab("installed")}
                                        >
                                            <PackagePlus className="size-3.5"/>
                                            Open Installed tab
                                        </Button>
                                    </section>

                                    <Separator/>

                                    {/* Notifications — the registry store's shared queue. */}
                                    <section
                                        aria-label="Extension notifications"
                                        className="space-y-2 rounded-lg border bg-muted/30 p-3"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 text-xs font-medium">
                                                <Bell className="size-3.5 text-muted-foreground" aria-hidden="true"/>
                                                Notifications
                                                <span className="text-[10px] text-muted-foreground">
                      ({state.notifications.length})
                    </span>
                                            </div>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-7 gap-1.5 text-xs"
                                                disabled={state.notifications.length === 0}
                                                onClick={clearExtensionNotifications}
                                                aria-label="Clear extension notifications"
                                            >
                                                <Trash2 className="size-3" aria-hidden="true"/>
                                                Clear
                                            </Button>
                                        </div>
                                        {state.notifications.length === 0 ? (
                                            <p className="py-1 text-xs text-muted-foreground">
                                                No notifications yet — run a command to see extension messages here.
                                            </p>
                                        ) : (
                                            <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-1" aria-live="polite">
                                                {state.notifications.map((note) => (
                                                    <li key={note.seq} className="rounded border bg-background px-2.5 py-1.5">
                                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {note.extName}
                          </span>
                                                            <span className="text-[10px] text-muted-foreground">
                            {new Date(note.at).toLocaleTimeString()}
                          </span>
                                                        </div>
                                                        {note.title ? (
                                                            <div className="text-xs font-medium">{note.title}</div>
                                                        ) : null}
                                                        <p className="text-xs">{note.text}</p>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </section>
                                </>
                            )}
                            </div>
                        </TabsContent>

                        {/* ── INSTALLED — the user's own plugin manifests, on
                            their OWN surface (Extensions ▸ Installed
                            Plugins… deep-links here): the same cards +
                            lifecycle as the built-ins plus an Uninstall
                            button, and the install box (file picker +
                            pasted JSON + the template hint) so the whole
                            install → manage → uninstall loop lives in
                            one place. Installing auto-starts the plugin
                            in its sandboxed worker. */}
                        <TabsContent value="installed" className="outline-none">
                            <div className="space-y-3 px-6 pb-4">
                                <div className="flex items-center gap-1.5 text-xs font-semibold">
                                    <PackagePlus className="size-3.5 text-emerald-500" aria-hidden="true"/>
                                    Installed plugins
                                    <span className="text-[10px] font-normal text-muted-foreground">
                                        ({installed.length} installed — validated, permission-scoped, auto-started)
                                    </span>
                                </div>
                                {installed.length === 0 ? (
                                    <p className="text-xs text-muted-foreground">
                                        No plugins installed yet — install one from a .json manifest file, paste
                                        its JSON below, or pick one from the Examples tab. A plugin auto-starts
                                        in its sandboxed worker the moment it is installed.
                                    </p>
                                ) : (
                                    installed.map((ext) => (
                                        <ExtensionCard
                                            key={ext.id}
                                            ext={ext}
                                            enabled={enabled[ext.id] !== false}
                                            busy={busyId === ext.id}
                                            running={runningIds.has(ext.id)}
                                            commands={commandsByExt.get(ext.id) ?? []}
                                            statusBarItems={statusBarByExt.get(ext.id) ?? []}
                                            logs={state.logs[ext.id] ?? []}
                                            receipts={receiptsByExt.get(ext.id) ?? []}
                                            onToggle={handleToggle}
                                            onRun={runCommand}
                                            onUninstall={() => handleUninstall(ext.id, ext.name)}
                                        />
                                    ))
                                )}

                                {/* The install box — file picker + paste JSON + the
                                    manifest template hint. */}
                                <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept=".json,application/json"
                                            className="hidden"
                                            onChange={(e) => {
                                                void handlePickFile(e.target.files?.[0]);
                                            }}
                                            aria-label="Pick a plugin manifest .json file to install"
                                        />
                                        <Button
                                            size="sm"
                                            className="h-8 gap-1.5 text-xs"
                                            disabled={installBusy}
                                            onClick={() => fileInputRef.current?.click()}
                                            title="Pick a plugin manifest .json file from disk — validated field by field before it installs"
                                        >
                                            {installBusy ? <Loader2 className="size-3.5 animate-spin"/> :
                                                <FileUp className="size-3.5"/>}
                                            Install from file…
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="h-8 gap-1.5 text-xs"
                                            disabled={installBusy || pasteText.trim() === ""}
                                            onClick={() => {
                                                try {
                                                    const parsed = JSON.parse(pasteText) as unknown;
                                                    void runInstall(parsed, "pasted manifest");
                                                } catch {
                                                    setInstallError("The pasted text is not valid JSON — a plugin manifest is one JSON object.");
                                                }
                                            }}
                                            title="Install the JSON pasted below — replaces an existing plugin with the same id"
                                        >
                                            {installBusy ? <Loader2 className="size-3.5 animate-spin"/> :
                                                <PackagePlus className="size-3.5"/>}
                                            Install pasted manifest
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-8 gap-1.5 text-xs"
                                            onClick={() => {
                                                setPasteText(PLUGIN_MANIFEST_TEMPLATE);
                                                setInstallError(null);
                                            }}
                                            title="Prefill the paste box with a minimal working plugin manifest you can edit"
                                        >
                                            Use template
                                        </Button>
                                    </div>
                                    <Textarea
                                        value={pasteText}
                                        onChange={(e) => {
                                            setPasteText(e.target.value);
                                            setInstallError(null);
                                            setInstallNote(null);
                                        }}
                                        placeholder='Paste a plugin manifest JSON here — or click "Use template" for a minimal working example.'
                                        className="min-h-24 font-mono text-[11px]"
                                        aria-label="Paste a plugin manifest as JSON"
                                        spellCheck={false}
                                    />
                                    {installError && (
                                        <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                                            {installError}
                                        </p>
                                    )}
                                    {installNote && !installError && (
                                        <p className="text-xs text-emerald-600 dark:text-emerald-400" role="status">
                                            {installNote}
                                        </p>
                                    )}
                                    <p className="text-[10px] leading-relaxed text-muted-foreground">
                                        A manifest declares an id, name, description, permissions (commands · statusbar ·
                                        notify · clipboard · editor.insertText · storage) and the worker-side JavaScript
                                        code. Every host call is permission-checked, and the code runs sandboxed in a
                                        Web Worker — no DOM and no direct file access. Install replaces an existing
                                        plugin with the same id.
                                    </p>
                                </div>
                            </div>
                        </TabsContent>

                        {/* ── EXAMPLES — the gallery of ready example plugins. */}
                        <TabsContent value="examples" className="outline-none">
                            <ExamplesTab installedIds={installedIds} onInstalled={handleExampleInstalled} onUninstall={handleUninstall}/>
                        </TabsContent>

                        {/* ── TUTOR — the 7-step plugin walkthrough. */}
                        <TabsContent value="tutor" className="outline-none">
                            <TutorTab onJumpToVerify={handleJumpToVerify}/>
                        </TabsContent>

                        {/* ── VERIFY — verify a manifest before installing. */}
                        <TabsContent value="verify" className="outline-none">
                            <VerifyTab text={verifyText} onTextChange={setVerifyText}/>
                        </TabsContent>

                        {/* ── TEST — the live plugin I/O console. */}
                        <TabsContent value="test" className="outline-none">
                            <TestTab catalog={catalog} runningIds={runningIds}/>
                        </TabsContent>
                    </div>
                </Tabs>

                {/* ── PINNED FOOTER — the sandbox note. */}
                <div className="shrink-0 border-t bg-muted/30 px-6 py-3">
                    <div className="flex items-start gap-2">
                        <ShieldCheck
                            className="mt-px size-3.5 shrink-0 text-emerald-500"
                            aria-hidden="true"
                        />
                        <p className="text-xs text-muted-foreground">
                            Extensions run in a Web Worker with a permission-scoped RPC bridge — no DOM, no
                            direct file access.
                        </p>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}

/* ------------------------------------------------------------------ */
/*  Examples tab — the gallery of example plugins                      */

/* ------------------------------------------------------------------ */

interface ExamplesTabProps {
    /** Installed plugin ids — the cards badge those as installed. */
    installedIds: Set<string>;
    /** Refresh the Manage tab after an example lands. */
    onInstalled: () => void;
    /** Uninstall straight from a gallery card — the card's Install
     *  button flips to Uninstall once installed (and back). */
    onUninstall: (id: string, name: string) => void;
}

function ExamplesTab({installedIds, onInstalled, onUninstall}: ExamplesTabProps) {
    const {toast} = useToast();
    const [busyId, setBusyId] = React.useState<string | null>(null);

    // defaultEnabled entries sort first so the "works out of the box"
    // examples lead the gallery.
    const sorted = React.useMemo(() => {
        const flagged = EXAMPLE_PLUGINS.filter((plugin) => plugin.defaultEnabled === true);
        const rest = EXAMPLE_PLUGINS.filter((plugin) => plugin.defaultEnabled !== true);
        return [...flagged, ...rest];
    }, []);

    /* ── One-click install through the SAME validated installPlugin
     * path as a pasted manifest — no file picking involved. */
    const handleInstall = (example: ExamplePluginManifest): void => {
        setBusyId(example.id);
        void installPlugin(example)
            .then((result) => {
                if (result.ok) {
                    onInstalled();
                    toast({
                        title: `Installed ${example.name}`,
                        description: "Validated, enabled and running in its sandboxed worker.",
                    });
                } else {
                    toast({
                        title: `Could not install ${example.name}`,
                        description: result.error ?? "The manifest was rejected.",
                        variant: "destructive",
                    });
                }
            })
            .finally(() => {
                setBusyId((current) => (current === example.id ? null : current));
            });
    };

    return (
        <div className="space-y-3 px-6 pb-4">
            <p className="text-xs text-muted-foreground">
                Twelve ready-made example plugins — each one installs through the same validated,
                permission-scoped path as a pasted manifest, in a single click.
            </p>
            <div className="grid gap-3 md:grid-cols-2">
                {sorted.map((example) => (
                    <ExampleCard
                        key={example.id}
                        example={example}
                        installed={installedIds.has(example.id)}
                        busy={busyId === example.id}
                        onInstall={handleInstall}
                        onUninstall={onUninstall}
                    />
                ))}
            </div>
        </div>
    );
}

interface ExampleCardProps {
    example: ExamplePluginManifest;
    installed: boolean;
    busy: boolean;
    onInstall: (example: ExamplePluginManifest) => void;
    /** Uninstall path — the card's action button flips. */
    onUninstall: (id: string, name: string) => void;
}

function ExampleCard({example, installed, busy, onInstall, onUninstall}: ExampleCardProps) {
    return (
        <section
            aria-label={`${example.name} example plugin`}
            className="flex flex-col gap-2.5 rounded-lg border bg-card p-4"
        >
            {/* Header: monogram + identity + the install button. */}
            <div className="flex items-start gap-3">
                <div
                    aria-hidden="true"
                    className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-xs font-semibold tracking-wide text-primary"
                >
                    {initials(example.name)}
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-medium">{example.name}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">{example.id}</span>
                        {example.defaultEnabled ? (
                            <Badge
                                variant="secondary"
                                className="text-[9px] uppercase tracking-wider"
                                title="This example is enabled the moment it is installed"
                            >
                                enabled on install
                            </Badge>
                        ) : null}
                        {installed ? (
                            <Badge variant="outline" className="text-[9px] uppercase tracking-wider">
                                installed
                            </Badge>
                        ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{example.description}</p>
                </div>
                {/* The action button REFLECTS the state and flips both
                    ways: Install example → (installed) → Uninstall →
                    (uninstalled) → Install example again. The destructive
                    variant + Trash icon mark the uninstall direction. */}
                {installed ? (
                    <Button
                        size="sm"
                        variant="destructive"
                        className="h-8 gap-1.5 text-xs"
                        disabled={busy}
                        onClick={() => onUninstall(example.id, example.name)}
                        title="Uninstall this plugin — stops its worker, removes the manifest and purges its storage"
                    >
                        <Trash2 className="size-3.5"/>
                        Uninstall
                    </Button>
                ) : (
                    <Button
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        disabled={busy}
                        onClick={() => onInstall(example)}
                        title="Install this example — validated, permission-scoped, auto-started"
                    >
                        {busy ? <Loader2 className="size-3.5 animate-spin"/> : <PackagePlus className="size-3.5"/>}
                        Install example
                    </Button>
                )}
            </div>

            {/* Permission chips — scoped capabilities carry a lock. */}
            <div className="flex flex-wrap items-center gap-1.5" aria-label={`${example.name} permissions`}>
                {example.permissions.length === 0 ? (
                    <span className="text-[10px] text-muted-foreground">No permissions required</span>
                ) : (
                    example.permissions.map((permission) => (
                        <Badge
                            key={permission}
                            variant="outline"
                            className="gap-1 font-mono text-[10px]"
                        >
                            {SCOPED_PERMISSIONS.has(permission) ? (
                                <Lock className="size-2.5" aria-hidden="true"/>
                            ) : null}
                            {permission}
                        </Badge>
                    ))
                )}
            </div>

            {/* Contributed command names, when the example has any. */}
            {(example.contributions.commands?.length ?? 0) > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className={rowLabelClass()}>Commands</span>
                    {(example.contributions.commands ?? []).map((command) => (
                        <span
                            key={command.id}
                            className="rounded-full border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
                        >
                            {command.id}
                        </span>
                    ))}
                </div>
            ) : null}

            {/* Contributed snippets, when the example ships any. */}
            {(example.contributions.snippets?.length ?? 0) > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className={rowLabelClass()}>Snippets</span>
                    <span className="text-[10px] text-muted-foreground">
                        {(example.contributions.snippets ?? []).map((snippet) => snippet.label).join(" · ")}
                    </span>
                </div>
            ) : null}
        </section>
    );
}

/* ------------------------------------------------------------------ */
/*  Tutor tab — the 7-step plugin tutor                                */

/* ------------------------------------------------------------------ */

/** Shared styling for the tutor's code samples. */
const TUTOR_PRE_CLASS =
    "overflow-x-auto whitespace-pre rounded-md border bg-muted/60 p-2.5 font-mono text-[11px] leading-relaxed";

function TutorTab({onJumpToVerify}: {onJumpToVerify: () => void}) {
    const [step, setStep] = React.useState(0);
    const steps = buildTutorSteps(onJumpToVerify);
    const current = steps[step] ?? steps[steps.length - 1];
    const isLast = step === steps.length - 1;

    return (
        <div className="space-y-3 px-6 pb-4">
            <section aria-label="Plugin tutor" className="space-y-3 rounded-lg border bg-card p-4">
                {/* Step header with the position indicator. */}
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium">
                        <GraduationCap className="size-4 text-emerald-500" aria-hidden="true"/>
                        Plugin tutor
                    </div>
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Step {step + 1} of {steps.length}
                    </span>
                </div>

                {/* Step dots — filled for the current position. */}
                <div className="flex items-center gap-1.5" aria-hidden="true">
                    {steps.map((entry, index) => (
                        <span
                            key={entry.title}
                            className={cn(
                                "h-1.5 rounded-full transition-all",
                                index === step ? "w-5 bg-emerald-500" : "w-1.5 bg-muted-foreground/30"
                            )}
                        />
                    ))}
                </div>

                {/* The step body. */}
                <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold">{current.title}</h3>
                    {current.body}
                </div>

                {/* Prev/Next navigation. */}
                <div className="flex items-center justify-between border-t pt-3">
                    <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 gap-1.5 text-xs"
                        disabled={step === 0}
                        onClick={() => setStep((current) => Math.max(0, current - 1))}
                        aria-label="Previous tutor step"
                    >
                        <ChevronLeft className="size-3.5" aria-hidden="true"/>
                        Prev
                    </Button>
                    <Button
                        size="sm"
                        className="h-7 gap-1.5 text-xs"
                        disabled={isLast}
                        onClick={() => setStep((current) => Math.min(steps.length - 1, current + 1))}
                        aria-label="Next tutor step"
                    >
                        Next
                        <ChevronRight className="size-3.5" aria-hidden="true"/>
                    </Button>
                </div>
            </section>
        </div>
    );
}

/** Build the seven tutor steps (a function so step 6 can embed the
 *  jump-to-Verify button closure). */
function buildTutorSteps(onJumpToVerify: () => void): Array<{title: string; body: React.ReactNode}> {
    return [
        {
            title: "1. What a plugin is",
            body: (
                <div className="space-y-2 text-xs text-muted-foreground">
                    <p>
                        A Praxam plugin is two things in one: a <strong className="text-foreground">JSON
                        manifest</strong> that declares what the plugin is and may do, and a{" "}
                        <strong className="text-foreground">code</strong> string of plain JavaScript that
                        runs inside a sandboxed <strong className="text-foreground">Web Worker</strong> —
                        no DOM, no direct file access, no network of its own.
                    </p>
                    <p>
                        The worker talks to the host through a tiny RPC bridge: every call is
                        permission-checked against the manifest BEFORE the host acts, so a plugin can
                        never reach a capability it did not declare.
                    </p>
                </div>
            ),
        },
        {
            title: "2. The manifest fields",
            body: (
                <div className="space-y-2 text-xs text-muted-foreground">
                    <p>
                        The manifest carries the identity fields — <code>id</code>, <code>name</code>,{" "}
                        <code>description</code>, <code>author</code> — plus <code>permissions</code> and
                        the worker-side <code>code</code>. Declarative contributions (
                        <code>commands</code>, <code>statusBar</code>, <code>snippets</code>) are seeded
                        into the UI before the worker even registers them.
                    </p>
                    <pre className={TUTOR_PRE_CLASS}>{`{
  "id": "my-plugin",
  "name": "My Plugin",
  "description": "What it does.",
  "author": "you",
  "permissions": ["commands", "notify"],
  "contributions": {
    "commands": [{"id": "run", "title": "Run my plugin"}],
    "statusBar": [{"id": "mine", "text": "ready"}]
  },
  "code": "praxam.registerCommand(...)"
}`}</pre>
                </div>
            ),
        },
        {
            title: "3. The six permissions",
            body: (
                <div className="space-y-1.5 text-xs text-muted-foreground">
                    <p>Each permission unlocks exactly one slice of the host surface:</p>
                    <ul className="space-y-1">
                        <li><code className="font-mono">commands</code> — register runnable commands.</li>
                        <li><code className="font-mono">statusbar</code> — register status-bar chips.</li>
                        <li><code className="font-mono">notify</code> — push notifications.</li>
                        <li><code className="font-mono">clipboard</code> — declared but reserved.</li>
                        <li><code className="font-mono">editor.insertText</code> — insert text AND read
                            the document/selection.</li>
                        <li><code className="font-mono">storage</code> — a private 64 KB JSON bag.</li>
                    </ul>
                </div>
            ),
        },
        {
            title: "4. The praxam.* API",
            body: (
                <div className="space-y-2 text-xs text-muted-foreground">
                    <p>Every method returns a Promise that settles on the host&apos;s reply:</p>
                    <pre className={TUTOR_PRE_CLASS}>{`praxam.registerCommand(id, title, handler)
praxam.onCommand(id, handler)
praxam.registerStatusBar(id, text, tooltip)
praxam.notify(text, title)
praxam.insertText(text)          // at the caret
praxam.getDocument()             // the active file
praxam.getSelection()            // the current selection
praxam.setStorage(key, value)
praxam.getStorage(key)
praxam.log(...parts)`}</pre>
                </div>
            ),
        },
        {
            title: "5. How to install",
            body: (
                <div className="space-y-2 text-xs text-muted-foreground">
                    <p>
                        Three roads lead to the same place: paste a manifest JSON into the Manage tab,
                        pick a <code>.json</code> file, or one-click an entry from the{" "}
                        <strong className="text-foreground">Examples</strong> tab.
                    </p>
                    <p>
                        Every road runs the validator first, then persists the manifest, enables it and
                        immediately starts it in its sandboxed worker. Installing an id that already
                        exists replaces the previous version.
                    </p>
                </div>
            ),
        },
        {
            title: "6. Verify a manifest before installing",
            body: (
                <div className="space-y-2 text-xs text-muted-foreground">
                    <p>
                        The <strong className="text-foreground">Verify</strong> tab runs a detailed,
                        non-destructive check of any manifest: shape, id format, id collisions with
                        built-ins, examples and installed plugins, permissions whitelist, text caps,
                        code presence/size and contributions shape — one pass/fail line per rule.
                    </p>
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1.5 text-xs"
                        onClick={onJumpToVerify}
                        title="Open the Verify tab prefilled with the manifest template"
                    >
                        <ShieldCheck className="size-3.5" aria-hidden="true"/>
                        Open the Verify tab with the template
                    </Button>
                </div>
            ),
        },
        {
            title: "7. Test live I/O, then uninstall",
            body: (
                <div className="space-y-2 text-xs text-muted-foreground">
                    <p>
                        The <strong className="text-foreground">Test I/O</strong> tab runs a plugin
                        against a <em>test document</em> you provide: its commands run for real, and
                        notifications, status-bar updates, log lines, inserted text and storage writes
                        land in a live console — while a pasted manifest never touches localStorage or
                        the installed list.
                    </p>
                    <p>
                        Done experimenting? Toggle a plugin off on the Manage tab, or Uninstall it to
                        stop the worker, remove the manifest and purge its storage.
                    </p>
                </div>
            ),
        },
    ];
}

/* ------------------------------------------------------------------ */
/*  Verify tab — verify a manifest before installing                   */

/* ------------------------------------------------------------------ */

interface VerifyTabProps {
    text: string;
    onTextChange: (value: string) => void;
}

function VerifyTab({text, onTextChange}: VerifyTabProps) {
    const [report, setReport] = React.useState<PluginDetailedReport | null>(null);
    const [jsonError, setJsonError] = React.useState<string | null>(null);
    const fileInputRef = React.useRef<HTMLInputElement | null>(null);

    /* ── Run the detailed validator WITHOUT installing anything. */
    const runVerify = (source: string): void => {
        setJsonError(null);
        setReport(null);
        try {
            const parsed = JSON.parse(source) as unknown;
            setReport(verifyPluginManifestDetailed(parsed));
        } catch {
            setJsonError("The text is not valid JSON — a plugin manifest is one JSON object.");
        }
    };
    const handlePickFile = async (file: File | undefined) => {
        if (!file) return;
        try {
            const content = await file.text();
            onTextChange(content);
            runVerify(content);
        } catch (err) {
            setJsonError(`Could not read the file: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    // The failed checks drive the summary line.
    const failed = report ? report.checks.filter((check) => !check.ok) : [];

    return (
        <div className="space-y-3 px-6 pb-4">
            <p className="text-xs text-muted-foreground">
                Verify a manifest before installing it — every rule gets its own pass/fail line. Nothing
                is stored or executed by verifying.
            </p>

            {/* Source controls — file picker + template helper + verify. */}
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center gap-2">
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => {
                            void handlePickFile(e.target.files?.[0]);
                        }}
                        aria-label="Pick a plugin manifest .json file to verify"
                    />
                    <Button
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        onClick={() => fileInputRef.current?.click()}
                        title="Read a .json manifest file into the box and verify it"
                    >
                        <FileUp className="size-3.5" aria-hidden="true"/>
                        Choose file…
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 gap-1.5 text-xs"
                        onClick={() => {
                            onTextChange(PLUGIN_MANIFEST_TEMPLATE);
                            setReport(null);
                            setJsonError(null);
                        }}
                        title="Insert the minimal working manifest template"
                    >
                        Insert template
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 text-xs"
                        disabled={text.trim() === ""}
                        onClick={() => runVerify(text)}
                        title="Run the detailed checks without installing"
                    >
                        <ShieldCheck className="size-3.5" aria-hidden="true"/>
                        Verify manifest
                    </Button>
                </div>
                <Textarea
                    value={text}
                    onChange={(e) => {
                        onTextChange(e.target.value);
                        setReport(null);
                        setJsonError(null);
                    }}
                    placeholder="Paste a plugin manifest JSON here to verify it field by field."
                    className="min-h-28 font-mono text-[11px]"
                    aria-label="Paste a plugin manifest as JSON to verify"
                    spellCheck={false}
                />
            </div>

            {/* Results — one row per check, plus the JSON parse row. */}
            {(jsonError !== null || report !== null) && (
                <section
                    aria-label="Verification results"
                    className="space-y-1.5 rounded-lg border bg-muted/30 p-3"
                >
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium">Verification results</span>
                        <span
                            className={cn(
                                "text-[10px] font-medium uppercase tracking-wider",
                                jsonError !== null || !report?.ok
                                    ? "text-red-600 dark:text-red-400"
                                    : "text-emerald-600 dark:text-emerald-400"
                            )}
                        >
                            {jsonError !== null
                                ? "1 problem"
                                : report?.ok
                                    ? "Ready to install"
                                    : `${failed.length} problem${failed.length === 1 ? "" : "s"}`}
                        </span>
                    </div>
                    {jsonError !== null ? (
                        <div className="flex items-start gap-2 rounded border bg-background px-2.5 py-1.5">
                            <X className="mt-0.5 size-3.5 shrink-0 text-red-500" aria-hidden="true"/>
                            <div className="min-w-0">
                                <div className="text-xs font-medium">JSON parse</div>
                                <p className="mt-0.5 text-[11px] text-muted-foreground">{jsonError}</p>
                            </div>
                        </div>
                    ) : (
                        report?.checks.map((check) => (
                            <div
                                key={check.id}
                                className="flex items-start gap-2 rounded border bg-background px-2.5 py-1.5"
                            >
                                {check.ok ? (
                                    <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-500" aria-hidden="true"/>
                                ) : (
                                    <X className="mt-0.5 size-3.5 shrink-0 text-red-500" aria-hidden="true"/>
                                )}
                                <div className="min-w-0">
                                    <div className="text-xs font-medium">{check.label}</div>
                                    {check.detail ? (
                                        <p className="mt-0.5 text-[11px] text-muted-foreground">{check.detail}</p>
                                    ) : null}
                                </div>
                            </div>
                        ))
                    )}
                </section>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/*  Test tab — the live plugin I/O console                             */

/* ------------------------------------------------------------------ */

interface TestTabProps {
    /** Builtins + installed plugins — the source picker's options. */
    catalog: ExtensionManifest[];
    runningIds: Set<string>;
}

function TestTab({catalog, runningIds}: TestTabProps) {
    const [sourceMode, setSourceMode] = React.useState<"extension" | "pasted">("extension");
    const [extId, setExtId] = React.useState(catalog[0]?.id ?? "");
    const [manifestText, setManifestText] = React.useState("");
    const [docText, setDocText] = React.useState(TEST_DOCUMENT_SAMPLE);
    const [selStart, setSelStart] = React.useState(0);
    const [selEnd, setSelEnd] = React.useState(0);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [testedManifest, setTestedManifest] = React.useState<ExtensionManifest | null>(null);
    // The registry store — the test console's live feed.
    const state = React.useSyncExternalStore(
        subscribeExtensions,
        getExtensionState,
        getExtensionState
    );

    /* ── While a session is active, every edit of the test document or
     * the selection range is pushed into the harness override. */
    React.useEffect(() => {
        if (state.testActive === null) return;
        setTestDocument(docText, selStart, selEnd);
    }, [state.testActive, docText, selStart, selEnd]);

    // Inline validator errors for a pasted manifest — shown BEFORE any
    // session starts.
    const pastedReport = React.useMemo(() => {
        if (sourceMode !== "pasted" || manifestText.trim() === "" || state.testActive !== null) {
            return null;
        }
        try {
            return verifyPluginManifestDetailed(JSON.parse(manifestText) as unknown);
        } catch {
            return null;
        }
    }, [sourceMode, manifestText, state.testActive]);

    /* ── Begin a test: attach to a running extension, or spawn a temp
     * worker for a validated pasted manifest (never persisted). */
    const handleBegin = async (): Promise<void> => {
        setBusy(true);
        setError(null);
        try {
            if (sourceMode === "pasted") {
                let parsed: unknown;
                try {
                    parsed = JSON.parse(manifestText) as unknown;
                } catch {
                    setError("The pasted text is not valid JSON — a plugin manifest is one JSON object.");
                    return;
                }
                const result = await beginPluginTest(parsed);
                if (!result.ok) {
                    setError(result.error);
                    return;
                }
                setTestedManifest(result.manifest);
            } else {
                const result = await beginPluginTest(extId);
                if (!result.ok) {
                    setError(result.error);
                    return;
                }
                setTestedManifest(result.manifest);
            }
        } finally {
            setBusy(false);
        }
    };
    const handleEnd = (): void => {
        endPluginTest();
        setTestedManifest(null);
        setError(null);
    };

    // The commands the Run buttons expose — declared contributions,
    // plus live registrations for a running extension.
    const commands = React.useMemo(() => {
        if (state.testActive === null) return [];
        const merged = new Map<string, string>();
        const manifest = testedManifest ?? catalog.find((entry) => entry.id === state.testActive) ?? null;
        for (const declared of manifest?.contributions.commands ?? []) {
            merged.set(declared.id, declared.title);
        }
        for (const live of state.commands) {
            if (live.extId === state.testActive) merged.set(live.commandId, live.title);
        }
        return Array.from(merged, ([commandId, title]) => ({commandId, title}));
    }, [state.testActive, state.commands, testedManifest, catalog]);

    const sessionActive = state.testActive !== null;
    const pastedProblems = pastedReport && !pastedReport.ok
        ? pastedReport.checks.filter((check) => !check.ok)
        : [];
    const beginDisabled =
        busy ||
        sessionActive ||
        (sourceMode === "pasted" && manifestText.trim() === "") ||
        (sourceMode === "extension" && !runningIds.has(extId));

    return (
        <div className="space-y-3 px-6 pb-4">
            {/* Source picker — a running extension or a pasted manifest. */}
            <div className="space-y-2.5 rounded-lg border bg-muted/20 p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <FlaskConical className="size-3.5 text-emerald-500" aria-hidden="true"/>
                    Test source
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant={sourceMode === "extension" ? "default" : "outline"}
                        className="h-8 text-xs"
                        disabled={sessionActive}
                        onClick={() => setSourceMode("extension")}
                        title="Test an installed or built-in extension that is currently running"
                    >
                        Installed/built-in extension
                    </Button>
                    <Button
                        size="sm"
                        variant={sourceMode === "pasted" ? "default" : "outline"}
                        className="h-8 text-xs"
                        disabled={sessionActive}
                        onClick={() => setSourceMode("pasted")}
                        title="Test a pasted manifest in a temporary sandbox — nothing is installed or persisted"
                    >
                        Pasted manifest
                    </Button>
                </div>
                {sourceMode === "extension" ? (
                    <div className="space-y-1.5">
                        <Select
                            value={extId}
                            onValueChange={(value) => setExtId(value)}
                            disabled={sessionActive}
                        >
                            <SelectTrigger
                                className="h-8 w-full text-xs"
                                aria-label="Pick the extension under test"
                            >
                                <SelectValue placeholder="Pick an extension…"/>
                            </SelectTrigger>
                            <SelectContent>
                                {catalog.map((entry) => (
                                    <SelectItem key={entry.id} value={entry.id} className="text-xs">
                                        {entry.name}
                                        {runningIds.has(entry.id) ? "" : " (not running)"}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {!runningIds.has(extId) && !sessionActive ? (
                            <p className="text-[11px] text-muted-foreground">
                                This extension is not running — enable it on the Manage tab first.
                            </p>
                        ) : null}
                    </div>
                ) : (
                    <Textarea
                        value={manifestText}
                        onChange={(e) => setManifestText(e.target.value)}
                        placeholder="Paste a plugin manifest JSON to test — it is validated first and runs in a temporary worker."
                        className="min-h-24 font-mono text-[11px]"
                        aria-label="Paste a plugin manifest to test"
                        spellCheck={false}
                        disabled={sessionActive}
                    />
                )}
                {pastedProblems.length > 0 ? (
                    <ul className="space-y-1" role="alert">
                        {pastedProblems.map((check) => (
                            <li key={check.id} className="flex items-start gap-2 text-[11px]">
                                <X className="mt-0.5 size-3 shrink-0 text-red-500" aria-hidden="true"/>
                                <span className="text-muted-foreground">{check.detail ?? check.label}</span>
                            </li>
                        ))}
                    </ul>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        disabled={beginDisabled}
                        onClick={() => {
                            void handleBegin();
                        }}
                        title="Start the test session — a temporary worker for pasted manifests, the live worker for running extensions"
                    >
                        {busy ? <Loader2 className="size-3.5 animate-spin"/> : <Play className="size-3.5"/>}
                        {sessionActive ? "Test running" : "Begin test"}
                    </Button>
                    {sessionActive ? (
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 text-xs"
                            onClick={handleEnd}
                            title="End the session and dispose the temporary worker"
                        >
                            <Trash2 className="size-3.5" aria-hidden="true"/>
                            End test
                        </Button>
                    ) : null}
                    {error ? (
                        <p className="text-[11px] text-red-600 dark:text-red-400" role="alert">{error}</p>
                    ) : null}
                </div>
            </div>

            {/* The test document the plugin sees. */}
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                <div className="text-xs font-semibold">Test document</div>
                <p className="text-[11px] text-muted-foreground">
                    Input document the plugin sees — getDocument()/getSelection() read this during tests.
                </p>
                <Textarea
                    value={docText}
                    onChange={(e) => setDocText(e.target.value)}
                    className="min-h-24 font-mono text-[11px]"
                    aria-label="Test document the plugin reads"
                    spellCheck={false}
                />
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>Selection</span>
                    <Input
                        type="number"
                        min={0}
                        value={selStart}
                        onChange={(e) => setSelStart(Math.max(0, Number(e.target.value) || 0))}
                        className="h-7 w-20 font-mono text-[11px]"
                        aria-label="Selection start offset"
                    />
                    <span>to</span>
                    <Input
                        type="number"
                        min={0}
                        value={selEnd}
                        onChange={(e) => setSelEnd(Math.max(0, Number(e.target.value) || 0))}
                        className="h-7 w-20 font-mono text-[11px]"
                        aria-label="Selection end offset"
                    />
                </div>
            </div>

            {/* Commands + the live output console. */}
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                        <Activity className="size-3.5 text-muted-foreground" aria-hidden="true"/>
                        Output console
                        <span className="text-[10px] text-muted-foreground">
                            {sessionActive ? `testing ${state.testActive}` : "no session"}
                        </span>
                    </div>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1.5 text-xs"
                        disabled={state.testLog.length === 0}
                        onClick={clearExtensionTestLog}
                        aria-label="Clear the test output console"
                    >
                        <Trash2 className="size-3" aria-hidden="true"/>
                        Clear
                    </Button>
                </div>

                {/* One Run button per command of the extension under test. */}
                {commands.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                        <span className={rowLabelClass()}>Run</span>
                        {commands.map((command) => (
                            <Button
                                key={command.commandId}
                                size="sm"
                                variant="outline"
                                className="h-7 gap-1.5 text-xs"
                                onClick={() => runPluginTestCommand(command.commandId)}
                                aria-label={`Run command: ${command.title}`}
                            >
                                <Play className="size-3" aria-hidden="true"/>
                                {command.title}
                            </Button>
                        ))}
                    </div>
                ) : (
                    <p className="text-[11px] text-muted-foreground">
                        No commands — pick an extension with commands, or paste a manifest that
                        contributes some.
                    </p>
                )}

                {/* Live status-bar text + the storage dump. */}
                <div className="flex flex-wrap items-center gap-2">
                    <span className={rowLabelClass()}>Status bar</span>
                    <span className="rounded-full border bg-background px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {state.testStatus.statusbar ?? "—"}
                    </span>
                    {Object.keys(state.testStatus.storage).length > 0 ? (
                        <>
                            <span className={rowLabelClass()}>Storage</span>
                            {Object.entries(state.testStatus.storage).map(([key, value]) => (
                                <span
                                    key={key}
                                    className="max-w-full truncate rounded-full border bg-background px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
                                >
                                    {key} = {value}
                                </span>
                            ))}
                        </>
                    ) : null}
                </div>

                {/* The timestamped feed — newest last. */}
                {state.testLog.length === 0 ? (
                    <p className="py-1 text-[11px] text-muted-foreground">
                        Nothing yet — begin a test and run a command to see notifications, status-bar
                        updates, log lines and storage writes here.
                    </p>
                ) : (
                    <ul className="max-h-48 space-y-1 overflow-y-auto pr-1 font-mono text-[11px]" aria-live="polite">
                        {state.testLog.map((entry) => (
                            <li key={entry.seq} className="flex items-start gap-2 rounded border bg-background px-2 py-1">
                                <span className="shrink-0 text-muted-foreground">
                                    {new Date(entry.at).toLocaleTimeString()}
                                </span>
                                <Badge variant="secondary" className="h-4 shrink-0 px-1 text-[9px] uppercase">
                                    {entry.kind}
                                </Badge>
                                <span className="min-w-0 whitespace-pre-wrap break-all">{entry.text}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/*  One extension card                                                 */

/* ------------------------------------------------------------------ */

interface ExtensionCardProps {
    /** Registry-integrity verdict for this card (signed metadata). */
    integrity?: "signed" | "modified" | "receipt" | "unsigned";
    /** #58 — builtins only: a "modified" verdict also shows the regen hint. */
    isBuiltin?: boolean;
    /** #55 — this extension's receipt-history entries (oldest → newest). */
    receipts?: ExtensionReceiptEntry[];
    ext: ExtensionManifest;
    enabled: boolean;
    /** Start/stop in flight for this extension (switch disabled). */
    busy: boolean;
    running: boolean;
    commands: Array<{ commandId: string; title: string }>;
    statusBarItems: Array<{ id: string; text: string; tooltip?: string }>;
    /** Recent host-side log lines (the store's per-extension buffer). */
    logs: string[];
    onToggle: (ext: ExtensionManifest, next: boolean) => void;
    onRun: (extId: string, commandId: string) => void;
    /** Installed plugins only — stops the worker, removes the manifest
     *  and purges its storage. */
    onUninstall?: () => void;
};

function ExtensionCard({
                           ext,
                           enabled,
                           busy,
                           running,
                           commands,
                           statusBarItems,
                           logs,
                           integrity,
                           isBuiltin = false,
                           receipts = [],
                           onToggle,
                           onRun,
                           onUninstall,
                       }: ExtensionCardProps) {
    const {toast} = useToast();
    return (
        <section
            aria-label={`${ext.name} extension`}
            className="space-y-3 rounded-lg border bg-card p-4"
        >
            {/* Header: icon tile + identity + the enable switch. */}
            <div className="flex items-start gap-3">
                <div
                    aria-hidden="true"
                    className={cn(
                        "grid size-9 shrink-0 place-items-center rounded-md text-xs font-semibold tracking-wide",
                        running ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                    )}
                >
                    {initials(ext.name)}
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-medium">{ext.name}</span>
                        {integrity && (
                            <span
                                className={cn(
                                    "inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[9px] font-medium",
                                    integrity === "signed" && "border-emerald-500/40 text-emerald-600 dark:text-emerald-400",
                                    integrity === "modified" && "border-rose-500/40 text-rose-600 dark:text-rose-400",
                                    integrity === "receipt" && "border-sky-500/40 text-sky-600 dark:text-sky-400",
                                    integrity === "unsigned" && "border-zinc-500/30 text-zinc-500"
                                )}
                                title={INTEGRITY_BADGE_EXPLANATION[integrity]}
                                aria-label={INTEGRITY_BADGE_EXPLANATION[integrity]}
                            >
                                {/* #56 — the glyph is decorative; the explanation is the accessible name. */}
                                <span aria-hidden="true">{INTEGRITY_BADGE_GLYPH[integrity]}</span>{" "}
                                {integrity}
                            </span>
                        )}
                        <span className="font-mono text-[10px] text-muted-foreground">{ext.id}</span>
                        {ext.author ? (
                            <span className="text-[10px] text-muted-foreground">by {ext.author}</span>
                        ) : null}
                        {running ? (
                            <Badge variant="secondary" className="text-[9px] uppercase tracking-wider">
                                running
                            </Badge>
                        ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{ext.description}</p>
                </div>
                <Switch
                    checked={enabled}
                    disabled={busy}
                    onCheckedChange={(checked) => onToggle(ext, checked)}
                    aria-label={`Enable ${ext.name} extension`}
                />
            </div>

            {/* #58 — a modified BUILTIN points at the regen command (the
                table ships in the bundle — only a dev checkout can rebuild it). */}
            {isBuiltin && integrity === "modified" ? (
                <div
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-rose-500/30 bg-rose-500/5 px-2.5 py-1.5"
                    title={REGEN_INTEGRITY_NOTE}
                >
                    <span className="text-[11px] text-muted-foreground">Builtin edited — regenerate the integrity table from a dev checkout:</span>
                    <code className="rounded border bg-background px-1.5 py-0.5 font-mono text-[10px]">{REGEN_INTEGRITY_COMMAND}</code>
                    <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 gap-1 px-2 text-[10px]"
                        aria-label="Copy the integrity-table regeneration command"
                        title={REGEN_INTEGRITY_NOTE}
                        onClick={() => {
                            void navigator.clipboard?.writeText(REGEN_INTEGRITY_COMMAND).then(() => toast({title: "Copied"}));
                        }}
                    >
                        <Copy className="size-3" aria-hidden="true"/>
                        Copy
                    </Button>
                </div>
            ) : null}

            {/* Permission chips — scoped capabilities carry a lock. */}
            <div className="flex flex-wrap items-center gap-1.5" aria-label={`${ext.name} permissions`}>
                {ext.permissions.length === 0 ? (
                    <span className="text-[10px] text-muted-foreground">No permissions required</span>
                ) : (
                    ext.permissions.map((permission) => {
                        const scoped = SCOPED_PERMISSIONS.has(permission);
                        return (
                            <Badge
                                key={permission}
                                variant="outline"
                                className="gap-1 font-mono text-[10px]"
                                title={
                                    scoped
                                        ? "Scoped permission — grants access to host capabilities"
                                        : "UI-only contribution permission"
                                }
                            >
                                {scoped ? <Lock className="size-2.5" aria-hidden="true"/> : null}
                                {permission}
                            </Badge>
                        );
                    })
                )}
            </div>

            {/* Contributed commands — runnable while the extension runs. */}
            {commands.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                    <span className={rowLabelClass()}>Commands</span>
                    {commands.map((command) => (
                        <Button
                            key={command.commandId}
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1.5 text-xs"
                            disabled={!running || busy}
                            onClick={() => onRun(ext.id, command.commandId)}
                            aria-label={`Run command: ${command.title}`}
                        >
                            <Play className="size-3" aria-hidden="true"/>
                            {command.title}
                        </Button>
                    ))}
                </div>
            ) : null}

            {/* Live status-bar registrations as preview chips. */}
            {statusBarItems.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className={rowLabelClass()}>Status bar</span>
                    {statusBarItems.map((item) => (
                        <span
                            key={item.id}
                            title={item.tooltip}
                            className="inline-flex items-center gap-1 rounded-full border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
                        >
              <Activity className="size-2.5 shrink-0" aria-hidden="true"/>
              <span className="max-w-[200px] truncate">{item.text}</span>
            </span>
                    ))}
                </div>
            ) : null}

            {/* Declared snippets (the snippet pack contributes no commands). */}
            {(ext.contributions.snippets?.length ?? 0) > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className={rowLabelClass()}>Snippets</span>
                    {(ext.contributions.snippets ?? []).map((snippet) => (
                        <span
                            key={snippet.label}
                            title={snippet.body}
                            className="inline-flex items-center gap-1.5 rounded-full border bg-muted/50 px-2 py-0.5 text-[10px] text-muted-foreground"
                        >
              <span className="font-mono">{snippet.label}</span>
                            {snippet.language ? (
                                <Badge variant="secondary" className="text-[9px] uppercase tracking-wider">
                                    {snippet.language}
                                </Badge>
                            ) : null}
            </span>
                    ))}
                </div>
            ) : null}

            {/* Declared themes — declare-only today; the chips hint at the
      future presets. None of the builtins ship any yet. */}
            {(ext.contributions.themes?.length ?? 0) > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className={rowLabelClass()}>Themes</span>
                    {(ext.contributions.themes ?? []).map((theme) => (
                        <Badge key={theme.id} variant="outline" className="text-[10px]">
                            {theme.label}
                        </Badge>
                    ))}
                </div>
            ) : null}

            {/* #55 — receipt history: this extension's recorded receipts, newest last. */}
            <Collapsible className="border-t pt-2.5">
                <CollapsibleTrigger
                    className="flex cursor-pointer items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground"
                    title="The recorded integrity receipts of this extension (installs, uninstalls and verification outcomes)"
                >
                    Receipt history{receipts.length > 0 ? ` (${receipts.length})` : ""}
                </CollapsibleTrigger>
                <CollapsibleContent>
                    {receipts.length === 0 ? (
                        <p className="mt-1.5 text-[11px] text-muted-foreground">No recorded receipts yet</p>
                    ) : (
                        <ul className="mt-1.5 space-y-1 font-mono text-[10px] text-muted-foreground">
                            {receipts.slice(-5).map((entry, index) => (
                                <li key={`${entry.at}-${index}`} className="rounded border bg-muted/40 px-2 py-1" title={entry.digest ? `digest ${entry.digest}` : undefined}>
                                    {formatReceiptTimestamp(entry.at)} — {entry.verdict}
                                    {entry.note ? ` (${entry.note})` : ""}
                                </li>
                            ))}
                        </ul>
                    )}
                </CollapsibleContent>
            </Collapsible>

            {/* Recent host-side log lines — a light last-3 preview. */}
            {logs.length > 0 ? (
                <Collapsible className="border-t pt-2.5">
                    <CollapsibleTrigger
                        className="flex cursor-pointer items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground"
                        title="The last host-side log lines of this extension"
                    >
                        Recent logs ({logs.length})
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                        <pre className="mt-1.5 max-h-24 overflow-y-auto whitespace-pre-wrap rounded border bg-muted/40 p-2 font-mono text-[10px] text-muted-foreground">
                            {logs.slice(-3).join("\n")}
                        </pre>
                    </CollapsibleContent>
                </Collapsible>
            ) : null}

            {/* Installed plugins only — Uninstall (stop + remove + purge). */}
            {onUninstall ? (
                <div className="flex items-center justify-end border-t pt-2.5">
                    <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 gap-1.5 text-xs text-red-600 hover:text-red-700 dark:text-red-400"
                        disabled={busy}
                        onClick={onUninstall}
                        title="Stop the plugin's worker, remove its manifest and purge its storage"
                    >
                        <Trash2 className="size-3.5" aria-hidden="true"/>
                        Uninstall
                    </Button>
                </div>
            ) : null}
        </section>
    );
}
