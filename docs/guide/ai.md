# AI Integration

```{admonition} TL;DR
:class: tip
How the bring-your-own-endpoint AI stack works: any OpenAI-compatible provider (OpenAI, Groq, Together, OpenRouter, Ollama, LM Studio, vLLM…), keys kept in your browser, every call proxied through the app's server-side routes. It covers provider setup, the editor actions (Explain, Improve, Generate tests, Ask, inline chat with @file mentions, optional inline completion), AI Code Review over the working-tree diff, and Agent Mode's multi-file step list. The same provider registry also powers the traceback explainer, docstring studio, hypothesis workbench and refactor palette.
```

Praxam's AI features are **bring-your-own-endpoint**: any OpenAI-compatible chat completions API works (OpenAI, Groq, Together, OpenRouter, Ollama, LM Studio, vLLM…). Keys stay in your browser's localStorage and are proxied through the app's server-side routes — they never reach a third party besides the provider you configure.

## Setup

1. **Settings → AI → Providers** — add a provider (name, base URL, model, API key), test the connection.
2. Pick sampling controls (temperature, top-p, max tokens) per feature if you like.
3. Everything below lights up.

## Editor actions

- **Explain** — sends the open file (or selection) with a prompt template for a walkthrough.
- **Improve** — asks for an improved version; the diff lands in the merge/compare view.
- **Generate tests** — proposes a pytest file from the code.
- **Ask …** — routes a question through your provider or an external AI site.
- **Inline chat** (AI sidebar) — mention files with `@`, iterate on snippets.
- **Completion** — optional inline code completion while typing (Settings → AI).

## Review & agent mode

- **AI Code Review** (Git menu) reviews the working tree diff and proposes fixes per hunk.
- **Agent Mode** (AI menu) plans multi-file edits as a step list; you approve per file and everything applies as one undo group with a folder refresh.

## Where AI meets the app

- The Output panel's **"Explain this traceback"** on failed runs preloads the traceback into the chat.
- The hypothesis workbench, docstring studio, test generation and refactor palette all route through the same provider registry.

## Privacy

- No telemetry, no accounts. The provider list and keys live at `praxam.settings` in your browser.
- Server-side AI routes are the only outbound path (the CSP pins `connect-src` to `'self'`).
