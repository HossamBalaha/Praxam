# Praxam Example Test Suite

This project is the **testing ground** for every file kind the Praxam explorer and viewer support — plus a few it must
gracefully refuse.

Each folder targets a specific renderer or behavior:

The top level groups the suites so every file is reachable in a click or two — expand a group, open the folder, open the
file:

| Group                    | Folders inside                                                                                                     | What they test                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|--------------------------|--------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `Getting Started`        | —                                                                                                                  | Runnable Python scripts, Run/output panel, camelCase vars + PascalCase defs                                                                                                                                                                                                                                                                                                                                                                                          |
| `Python Projects`        | `Algorithms` · `Async Lab` · `CLI Toolbox` · `Interactive Lab` · `Marathon Lab` · `Stress Lab` · `Testing Grounds` | Classic scripts, async pipelines, argparse CLIs, interactive games, long-running runs with live progress, doctest tours + failing suites                                                                                                                                                                                                                                                                                                                             |
| `Data & Docs`            | `Data Files` · `Documents` · `Long Files`                                                                          | The data-file readers: CSV, TSV, Excel, Parquet, Feather, SQLite, JSON, JSONL, YAML, TOML, CFF · Markdown, text, log, INI, CFG, ENV, SQL, R, RMarkdown, shell, HTML, XML, PDF, Jupyter · long codes / logs / catalogs (a 785-line module for the collapsed/expanded viewer)                                                                                                                                                                                          |
| `Languages`              | `Language Lab` · `MATLAB Lab` · `Web Studio`                                                                       | The non-Python runtimes + highlighting: Java, C, C++, R, shell, Zig, Dart, Groovy, Scala, Elixir, Haskell, Erlang, Clojure, OCaml, F#, GraphQL, **Ruby, PHP, Go, Lua, Perl, Rust, Julia, Kotlin, Swift** and **unified diffs (.diff — the git-style patch view with the diff grammar as its Source side: file headers, hunk headers, +/− lines)** · MATLAB (matlab -batch / Octave) · the Web Studio's JavaScript, TypeScript, HTML, CSS, PowerShell and batch files |
| `Media`                  | `Media Gallery` · `Playback` · `Web Studio`                                                                        | The image renderer (PNG, JPEG, GIF, WebP, SVG, BMP, ICO, AVIF) · video and audio renderers (MP4, WebM, WAV, MP3, OGG) · HTML pages in the sandboxed iframe · **SCSS, TSX, JSX (the css / tsx / jsx grammars)** and **the .http REST workbench file**                                                                                                                                                                                                                 |
| `Structure & Edge Cases` | `Nested Folders` · `Archives` · `Unsupported Types` · `Extensionless Names`                                        | Names with spaces, mixed types, deep nesting · real compressed fixtures in every format (zip / tar / gz / bz2 / xz / tgz / tbz2 / txz / 7z) · files the viewer must mark **unsupported** (exe, dll, bin, dat, pem, foobar) · **well-known extensionless text names (LICENSE, Makefile, Dockerfile) — opened as editable text, never the hex viewer**                                                                                                                 |

> Convention used across every script: **PascalCase** file, class and function names; **camelCase** variables — the
> app's default style. The workspace carries a sample for EVERY extension the IDE classifies — the nine registry
> languages
> that previously had no fixture (Ruby, PHP, Go, Lua, Perl, Rust, Julia, Kotlin, Swift), unified diffs (`.diff` —
> viewable
> as a git-style PATCH surface with per-file cards, colored +/− rows and word-level highlights — plus the Source/grammar
> view, editable, and parsed by `Python Projects/CLI Toolbox/DiffParser.py`), the log viewer's `ServerTrace.log`, XML
> and
> CFF documents, the `.http` REST workbench file, the SCSS / TSX / JSX grammar fixtures, and the extensionless LICENSE /
> Makefile / Dockerfile trio.

The math renders too: $E = mc^2$ and

$$\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$$

```python
greeting = "Hello"
print(f"{greeting}, Praxam!")
```
