# Native toolchains (C, C++, Rust, Go & friends)

```{admonition} TL;DR
:class: tip
Praxam runs native-language files the same way it runs Python: open the file, press Run. The native runtimes (C, C++, Go, Rust, Java, Swift, Kotlin, ...) are probed once per run, a compile-and-execute plan is built per language, and the output lands in the same console with the same caps. This page maps every native surface that exists in the app today — the run matrix, the language servers, the runtime provisioning story — and states the native gaps honestly (no CMake/Makefile parsing, no Zig, dependency graphs stay Python/JS-only).
```

## The native run matrix

Every entry below is read from the runtime registry (`src/lib/language-runtimes.ts` — the same table the run dialog, the run-all dependency executor and the runtime-provisioning dialog consume). "Plan" is what one Run press actually does.

| Runtime | Label in the app | Languages | One Run does (the plan) | Missing runtime says |
|---------|------------------|-----------|-------------------------|----------------------|
| C | C (gcc) | `.c` | `gcc` compiles to a project-local binary, then executes it with the run's args | Install gcc (build-essential on Linux / the macOS command-line tools) to compile and run .c files. |
| C++ | C++ (g++) | `.cpp` | `g++` compiles to a project-local binary, then executes it | Install g++ (build-essential on Linux / the macOS command-line tools) to compile and run .cpp files. |
| Go | Go | `.go` | `go run` executes the file directly (module-aware) | Install Go from go.dev to run .go files. |
| Rust | Rust | `.rs` | `rustc` compiles to a project-local binary, then executes it | Install the Rust toolchain from rustup.rs to compile and run .rs files. |
| Java | Java (single-file) | `.java` | Single-file source mode (`java File.java`) | Install the JDK 11+ (adoptium.net) to run single-file .java programs. |
| Swift | Swift | `.swift` | `swift` interprets the file | Install Swift from swift.org to run .swift files. |
| Kotlin | Kotlin | `.kts` / `.kt` | the bundled runner executes the script directly (`kotlin script.kts`) | Install Kotlin from kotlinlang.org (kotlin + kotlinc on PATH) to run .kts / .kt scripts. |

The full registry (30 runtimes: Python plus 29 detected) also covers the scripting and data languages — the complete table with every language lives in the [File Types & Languages reference](https://praxam.readthedocs.io/en/latest/reference/file-types-and-languages/).

## How a native run flows

```mermaid
flowchart TD
    Key["Run pressed on a .c / .cpp / .go / .rs file"] --> Probe["runtime probe (once per run): gcc --version / go version / rustc --version"]
    Probe -->|missing| Card["the runtime-provisioning card: the exact per-platform install command, the docs link, Re-check, Stop prompting — and the opt-in assisted download through /api/runtime-download"]
    Probe -->|present| Plan["the per-language plan: compile to a project-local binary (C, C++, Rust) or interpret directly (Go, Java, Swift)"]
    Plan --> Exec["execute under /api/run: the same 60 s default timeout, 2 MB per stream, SSE events as Python"]
    Exec --> Console["output, figures and exit code land in the shared console"]
    Card -.->|installed| Probe
```

## Native language servers

The LSP sidecar registry (`src/lib/lsp-server-registry.ts`) drives hover cards, go-to-definition, find-references and rename for the languages that have a mature server:

| Language group | Server the app spawns | What you get |
|----------------|-----------------------|---------------|
| Python | Pyright (the interpreter-bound sidecar) | The full set: hover, definition, references, rename, diagnostics, semantic tokens, symbols |
| Go | gopls | Hover, definition, references, rename, document symbols |
| Rust | rust-analyzer | Hover, definition, references, rename, document symbols |
| TypeScript / JavaScript | typescript-language-server wrapping tsserver | Hover, definition, references, rename, document symbols |

A missing server is never a dead end: every surface falls back to the regex-based symbol engine, and the settings carry per-language toggles (`lspOff`) so a group can be turned off entirely.

## What stays Python/JS-only (the honest limits)

| Surface | Native status | Why |
|---------|---------------|-----|
| The dependency-graph workbench (`Tools ▸ Code Analysis ▸ Dependency Graph…`) | Python, JavaScript/TypeScript and CSS imports only | The resolver (`src/lib/dep-graph.ts`) parses the three import dialects the polyglot projects actually carry; native include graphs are not modeled. |
| The bytecode disassembly workbench (`/api/disasm`) | Python bytecode only | The viewer is built on Python's `dis` module. |
| CMake / Makefile targets in the run-all graph | Not parsed | Native builds run through the per-language plans above; build scripts are not modeled as graph nodes. |
| AddressSanitizer / ThreadSanitizer output parsing | Not parsed | Sanitizer stderr reaches the console as plain text. |
| Zig | No runtime | Zig is not in the runtime registry. |

The native gaps above are tracked in the repository's [KNOWN-ISSUES.md](https://github.com/HossamBalaha/Praxam/blob/main/KNOWN-ISSUES.md) under *Deferred features* — they are deliberate scope decisions, not undiscovered defects.

## Provisioning a missing runtime

The provisioning card (Settings → Runtime provisioning, and the inline card on a failed run) shows the exact per-platform install command with the visitor's platform first, the official docs link, a Re-check button and a Stop prompting switch. The opt-in assisted download streams the official installer from the canonical host (www.python.org, nodejs.org, go.dev, dl.google.com — the host set is re-checked against the canonical list before any transfer) with a hard 500 MB ceiling; the app never executes the installer — the finished download carries the manual step. See the [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/) (`POST /api/runtime-download`) for the full contract.
