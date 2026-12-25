#!/usr/bin/env python3
"""CountDocsStats.py — the repo-tree counters behind docs/_static/counts.json.

Every count the documentation quotes is COUNTED HERE from the actual tree —
never hand-typed. Run at release time (and whenever the tree changes):

    python3 docs/CountDocsStats.py > docs/_static/counts.json

The JSON is consumed two ways:
  * docs pages quote the numbers (they must match this file exactly);
  * docs/_static/composition.svg (the architecture page's module-composition
    figure) is drawn from these values.

Stdlib only, no third-party imports. Each counter names the exact source
files it walks so a reviewer can re-derive any number.

Every emitted path is POSIX-style (forward slashes) on EVERY OS: the drift
gate (scripts/check-docs-counts.mjs) compares this JSON byte-for-byte
against the committed docs/_static/counts.json, and str(relative_to(...))
used to emit the OS-native separator — backslashes on Windows — so the
same tree recounted differently per platform and false-failed the gate.
"""

import json
import pathlib
import re
import sys
from collections import OrderedDict

ROOT = pathlib.Path(__file__).resolve().parent.parent  # the repository root


def rel(p: pathlib.Path, base: pathlib.Path = ROOT) -> str:
    """Path relative to base, always with forward slashes (see the module
docstring: the JSON must be byte-identical on Windows and POSIX)."""
    return p.relative_to(base).as_posix()


def count_api_routes() -> "OrderedDict[str, int]":
    """API route counts under src/app/api: every ``route.ts`` file and the
    unique folders that hold one (nested folders included — a folder with
    two routes still counts once)."""
    api = ROOT / "src" / "app" / "api"
    files = sorted(p for p in api.rglob("route.ts") if p.is_file())
    dirs = sorted({rel(p.parent, api) for p in files})
    return OrderedDict([("api_route_files", len(files)), ("api_route_dirs", len(dirs))])


def count_components() -> "OrderedDict[str, int]":
    """Component counts: top-level src/components/*.tsx (the app components
    the docs catalog) and the src/components/toolbox, settings, site and
    ui/ subfolders, each reported separately."""
    comp = ROOT / "src" / "components"
    top = sorted(p.name for p in comp.glob("*.tsx") if p.is_file())
    out = OrderedDict([("components_top_level", len(top))])
    for sub in ("toolbox", "settings", "site", "ui"):
        d = comp / sub
        n = len(list(d.glob("*.tsx"))) if d.is_dir() else 0
        out[f"components_{sub}"] = n
    return out


def count_lib_and_hooks() -> "OrderedDict[str, int]":
    """Pure lib modules (top-level src/lib/*.ts) and React hooks
    (src/hooks/*)."""
    lib = ROOT / "src" / "lib"
    hooks = ROOT / "src" / "hooks"
    return OrderedDict([
        ("lib_modules", len(list(lib.glob("*.ts")))),
        ("lib_examples_data_modules", len(list((lib / "examples-data").glob("*.ts")))),
        ("hooks", len(list(hooks.glob("*")))),
    ])


def count_tests() -> "OrderedDict[str, int]":
    """Unit test files across every __tests__ directory under src/ (the
    repo's actual layout: src/lib/__tests__, src/layout/__tests__,
    src/components/ui/__tests__), plus the Playwright e2e specs."""
    unit: dict[str, int] = {}
    total = 0
    for d in sorted((ROOT / "src").rglob("__tests__")):
        if not d.is_dir():
            continue
        n = len([p for p in d.iterdir() if p.is_file() and re.search(r"\.test\.tsx?$", p.name)])
        if n:
            unit[rel(d)] = n
            total += n
    e2e = len(list((ROOT / "e2e").glob("*.spec.ts")))
    return OrderedDict([
        ("unit_test_files", total),
        ("unit_test_files_by_dir", unit),
        ("e2e_specs", e2e),
    ])


def count_menus() -> "OrderedDict[str, int]":
    """Top-level menubar menus: every ``<MenubarMenu value="...">`` across
    the component tree (menu-bar.tsx, collaborate-menu.tsx and
    extensions-menu.tsx each own some)."""
    values: dict[str, str] = {}
    for p in (ROOT / "src" / "components").rglob("*.tsx"):
        try:
            text = p.read_text(encoding="utf-8")
        except OSError:
            continue
        for m in re.finditer(r'<MenubarMenu\s+value="([a-z0-9-]+)"', text):
            values.setdefault(m.group(1), rel(p))
    return OrderedDict([
        ("menus", len(values)),
        ("menus_by_value", OrderedDict(sorted(values.items()))),
    ])


def count_settings() -> "OrderedDict[str, int]":
    """Settings dialog counts: the rendered tabs (``<TabsTrigger value=`` in
    settings-dialog.tsx) and the search-index entries (one ``tab: "..."``
    field per SETTINGS_INDEX row — the index the docs quote as
    "indexed settings")."""
    sd = ROOT / "src" / "components" / "settings-dialog.tsx"
    text = sd.read_text(encoding="utf-8")
    tabs = re.findall(r'<TabsTrigger\s+value="([a-z0-9]+)"', text)
    start = text.index("const SETTINGS_INDEX")
    end = re.search(r"\n\];", text[start:])
    section = text[start:start + (end.start() if end else len(text))]
    # Every index row carries exactly one `tab: "…"` field (the array is
    # flat) — counting the fields counts the rows, whatever their layout.
    entries = re.findall(r'\btab:\s*"[a-z0-9]+"', section)
    return OrderedDict([
        ("settings_tabs", len(tabs)),
        ("settings_tab_ids", tabs),
        ("settings_index_entries", len(entries)),
    ])


def count_docs_pages() -> "OrderedDict[str, int]":
    """Every Markdown page under docs/ (the changelog mirrors are counted
    separately from the hand-written pages)."""
    docs = ROOT / "docs"
    all_md = [p for p in docs.rglob("*.md") if p.is_file()]
    changelog = [p for p in all_md if p.parent.name == "changelog"]
    return OrderedDict([
        ("docs_pages", len(all_md)),
        ("docs_changelog_mirrors", len(changelog)),
        ("docs_handwritten_pages", len(all_md) - len(changelog)),
    ])


def count_languages() -> "OrderedDict[str, int]":
    """Language counts from two sources:
      * prism-language.ts — the distinct Prism grammar ids the kind router
        can return (Python is highlighted through its own path, so the
        runnable-language figure adds it explicitly);
      * language-runtimes.ts — the RUNTIME_DEFS registry entries (the
        non-Python runtimes; +1 for Python gives the documented
        "Python + N more" figure)."""
    prism = (ROOT / "src" / "lib" / "prism-language.ts").read_text(encoding="utf-8")
    grammars = sorted(set(re.findall(r'return "([a-z]+)"', prism)))
    runtimes_text = (ROOT / "src" / "lib" / "language-runtimes.ts").read_text(encoding="utf-8")
    start = runtimes_text.index("export const RUNTIME_DEFS")
    end = re.search(r"\nconst [A-Z_]+", runtimes_text[start:])
    section = runtimes_text[start:start + (end.start() if end else len(runtimes_text))]
    runtime_ids = re.findall(r'^\s*id:\s*"([a-z0-9.+-]+)"', section, re.M)
    return OrderedDict([
        ("prism_grammars", len(grammars)),
        ("prism_grammar_ids", grammars),
        ("runtime_registry_entries", len(runtime_ids)),
        ("runtime_languages_with_python", len(runtime_ids) + 1),
    ])


def count_themes() -> "OrderedDict[str, int]":
    """Interface themes: the ``id: "..."`` entries of the UI_THEMES array in
    src/lib/ui-themes.ts."""
    text = (ROOT / "src" / "lib" / "ui-themes.ts").read_text(encoding="utf-8")
    start = text.index("export const UI_THEMES")
    end = re.search(r"\n\]\s*(?:as\s+const)?\s*;", text[start:])
    section = text[start:start + (end.start() if end else len(text))]
    ids = re.findall(r'^\s*id:\s*"([a-z0-9-]+)"', section, re.M)
    return OrderedDict([("ui_themes", len(ids))])


def count_misc() -> "OrderedDict[str, int]":
    """A few quoted extras: rebindable shortcuts and the P2P-era collab
    wire kinds (the collaboration guide's op table is generated from the
    relay's own validation set)."""
    shortcuts = (ROOT / "docs" / "shortcuts.md")
    n_shortcuts = 0
    if shortcuts.exists():
        m = re.search(r"(\d+)\s+rebindable", shortcuts.read_text(encoding="utf-8"))
        if m:
            n_shortcuts = int(m.group(1))
    relay = (ROOT / "src" / "app" / "api" / "collab" / "route.ts").read_text(encoding="utf-8")
    op_kinds = sorted(set(re.findall(r'kind:\s*"(frame|input|audio|voice|term|terminput)"', relay)))
    presence_kinds = sorted(set(re.findall(r'kind:\s*"(uiaction|cryptocap|cssmiss|viewport|quality|pointer|ping|pong|scopereq|gpointer|board|review|webrtc)"', relay)))
    return OrderedDict([
        ("rebindable_shortcuts", n_shortcuts),
        ("collab_op_kinds", op_kinds),
        ("collab_presence_kinds", presence_kinds),
    ])


def count_settings_rows_per_tab() -> "OrderedDict[str, object]":
    """Settings catalog rows grouped by their tab: every SETTINGS_INDEX row
    in settings-dialog.tsx carries exactly one ``tab: "..."`` field — the
    docs' settings page figure is drawn from these per-tab counts."""
    sd = ROOT / "src" / "components" / "settings-dialog.tsx"
    text = sd.read_text(encoding="utf-8")
    start = text.index("const SETTINGS_INDEX")
    end = re.search(r"\n\];", text[start:])
    section = text[start:start + (end.start() if end else len(text))]
    per_tab: dict[str, int] = {}
    for m in re.finditer(r"\btab:\s*\"([a-z0-9]+)\"", section):
        per_tab[m.group(1)] = per_tab.get(m.group(1), 0) + 1
    return OrderedDict([
        ("settings_rows_per_tab", OrderedDict(sorted(per_tab.items(), key=lambda kv: -kv[1]))),
    ])


def count_shortcut_bindings() -> "OrderedDict[str, object]":
    """Rebindable shortcuts grouped by their SHORTCUT_GROUPS label in
    src/lib/shortcuts.ts (one ``id:`` entry per binding inside each
    group)."""
    sc = ROOT / "src" / "lib" / "shortcuts.ts"
    text = sc.read_text(encoding="utf-8")
    start = text.index("export const SHORTCUT_GROUPS")
    end = re.search(r"\n\];", text[start:])
    section = text[start:start + (end.start() if end else len(text))]
    per_group: dict[str, int] = {}
    current: str | None = None
    for line in section.splitlines():
        m = re.search(r"group:\s*\"([^\"]+)\"", line)
        if m:
            current = m.group(1)
            per_group.setdefault(current, 0)
        m2 = re.search(r"\bid:\s*\"([A-Za-z0-9.]+)\"", line)
        if m2 and current:
            per_group[current] += 1
    return OrderedDict([
        ("shortcut_bindings_per_group", OrderedDict(sorted(per_group.items(), key=lambda kv: -kv[1]))),
        ("shortcut_bindings_total", sum(per_group.values())),
    ])


def count_ambient_tracks() -> "OrderedDict[str, object]":
    """Ambient sounds per category: every ``category: "..."`` line inside
    the TRACKS array of src/lib/ambient.ts."""
    amb = ROOT / "src" / "lib" / "ambient.ts"
    text = amb.read_text(encoding="utf-8")
    per_category: dict[str, int] = {}
    for m in re.finditer(r"category:\s*\"([^\"]+)\"", text):
        per_category[m.group(1)] = per_category.get(m.group(1), 0) + 1
    return OrderedDict([
        ("ambient_tracks_per_category", OrderedDict(sorted(per_category.items(), key=lambda kv: -kv[1]))),
        ("ambient_tracks_total", sum(per_category.values())),
    ])


def count_examples_per_language() -> "OrderedDict[str, object]":
    """Curated example library entries per language, counted from the
    ``ex("...")`` call sites in src/lib/examples-data/*.ts (the _helpers
    and _tokens modules carry none). The file stem's prefix maps to the
    language label the docs use."""
    data = ROOT / "src" / "lib" / "examples-data"
    label_map = {
        "python": "Python", "c": "C", "cpp": "C++", "go": "Go", "java": "Java",
        "json": "JSON", "julia": "Julia", "kotlin": "Kotlin", "lua": "Lua",
        "markdown": "Markdown", "matlab": "MATLAB", "perl": "Perl", "php": "PHP",
        "powershell": "PowerShell", "r": "R", "ruby": "Ruby", "rust": "Rust",
        "shell": "Shell", "sql": "SQL", "swift": "Swift", "text": "Text",
        "yaml": "YAML", "web-dev": "Web (HTML/CSS/JS)", "web-design": "Web (HTML/CSS/JS)", "web": "Web (HTML/CSS/JS)",
        "other": "Other configs", "batch": "Batch", "project-files": "Project files",
    }
    per_language: dict[str, int] = {}
    for f in sorted(data.glob("*.ts")):
        if f.name.startswith("_"):
            continue
        stem = f.name.replace("-examples.ts", "").replace("-2.ts", "").replace("-a.ts", "").replace("-b.ts", "")
        stem = re.sub(r"-(?:examples|2|a|b|3|4|5|6|7)$", "", stem)
        prefix = stem.split("-")[0]
        label = label_map.get(prefix, prefix.capitalize() if prefix else "Other")
        text = f.read_text(encoding="utf-8")
        n = len(re.findall(r"\bex\(\"", text))
        if n:
            per_language[label] = per_language.get(label, 0) + n
    return OrderedDict([
        ("examples_per_language", OrderedDict(sorted(per_language.items(), key=lambda kv: -kv[1]))),
        ("examples_total", sum(per_language.values())),
    ])


def main() -> int:
    counts: "OrderedDict[str, object]" = OrderedDict()
    counts.update(count_api_routes())
    counts.update(count_components())
    counts.update(count_lib_and_hooks())
    counts.update(count_tests())
    counts.update(count_menus())
    counts.update(count_settings())
    counts.update(count_docs_pages())
    counts.update(count_languages())
    counts.update(count_themes())
    counts.update(count_misc())
    counts.update(count_settings_rows_per_tab())
    counts.update(count_shortcut_bindings())
    counts.update(count_ambient_tracks())
    counts.update(count_examples_per_language())
    json.dump(counts, sys.stdout, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
