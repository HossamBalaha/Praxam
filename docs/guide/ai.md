# AI Integration

```{admonition} TL;DR
:class: tip
How the bring-your-own-endpoint AI stack works: any OpenAI-compatible provider (OpenAI, Groq, Together, OpenRouter, Ollama, LM Studio, vLLM…), keys kept in your browser, every call proxied through the app's server-side routes. It covers provider setup, the editor actions (Explain, Improve, Generate tests, Ask, inline chat with @file mentions, optional inline completion), AI Code Review over the working-tree diff, and Agent Mode's multi-file step list. The same provider registry also powers the traceback explainer, docstring studio, hypothesis workbench and refactor palette.
```

Praxam's AI features are **bring-your-own-endpoint**: any OpenAI-compatible chat completions API works (OpenAI, Groq,
Together, OpenRouter, Ollama, LM Studio, vLLM…). Keys stay in your browser's localStorage and are proxied through the
app's server-side routes — they never reach a third party besides the provider you configure.

## Request path

Every AI feature funnels through the same server-side core: the client ships the prompt plus the selected provider to an
API route, `sanitizeProvider` (src/lib/ai.ts) reduces the provider payload to an OpenAI-compatible endpoint, and
`createChatCompletion` POSTs to the `/chat/completions` URL built by `chatCompletionsUrl` (a plain base URL gains
`/v1/chat/completions`; a base already ending in `/v1` — or a full endpoint paste — is used as-is). Chat, code review
and test generation stream Server-Sent Events back to the UI; completion returns one JSON suggestion.

Server-side caps apply to every route (AI_REQUEST_LIMITS in src/lib/ai.ts): at most 50 messages, 8,000 chars per
message, 6,000 chars of code context and a 5 MB request body, the last rejected with a 413 before parsing.

```mermaid
flowchart TD
    A1["Explain, Improve, Ask, chat, review"] --> B1["POST /api/ai-chat"]
    A2["Ghost text while typing"] --> B2["POST /api/ai-completion"]
    A3["Generate tests"] --> B3["POST /api/ai-generate-tests"]
    B1 --> C["sanitizeProvider"]
    B2 --> C
    B3 --> C
    C -->|"zai or missing"| D["400 setup guidance"]
    C -->|"openai"| E["createChatCompletion"]
    E --> F["chatCompletionsUrl builds endpoint"]
    F --> G["Provider /chat/completions"]
    G --> H1["SSE data events + DONE"]
    G --> H2["JSON choices message"]
    H1 --> I1["Chat sidebar renders tokens"]
    H2 --> I2["Ghost text at the caret"]
```

## Setup

1. **Settings → AI → Providers** — add a provider (name, base URL, model, API key), test the connection.
2. Pick sampling controls (temperature, top-p, max tokens) per feature if you like.
3. Everything below lights up.

The provider registry and every AI preference persist in localStorage; the sampling knobs (temperature, top-p, max
tokens) live under their own key, and a key you mark "store on the server" moves to the machine-local keyring instead of
the browser.

| Setting                  | Meaning                                                                                          | Where it lives                       |
|--------------------------|--------------------------------------------------------------------------------------------------|--------------------------------------|
| `aiChatProviders`        | the provider list: `id`, `name`, `kind` `"openai"`, `baseUrl`, `apiKey`, `model`, `enabled`      | `praxam.settings` in localStorage    |
| `aiChatProviderId`       | active provider id; falls back to the first enabled entry                                        | `praxam.settings`                    |
| `aiEndpoints`            | external AI sites for the Ask menu (`name`, `url`, `enabled`); defaults: Gemini, Claude, ChatGPT | `praxam.settings`                    |
| `aiChatSystemPrompt`     | chat system-prompt override; empty = the built-in default                                        | `praxam.settings`                    |
| `aiChatContextChars`     | max chars of the open file sent as chat context (default 6000)                                   | `praxam.settings`                    |
| `aiChatMaxMessages`      | max history messages forwarded (default 50)                                                      | `praxam.settings`                    |
| `aiCompletionEnabled`    | ghost-text completion toggle (default off)                                                       | `praxam.settings`                    |
| `aiCompletionDebounceMs` | pause after the last keystroke before a completion fetch (default 1000 ms)                       | `praxam.settings`                    |
| `aiChatVerifyModel`      | probe the provider when the sidebar opens (default on)                                           | `praxam.settings`                    |
| `aiChatEnterToSend`      | Enter sends, Shift+Enter inserts a newline (default on)                                          | `praxam.settings`                    |
| sampling knobs           | temperature, topP, maxTokens — clamped to 0–2 / 0–1 / 64–8192 by `SAMPLING_BOUNDS`               | `praxam-ai-sampling` in localStorage |
| server keyring           | per-endpoint keys, masked in listings (first 3 + last 4 chars)                                   | `~/.praxam/ai-keys.json` (mode 0600) |

The `praxam.` prefix is the app-name default — a deployment can override it with the `NEXT_PUBLIC_STORAGE_PREFIX`
environment variable.

:::{warning} Keys stay on your machine
Provider entries, including their API keys, live in your browser's localStorage under `praxam.settings` — or, when you
pick "Store this key on the SERVER" in Settings → AI, in `~/.praxam/ai-keys.json` on the machine running the app, and
the raw key never travels back to the browser. A key leaves the machine only as the `Authorization: Bearer` header on
the `/chat/completions` request to the endpoint you configured. The server never persists providers that arrive with a
request.
:::

:::{note} The removed built-in provider
The bundled z-ai SDK kind is gone. `sanitizeProvider` maps legacy `kind: "zai"` payloads to null, and loading settings
strips such entries (clearing a dangling active-provider id), so any call without a usable provider fails with the
shared "add an OpenAI-compatible provider" message instead of attempting the removed SDK.
:::

## Editor actions

- **Explain** — sends the open file (or selection) with a prompt template for a walkthrough.
- **Improve** — asks for an improved version; the diff lands in the merge/compare view.
- **Generate tests** — proposes a pytest file from the code.
- **Ask …** — routes a question through your provider or an external AI site.
- **Inline chat** (AI sidebar) — mention files with `@`, iterate on snippets.
- **Completion** — optional inline code completion while typing (Settings → AI).

What each action puts on the wire, and where the reply surfaces:

| Action         | What it sends                                                                                 | Where the result lands                                                      |
|----------------|-----------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------|
| Explain        | the open file (or selection) embedded in the prompt, capped at 4000-6000 chars by entry point | AI chat sidebar, auto-opened and auto-sent                                  |
| Improve        | the same shape with improve instructions                                                      | AI chat sidebar                                                             |
| Generate tests | folder + file slugs; the server reads the script and caps it at 8000 chars                    | live SSE preview dialog, then `test_<stem>.py` written via `/api/import-py` |
| Ask            | the question, with run output or traceback folded in when present                             | integrated chat sidebar, or clipboard + external AI tab                     |
| Inline chat    | message history plus up to 5 `@`-mentioned files (60,000 chars each, line-numbered)           | chat sidebar stream                                                         |
| Completion     | 4000-char tail before the caret, 2000-char suffix tail, per-language prompt                   | ghost-text suggestion at the caret                                          |
| AI Code Review | the working-tree diff, through `/api/ai-chat`                                                 | one card per comment; applying splices the fix into the file                |
| Agent Mode     | folder + plan request to `/api/agent-plan`                                                    | numbered step list; approved edits written per file                         |

## Review & agent mode

- **AI Code Review** (Git menu) reviews the working tree diff and proposes fixes per hunk.
- **Agent Mode** (AI menu) plans multi-file edits as a step list; you approve per file and everything applies as one
  undo group with a folder refresh.

## Where AI meets the app

- The Output panel's **"Explain this traceback"** on failed runs preloads the traceback into the chat.
- The hypothesis workbench, docstring studio, test generation and refactor palette all route through the same provider
  registry.

## Privacy

- No telemetry, no accounts. The provider list and keys live at `praxam.settings` in your browser.
- Server-side AI routes are the only outbound path (the CSP pins `connect-src` to `'self'`).
