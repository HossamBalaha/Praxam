# Privacy (Local-First)

```{admonition} TL;DR
:class: tip
The plain-language data map of a localhost-first tool: what stays on your machine (project folders, editor buffers, settings, run outputs, terminal sessions, collaboration payloads, plugin storage, AI keys) and the four opt-in paths that can ever leave — AI calls to the provider you configured, the update check, collaboration sessions, and images you point an AI vision feature at. No telemetry, no accounts, no crash reporting, and deletion is entirely yours (browser storage, ordinary files on disk, swept temp directories). Read it to answer "what leaves my machine, and how do I switch it off?".
```

Praxam is a localhost-first, single-user tool: the server sits next to your folders, the projects are real directories
on your disk, and the per-browser state lives in storage on your machine. Local-first is a design decision, not a
slogan — this page lists, honestly and in plain language, what stays local and what can ever leave. Every item below is
verifiable in the repository; the legal terms live in the repository's [
`DISCLAIMER.md`](https://github.com/HossamBalaha/Praxam/blob/main/DISCLAIMER.md), and the security boundaries
in [Security](security.md).

## What stays on your machine

| Data                                 | Where it lives                                                                                    | Notes                                                                                                                            |
|--------------------------------------|---------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------|
| Your project folders and every file  | Real directories on your disk                                                                     | Nothing is uploaded — the Explorer simply lists them.                                                                            |
| Editor buffers and undo history      | Browser storage + the per-tab state                                                               | Tabs, split panes, dirty buffers and layout geometry survive reloads through session restore; nothing is synced.                 |
| Settings, snippets and local history | `localStorage` under `praxam.*` keys, `~/.praxam-snippets.json`, per-project snapshot directories | All ordinary local storage you can inspect and clear.                                                                            |
| Every script run and its output      | Browser storage + per-run temp directories                                                        | stdout, stderr and cached results stay local; figures, tables and variables land in per-run temp directories (swept after 24 h). |
| Terminal sessions                    | The server's memory on your machine                                                               | Real shell and Python sessions with capped backlogs (200,000 chars) and a 30-minute TTL.                                         |
| Collaboration payloads               | AES-GCM encrypted in transit                                                                      | Buffer edits and terminal output travel encrypted between participants — the relay only ever forwards ciphertext.                |
| Plugin storage                       | Per-plugin JSON bags in your browser                                                              | Capped at 64 KB and namespaced by plugin id.                                                                                     |
| AI provider configuration and keys   | Your browser — or the optional server keyring `~/.praxam/ai-keys.json`                            | Raw keys never travel back to the page.                                                                                          |

## What can leave the machine — all optional, all opt-in

| Path                   | What is sent                                                                                                           | Who receives it                                                                                                               | How to switch it off                                             |
|------------------------|------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------|
| **AI features**        | The prompt context you trigger — and only that                                                                         | The AI provider **you** configured (Ollama, LM Studio, vLLM, llama.cpp or any OpenAI-compatible endpoint), using **your** key | No provider configured → nothing is sent and the feature says so |
| **The update check**   | The repository name only — no usage data, no code, no identifiers                                                      | The public GitHub Releases API, through the app's local server proxy                                                          | Settings → Advanced: startup, daily, weekly or never             |
| **Collaboration**      | Cursors, selections and presence as lightweight frames; buffer edits and terminal output as AES-GCM-encrypted payloads | The room's participants — a session only exists because you started one                                                       | Don't host or join a session; the hosting scope is a setting     |
| **AI vision features** | Only the images you explicitly point them at                                                                           | The provider you configured, like every other AI call                                                                         | Don't trigger the feature                                        |

AI calls leave through the app's own server routes — the page itself is pinned same-origin by the
Content-Security-Policy, and your key is never sent anywhere except the provider you configured it for.

```mermaid
flowchart LR
    subgraph MACHINE["Your machine (localhost-first)"]
        BROWSER["Browser<br/>settings · buffers · runs · AI keys"]
        SERVER["Local server<br/>next to your folders"]
        FOLDERS["Project folders<br/>real directories on disk"]
        BROWSER <--> SERVER
        SERVER <--> FOLDERS
    end
    subgraph OPTIN["Opt-in, off by default"]
        AI["Your AI provider<br/>chat · completion · review"]
        GH["GitHub Releases API<br/>update check"]
        ROOM["Collaboration room<br/>AES-GCM relay"]
    end
    SERVER -.->|only when you trigger an AI feature| AI
    SERVER -.->|repository name only| GH
    SERVER <-.->|encrypted frames, only in a session you started| ROOM
```

The dotted lines are the complete list of outbound paths: configure none of them and Praxam makes no outbound call
except the update check, which is itself a setting.

## No telemetry

No analytics. No tracking pixels. No crash reporting. No accounts. The server never receives anything about you beyond
the HTTP requests the app itself makes — and there is no Praxam backend to phone home to. The only automatic outbound
call a default install makes is the update check above, and it can be switched off.

## Your data, your deletion

Everything local lives in browser storage or your own folders — clear it from Settings or from your disk directly:

| Where            | What sits there                                                                                                                    | How to delete it                                                                                                     |
|------------------|------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------|
| Browser storage  | Settings, sessions, run history, the output cache and AI provider configs (`praxam.*` keys)                                        | The app's Settings carries clear buttons for the output cache and the run history; the rest clears with the browser. |
| Your disk        | Project folders, the snippets file (`~/.praxam-snippets.json`), the optional AI keyring (`~/.praxam/`) and local-history snapshots | Ordinary files — delete them like any others.                                                                        |
| Temp directories | Per-run artifacts (figures, table and variable captures)                                                                           | Swept automatically after 24 hours.                                                                                  |

There is no export request to file and no retention window to argue about: if it is gone from your browser and your
disk, it is gone.

## The local-first design, in closing

The whole tool is built so the interesting work happens next to your folders: runs execute locally, state lives in your
browser and on your disk, and the only network calls are the ones you configured. That is what local-first means here.
The companion pages tell the rest of the story — [Architecture & Safety](safety.md) for how runs are fenced instead of
uploaded, and [Security](security.md) for every boundary and limit.
