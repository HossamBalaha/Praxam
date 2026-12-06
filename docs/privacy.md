# Privacy (Local-First)

```{admonition} TL;DR
:class: tip
The plain-language data map of a localhost-first tool: what stays on your machine (project folders, editor buffers, settings, run outputs, terminal sessions, collaboration payloads, plugin storage, AI keys) and the four opt-in paths that can ever leave — AI calls to the provider you configured, the update check, collaboration sessions, and images you point an AI vision feature at. No telemetry, no accounts, no crash reporting, and deletion is entirely yours (browser storage, ordinary files on disk, swept temp directories). Read it to answer "what leaves my machine, and how do I switch it off?".
```

Praxam is a localhost-first, single-user tool: the server sits next to your folders, the projects are real directories on your disk, and the per-browser state lives in storage on your machine. Local-first is a design decision, not a slogan — this page lists, honestly and in plain language, what stays local and what can ever leave. Every item below is verifiable in the repository; the legal terms live in the repository's [`DISCLAIMER.md`](https://github.com/HossamBalaha/Praxam/blob/main/DISCLAIMER.md), and the security boundaries in [Security](SECURITY.md).

## What stays on your machine

- **Your project folders and every file.** Projects are real directories on your disk — nothing is uploaded; the Explorer simply lists them.
- **Your editor buffers and undo history.** Tabs, split panes, dirty buffers and layout geometry survive reloads through session restore, and the undo history lives right there with your editing session. Nothing is synced.
- **Your settings, snippets and local history.** Settings live in browser localStorage under `praxam.*` keys, snippets in `~/.praxam-snippets.json`, history snapshots in per-project snapshot directories on disk.
- **Every script run and its output.** stdout, stderr and cached results stay in browser storage; figures, tables and variables land in per-run temp directories on the machine.
- **The terminal sessions.** Real shell and Python sessions with capped backlogs and a 30-minute TTL, held in the server's memory on your machine.
- **Collaboration payloads.** Buffer edits and terminal output travel AES-GCM encrypted between participants — the relay only ever forwards ciphertext.
- **Plugin storage.** Per-plugin JSON bags in your browser, capped at 64 KB and namespaced by plugin id.
- **Your AI provider configuration and keys.** Kept in your browser — or in the optional server keyring (`~/.praxam/ai-keys.json`), where raw keys never travel back to the page.

## What can leave the machine — all optional, all opt-in

- **AI features.** Chat, completion, test generation and code review send the prompt context you trigger — and only that — to the AI provider **you** configured (Ollama, LM Studio, vLLM, llama.cpp or any OpenAI-compatible endpoint), using **your** key. With no provider configured, nothing is sent and the feature says so.
- **The update check.** A read-only query to the public GitHub Releases API through the app's local server proxy, to notice newer versions. Only the repository name is sent — no usage data, no code, no identifiers. The cadence is configurable in Settings → Advanced: startup, daily, weekly, or off entirely (see [Update Checks](guide/updates.md)).
- **Collaboration.** If you host or join a session, your editor activity is relayed to the room's participants: cursors, selections and presence as lightweight frames, buffer edits and terminal output as AES-GCM-encrypted payloads. A session only exists because you started one, and the hosting scope is a setting (see [Collaboration](guide/collaboration.md)).
- **Images you point an AI vision feature at.** The only images that can leave are the ones you explicitly ask an AI vision feature to look at — sent to the provider you configured, like every other AI call.

AI calls leave through the app's own server routes — the page itself is pinned same-origin by the Content-Security-Policy, and your key is never sent anywhere except the provider you configured it for.

## No telemetry

No analytics. No tracking pixels. No crash reporting. No accounts. The server never receives anything about you beyond the HTTP requests the app itself makes — and there is no Praxam backend to phone home to. The only automatic outbound call a default install makes is the update check above, and it can be switched off.

## Your data, your deletion

Everything local lives in browser storage or your own folders — clear it from Settings or from your disk directly:

- **Browser storage.** Settings, sessions, run history, the output cache and AI provider configs sit in localStorage under `praxam.*` keys — the app's Settings carries clear buttons for the output cache and the run history, and the rest clears with the browser.
- **Your disk.** Project folders, the snippets file (`~/.praxam-snippets.json`), the optional AI keyring (`~/.praxam/`) and local-history snapshots are ordinary files — delete them like any others.
- **Temp directories.** Per-run artifacts (figures, table and variable captures) live in per-run temp directories that are swept automatically after 24 hours.

There is no export request to file and no retention window to argue about: if it is gone from your browser and your disk, it is gone.

## The local-first design, in closing

The whole tool is built so the interesting work happens next to your folders: runs execute locally, state lives in your browser and on your disk, and the only network calls are the ones you configured. That is what local-first means here. The companion pages tell the rest of the story — [Architecture & Safety](safety.md) for how runs are fenced instead of uploaded, and [Security](SECURITY.md) for every boundary and limit.
