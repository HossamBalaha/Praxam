import type {Metadata} from "next";
import Link from "next/link";
import {
    Braces,
    ChevronDown,
    FlaskConical,
    GraduationCap,
    Lock,
    Play,
    Puzzle,
    ShieldCheck,
    Sparkles,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";

/**
 * The EXTENSIONS GALLERY — the public page for Praxam's plugin system.
 * The facts mirror the implementation: the permission model and the
 * twelve example plugins come from src/lib/extensions-registry.ts (the
 * BUILTIN_EXTENSIONS and EXAMPLE_PLUGINS manifests), and the install
 * flow, tutor and test console from docs/guide/plugins.md.
 */

export const metadata: Metadata = {
    title: "Praxam extensions — the plugin system and the example gallery",
    description:
        "A plugin system you can read in one sitting: one JSON manifest, a small permission model, worker-sandboxed code and twelve working example plugins — plus the write-your-first-plugin guide.",
    alternates: {
        canonical: "/extensions",
    },
};

/** The permission universe — every value a manifest may declare, with what it grants. */
const PERMISSION_MODEL = [
    {name: "commands", grants: "Register and run commands — the buttons in the Extensions panel."},
    {name: "statusbar", grants: "Register status-bar items rendered in the IDE footer."},
    {name: "notify", grants: "Push notifications into the panel's queue."},
    {name: "clipboard", grants: "Declared but reserved — no RPC uses it yet."},
    {
        name: "editor.insertText",
        grants: "The single editor permission: insertText at the caret, plus the hasActiveEditor, getDocument and getSelection reads.",
    },
    {
        name: "storage",
        grants: "A per-plugin JSON bag in localStorage — capped at 64 KB and namespaced per plugin id.",
    },
];

/** One example-plugin card: the exact manifest facts from the registry. */
interface PluginCard {
    id: string;
    name: string;
    description: string;
    permissions: string[];
    commands: string[];
}

/** The twelve example plugins — names, descriptions, permissions and command titles verbatim from the registry's EXAMPLE_PLUGINS (the landing-page spotlight links each card by id; the old list carried two FIRST-PARTY builtins instead of the registry's snippet-pack and line-ends entries, so those two spotlight weeks linked to a card that did not exist). */
const EXAMPLE_PLUGINS: PluginCard[] = [
    {
        id: "snippet-pack-markdown",
        name: "Snippet Pack: Markdown",
        description:
            "Three Markdown snippets — a table skeleton, a task list and a fenced code block. Declarative contributions, so the code barely runs.",
        permissions: [],
        commands: [],
    },
    {
        id: "line-ends-report",
        name: "Line Ends Report",
        description:
            "Notifies the line-ending mix of the active document — CRLF, LF and lone CR counts.",
        permissions: ["commands", "notify", "editor.insertText"],
        commands: ["Report line endings"],
    },
    {
        id: "timestamp-inserter",
        name: "Timestamp Inserter",
        description: "Inserts the current UTC timestamp in ISO 8601 format at the caret position.",
        permissions: ["commands", "notify", "editor.insertText"],
        commands: ["Insert ISO timestamp"],
    },
    {
        id: "lorem-ipsum",
        name: "Lorem Ipsum",
        description:
            "Inserts three paragraphs of classic placeholder text at the caret position — and when no editor is open, the host lands the text in a fresh untitled draft, so the plugin never needs a pre-opened file.",
        permissions: ["commands", "editor.insertText"],
        commands: ["Insert 3 lorem paragraphs"],
    },
    {
        id: "todo-comments",
        name: "TODO Comments",
        description: "Scans the active document and notifies how many TODO and FIXME markers it contains.",
        permissions: ["commands", "notify", "editor.insertText"],
        commands: ["Scan for TODO/FIXME"],
    },
    {
        id: "markdown-table-formatter",
        name: "Markdown Table Formatter",
        description: "Rebuilds the simple pipe table in the selection with aligned columns and a clean separator row.",
        permissions: ["commands", "notify", "editor.insertText"],
        commands: ["Format pipe table in selection"],
    },
    {
        id: "selection-length",
        name: "Selection Length",
        description: "A status-bar item with the live character count of the current editor selection.",
        permissions: ["statusbar", "editor.insertText"],
        commands: ["Measure selection now"],
    },
    {
        id: "word-frequency",
        name: "Word Frequency",
        description: "Notifies the top-5 most frequent words of the current editor selection.",
        permissions: ["commands", "notify", "editor.insertText"],
        commands: ["Top-5 words in selection"],
    },
    {
        id: "bracket-counter",
        name: "Bracket Counter",
        description: "Walks the active document and notifies whether the (), [] and {} brackets balance.",
        permissions: ["commands", "notify", "editor.insertText"],
        commands: ["Check bracket balance"],
    },
    {
        id: "hex-color-preview",
        name: "Hex Color Preview",
        description:
            "A status-bar item that shows the last #hex color found in the active document, refreshed every two seconds.",
        permissions: ["statusbar", "editor.insertText"],
        commands: ["Scan for hex colors"],
    },
    {
        id: "ascii-header",
        name: "ASCII Header",
        description: "Wraps the current selection in a classic +/- ASCII banner and inserts it at the caret.",
        permissions: ["commands", "notify", "editor.insertText"],
        commands: ["Wrap selection in an ASCII banner"],
    },
    {
        id: "pomodoro-nudge",
        name: "Pomodoro Nudge",
        description:
            "Notifies a break reminder every 25 minutes while the extension runs. Terminating the worker stops the timer.",
        permissions: ["commands", "notify"],
        commands: ["Preview the break nudge", "Show focus session length"],
    },
];

/** A complete, correct first manifest — the real schema from the registry and the plugin guide. */
const FIRST_PLUGIN_MANIFEST = `{
  "id": "my-greeter",
  "name": "My Greeter",
  "description": "My first Praxam plugin — greets me and drops a comment at the cursor.",
  "author": "you",
  "permissions": ["commands", "notify", "editor.insertText"],
  "contributions": {
    "commands": [
      {"id": "greet", "title": "Greet me"}
    ]
  },
  "code": "praxam.registerCommand('greet', 'Greet me', async function () { var editorOpen = await praxam.hasActiveEditor(); await praxam.notify('Hello from my first plugin.', 'My Greeter'); if (editorOpen) { await praxam.insertText('# hello from my first plugin\\n'); } });"
}`;

/** The FAQ — rendered as native details/summary items AND as JSON-LD below. */
const FAQ_ITEMS = [
    {
        "@type": "Question",
        name: "How do I install a plugin?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "Open Extensions, Installed Plugins, and either click Install from file… to pick a .json manifest or paste the manifest JSON into the box. The manifest is validated first — shape, id collisions, the permission whitelist, size caps — and nothing is stored or executed before the check passes. Once it does, the plugin is persisted, enabled and started in its sandboxed worker immediately; installing an id you already have replaces it.",
        },
    },
    {
        "@type": "Question",
        name: "What can a plugin do without permissions?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "Nothing that touches the IDE — every praxam bridge call is permission-checked against the manifest, so an empty permissions array means no host calls at all. What still works are declarative contributions: snippets live in the manifest itself, so a snippets-only plugin ships with an empty permissions list.",
        },
    },
    {
        "@type": "Question",
        name: "Where do plugins store data?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "With the storage permission, in a per-plugin JSON bag under a namespaced localStorage key, capped at 64 KB. Uninstalling a plugin stops its worker, removes the manifest and purges the bag.",
        },
    },
];

/* ── The page ─────────────────────────────────────────────────────── */

export default function ExtensionsPage() {
    return (
        <SiteShell active="/extensions">
            {/* ── Hero: the promise ───────────────────────────────── */}
            <section aria-label="The Praxam plugin system" className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Puzzle className="size-3.5" aria-hidden="true"/>
                        JSON manifests, permission-scoped, worker-sandboxed
                    </span>
                    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">A plugin system you can read in one sitting</h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        A Praxam plugin is one JSON manifest: an id, a name, a short permission list and the
                        JavaScript its worker runs. Install it from a pasted file or one click from the
                        examples gallery — and because the built-ins ship under the same system, your first
                        plugin can start as a copy of a working one.
                    </p>
                    <div className="mt-6 flex flex-wrap items-center gap-3">
                        <Link
                            href="/ide/"
                            aria-label="Open the IDE and try the Extensions menu"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            Open the IDE
                        </Link>
                        <a
                            href="#write"
                            aria-label="Jump to the write-your-first-plugin guide"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            Write your first plugin
                        </a>
                    </div>
                </div>
            </section>

            {/* ── The permission model ────────────────────────────── */}
            <section id="permission-model" aria-label="The permission model" className="scroll-mt-20 border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <ShieldCheck className="size-3.5" aria-hidden="true"/>
                        Every host call is checked against the manifest
                    </span>
                    <h2 className="mt-3 text-2xl font-bold tracking-tight">The permission model</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        The manifest&apos;s permissions array is the whole security story, enforced host-side
                        on every remote call — a worker can never reach a capability its manifest does not
                        declare.
                    </p>
                    {/* The permission table — names wrap, so it never overflows. */}
                    <div className="mt-6 overflow-hidden rounded-2xl border border-border/60 bg-card">
                        <table className="w-full border-collapse text-left">
                            <caption className="sr-only">Plugin permissions and what each one grants</caption>
                            <thead>
                                <tr className="border-b border-border/60 bg-muted/40">
                                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        Permission
                                    </th>
                                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        What it grants
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {PERMISSION_MODEL.map((permission) => (
                                    <tr key={permission.name} className="border-b border-border/40 last:border-b-0">
                                        <td className="break-all px-4 py-2.5 align-top font-mono text-[12px]">
                                            {permission.name}
                                        </td>
                                        <td className="px-4 py-2.5 align-top text-[13px] leading-relaxed text-muted-foreground">
                                            {permission.grants}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            {/* ── The example plugins ─────────────────────────────── */}
            <section id="examples" aria-label="The example plugins" className="scroll-mt-20 border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Sparkles className="size-3.5" aria-hidden="true"/>
                        Twelve installable examples
                    </span>
                    <h2 className="mt-3 text-2xl font-bold tracking-tight">The example plugins</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Working manifests from the registry — every card lists the real permissions it asks
                        for and the commands it contributes. In the app&apos;s Examples gallery each card&apos;s
                        button flips from Install to Uninstall with the state.
                    </p>
                    {/* The 12-card grid. */}
                    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {EXAMPLE_PLUGINS.map((plugin) => (
                            <div key={plugin.id} id={plugin.id} className="flex flex-col gap-3 scroll-mt-20 rounded-2xl border border-border/60 bg-card p-5">
                                {/* Name + machine id. */}
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="text-[15px] font-semibold">{plugin.name}</h3>
                                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                                        {plugin.id}
                                    </code>
                                </div>
                                {/* The registry's own description. */}
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{plugin.description}</p>
                                {/* Permission badges. */}
                                <div className="flex flex-wrap gap-1.5" aria-label={`Permissions ${plugin.name} asks for`}>
                                    {plugin.permissions.map((permission) => (
                                        <span
                                            key={permission}
                                            className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                                        >
                                            {permission}
                                        </span>
                                    ))}
                                </div>
                                {/* The contributed commands. */}
                                <div className="flex flex-col gap-1.5 border-t border-border/40 pt-2.5">
                                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        Commands
                                    </span>
                                    <ul className="flex flex-col gap-1">
                                        {plugin.commands.map((command) => (
                                            <li key={command} className="flex items-center gap-1.5 text-[13px]">
                                                <Play className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                                {command}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── Write your first plugin ─────────────────────────── */}
            <section id="write" aria-label="Write your first plugin" className="scroll-mt-20 border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Braces className="size-3.5" aria-hidden="true"/>
                        One file, four steps
                    </span>
                    <h2 className="mt-3 text-2xl font-bold tracking-tight">Write your first plugin</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        This manifest is complete and correct — install it as-is and the Greet me command
                        works. Then edit it into your own.
                    </p>
                    <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                        {/* The four steps. */}
                        <div className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5">
                            <ol className="list-outside list-decimal space-y-3 pl-5 text-[13px] leading-relaxed text-muted-foreground">
                                <li>
                                    <strong className="font-semibold text-foreground">Write the manifest</strong> — a
                                    single JSON file, exactly like the complete example shown here. Pick your
                                    own id (2 to 64 characters of letters, digits, dots, dashes or
                                    underscores); ids that collide with a built-in are rejected.
                                </li>
                                <li>
                                    <strong className="font-semibold text-foreground">Install it</strong> through
                                    Extensions → Installed Plugins: Install from file… to pick the .json, or
                                    paste the JSON into the box and click Install pasted manifest. The
                                    manifest is validated before anything is stored or executed, then starts
                                    in its sandboxed worker the moment the install lands.
                                </li>
                                <li>
                                    <strong className="font-semibold text-foreground">Run the command</strong> from
                                    the Extensions menu — below the divider it lists your installed plugins
                                    live, one item per contributed command, and clicking one runs it right
                                    there.
                                </li>
                                <li>
                                    <strong className="font-semibold text-foreground">Watch the insert land</strong>:
                                    editor.insertText inserts at the caret of the active editor — any text
                                    file counts (py, txt, c, md, even an unsaved draft), and with nothing open
                                    the host seeds a fresh untitled draft with the text.
                                </li>
                            </ol>
                        </div>
                        {/* The complete manifest example. */}
                        <pre className="overflow-x-auto rounded-2xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed">
                            {FIRST_PLUGIN_MANIFEST}
                        </pre>
                    </div>
                    {/* The sandbox closing note. */}
                    <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5 sm:flex-row sm:items-start">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600/10 text-emerald-600 dark:text-emerald-400" aria-hidden="true">
                            <Lock className="size-4.5"/>
                        </span>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            <strong className="font-semibold text-foreground">The sandbox:</strong> plugins run in
                            a worker sandbox with no direct page access — no DOM, no file access, no network.
                            They talk to the IDE only through the permission-gated praxam.* bridge: every call
                            is checked against the manifest before the host acts, and a failing plugin is
                            logged and stopped without taking the IDE down.
                        </p>
                    </div>
                </div>
            </section>

            {/* ── Learn it inside the Extensions center ────────────── */}
            <section aria-label="Learning tools in the Extensions center" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Learn it inside the Extensions center</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        The Extensions menu orders its destinations like the plugin lifecycle — learn and QA
                        last, right where the running plugins live.
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-3">
                        {/* The Plugin Tutor. */}
                        <div className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                            <GraduationCap className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            <h3 className="text-[15px] font-semibold">Plugin Tutor</h3>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                                A 7-step in-app walkthrough: what a plugin is, the manifest fields, the
                                permissions, the praxam.* API with code samples, installing, verifying and
                                live testing.
                            </p>
                        </div>
                        {/* Verify Plugin. */}
                        <div className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                            <ShieldCheck className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            <h3 className="text-[15px] font-semibold">Verify Plugin</h3>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                                Paste or pick a manifest and get the per-check validation report — shape,
                                permission whitelist, id collisions, size caps — without installing anything.
                            </p>
                        </div>
                        {/* Test Plugin I/O. */}
                        <div className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                            <FlaskConical className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            <h3 className="text-[15px] font-semibold">Test Plugin I/O</h3>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                                A live sandbox console with a test document and a selection override: run a
                                plugin&apos;s commands and watch its notifications, status-bar items, logs and
                                storage as they happen.
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── FAQ + closing CTA ───────────────────────────────── */}
            <section aria-label="Extensions FAQ and next steps" className="bg-muted/30">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Plugin questions, answered</h2>
                    {/* Native details/summary accordions — no client JS needed. */}
                    <div className="mt-6 flex flex-col gap-3">
                        {FAQ_ITEMS.map((faq) => (
                            <details key={faq.name} className="group rounded-2xl border border-border/60 bg-card p-4">
                                <summary
                                    className="flex cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-semibold [&::-webkit-details-marker]:hidden"
                                    aria-label={`Frequently asked question: ${faq.name}`}
                                >
                                    {faq.name}
                                    <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true"/>
                                </summary>
                                <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
                                    {faq.acceptedAnswer.text}
                                </p>
                            </details>
                        ))}
                    </div>
                    {/* The closing CTA. */}
                    <div className="mt-10 flex flex-col items-center gap-4 text-center">
                        <h3 className="text-xl font-bold tracking-tight">The gallery is already open</h3>
                        <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                            Open the IDE, choose Extensions and install an example — or paste the manifest
                            above and watch your own command appear in the menu.
                        </p>
                        <div className="flex flex-wrap justify-center gap-3">
                            <Link
                                href="/ide/"
                                aria-label="Open the IDE and open the Extensions menu"
                                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                            >
                                Open the IDE
                            </Link>
                            <Link
                                href="/download"
                                aria-label="Get the desktop app with the same Extensions menu"
                                className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                            >
                                Get the desktop app
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── Structured data: the extensions FAQ ─────────────── */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "FAQPage",
                        mainEntity: FAQ_ITEMS,
                    }),
                }}
            />
        </SiteShell>
    );
}
