# Architecture & Safety

```{admonition} TL;DR
:class: tip
How a browser tab runs 30 languages without giving the page the keys: the local execution ladder (the editor POSTs to /api/run on the local server, the interpreter is resolved, an argv-only child with shell: false is spawned, stdout/stderr stream back over SSE, and figures, tables and variables are captured), the worker sandbox (highlight worker, extension worker host, sandboxed preview iframes), and the sanitized render path that never executes what comes back. It also covers the plugin permission model, the bearer-token guard for exposed deployments, and the honest section on what is NOT sandboxed — runs execute with your user permissions, so only run code you read.
```

How does a browser tab run 30 languages without giving the page the keys? Praxam is a local-first IDE: the Next.js
server sits next to your code and the browser tab is the whole IDE. The whole point is powerful local execution without
handing the page everything — and every boundary below is a deliberate, documented decision, written from the code and
testable in the repository. The deep dive is the [architecture contract](developer/architecture.md); the threat model
and every limit are in [Security](security.md); the data story is in [Privacy](privacy.md).

## The execution ladder

What actually happens when you press Run — no cloud, no container service, just your machine doing the work:

1. **The editor calls the local API.** Pressing Run POSTs the script to the same-origin `/api/run` route served by the
   Next.js server on your machine. The server sits next to your folders — no code is uploaded anywhere.
2. **The server picks the interpreter.** Python runs through the interpreter you picked: venvs are discovered
   automatically (conda, pyenv, uv and plain venvs; see [Python Environments](guide/python-environments.md)). The other
   29 runtimes route through their detected system binaries — `node`, `Rscript`, `gcc`, `go run`, `rustc` and the
   rest — each with install hints when missing.
3. **Output streams back live.** stdout and stderr flow back over Server-Sent Events (SSE) while the script is still
   running. Every spawn is an argv array with `shell: false`, under a per-run hard timeout (60 s default, up to 600 s)
   and output caps.
4. **Results are captured, not scraped.** A per-run prelude captures matplotlib figures, DataFrame tables, a variables
   snapshot and line coverage into structured results under a per-run temp directory, swept after 24 hours. The Output
   panel renders them as tabs while the run is live.

The same picture, as the run pipeline sees it:

```mermaid
sequenceDiagram
    participant E as Editor (Run button)
    participant S as Local server /api/run
    participant I as Interpreter (argv-only, shell: false)
    participant O as Output panel (SSE)
    E->>S: POST the script (same-origin)
    S->>S: resolve interpreter (venv or detected runtime)
    S->>I: spawn argv array, per-run timeout
    loop while the child runs
        I-->>S: stdout / stderr chunks
        S-->>O: SSE stdout / stderr events
        S->>S: poll the per-run temp dir
        S-->>O: figure / table / variables / coverage events
    end
    I-->>S: exit code
    S-->>O: end event (results rendered as data, never executed)
```

All local: the run happens on your machine, with your interpreter, against your folders. The full pipeline contract —
SSE framing, timeouts, the temp-dir layout — is specified in the [architecture contract](developer/architecture.md).

## The worker sandbox

Heavy work never runs on the UI thread, and third-party code never runs on the page. Three boundaries hold that line:

- **The highlight worker.** Syntax tokenization runs in a Web Worker — a 96-entry LRU cache keyed by a full-content
  digest, with a main-thread fallback if the worker breaks — so the tab stays responsive on 20,000-line files. Heavy
  text work such as CSV parsing and diffs runs off the main thread too.
- **The extension worker host.** A plugin is a JSON manifest whose code is injected into a classic Web Worker built from
  a Blob URL. The worker has no DOM, no file access and no network; it reaches the app only through the `praxam.*` RPC
  bridge, and every bridge call is checked against the manifest's declared permissions before the host acts. A failing
  plugin is logged and shown as stopped — it can never take the IDE down with it.
- **Sandboxed preview iframes.** The HTML preview (read mode and the live edit preview) renders inside sandboxed iframe
  documents, with relative stylesheets and media rewritten through the guarded `/api/file` route. Notebook HTML output
  goes further and renders in a fully opaque origin.

## Sanitized output

Everything that returns from a run is rendered as text or sanitized structured data — never executed:

- **Terminal output is ANSI-safe.** Run output is stripped of every non-SGR escape sequence (OSC hyperlink payloads,
  cursor-mode switches, stray control bytes) before rendering, so hostile or colorized output can never corrupt the
  IDE's DOM — an e2e spec pins exactly that.
- **Tables are data, figures are images.** DataFrames render as table data and variables as grids — never as HTML
  strings. Matplotlib figures render as images served from the guarded per-run figure route, which validates the run id
  and figure name and enforces path containment before serving anything.
- **Nothing that comes back is executed.** Run output is rendered by the framework as text and structured data; it is
  never injected as code, so a script cannot reach back into the UI through its own output.
- **Previews are sanitized before render.** Markdown renders through a structured pipeline that does not execute
  embedded HTML, and exported HTML inlines SVG figures as base64 so untrusted SVG markup cannot execute.

## The permission model

An extension manifest's `permissions` array is the whole plugin security story, enforced host-side on every remote
call — a worker can never reach a capability its manifest does not declare. Five permissions grant real capabilities,
plus one reserved value:

| Permission          | What it grants                                                                                                               |
|---------------------|------------------------------------------------------------------------------------------------------------------------------|
| `commands`          | Register and run commands — the buttons a plugin contributes to the Extensions panel.                                        |
| `statusbar`         | Register status-bar items, rendered as chips in the IDE footer (up to four at once).                                         |
| `notify`            | Push notifications into the panel's queue.                                                                                   |
| `clipboard`         | Declared but reserved — no RPC uses it yet.                                                                                  |
| `editor.insertText` | The single editor permission: `insertText` at the caret, plus the `hasActiveEditor`, `getDocument` and `getSelection` reads. |
| `storage`           | A per-plugin JSON bag, capped at 64 KB and namespaced per plugin id.                                                         |

Nothing is stored or executed before validation passes: ids must be 2–64 characters of letters, digits, dots, dashes or
underscores; every permission must be a known value; the code source is capped at 128 KB per plugin and the whole
installed list at 512 KB. Every branch is unit-tested, and the in-app **Verify Plugin** tool reports the per-check
verdict on any manifest without installing it.

**The API guard, for exposed deployments.** Localhost needs no wall — but the moment the port is exposed, set
`APP_ACCESS_TOKEN` and every `/api` route except the health probe requires an `Authorization: Bearer` header
(constant-time-ish comparison, no short-circuit). Per-IP rate limiting is always on: sliding-window limits of 60/min for
the exec routes, 40/min for AI and 600/min for everything else, env-overridable. The one structural exception is the
collaboration relay: since v0.3.0, `/api/collab` is exempt from the token wall because it carries its own per-room door
password — a SHA-256 verifier the route re-checks on every request — which is what lets guests of public collaboration
links connect without the host's server-wide token.

```text
# expose the port? wall the API first
APP_ACCESS_TOKEN=<long-random-string>
```

## What is NOT sandboxed

The honest section. The runs execute with your user permissions on your machine — exactly like running
`python script.py` yourself in a terminal. That is the product's premise: local-first means the IDE can touch what you
can touch. So only run code you read. The sandboxing above protects the UI from output, and the permission model
protects the app from extensions — but nothing isolates your script from your own files. That is a deliberate,
documented trust boundary, spelled out in the repository's [Security](security.md) policy and [
`DISCLAIMER.md`](https://github.com/HossamBalaha/Praxam/blob/main/DISCLAIMER.md).
