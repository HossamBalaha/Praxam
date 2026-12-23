# Praxam

```{admonition} TL;DR
Praxam is a browser-and-desktop IDE for Python-first polyglot work: a folder of scripts becomes a full IDE — editor, runner, terminal, workbenches, collaboration — with every run executing on your own machine. Browse the hosted tour first (no install, no IDE — the IDE needs the local server) at [**hossambalaha.github.io/Praxam**](https://hossambalaha.github.io/Praxam/), or clone and be running in five minutes. Start with {doc}`Getting Started <getting-started>`, skim the {doc}`Feature Overview <features-overview>` for the full inventory, and open the {doc}`Settings Reference <settings>` when a knob needs turning. Contributors should head to the {doc}`Developer Guide <developer/architecture>`.
```

```{raw} html
<p style="display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0.75rem 0 1.25rem;">
  <a href="https://hossambalaha.github.io/Praxam/"><img alt="Live site" src="https://img.shields.io/badge/live_site-hossambalaha.github.io%2FPraxam-0f6cbd?logo=github"></a>
  <a href="https://github.com/HossamBalaha/Praxam"><img alt="GitHub repo" src="https://img.shields.io/badge/GitHub-HossamBalaha%2FPraxam-181717?logo=github"></a>
  <a href="https://github.com/HossamBalaha/Praxam/blob/main/LICENSE"><img alt="License: CC BY-NC 4.0" src="https://img.shields.io/badge/License-CC_BY--NC_4.0-blue?logo=creative-commons"></a>
  <a href="https://nextjs.org/"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-black?logo=next.js"></a>
  <a href="https://react.dev/"><img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?logo=react"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript 5" src="https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript"></a>
  <a href="https://bun.sh/"><img alt="Bun 1.3" src="https://img.shields.io/badge/Bun-1.3-f9f1e5?logo=bun"></a>
  <a href="https://vitest.dev/"><img alt="Vitest 3" src="https://img.shields.io/badge/Vitest-3-6e9f18?logo=vitest"></a>
  <a href="https://playwright.dev/"><img alt="Playwright E2E" src="https://img.shields.io/badge/Playwright-E2E-2eab33?logo=playwright"></a>
  <a href="https://praxam.readthedocs.io/"><img alt="Docs on ReadTheDocs" src="https://img.shields.io/badge/docs-ReadTheDocs-8ca1af?logo=readthedocs"></a>
  <a href="https://github.com/HossamBalaha/Praxam/blob/main/CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-brightgreen?logo=github"></a>
  <a href="https://www.buymeacoffee.com/hossammbalaha"><img alt="Buy Me A Coffee" src="https://img.shields.io/badge/Buy_Me_A_Coffee-say_thanks-FFDD00?logo=buy-me-a-coffee&logoColor=black"></a>
</p>
```

> The browser & desktop polyglot IDE — **Python first, plus 29 more languages**.

Praxam turns a folder of scripts into a full IDE that runs entirely on your machine — a Next.js app in the browser, a
desktop window via Electron, or a Docker container. No accounts, no telemetry: the projects live on your disk, the runs
execute locally, the AI calls go through your own keys. Python gets the deep treatment (captured figures, DataFrames,
variables, coverage and a step-through tutor, with live `input()` answering from the Output panel), while every other
runnable kind — JavaScript to F#, Bash to OCaml — still gets a Run button, a detected runtime and streaming output.

The name carries its intent: **Praxam** fuses *praxis* — practice, the doing of a craft — with *Hossam*, its author. It
is a serious, practice-oriented engineering platform, built for people who learn by running the code.

This documentation covers the current Praxam release; the release log lives in ONE place — the repository-root [
`CHANGELOG.md`](https://github.com/HossamBalaha/Praxam/blob/main/CHANGELOG.md) (also served on the website as
the [release notes](https://github.com/HossamBalaha/Praxam/releases) feed at `/release-notes.xml`). The app checks
GitHub for newer releases on startup (configurable in Settings → Advanced, see {doc}`Update Checks <guide/updates>`).


The documentation's surfaces and how they connect:

```mermaid
flowchart LR
    HOME["This documentation<br/>praxam.readthedocs.io"] --> GS[Getting started]
    HOME --> FEAT[Features overview]
    HOME --> REF[Reference set<br/>menus · settings · API]
    GS --> GUIDES[Task guides<br/>running · editing · collaboration]
    GUIDES --> DEV[Developer docs<br/>architecture · testing · release]
    APP["The app<br/>localhost / desktop"] -. "Help ▸ Read The Docs<br/>(opens external)" .-> HOME
    SITE["The public site<br/>hossambalaha.github.io/Praxam"] -. links .-> HOME
```

## Where things run

Praxam ships as more than one surface — this table says which surface gives you what, and where each one lives:

| Surface                    | What you get                                                                                                                                                                                                                                                                                                 | Where it lives                                                          |
|----------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------|
| 🌐 **Hosted site**         | The landing page, the guided tour, the feature pages and the download hub — the whole introduction, published automatically on every push to `main`. The IDE itself is not there: every run, format and LSP feature is a localhost API call, so the hosted site links to the installers instead.             | [hossambalaha.github.io/Praxam](https://hossambalaha.github.io/Praxam/) |
| 🖥️ **Local IDE**           | The full IDE over the folders on your disk — editor, runner, terminal, workbenches, AI, collaboration. The default port is **3333** (auto-increments when busy; the status footer shows the real port).                                                                                                      | `bun run dev` → <http://localhost:3333>                                 |
| 📦 **Desktop app**         | The same IDE in a native window (Windows, Linux, macOS) with its own bundled server — host or join collaboration rooms, run everything, no terminal open.                                                                                                                                                    | {doc}`Desktop App & Install <guide/desktop>`                            |
| 📖 **This documentation**  | The exhaustive manuals you are reading — every setting, shortcut, menu, file type and API surface.                                                                                                                                                                                                           | [praxam.readthedocs.io](https://praxam.readthedocs.io/)                 |
| 🤝 **Collaboration relay** | The one shared piece: every participant's window talks to the host's Praxam server, the host executes every action, and each guest works inside their own draggable popup window over the host's screen — in **Mirror** (everyone follows everyone) or **Individual** (independent views, shared data) mode. | {doc}`Collaboration <guide/collaboration>`                              |

## The documentation map

|    | Section                                         | What you will find                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
|----|-------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 🚀 | **{doc}`Getting Started <getting-started>`**    | Clone, install and run your first script in five minutes — then Docker, the production build, the desktop installers, and the first five things worth trying inside the app.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 🧭 | **{doc}`Feature Overview <features-overview>`** | The exhaustive inventory: every feature the app ships, grouped by workflow, with the numbers that matter (see the quick facts below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 🎛️ | **{doc}`Settings Reference <settings>`**        | All **300** indexed settings across the dialog's **17** tabs — control shape, options and default for every row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ⌨️  | **{doc}`Keyboard Shortcuts <shortcuts>`**       | Every rebindable binding, every per-surface key and every menu-registered shortcut.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 📚 | **User Guide**                                  | One focused page per workflow: {doc}`editing <guide/editor>`, {doc}`running <guide/running>`, {doc}`Python environments <guide/python-environments>`, {doc}`workbenches <guide/workbenches>`, {doc}`data files <guide/data-files>`, {doc}`AI <guide/ai>`, {doc}`focus & ambient <guide/focus-ambient>`, {doc}`collaboration <guide/collaboration>`, {doc}`templates <guide/templates>`, {doc}`plugins <guide/plugins>`, {doc}`desktop <guide/desktop>`, {doc}`download <guide/download>`, {doc}`updates <guide/updates>` and the {doc}`hosted site map <guide/site>` (every page in the site footer). |
| 📇 | **Reference**                                   | The deep catalogs: the complete {doc}`menu map <reference/menus-reference>`, every {doc}`file type & runtime <reference/file-types-and-languages>`, the {doc}`API surface <reference/api-reference>`, the {doc}`component <reference/components-reference>` and {doc}`library <reference/lib-reference>` inventories, the {doc}`architecture notes <reference/architecture-reference>` and the {doc}`project layout <reference/project-layout>`.                                                                                                                                                      |
| 🛠️ | **Developer Guide**                             | How Praxam itself is {doc}`built <developer/architecture>`, {doc}`tested <developer/testing>` and {doc}`secured <security>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 📜 | **Project pages**                               | The {doc}`privacy <privacy>`, {doc}`safety <safety>` and {doc}`accessibility <accessibility>` statements, plus the {doc}`Intellectual Property & Ideas Protection Notice <ip-notice>` (with the license, disclaimer, citation and community files it points to).                                                                                                                                                                                                                                                                                                                                      |
| 🧾 | **Releases**                                    | The per-release changelog pages — every version's Added/Fixed/Deferred record, generated from the canonical repository-root [`CHANGELOG.md`](https://github.com/HossamBalaha/Praxam/blob/main/CHANGELOG.md): the current {doc}`0.5.0 <changelog/0.5.0>` entry plus the {doc}`0.4.0 <changelog/0.4.0>`, {doc}`0.3.0 <changelog/0.3.0>`, {doc}`0.2.0 <changelog/0.2.0>` and {doc}`0.1.0 <changelog/0.1.0>` archives.                                                                                                                                                                                                                    |

Everything in the Reference set is exhaustive by design — when a page says "all", it means all. The settings page
catalogs every one of the 300 indexed settings; the shortcuts page lists every rebindable binding and every per-surface
key; the ambient guide names all 121 sounds.

## Quick facts

Numbers that look counted are counted — each links to the page that exhaustively lists it:

| Area                                            | Count             | The exhaustive list                                                |
|-------------------------------------------------|-------------------|--------------------------------------------------------------------|
| Language runtimes (Python + 29 detected)        | **30**            | {doc}`File Types & Languages <reference/file-types-and-languages>` |
| File kinds the extension map recognizes (plus `other` for the hex editor) | **49**            | {doc}`File Types & Languages <reference/file-types-and-languages>` |
| Formattable languages (37 offline + Python via black/ruff)    | **38**            | {doc}`Editor & Diagnostics <guide/editor>`                         |
| Ambient sounds / one-click blends / wave styles | **121 / 38 / 10** | {doc}`Focus & Ambient <guide/focus-ambient>`                       |
| Developer Toolbox tools in 20 categories        | **615**           | {doc}`Feature Overview <features-overview>`                        |
| Examples across 27 language groups              | **3,700**         | {doc}`Feature Overview <features-overview>`                        |
| Indexed settings across 17 tabs                 | **300**           | {doc}`Settings Reference <settings>`                               |
| Rebindable keyboard shortcuts                   | **56**            | {doc}`Keyboard Shortcuts <shortcuts>`                              |
| Pure-SVG chart types                            | **39**            | {doc}`Feature Overview <features-overview>`                        |
| Interface themes                                | **50**            | {doc}`Feature Overview <features-overview>`                        |
| File templates                                  | **61**            | {doc}`Templates <guide/templates>`                                 |

## License & attribution

Praxam is released under **CC-BY-NC-4.0** by [Hossam Magdy Balaha](https://hossambalaha.github.io/). See the
repository's [`LICENSE`](https://github.com/HossamBalaha/Praxam/blob/main/LICENSE), [
`DISCLAIMER.md`](https://github.com/HossamBalaha/Praxam/blob/main/DISCLAIMER.md) and [
`CITATION.cff`](https://github.com/HossamBalaha/Praxam/blob/main/CITATION.cff) for terms, limitations and citation.

**Open source, not open invention** — the code is open for non-commercial use with attribution, but the ideas behind it
(the concepts, architectures, interaction designs, workflows and trade dress) remain the author's reserved intellectual
property; no patent license is granted. The plain-language statement of what is open, what is reserved, and what needs
written permission lives in [`IP_NOTICE.md`](https://github.com/HossamBalaha/Praxam/blob/main/IP_NOTICE.md).

Cite Praxam via the machine-readable [`CITATION.cff`](https://github.com/HossamBalaha/Praxam/blob/main/CITATION.cff)
(GitHub's "Citation" dialog renders it), or with the BibTeX entry:

```bibtex
@software{Balaha_Praxam,
  author = {Balaha, Hossam Magdy},
  title = {Praxam — Browser and desktop polyglot IDE for Python and 29 more languages},
  year = {2027},
  url = {https://github.com/HossamBalaha/Praxam}
}
```

Support is optional and always appreciated: [Buy Me A Coffee ☕](https://www.buymeacoffee.com/hossammbalaha) — the coffee
QR ships in the app (Help ▸ Support The Project) and in the site footer.

## More from the author

The author's portfolio ([hossambalaha.github.io](https://hossambalaha.github.io/)) carries the full profile — the
degrees, the publications and the up-to-date citation record. The current featured works:

| Work | What it is | Where |
|---------------------|-----------------------------------------------------------------|------------------------------------------------------------------------------|
| **The AI Starter Kit: From Data to Models with Python, Vol. 1** | A published book (KDP, December 2025) | [Paperback](https://www.amazon.com/dp/B0GBCFR74T) · [Kindle](https://www.amazon.com/dp/B0G6YQGL1F) |
| **Statistical Inference for Artificial Intelligence Experiments: Volume 1** | A published book (KDP, 2026) with a companion website and repository | [Paperback](https://www.amazon.com/dp/B0HV22VYJ1) · [Hardcover](https://www.amazon.com/dp/B0HV21BQGX) · [Website](https://hossambalaha.github.io/Statistical-Inference-AI-Experiments-Vol1) · [GitHub](https://github.com/HossamBalaha/Statistical-Inference-AI-Experiments-Vol1) |
| **Cervical vertebral maturation assessment AI system** | A US patent application | [US20250217974A1](https://patents.google.com/patent/US20250217974A1/en) |

```{toctree}
:caption: Start Here
:maxdepth: 2

getting-started.md
features-overview.md
settings.md
shortcuts.md
```

```{toctree}
:caption: User Guide
:maxdepth: 2

guide/editor.md
guide/running.md
guide/native-toolchains.md
guide/python-environments.md
guide/workbenches.md
guide/orm-models.md
guide/data-files.md
guide/ai.md
guide/focus-ambient.md
guide/collaboration.md
guide/templates.md
guide/plugins.md
guide/site.md
guide/desktop.md
guide/download.md
guide/updates.md
```

```{toctree}
:caption: Reference
:maxdepth: 1
:titlesonly:

reference/menus-reference.md
reference/file-types-and-languages.md
reference/api-reference.md
reference/components-reference.md
reference/lib-reference.md
reference/architecture-reference.md
reference/project-layout.md
```

```{toctree}
:caption: Developer Guide
:maxdepth: 2
:titlesonly:

developer/architecture.md
developer/api.md
developer/testing.md
developer/release-workflow.md
security.md
```

```{toctree}
:caption: Project
:maxdepth: 1
:titlesonly:

privacy.md
terms.md
safety.md
accessibility.md
ip-notice.md
```

```{toctree}
:caption: Releases
:maxdepth: 1
:titlesonly:

changelog/0.5.0.md
changelog/0.4.0.md
changelog/0.3.0.md
changelog/0.2.0.md
changelog/0.1.0.md
```
