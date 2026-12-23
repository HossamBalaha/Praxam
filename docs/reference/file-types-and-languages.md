# File Types & Languages

```{admonition} TL;DR
Every file kind Praxam recognizes — 49 kinds mapped from extensions (plus `other` for the hex editor), 40 extensionless file names, and the 8 KB content sniff for everything else — with exactly what the app does with each one (highlight, edit, format, run, preview, inspect). Plus the complete runtime registry: 30 languages (Python's deep pipeline plus 29 auto-detected runtimes with their detection commands, run commands and install hints). Use it to answer "can Praxam open/run X?".
```


```{figure} /_static/examples-languages.png
:alt: A horizontal bar chart of the curated example entries per language.
:width: 100%

The curated example library by language (the 14 most populated), counted from the `ex(...)` entries in `src/lib/examples-data/`.
```

How a file decides which engine handles it:

```mermaid
flowchart LR
    A["Open a file"] --> B{"Language server<br/>registered?"}
    B -- yes --> C["LSP highlighting<br/>+ hover/completion"]
    B -- no --> D{"Prism grammar<br/>for the kind?"}
    D -- yes --> E["Prism highlighting<br/>(worker-side)"]
    D -- no --> F["Plain text view"]
    C --> G{"Runnable<br/>runtime?"}
    E --> G
    G -- python --> H["Run ▸ Run<br/>SSE console + figures"]
    G -- other registered --> I["Run via the runtime<br/>definitions"]
    G -- none --> J["View only"]
```

## The FileKind registry — every extension

The single extension→kind lookup (`fileKindFromExt`):

| Extensions                                                                                                | Kind        | What Praxam does with it                                                                                                                                                                  |
|-----------------------------------------------------------------------------------------------------------|-------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `.py` `.pyw`                                                                                              | python      | Full Python CodeViewer + Run + Diagnostics + figures + completion + LSP                                                                                                                   |
| `.md` `.markdown` `.mdx`                                                                                  | markdown    | Markdown Studio (split editor + GFM preview + KaTeX + outline); render, edit, format                                                                                                      |
| `.txt` `.ini` `.cfg` `.conf` `.env`                                                                       | text        | Text view + edit; `.env` opens the Env form editor; ini grammar highlights; config validation                                                                                             |
| `.log`                                                                                                    | log         | Level-colored, filterable LogViewer                                                                                                                                                       |
| `.json` `.jsonl` `.ndjson`                                                                                | json        | JSON Inspector (tree + JSONPath + record-stream parsing) + edit + format                                                                                                                  |
| `.http` `.rest`                                                                                           | http        | REST/GraphQL API client workbench (request builder, `{{variable}}` envs, response inspector, history/collections, auto-mocks)                                                             |
| `.cff` `.yaml` `.yml`                                                                                     | yaml        | YAML highlight + edit + format + spell + validate (`.cff` = Citation File Format)                                                                                                         |
| `.toml`                                                                                                   | toml        | Highlight + edit + format (aligned `=`, blank before `[table]`)                                                                                                                           |
| `.sql`                                                                                                    | sql         | Highlight + edit + format + six ORM model generators + relations report + client-side ER diagram                                                                                          |
| `.css` `.scss` `.less` `.sass`                                                                            | css         | Highlight (all dialects) + edit + beautify/re-indent                                                                                                                                      |
| `.diff` `.patch`                                                                                          | text        | Diff visualization: per-file section cards, colored +/− rows, old/new line gutters, word-level intra-line highlights, persisted Patch ⇄ Source toggle                                     |
| `.js` `.mjs` `.cjs` `.jsx`                                                                                | javascript  | Highlight + edit + format + run with node                                                                                                                                                 |
| `.ts` `.mts` `.tsx`                                                                                       | typescript  | Highlight + edit + format + run with tsx / Node ≥22.6 strip-types / deno                                                                                                                  |
| `.m`                                                                                                      | matlab      | Highlight + edit + MATLAB formatter + run with `matlab -batch` → GNU Octave fallback                                                                                                      |
| `.java`                                                                                                   | java        | Highlight + edit + format + single-file run (JDK 11+)                                                                                                                                     |
| `.c` `.h`                                                                                                 | c           | Highlight + edit + format + gcc compile+run                                                                                                                                               |
| `.cpp` `.cc` `.cxx` `.hpp` `.hh`                                                                          | cpp         | Highlight + edit + format + g++ compile+run                                                                                                                                               |
| `.r` `.rmd`                                                                                               | r           | Highlight + edit + format + run with Rscript                                                                                                                                              |
| `.sh` `.bash` `.zsh`                                                                                      | shell       | Bash-grammar highlight + edit + format + run with bash                                                                                                                                    |
| `.rb` `.rbw` `.gemspec`                                                                                   | ruby        | Highlight + edit + format + run                                                                                                                                                           |
| `.php`                                                                                                    | php         | Highlight (markup-templating) + edit + format + run                                                                                                                                       |
| `.go`                                                                                                     | go          | Highlight + edit + format + run (`go run`)                                                                                                                                                |
| `.lua`                                                                                                    | lua         | Highlight + edit + format + run                                                                                                                                                           |
| `.pl` `.pm`                                                                                               | perl        | Highlight + edit + format + run                                                                                                                                                           |
| `.rs`                                                                                                     | rust        | Highlight + edit + format + rustc compile+run                                                                                                                                             |
| `.jl`                                                                                                     | julia       | Highlight + edit + format + run                                                                                                                                                           |
| `.kt` `.kts`                                                                                              | kotlin      | Highlight + edit + format + run (script mode)                                                                                                                                             |
| `.swift`                                                                                                  | swift       | Highlight + edit + format + run                                                                                                                                                           |
| `.ps1` `.psm1` `.psd1`                                                                                    | powershell  | Highlight + edit + format + run with pwsh (powershell.exe fallback)                                                                                                                       |
| `.bat` `.cmd`                                                                                             | batch       | Highlight + edit + format + run via cmd.exe                                                                                                                                               |
| `.zig`                                                                                                    | zig         | Highlight + edit + format + `zig run`                                                                                                                                                     |
| `.dart`                                                                                                   | dart        | Highlight + edit + format + `dart run`                                                                                                                                                    |
| `.groovy` `.gy`                                                                                           | groovy      | Highlight + edit + format + run                                                                                                                                                           |
| `.scala` `.sc`                                                                                            | scala       | Highlight + edit + format + run                                                                                                                                                           |
| `.exs` `.ex`                                                                                              | elixir      | Highlight + edit + format + run                                                                                                                                                           |
| `.hs` `.lhs`                                                                                              | haskell     | Highlight + edit + format + run with `runghc`                                                                                                                                             |
| `.erl` `.es`                                                                                              | erlang      | Highlight + edit + format + run with `escript`                                                                                                                                            |
| `.clj` `.cljs` `.edn`                                                                                     | clojure     | Highlight + edit + format + run with babashka (`bb`) / the JVM clojure CLI                                                                                                                |
| `.ml` `.mli`                                                                                              | ocaml       | Highlight + edit + format + run (the `ocaml` interpreter)                                                                                                                                 |
| `.fsx` `.fs`                                                                                              | fsharp      | Highlight + edit + format + run with `dotnet fsi`                                                                                                                                         |
| `.graphql` `.gql` `.schema`                                                                               | graphql     | Highlight + edit + format — a query language: no runtime to run                                                                                                                           |
| `.html` `.htm`                                                                                            | html        | Sandboxed-iframe preview (Source / Split / Preview) + edit + beautify                                                                                                                     |
| `.xml` `.xhtml` `.rss` `.atom` `.plist` `.xaml` `.wsdl` `.xsd` `.xsl` `.xslt` `.csproj` `.resx` `.config` | html        | The XML family renders through the markup grammar / the iframe                                                                                                                            |
| `.csv` `.tsv`                                                                                             | csv         | Sortable/paginated table view (quoted-field parsing, sticky header) + editable grid + chart preview + transform pipeline + data profiler                                                  |
| `.xlsx` `.xls` `.parquet` `.feather`                                                                      | spreadsheet | pandas-backed table via the data-sheet route (openpyxl / pyarrow), sheet tabs, editable grid                                                                                              |
| `.db` `.sqlite` `.sqlite3` `.db3`                                                                         | sqlite      | SQLite workbench: schema overview card (table cards, row counts, PK/FK markers) + one-click jump into SQL workbench (SQL editor / ER diagram / GUI-CRUD Data view / visual schema editor) |
| `.png` `.jpg` `.jpeg` `.gif` `.webp` `.svg` `.bmp` `.ico` `.avif`                                         | image       | Image toolbox (zoom, pixel probe, compare/crop); `.svg` previews as a graphic                                                                                                             |
| `.mp4` `.webm` `.mov` `.ogv` `.mkv`                                                                       | video       | Media tools (playback speed, frame stepping, grab-frame → PNG, trim/export)                                                                                                               |
| `.mp3` `.wav` `.ogg` `.flac` `.aac` `.m4a`                                                                | audio       | Audio tools (waveform transport, A–B loop, level meter, channel/sample-rate footer)                                                                                                       |
| `.pdf`                                                                                                    | pdf         | PDF viewer wrapped with thumbnails, jump, text search, extract-to-clipboard, rotate                                                                                                       |
| `.ipynb`                                                                                                  | ipynb       | Editable notebook view (per-cell edit + isolated per-cell Run; raw-JSON fallback)                                                                                                         |
| anything else                                                                                             | other       | Hex editor (hex + ASCII columns, offset nav, search, guarded byte editing)                                                                                                                |

**Archive overlay** (checked before the hex editor):
`.zip .tar .tgz .gz .bz2 .xz .7z .rar .tar.gz .tar.bz2 .tar.xz .tbz2 .txz` open in the archive tools (entry listing +
extract; rar via the bundled extractor).

## Extensionless files — the 40 known names

Attribution family —
`license licence authors contributors maintainers notice credits copyright copying contributing changelog changes history news readme security code_of_conduct codeowners patent todo version`;
build/automation —
`makefile gnumakefile bsdmakefile dockerfile containerfile jenkinsfile justfile vagrantfile gemfile rakefile brewfile procfile guardfile capfile thorfile berksfile cheffile caddyfile babelfile`.
These classify as editable text with zero reads. Dotfiles (`.gitignore`, `.gitattributes`, `.dockerignore`) are editable
text too. Unknown extensionless names get an 8 KB content sniff — a single NUL byte or ≥15% control characters ⇒ binary
(the hex editor); otherwise text.

## The runtime registry — 30 languages

Python keeps the deep pipeline (prelude, figures, variables, coverage, tests, tutor, profiler); the other 29 run through
the runtime registry (re-checked via Settings ▸ Formatting ▸ "Check again", the `/api/runtime-check` route, cached 60
s):

| #  | Runtime              | Detect                                             | Run                                |
|----|----------------------|----------------------------------------------------|------------------------------------|
| 1  | Node.js (JavaScript) | `node --version`                                   | node                               |
| 2  | TypeScript           | tsx → Node ≥22.6 strip-types → deno                | tsx / node / deno                  |
| 3  | MATLAB / GNU Octave  | `which matlab` → `octave --version`                | `matlab -batch` → Octave fallback  |
| 4  | R                    | `Rscript --version`                                | Rscript                            |
| 5  | Bash                 | `bash --version`                                   | bash                               |
| 6  | Java                 | `java -version`                                    | java (single-file, JDK 11+)        |
| 7  | C                    | `gcc --version`                                    | gcc compile+run                    |
| 8  | C++                  | `g++ --version`                                    | g++ compile+run                    |
| 9  | Ruby                 | `ruby --version`                                   | ruby                               |
| 10 | PHP                  | `php --version`                                    | php                                |
| 11 | Go                   | `go version`                                       | `go run`                           |
| 12 | Lua                  | `lua -e "print(_VERSION)"`                         | lua                                |
| 13 | Perl                 | `perl -e "print($]);"`                             | perl                               |
| 14 | Rust                 | `rustc --version`                                  | rustc compile+run                  |
| 15 | Julia                | `julia --version`                                  | julia                              |
| 16 | Kotlin               | `kotlin -version`                                  | kotlin (script mode)               |
| 17 | Swift                | `swift --version`                                  | swift                              |
| 18 | PowerShell           | `$PSVersionTable.PSVersion` (pwsh then powershell) | pwsh / powershell.exe              |
| 19 | Batch                | `where cmd`                                        | cmd.exe                            |
| 20 | Zig                  | `zig version`                                      | `zig run`                          |
| 21 | Dart                 | `dart --version`                                   | `dart run`                         |
| 22 | Groovy               | `groovy --version`                                 | groovy                             |
| 23 | Scala                | `scala -version`                                   | scala                              |
| 24 | Elixir               | `elixir --version`                                 | elixir                             |
| 25 | Haskell              | `runghc --version`                                 | runghc                             |
| 26 | Erlang               | `escript -h`                                       | escript                            |
| 27 | Clojure              | `bb --version` → `clojure --version`               | babashka first, the JVM CLI second |
| 28 | OCaml                | `ocaml -version`                                   | the ocaml interpreter              |
| 29 | F#                   | `dotnet fsi --help`                                | `dotnet fsi`                       |

Every runtime carries a per-platform install hint surfaced by the guided provisioning card when a run hits a missing
runtime — the IDE never installs anything itself.

## Highlighting & formatting surfaces

- The Prism stack registers 44 grammars in a dedicated Web Worker (main-thread fallback): the worker tokenizes whole
  files off the main thread so long files never freeze the tab. The kind→grammar map covers every editable kind, plus
  the `diff` grammar for `.diff`/`.patch` and `ini` for `.ini`/`.cfg`/`.conf`.
- 37 kinds are formattable offline (every non-Python runnable language plus markdown, html, toml, json, yaml, css, sql,
  graphql) — Python formats through black/ruff, 38 formattable kinds in all —
  see the Formatting tab of the Settings Reference for the full per-language format rules.
- 39 kinds are editable through the `EDITABLE_TEXT_KINDS` list that gates the Edit button (Python edits through its own
  CodeViewer pipeline).

```{note}
Runs always execute server-side, on the machine hosting the Praxam server — in a collaboration session that is the HOST's machine, whichever participant clicked Run. See the Collaboration guide for the full model.
```
