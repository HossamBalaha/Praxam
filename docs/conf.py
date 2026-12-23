"""Sphinx configuration for the Praxam documentation.

The pages are plain Markdown parsed by MyST and rendered with the Furo theme.
See docs/requirements.txt for the pinned toolchain and .readthedocs.yaml for
how ReadTheDocs invokes this build.
"""

# -- Project information -----------------------------------------------------

project = "Praxam"
author = "Hossam Magdy Balaha"
copyright = "© Hossam Magdy Balaha — CC-BY-NC-4.0"

# The version is NOT typed by hand — it is read from the repository's
# package.json (the same single source of truth the app, the update
# check and CITATION.cff follow). ReadTheDocs builds the docs from the
# pushed branch/tag, so building after a release automatically shows
# that release's version here; a stale hand-typed number can never
# drift from the shipped release again (the 0.2.0-on-ReadTheDocs vs
# 0.3.0-in-the-repo drift this fixes).
import json
import pathlib

try:
  _package = json.loads(
    (pathlib.Path(__file__).resolve().parent.parent / "package.json")
    .read_text(encoding="utf-8")
  )
  _package_version = str(_package.get("version", "")).strip()
except Exception:
  _package_version = ""

# The short X.Y version and the full version, including alpha/beta/rc tags.
# The fallback only fires when package.json is unreadable (a docs build
# from an exotic context) — "unknown" is honest; a stale hard-coded
# version number would silently mislabel every built page.
version = _package_version or "unknown"
release = _package_version or "unknown"

# -- General configuration ---------------------------------------------------

extensions = [
  "myst_parser",
  "sphinxcontrib.mermaid",
  # SOCIAL CARDS + SITEMAP for the docs site: sphinxext-opengraph emits
  # og:title/og:description/og:type (and twitter:card) on every page so
  # shared praxam.readthedocs.io links unfurl on social/Slack instead of
  # rendering bare; sphinx-sitemap emits sitemap.xml from html_baseurl
  # (the docs host then becomes submittable to search engines — the site
  # side always had one, the docs side never did).
  "sphinxext.opengraph",
  "sphinx_sitemap",
]

# -- MyST (Markdown) options -------------------------------------------------

# Anchor links for the first three heading levels, matching the old
# mkdocs permalink behavior.
myst_heading_anchors = 3

# Keep the extension set minimal — plain Markdown plus core MyST
# directives (the {note}/{tip}/{warning} admonition blocks) covers
# every page. The ONE addition is the substitution extension: it lets
# pages reference the version read from package.json above as
# {{ praxamVersion }} — the download page's artifact names then track
# the pushed release automatically (no hand-typed 0.3.0 examples
# drifting a release behind the artifacts actually on the Releases
# page).
myst_enable_extensions = ["substitution"]

# Render ```mermaid fenced blocks as DIAGRAMS instead of static code.
# MyST maps a fence whose info string names a directive to that
# directive; sphinxcontrib-mermaid provides the {mermaid} directive (see
# extensions above). Several pages already carry mermaid fences —
# without this mapping they rendered as plain code blocks.
myst_fence_as_directive = ["mermaid"]

# VENDORED MERMAID — client-side rendering that no longer depends on the
# CDN. The pinned mermaid 11 ESM build was downloaded ONCE (curl from
# https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs, which
# resolves to 11.17.2) into docs/_static/mermaid/mermaid.esm.min.mjs, and
# its dist chunks ride along under docs/_static/mermaid/chunks/ — the
# entry module imports them by RELATIVE specifier, so the vendored tree
# works offline and on ReadTheDocs without any network egress.
#
# How the loader is emitted (verified against sphinxcontrib-mermaid
# 2.1.1): the extension's per-page initializer is a <script type="module">
# whose first line is `import mermaid from <url>`; the URL comes from
# mermaid_use_local when set — its value is resolved RELATIVE to
# html_static_path into a per-page relative module specifier — while
# mermaid_version only shapes the jsDelivr CDN URL (it cannot take a
# local path), so the vendored copy is wired through mermaid_use_local.
mermaid_use_local = "mermaid/mermaid.esm.min.mjs"

# The version OF THE VENDORED COPY — inert while mermaid_use_local is
# set, and the CDN fallback (the same jsDelivr artifact) if the vendored
# file is ever removed. Kept at the exact vendored release so the
# fallback can never drift from the committed asset.
mermaid_version = "11.17.2"

# The version surfaced to every page as {{ praxamVersion }} (inline
# text and, with the :substitutions: option, inside code blocks).
# Single source of truth: package.json — the same file `release`
# above reads.
myst_substitutions = {
  "praxamVersion": _package_version or "0.3.0",
}

# -- Options for HTML output ---------------------------------------------------

html_theme = "furo"
html_title = "Praxam"

# Canonical URL of the published docs (ReadTheDocs).
html_baseurl = "https://praxam.readthedocs.io/"

# -- Open Graph (social cards) + sitemap --------------------------------------

# Per-page og:description comes from each page's content summary (the
# extension derives one); the card image is the project logo rendered
# onto the docs favicon art. og:type=website for every docs page; the
# docs carry no per-page images (the og:image is site-wide).
ogp_site_url = "https://praxam.readthedocs.io/"
ogp_image = "https://praxam.readthedocs.io/en/latest/_static/logo.png"
ogp_type = "website"
ogp_enable_meta_description = True

# sitemap.xml is generated from html_baseurl above (the canonical docs
# origin) — no extra configuration needed; the file lands in the HTML
# output root and is served at /sitemap.xml by ReadTheDocs.

# The app icon ("Prism Play" squircle) — the browser TAB icon and the
# sidebar logo, copied from public/ into docs/_static (96px favicon,
# 192px logo) so the docs ship the exact Praxam icon assets.
html_favicon = "_static/favicon.png"
html_logo = "_static/logo.png"

# Custom static files (the polish stylesheet lives in docs/_static).
html_static_path = ["_static"]
html_css_files = ["extra.css"]
# The shared layout override (docs/_templates/base.html) — broadcasts
# the site's analytics container onto every docs page. Furo's page,
# search and genindex templates extend base.html DIRECTLY (layout.html
# reaches nothing on this theme), so the base override is the one that
# broadcasts; the "!" parent reference keeps the theme's real base
# underneath.
templates_path = ["_templates"]

# Furo's view/edit-on-GitHub buttons for every page.
html_theme_options = {
  "source_repository"  : "https://github.com/HossamBalaha/Praxam",
  "source_branch"      : "main",
  "source_directory"   : "docs/",
  "top_of_page_buttons": ["view", "edit"],
}
