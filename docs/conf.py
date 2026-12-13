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
version = _package_version or "0.3.0"
release = _package_version or "0.3.0"

# -- General configuration ---------------------------------------------------

extensions = [
    "myst_parser",
    "sphinxcontrib.mermaid",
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

# Pin the mermaid.js version the rendered pages load (the extension's
# default pulls the latest from the CDN at view time — pinning keeps
# published diagrams stable and reproducible).
mermaid_version = "11"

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

# The app icon ("Prism Play" squircle) — the browser TAB icon and the
# sidebar logo, copied from public/ into docs/_static (96px favicon,
# 192px logo) so the docs ship the exact Praxam icon assets.
html_favicon = "_static/favicon.png"
html_logo = "_static/logo.png"

# Custom static files (the polish stylesheet lives in docs/_static).
html_static_path = ["_static"]
html_css_files = ["extra.css"]

# Furo's view/edit-on-GitHub buttons for every page.
html_theme_options = {
    "source_repository": "https://github.com/HossamBalaha/Praxam",
    "source_branch": "main",
    "source_directory": "docs/",
    "top_of_page_buttons": ["view", "edit"],
}
