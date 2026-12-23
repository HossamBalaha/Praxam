# Plugins

```{admonition} TL;DR
:class: tip
The complete plugin system: a JSON manifest whose code is injected into a sandboxed Web Worker with no DOM, no file access and no network, reachable only through permission-checked praxam.* RPC calls. It covers the six permissions and the validation gate, installing/replacing/uninstalling, what plugins can contribute (commands, status-bar chips, snippets, editor inserts, storage), the Extensions menu with its example gallery and the Test Plugin I/O sandbox, a working first manifest to paste, and the one-click snippet-to-extension promoter.
```

Praxam ships a plugin system modeled on the classic extension-host shape: you install a small
manifest, and its code is automatically injected into the working process — sandboxed, permission-scoped and instantly
contributing to the UI. The manager lives under the top-level **Extensions → Manage Extensions**.

## How the injection works

A plugin is a single JSON manifest that declares who it is, what it may touch, and the JavaScript its worker runs:

```json
{
  "id": "my-clock-plugin",
  "name": "My Clock Plugin",
  "description": "A status-bar clock — edit this template into your own plugin.",
  "author": "you",
  "permissions": ["statusbar"],
  "contributions": {
    "statusBar": [{"id": "clock", "text": "--:--", "tooltip": "The current time"}]
  },
  "code": "function tick() { var d = new Date(); praxam.registerStatusBar('clock', pad(d.getHours()) + ':' + pad(d.getMinutes()), 'The current time').catch(function() {}); } tick(); setInterval(tick, 1000);"
}
```

When you install it, four things happen in order: the manifest is **validated** (shape, id, permissions, size caps —
nothing is stored or executed before the check passes); it is **persisted** in your browser's localStorage as an
installed plugin; it is **enabled** on the shared enabled-map (so a disabled plugin stays disabled across reloads); and
its `code` is immediately **injected into the working process** — a classic Web Worker created from a Blob URL, with a
tiny RPC bridge between the worker and the host. The moment the worker boots, its contributions go live: commands appear
with run buttons, status-bar chips render in the footer, snippets join the insert menu, and editor actions (with the
`editor.insertText` permission) can insert text at the cursor.

```mermaid
flowchart TD
    INSTALL["Install / paste a manifest"] --> VALIDATE{"Validation gate<br/>shape · id · permissions · size caps"}
    VALIDATE -->|fails| REJECT["Rejected with the reason<br/>nothing stored, nothing executed"]
    VALIDATE -->|passes| PERSIST["Persisted to localStorage<br/>(installed plugins)"]
    PERSIST --> ENABLED{"Enabled on the enabled-map?<br/>(disabled plugins stay disabled across reloads)"}
    ENABLED -->|no| DORMANT["Dormant — nothing runs"]
    ENABLED -->|yes| INJECT["Code injected into a Web Worker<br/>Blob URL · no DOM · no fs · no network"]
    INJECT --> BRIDGE["praxam.* RPC bridge<br/>every call permission-checked host-side"]
    BRIDGE --> CONTRIB["Contributions go live<br/>commands · status-bar chips · snippets · editor inserts"]
    CONTRIB --> RELOAD{{"Reload the app"}}
    RELOAD -->|"re-reads the installed list + enabled map"| ENABLED
```

The worker sandbox is the outer boundary and the permission gate is the inner one: even a running plugin only ever
reaches what its manifest declared, through the checked bridge.

## The permission model

The manifest's `permissions` array is the whole security story, and it is enforced host-side on EVERY remote call — a
worker can never reach a capability its manifest does not declare:

| Permission          | Grants                                                                                                            |
|---------------------|-------------------------------------------------------------------------------------------------------------------|
| `commands`          | Register and run commands (buttons in the Extensions panel).                                                      |
| `statusbar`         | Register status-bar items (rendered in the IDE footer).                                                           |
| `notify`            | Push notifications into the panel's queue.                                                                        |
| `clipboard`         | Declared but reserved (no RPC uses it yet).                                                                       |
| `editor.insertText` | The single editor permission — it covers `insertText`, `hasActiveEditor`, `getDocument` and `getSelection` reads. |
| `storage`           | A per-plugin JSON bag (capped at 64 KB, namespaced per plugin id).                                                |

The worker itself has no DOM, no file access and no network — it talks to the host only through the `praxam.*` RPC
bridge, and every bridge call is checked against `FN_PERMISSIONS` before the host acts. A failing plugin is logged and
its card shows the stopped state; it can never take the IDE down with it.

## Installing, replacing and uninstalling

The Extensions center's tabs follow the plugin lifecycle — **Manage** (what extensions are + the built-ins) →
**Examples** (the gallery you install from) → **Installed** (what you have: run, uninstall) → **Tutor → Verify → Test
I/O** (learn and QA last); the Extensions menu lists its six destinations in the same order:

| Destination      | What it is for                                                        |
|------------------|-----------------------------------------------------------------------|
| **Manage**       | What extensions are, and the built-in extensions                      |
| **Examples**     | The installable example gallery (12 one-click plugins)                |
| **Installed**    | Your own plugins — install box, run, uninstall, live count badge      |
| **Tutor**        | The 7-step guided walkthrough of the plugin model                     |
| **Verify**       | Per-check manifest validation without installing                     |
| **Test I/O**     | A live sandbox console with a test document and selection override     |

Install through the
**Installed** tab's install box, or one-click from the **Examples** gallery — a gallery card's button flips to
**Uninstall** the moment its plugin is installed (and back to *Install example* after uninstalling), so the card always
states the truth:

- **Install from file…** — pick a `.json` manifest anywhere on disk.
- **Install pasted manifest** — paste the JSON into the box and click (invalid JSON is reported inline, never guessed
  at).
- **Use template** — prefills the paste box with a minimal, working status-bar clock you can edit.
- **Uninstall** (on each installed card) — stops the worker, removes the manifest and purges its storage bag.

Installing a plugin whose `id` matches one you already have **replaces** it: the old worker is stopped first, the new
manifest is saved, and the new version starts immediately. Ids that collide with a built-in extension (`word-count`,
`hello-praxam`, `selection-stats`, `timestamp-statusbar`, `snippet-pack-basics`) are rejected — pick your own id.

## What a plugin can contribute

- `contributions.commands` — buttons in the Extensions panel that call back into the worker
  (`praxam.onCommand(id, handler)` inside the code).
- `contributions.statusBar` — chips in the IDE footer (up to four render at once; the rest live in the panel preview).
- `contributions.snippets` — declarative insert-block entries with a `language` hint.
- `editor.insertText` — insert text into the active editor from a command handler. ANY text surface counts as "the
  editor": Python files, every editable text kind (txt, c, md, html, sql, …) and even an unsaved draft tab — and
  `praxam.hasActiveEditor()` answers before you insert, so a plugin can skip the insert (Say hello just greets) when
  nothing is open. An insert that finds no text surface at all does not fail: the page's watchdog seeds a fresh
  **untitled draft** with the text (Save As writes it to disk), so insert-only plugins like Lorem Ipsum work even on a
  blank IDE.
- `storage` — persist small state (settings, counters) per plugin.

## Limits and validation

The validation gate rejects before anything runs: ids must be 2–64 characters of letters, digits, dots, dashes or
underscores; names, descriptions and authors are capped at 400 characters; every permission must be one of the six known
values; the `code` source is capped at 128 KB per plugin and the whole installed list at 512 KB; contribution lists must
be arrays of objects; and `themes` are declared-only, so installed plugins cannot ship them. All of these branches are
unit-tested in `src/lib/__tests__/extensions-plugins.test.ts`.

## The Extensions menu

Plugins have their own top-level **Extensions** menu — it sits between Tools and Git on the menu bar — with six
destinations (ordered like the tabs):

- **Manage Extensions** — the manager panel itself: the built-ins, enable/disable, run their commands.
- **Examples Gallery** — 12 installable example plugins; one click each installs a working example straight from the
  gallery (the card's button then reads Uninstall until you remove it).
- **Installed Plugins** — your own manifests: the install box, the cards, enable/disable, run commands, uninstall.
- **Plugin Tutor** — a 7-step in-app walkthrough of the plugin system.
- **Verify Plugin** — paste or pick a manifest and get the detailed per-check validation report (shape, permission
  whitelist, id collisions, size caps) WITHOUT installing anything.
- **Test Plugin I/O** — a live sandbox console: a test document with a selection override, run the plugin's commands and
  watch its notifications, status-bar items, logs and storage as they happen.

Below a divider, the menu lists your **installed plugins live** — one item per contributed command, and clicking one
RUNS it right there (Lorem Ipsum inserts its three paragraphs at the caret; the statusbar clock ticks; a disabled plugin
stays visible but inert with an explaining tooltip, and a plugin without commands deep-links to its Installed card).
That section is the answer to *"I installed a plugin — what do I do with it now?"*: no dialog, no tab hunt, one click.
Insert-happy builtins ask `praxam.hasActiveEditor()` first, so Say hello greets without ever nagging about a missing
editor; insert-only plugins simply insert — the open editor takes the text at the caret, and with nothing open the host
lands it in a fresh untitled draft.

Two registry additions power the console: every extension gets a **per-extension log ring buffer** (its most recent log
lines, surfaced by Test Plugin I/O), and a **test-mode document override** so test commands run against the test
document instead of your open files.

## Where the code lives

The registry (`src/lib/extensions-registry.ts`) owns the host side — the running workers, the permission policy, the
subscribe store the panel and the footer chips read, and the install/uninstall lifecycle. The worker runtime
(`src/lib/extensions-worker.ts`) builds the sandboxed source (an IIFE with the RPC runtime plus your code) and documents
the wire protocol. The five built-in extensions under the same system double as living examples — read their manifests
in the registry for idiomatic worker-side code.

## The example plugin gallery

The project website's extensions page shows a browsable gallery of twelve plugin manifests, and the in-IDE
**Extensions → Examples Gallery** installs its examples with one click per card (the card's button flips to
**Uninstall** the moment its plugin is installed). The table lists the twelve the website gallery shows — names,
behavior, permissions and command titles verbatim from the registry (`src/lib/extensions-registry.ts`). The first two
are the built-ins (they ship with the IDE under the same system and double as living examples); the other ten are
one-click gallery installs:

| Plugin                     | What it does                                                                                                                                                                                   | Permissions                               | Command                                             |
|----------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------|-----------------------------------------------------|
| `hello-praxam`             | Greets you through a notification and, when a text editor is open, also inserts a comment into it at the cursor                                                                                | `commands`, `notify`, `editor.insertText` | Say hello                                           |
| `word-count`               | Status-bar item with the live word and character count of the active file, polled from the host every two seconds                                                                              | `statusbar`, `editor.insertText`          | Count words now                                     |
| `timestamp-inserter`       | Inserts the current UTC timestamp in ISO 8601 format at the caret position                                                                                                                     | `commands`, `notify`, `editor.insertText` | Insert ISO timestamp                                |
| `lorem-ipsum`              | Inserts three paragraphs of classic placeholder text at the caret — and when no editor is open, the host lands the text in a fresh untitled draft, so the plugin never needs a pre-opened file | `commands`, `editor.insertText`           | Insert 3 lorem paragraphs                           |
| `todo-comments`            | Scans the active document and notifies how many TODO and FIXME markers it contains                                                                                                             | `commands`, `notify`, `editor.insertText` | Scan for TODO/FIXME                                 |
| `markdown-table-formatter` | Rebuilds the simple pipe table in the selection with aligned columns and a clean separator row                                                                                                 | `commands`, `notify`, `editor.insertText` | Format pipe table in selection                      |
| `selection-length`         | A status-bar item with the live character count of the current editor selection                                                                                                                | `statusbar`, `editor.insertText`          | Measure selection now                               |
| `word-frequency`           | Notifies the top-5 most frequent words of the current editor selection                                                                                                                         | `commands`, `notify`, `editor.insertText` | Top-5 words in selection                            |
| `bracket-counter`          | Walks the active document and notifies whether the (), [] and {} brackets balance                                                                                                              | `commands`, `notify`, `editor.insertText` | Check bracket balance                               |
| `hex-color-preview`        | A status-bar item that shows the last #hex color found in the active document, refreshed every two seconds                                                                                     | `statusbar`, `editor.insertText`          | Scan for hex colors                                 |
| `ascii-header`             | Wraps the current selection in a classic +/- ASCII banner and inserts it at the caret                                                                                                          | `commands`, `notify`, `editor.insertText` | Wrap selection in an ASCII banner                   |
| `pomodoro-nudge`           | Notifies a break reminder every 25 minutes while the extension runs; terminating the worker stops the timer                                                                                    | `commands`, `notify`                      | Preview the break nudge · Show focus session length |

The in-IDE gallery's dozen covers the same examples plus two more of its own: **Snippet Pack: Markdown** (three
declarative Markdown snippets — a table skeleton, a task list and a code fence — with an empty permissions array,
because snippets live in the manifest itself) and **Line Ends Report** (notifies the CRLF/LF/lone-CR mix of the active
document).

## Write your first plugin

Here is a complete, working first manifest — the real schema in one file: an `id`, a `name`, a short `description`, the
`permissions` the code needs, the contributed `commands`, and the `code` string the worker runs:

```json
{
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
  "code": "praxam.registerCommand('greet', 'Greet me', async function () { var editorOpen = await praxam.hasActiveEditor(); await praxam.notify('Hello from my first plugin.', 'My Greeter'); if (editorOpen) { await praxam.insertText('# hello from my first plugin'); } });"
}
```

What each piece does:

- **`id`, `name`, `description`** — who the plugin is. The id must be 2–64 characters of letters, digits, dots, dashes
  or underscores, and must not collide with a built-in.
- **`permissions`** — the whole security story. This manifest asks for `commands` (registering *Greet me*), `notify`
  (the greeting) and `editor.insertText` (the insert plus the `hasActiveEditor` read).
- **`contributions.commands`** — the button the Extensions panel renders.
- **`code`** — the JavaScript the worker runs: `praxam.registerCommand` wires the command, `praxam.hasActiveEditor()`
  asks before inserting, `praxam.notify` pushes the greeting and `praxam.insertText` drops the comment.

Remember the manifest is JSON first: when your code needs a newline escape or a double quote inside the `code` string,
write `\\n` or `\"` (the examples keep to single quotes to avoid the dance entirely).

To install it:

1. Open **Extensions → Installed Plugins** — the install box lives there.
2. Either click **Install from file…** and pick the `.json` you saved, or paste the JSON into the box and click
   **Install pasted manifest** (invalid JSON is reported inline, never guessed at).
3. The manifest is validated first — shape, permission whitelist, id collisions, size caps — and nothing is stored or
   executed before the check passes. Once it does, the plugin is persisted, enabled and started in its sandboxed worker
   immediately; installing an id you already have replaces it.

Run it from the **Extensions** menu: below the divider, your installed plugins are listed live with one item per
contributed command, and clicking one runs it right there (the command also sits on the plugin's card in the Installed
tab and in the Extensions panel).

```{note} insertText lands at the caret
The insert contract: `praxam.insertText` lands the text AT THE CARET of the active editor — any text surface counts (Python files, every editable text kind, even an unsaved draft tab), and with nothing open the host seeds a fresh untitled draft with the text. Ask `praxam.hasActiveEditor()` first when your plugin should behave differently with no editor open — the greeter above still greets.
```

```{tip} Try a plugin safely before it touches anything
**Extensions → Test Plugin I/O** is a live sandbox console: a test document with a selection override, so you can run the plugin's commands and watch its notifications, status-bar items, logs and storage as they happen — your open files are never touched. **Verify Plugin** gives you the per-check validation report on any manifest without installing it.
```

## The snippet-to-extension promoter

Any saved snippet can become a mini plugin with one click: open the Snippet Manager (Tools → Snippet Manager…), press
the **Puzzle** button on the snippet's row, and confirm the permission prompt. The promoter:

- builds a valid manifest from the snippet — a stable id (`snippet-<name>`), the snippet as a declarative contribution,
  and exactly **one permission: `editor.insertText`** (the host inserts the body at the caret; the snippet contribution
  itself is data, not a capability);
- installs it through the regular extensions pipeline — it appears in **Extensions ▸ Installed Plugins**, uninstalls
  like any other plugin, and a re-promote of the same snippet replaces it (same id);
- runs no logic of its own — the generated worker is a comment; the host does all the work.

The promoted plugin is the zeroth rung of the extension ladder: a useful snippet becomes a shareable, permissioned
command without writing a line of plugin code.
