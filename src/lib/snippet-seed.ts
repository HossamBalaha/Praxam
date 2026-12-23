/**
 * snippet-seed.ts — the BUILT-IN starter snippet pack .
 *
 * Why: the snippet library (`~/.praxam-snippets.json`, served by
 * /api/snippets) started LIFE-EMPTY, so opening the Ctrl+/ Snippets
 * palette or the Snippet Manager on a fresh machine showed nothing at
 * all — reported as "Snippets and Snippet Manager are empty" even on
 * a project full of code. The library now SEEDS itself with a
 * practical starter pack the first time the file does not exist:
 * Python-first (the primary language) plus one useful entry for the
 * most-used polyglot runtimes.
 *
 * Seeding rules (deliberately simple + reliable):
 *   • seed ONLY when the snippets file is missing entirely — a user
 *     who deleted every snippet on purpose stays at zero;
 *   • the seeded rows are ordinary snippets (editable, deletable,
 *     exportable) — no special "built-in" code paths in the UI;
 *   • ids are name-based, so an imported pack that reuses a name
 *     simply updates the row instead of duplicating it.
 */

/** The shape persisted to ~/.praxam-snippets.json. */
export interface SeededSnippet {
    name: string;
    content: string;
    tags: string[];
    createdAt: number;
    updatedAt: number;
}

/** The starter pack — names double as palette prefixes. */
const STARTER_SNIPPETS: ReadonlyArray<Omit<SeededSnippet, "createdAt" | "updatedAt">> = [
    {
        name: "python main guard",
        content: [
            "def main() -> None:",
            '    print("Hello from main.")',
            "",
            "",
            'if __name__ == "__main__":',
            "    main()",
            "",
        ].join("\n"),
        tags: ["python", "starter", "boilerplate"],
    },
    {
        name: "python class scaffold",
        content: [
            'class MyClass:',
            '    """One-line summary of what this class represents."""',
            "",
            "    def __init__(self, name: str) -> None:",
            "        self.name = name",
            "",
            "    def __repr__(self) -> str:",
            '        return f"{type(self).__name__}(name={self.name!r})"',
            "",
        ].join("\n"),
        tags: ["python", "starter", "class", "oop"],
    },
    {
        name: "python dataclass",
        content: [
            "from dataclasses import dataclass, field",
            "",
            "",
            "@dataclass(slots=True)",
            "class Point:",
            "    x: float",
            "    y: float",
            "    tags: list[str] = field(default_factory=list)",
            "",
        ].join("\n"),
        tags: ["python", "starter", "dataclass"],
    },
    {
        name: "python typed function",
        content: [
            "def compute_average(values: list[float]) -> float:",
            '    """Return the arithmetic mean of a non-empty sequence."""',
            "    if not values:",
            '        raise ValueError("values must not be empty")',
            "    return sum(values) / len(values)",
            "",
        ].join("\n"),
        tags: ["python", "starter", "typing"],
    },
    {
        name: "python argparse cli",
        content: [
            "import argparse",
            "",
            "",
            "def parse_args() -> argparse.Namespace:",
            '    parser = argparse.ArgumentParser(description="Describe the tool.")',
            '    parser.add_argument("input", help="input path")',
            '    parser.add_argument("-o", "--output", default="out.txt", help="output path")',
            "    parser.add_argument(\"-v\", \"--verbose\", action=\"store_true\", help=\"chatty logging\")",
            "    return parser.parse_args()",
            "",
            "",
            "def main() -> None:",
            "    args = parse_args()",
            "    if args.verbose:",
            '        print(f"reading {args.input}")',
            "",
        ].join("\n"),
        tags: ["python", "starter", "cli", "argparse"],
    },
    {
        name: "python logging setup",
        content: [
            "import logging",
            "",
            "logging.basicConfig(",
            '    level=logging.INFO,',
            '    format="%(asctime)s %(levelname)-8s %(name)s: %(message)s",',
            ")",
            "logger = logging.getLogger(__name__)",
            "",
        ].join("\n"),
        tags: ["python", "starter", "logging"],
    },
    {
        name: "python matplotlib figure",
        content: [
            "import matplotlib",
            "",
            "matplotlib.use(\"Agg\")",
            "import matplotlib.pyplot as plt",
            "",
            "fig, ax = plt.subplots(figsize=(7, 4))",
            "ax.plot([1, 2, 3, 4], [1, 4, 2, 3], marker=\"o\")",
            "ax.set_xlabel(\"x\")",
            "ax.set_ylabel(\"y\")",
            "ax.set_title(\"Example figure\")",
            "fig.tight_layout()",
            "# Praxam captures the figure automatically — no plt.show() needed.",
            "",
        ].join("\n"),
        tags: ["python", "starter", "matplotlib", "plot"],
    },
    {
        name: "python pandas load csv",
        content: [
            "import pandas as pd",
            "",
            'df = pd.read_csv("data.csv")',
            "print(df.head())",
            "print(df.describe())",
            "",
        ].join("\n"),
        tags: ["python", "starter", "pandas", "data"],
    },
    {
        name: "python pytest test",
        content: [
            "import pytest",
            "",
            "",
            "def test_compute_average() -> None:",
            "    from my_module import compute_average",
            "",
            "    assert compute_average([2.0, 4.0]) == pytest.approx(3.0)",
            "",
        ].join("\n"),
        tags: ["python", "starter", "testing", "pytest"],
    },
    {
        name: "python timing decorator",
        content: [
            "import functools",
            "import time",
            "",
            "",
            "def timed(fn):",
            '    @functools.wraps(fn)',
            "    def wrapper(*args, **kwargs):",
            "        start = time.perf_counter()",
            "        try:",
            "            return fn(*args, **kwargs)",
            "        finally:",
            "            elapsed = time.perf_counter() - start",
            '            print(f"{fn.__name__} took {elapsed:.3f} s")',
            "",
            "    return wrapper",
            "",
        ].join("\n"),
        tags: ["python", "starter", "decorator", "profiling"],
    },
    {
        name: "python context manager",
        content: [
            "from contextlib import contextmanager",
            "",
            "",
            "@contextmanager",
            "def opened_writable(path: str):",
            "    handle = open(path, \"w\", encoding=\"utf-8\")",
            "    try:",
            "        yield handle",
            "    finally:",
            "        handle.close()",
            "",
        ].join("\n"),
        tags: ["python", "starter", "contextmanager"],
    },
    {
        name: "python retry loop",
        content: [
            "import time",
            "",
            "",
            "def retry(action, attempts: int = 3, delay: float = 1.0):",
            "    for attempt in range(1, attempts + 1):",
            "        try:",
            "            return action()",
            "        except Exception as err:  # noqa: BLE001 - re-raise on the last try",
            "            if attempt == attempts:",
            "                raise",
            '            print(f"attempt {attempt} failed ({err}); retrying in {delay}s")',
            "            time.sleep(delay)",
            "",
        ].join("\n"),
        tags: ["python", "starter", "resilience"],
    },
    {
        name: "javascript fetch json",
        content: [
            "async function loadJson(url) {",
            "  const response = await fetch(url);",
            "  if (!response.ok) {",
            "    throw new Error(`HTTP ${response.status} for ${url}`);",
            "  }",
            "  return response.json();",
            "}",
            "",
        ].join("\n"),
        tags: ["javascript", "starter", "fetch", "async"],
    },
    {
        name: "bash strict header",
        content: [
            "#!/usr/bin/env bash",
            "set -euo pipefail",
            "IFS=$'\\n\\t'",
            "",
            'echo "strict mode on: errors, unset vars and pipe failures all abort"',
            "",
        ].join("\n"),
        tags: ["bash", "starter", "safety"],
    },
    {
        name: "r load csv summary",
        content: [
            "df <- read.csv(\"data.csv\")",
            "head(df)",
            "summary(df)",
            "str(df)",
            "",
        ].join("\n"),
        tags: ["r", "starter", "data"],
    },
    {
        name: "matlab function header",
        content: [
            "function out = myFunction(in)",
            "%MYFUNCTION One-line summary of what the function does.",
            "%   out = MYFUNCTION(in) describes the transform.",
            "",
            "arguments",
            "    in (:, :) double",
            "end",
            "",
            "out = in;",
            "end",
            "",
        ].join("\n"),
        tags: ["matlab", "starter", "function"],
    },
];

/** Build the seeded library (createdAt anchored to a fixed epoch so
 *  the pure helper stays unit-testable — the API stamps real time). */
export function buildStarterSnippets(now: number = Date.now()): SeededSnippet[] {
    return STARTER_SNIPPETS.map((snippet) => ({
        ...snippet,
        createdAt: now,
        updatedAt: now,
    }));
}

/** How many entries the starter pack carries (surface copy + tests). */
export const STARTER_SNIPPET_COUNT = STARTER_SNIPPETS.length;
