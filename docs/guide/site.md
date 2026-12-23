# The hosted site — every page in the site footer

The public website ([hossambalaha.github.io/Praxam](https://hossambalaha.github.io/Praxam/)) is the introduction: the
landing page, the guided tour, the feature pages and the download hub, published automatically on every push to `main`
that touches the site, on every published release (the download hub bakes the latest-release data at build time) and on a
manual dispatch — pull-request checks and tag pushes never show a Pages run.
The IDE itself is never there — every run, format and LSP feature is a localhost API call, so the hosted site links to
the installers instead.

The site's **footer** carries three link columns (Product · Resources · Project). This page is the exhaustive map of
every destination those columns hold — what each page is, and where the deep documentation for that surface lives.


```{admonition} TL;DR
:class: tip
The public website (the GitHub Pages deployment) is the project's introduction and download hub: what it contains, how it is built and exported, and how the deployment regenerates its sitemap and robots files for the real origin.
```

## Product (the first column)

| Footer link           | What the page is                                                                                                                                                                            | Where the docs cover it                                                            |
|-----------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------|
| **Open the IDE**      | Launches the full Praxam IDE at `/ide` — the local server must be running (default port **3333**).                                                                                          | [Getting Started](../getting-started.md)                                           |
| **Tour**              | The guided, interactive two-minute walkthrough of the workflow — six deep-linkable steps with per-step shortcut chips, a chapter rail, autoplay (Slow/Normal/Fast) and aria-live narration. | [Feature Overview](../features-overview.md) (the "two-minute tour" row); this page |
| **Download**          | The download hub: desktop builds for Windows/macOS/Linux with checksums and install steps.                                                                                                  | [Download & Install](download.md)                                                  |
| **Templates**         | The project starter kits — one click opens a preloaded draft straight into the IDE.                                                                                                         | [Templates](templates.md) (all 61)                                                 |
| **Extensions**        | The plugin system, the example plugins and the write-your-first-plugin guide.                                                                                                               | [Plugins & Extensions](plugins.md)                                                 |
| **Collaboration**     | Hosting, joining, encryption, door passwords and firewall/tunnel troubleshooting — the collab story in marketing-page form.                                                                 | [Collaboration](collaboration.md)                                                  |
| **Online Python IDE** | The Python-first feature page: figures, DataFrames, variables, coverage and the step-through tutor in the browser.                                                                          | [Running Python](running.md), [Python Environments](python-environments.md)        |
| **SQL Workbench**     | The database workbench feature page — browse, query and EDIT SQLite/DuckDB with a visual schema editor.                                                                                     | [Workbenches](workbenches.md) (the SQL section)                                    |

## Resources (the second column)

| Footer link               | What the page is                                                                                                               | Where the docs cover it                                                                                                        |
|---------------------------|--------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------|
| **Release notes**         | The dated changelog feed rendered from `CHANGELOG.md`, with an RSS link (`/release-notes.xml`) for readers and search engines. | [Update Checks](updates.md); the log itself is [`CHANGELOG.md`](https://github.com/HossamBalaha/Praxam/blob/main/CHANGELOG.md) |
| **RSS feed**              | The release-notes XML feed — one `<item>` per release.                                                                         | (the same feed — subscribe from any reader)                                                                                    |
| **Architecture & Safety** | How a browser IDE runs 30 languages: the worker sandbox, sanitized output, permissions — the safety story in one page.         | [Safety](../safety.md), [Architecture Notes](../reference/architecture-reference.md), [Security](../security.md)               |
| **Privacy (Local-First)** | What stays on your machine and what the optional AI features transmit.                                                         | [Privacy](../privacy.md)                                                                                                       |
| **Accessibility**         | The full accessibility suite in plain language.                                                                                | [Accessibility](../accessibility.md)                                                                                           |
| **Security**              | The sandboxing model, the API guard and safe defaults.                                                                         | [Security](../security.md)                                                                                                     |

## Project (the third column)

| Footer link                | What it is                                                                                                                                                                                       | Where the docs cover it                                                                 |
|----------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------|
| **GitHub**                 | The repository — source, issues, pull requests.                                                                                                                                                  | [Developer Guide](../developer/architecture.md)                                         |
| **Documentation**          | This manual (ReadTheDocs).                                                                                                                                                                       | — (you are here)                                                                        |
| **License**                | CC-BY-NC-4.0 — the license file itself, and the entry point to the IP notice and citation terms.                                                                                                 | The [License & attribution](../index.md#license--attribution) section of the index      |
| **The author**             | Hossam Magdy Balaha — the maintainer's site and CV.                                                                                                                                              | The README's Author section                                                             |
| **Support the project ☕** | Praxam is free and stays free; an optional coffee on Buy Me A Coffee. The footer's coffee QR opens an enlarged, phone-scannable viewer (a modal matching the IDE's dialog styling) when clicked. | The README's support section; the same QR ships in the app (Help ▸ Support The Project) |

The bottom line of the footer also carries the running version (read from `package.json` at build time — it always
matches the shipped release), the license line, the author credit, the project tagline, and the optional **Support the
project ☕** chip with the phone-scannable coffee QR — every asset the footer references (the QR image included) is
deployment-relative, so it loads identically on the localhost server and on the `github.io` project-page host, where
the site serves under `/Praxam/`.

| Footer piece            | What it is                                                                                                                                  | Where it comes from                                                                       |
|-------------------------|---------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------|
| **Version chip**        | `Praxam v…` — the running release, never hand-typed                                                                                          | `package.json` at build time (`APP_VERSION`)                                               |
| **License · author · tagline** | CC-BY-NC-4.0 · Hossam Magdy Balaha · *Theory into practice*                                                                            | static project facts                                                                       |
| **Support the project ☕** | The optional Buy Me A Coffee chip — free stays free; a coffee is always optional                                                            | the support page; the README's support section                                             |
| **Coffee QR**           | The small scannable QR — click it for the enlarged, IDE-styled viewer modal                                                                  | `public/support/qr-code.png`, deployment-relative on the hosted site                        |

## How the site ships (the Pages pipeline)

The hosted site is rebuilt from source by a workflow — nothing on `github.io` is hand-edited, and a broken bundle
fails the deploy before it can reach the public URL:

```mermaid
flowchart LR
    PUSH["Push to main<br/>(site files touched)"] --> BUILD
    REL["Release published<br/>(the download hub must<br/>re-bake version + digests)"] --> BUILD["Static export of the real site<br/>(the IDE is carved out — it needs the local server)"]
    BUILD --> FINISH[".nojekyll + robots + sitemap<br/>written for the Pages origin"]
    FINISH --> GATE{"Deploy gate:<br/>every local link and asset must resolve<br/>UNDER the /Praxam/ deployment root"}
    GATE -->|any root-absolute link or missing file| RED["FAIL — nothing is uploaded"]
    GATE -->|clean| DEPLOY["GitHub Pages deploy<br/>(one retry on a Pages-service stall)"]
    DEPLOY --> URL["hossambalaha.github.io/Praxam"]
```

The gate's **deployment-root rule** is the one that keeps footer images like the coffee QR loading: GitHub Pages
serves a *project* site under `/Praxam/`, and a link or image URL written as `/support/…` (root-absolute) resolves
against the host origin — one level **above** the deployed root — even when the file sits in the bundle. The gate
therefore rejects any root-absolute reference whenever the deployment base path is known, and every raw asset URL in
the site's code is built deployment-relative instead.

## Search engines & measurement

The hosted site is meant to be FOUND — and to be honest about what it measures. The discovery surface, all in one
place:

| Surface               | What it is                                                                                                                       | Where it lives                                                     |
|-----------------------|----------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------|
| Structured data       | One `SoftwareApplication` JSON-LD entity (name, category, author, version, license) on every page — the rich-result card search engines read | `src/app/layout.tsx` (the root layout's head)                      |
| Sitemap              | Every public route (14), written for the Pages origin and listed in robots.txt                                                   | `public/sitemap.xml`, generated from the same route list the site builds |
| robots.txt           | Everything indexed except the API routes; the sitemap URL is declared                                                             | `public/robots.txt`                                                |
| Canonical + OG       | One canonical origin, per-page titles, Open Graph and Twitter cards (every image URL deployment-relative — see the gate rule above) | `src/app/layout.tsx` and each page's metadata                      |
| Release-notes feed    | `/release-notes.xml` — an RSS 2.0 feed of the changelog for readers and crawlers                                                   | the `/release-notes` route                                         |
| Analytics            | The one disclosed GTM container (anonymous page views, public pages only — never the IDE's local runs); **a browser Do-Not-Track or Global Privacy Control signal suppresses it entirely** before the container ever fetches | `src/components/broadcast-analytics.tsx`; disclosed on [Privacy](../privacy.md) |

The analytics line is the contract the privacy pages spell out: measurement exists, it is optional at the browser level
(DNT/GPC or any blocker removes it with zero functional impact), and it never touches anything the IDE runs locally.

## Site surface map

| Page               | Route                   | Purpose                           |
|--------------------|-------------------------|-----------------------------------|
| Landing            | `/`                     | Feature story + live demo         |
| Join               | `/join`                 | Guest entry for shared sessions   |
| Release notes      | `/release-notes`        | Versioned notes + XML feed        |
| Security / privacy | `/security`, `/privacy` | Disclosure pages                  |
| Deep links         | `/s/[code]`             | Short-code redirects into the IDE |
