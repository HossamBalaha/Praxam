/**
 * Project blueprints — the starter-kit catalog shared by THREE
 * surfaces:
 *   • the ScaffoldDialog (create the folders + files inside a real
 *     project, on disk);
 *   • the public /templates gallery page (the browsable catalog —
 *     each card links to /ide/?template=<id>);
 *   • the IDE's ?template= boot (open a blueprint's files as
 *     preloaded in-memory drafts — nothing touches disk until Save
 *     As).
 *
 * One module so a blueprint added here lights up everywhere at once.
 * Plain data only: no "use client", no DOM — safe to import from
 * server components.
 */

/** A ready-made mini-project skeleton. */
export interface Blueprint {
    /** The URL-safe id (also the ?template= deep-link key). */
    id: string;
    /** Human name shown in cards. */
    name: string;
    /** One-line description. */
    description: string;
    /** The folders the scaffold creates (relative paths). */
    folders: string[];
    /** The starter files (path + full content). */
    files: Array<{ path: string; content: string }>;
}

/** The catalog. */
export const BLUEPRINTS: readonly Blueprint[] = [
    {
        id: "data-analysis",
        name: "Data analysis project",
        description: "Data / Notebooks / Plots / Scripts split with a starter loader.",
        folders: ["Data", "Notebooks", "Plots", "Scripts"],
        files: [
            {
                path: "Scripts/LoadData.py",
                content: `"""Load every table in ../Data and print a quick summary."""\nimport pathlib\n\nimport pandas as pd\n\ndataDir = pathlib.Path(__file__).resolve().parent.parent / "Data"\n\nfor tablePath in sorted(dataDir.iterdir()):\n    if tablePath.suffix.lower() in (".csv", ".tsv"):\n        frame = pd.read_csv(tablePath)\n        print(f"{tablePath.name}: {frame.shape[0]} rows x {frame.shape[1]} cols")\n`,
            },
            {
                path: "README.md",
                content: `# Data analysis project\n\n- \`Data/\` — raw tables (CSV / TSV)\n- \`Notebooks/\` — exploratory notebooks\n- \`Plots/\` — generated figures\n- \`Scripts/\` — runnable analysis scripts\n`,
            },
        ],
    },
    {
        id: "package-skeleton",
        name: "Package skeleton",
        description: "src/ + tests/ layout with an importable module and a pytest.",
        folders: ["Src/MyPackage", "Tests"],
        files: [
            {
                path: "Src/MyPackage/Core.py",
                content: `"""MyPackage core module."""\n\n\ndef Greet(who: str = "world") -> str:\n    """Return a friendly greeting."""\n    return f"Hello, {who}!"\n`,
            },
            {
                path: "Src/MyPackage/__init__.py",
                content: `"""MyPackage — a Praxam-scaffolded package."""\n\nfrom .Core import Greet\n\n__all__ = ["Greet"]\n`,
            },
            {
                path: "Tests/TestCore.py",
                content: `"""Tests for MyPackage.Core."""\nfrom MyPackage.Core import Greet\n\n\ndef TestGreetDefault():\n    assert Greet() == "Hello, world!"\n\n\ndef TestGreetName():\n    assert Greet("Praxam") == "Hello, Praxam!"\n`,
            },
        ],
    },
    {
        id: "ml-experiment",
        name: "ML experiment",
        description: "Data / Models / Runs layout with a seeded experiment script.",
        folders: ["Data", "Models", "Runs"],
        files: [
            {
                path: "RunExperiment.py",
                content: `"""A seeded, reproducible experiment stub."""\nimport random\n\nimport numpy as np\n\nseed = 42\nrandom.seed(seed)\nnp.random.seed(seed)\n\nsampleCount = 200\nfeatures = np.random.normal(size=(sampleCount, 4))\nlabels = (features[:, 0] > 0).astype(int)\n\nprint(f"features: {features.shape}, positive labels: {int(labels.sum())}")\nprint("Replace this stub with your real pipeline.")\n`,
            },
        ],
    },
    {
        id: "report-bundle",
        name: "Report bundle",
        description: "Figures / Sections / data sidecar for a written report.",
        folders: ["Figures", "Sections", "Data"],
        files: [
            {
                path: "README.md",
                content: `# Report bundle\n\n- \`Figures/\` — exported plots\n- \`Sections/\` — one Markdown file per section\n- \`Data/\` — the tables behind the figures\n`,
            },
        ],
    },
    {
        id: "cli-tool",
        name: "CLI tool",
        description: "argparse command-line app with subcommands and a pytest.",
        folders: ["Tests"],
        files: [
            {
                path: "Main.py",
                content: `"""A small command-line tool with subcommands.\n\nRun with: python Main.py greet --name Praxam\n          python Main.py stats --numbers 3 1 4 1 5\n"""\nimport argparse\nimport statistics\n\n\ndef BuildParser() -> argparse.ArgumentParser:\n    parser = argparse.ArgumentParser(prog="CliTool", description="A scaffolded CLI tool.")\n    sub = parser.add_subparsers(dest="command", required=True)\n\n    greet = sub.add_parser("greet", help="Print a greeting")\n    greet.add_argument("--name", default="world", help="Who to greet")\n\n    stats = sub.add_parser("stats", help="Summary statistics for numbers")\n    stats.add_argument("--numbers", nargs="+", type=float, required=True)\n\n    return parser\n\n\ndef Main(argv: list[str] | None = None) -> int:\n    args = BuildParser().parse_args(argv)\n    if args.command == "greet":\n        print(f"Hello, {args.name}!")\n    elif args.command == "stats":\n        print(f"count: {len(args.numbers)}")\n        print(f"mean:  {statistics.mean(args.numbers):.3f}")\n        print(f"stdev: {statistics.stdev(args.numbers):.3f}" if len(args.numbers) > 1 else "stdev: n/a")\n    return 0\n\n\nif __name__ == "__main__":\n    raise SystemExit(Main())\n`,
            },
            {
                path: "Tests/TestCli.py",
                content: `"""Tests for the CLI tool."""\nimport Main\n\n\ndef TestGreetDefault(capsys):\n    assert Main.Main(["greet"]) == 0\n    assert "Hello, world!" in capsys.readouterr().out\n\n\ndef TestStats():\n    assert Main.Main(["stats", "--numbers", "1", "2", "3"]) == 0\n`,
            },
            {
                path: "README.md",
                content: `# CLI tool\n\n- \`Main.py\` — argparse entry point with \`greet\` and \`stats\` subcommands\n- \`Tests/\` — pytest suite\n\nAdd new subcommands in \`BuildParser()\` and dispatch them in \`Main()\`.\n`,
            },
        ],
    },
    {
        id: "fastapi-app",
        name: "FastAPI web app",
        description: "App/Routers/Src layout with a ready-to-run API and tests.",
        folders: ["App", "Routers", "Src", "Tests"],
        files: [
            {
                path: "Server.py",
                content: `"""FastAPI application entry point.\n\nRun with:  uvicorn Server:app --reload\nRequires:  pip install fastapi uvicorn\n"""\nfrom fastapi import FastAPI\n\nfrom Routers import Items\n\napp = FastAPI(title="Scaffolded API")\n\napp.include_router(Items.router)\n\n\n@app.get("/")\ndef Root() -> dict:\n    """Service banner."""\n    return {"service": "scaffolded-api", "docs": "/docs"}\n`,
            },
            {
                path: "Routers/Items.py",
                content: `"""Items router — CRUD over an in-memory store."""\nfrom fastapi import APIRouter, HTTPException\n\nfrom Src import Store\n\nrouter = APIRouter(prefix="/items", tags=["items"])\n\n\n@router.get("")\ndef ListItems() -> list[dict]:\n    return Store.All()\n\n\n@router.post("")\ndef CreateItem(item: dict) -> dict:\n    return Store.Add(item)\n\n\n@router.get("/{itemId}")\ndef ReadItem(itemId: int) -> dict:\n    found = Store.Get(itemId)\n    if found is None:\n        raise HTTPException(status_code=404, detail="Item not found")\n    return found\n`,
            },
            {
                path: "Src/Store.py",
                content: `"""A tiny in-memory item store (id-keyed)."""\nfrom typing import Any\n\n_items: dict[int, dict[str, Any]] = {}\n_nextId = 1\n\n\ndef Reset() -> None:\n    """Clear the store (used by tests)."""\n    global _nextId\n    _items.clear()\n    _nextId = 1\n\n\ndef Add(item: dict[str, Any]) -> dict[str, Any]:\n    global _nextId\n    saved = {"id": _nextId, **item}\n    _items[_nextId] = saved\n    _nextId += 1\n    return saved\n\n\ndef Get(itemId: int) -> dict[str, Any] | None:\n    return _items.get(itemId)\n\n\ndef All() -> list[dict[str, Any]]:\n    return list(_items.values())\n`,
            },
            {
                path: "Routers/__init__.py",
                content: `"""Routers package."""\n`,
            },
            {
                path: "Src/__init__.py",
                content: `"""Src package."""\n`,
            },
            {
                path: "Tests/TestApi.py",
                content: `"""API tests (requires httpx for FastAPI's TestClient)."""\nfrom fastapi.testclient import TestClient\n\nimport Server\nfrom Src import Store\n\n\ndef TestRootAndItems():\n    Store.Reset()\n    client = TestClient(Server.app)\n    assert client.get("/").json()["service"] == "scaffolded-api"\n    created = client.post("/items", json={"name": "widget"}).json()\n    assert created["id"] == 1\n    assert client.get("/items/1").json()["name"] == "widget"\n    assert client.get("/items/999").status_code == 404\n`,
            },
            {
                path: "README.md",
                content: `# FastAPI web app\n\n- \`Server.py\` — the app factory; run \`uvicorn Server:app --reload\`\n- \`Routers/\` — one file per API area\n- \`Src/\` — plain-Python services the routers call\n- \`Tests/\` — TestClient-based pytest suite\n\nInteractive docs live at \`/docs\` (Swagger) once the server runs.\n`,
            },
        ],
    },
];

/** Look up a blueprint by its deep-link id (null when unknown). */
export function blueprintById(id: string): Blueprint | null {
    return BLUEPRINTS.find((b) => b.id === id) ?? null;
}

/** Read the ?template=<id> param off the current location (client
 *  only; null when absent). Used by the IDE's boot to preload a
 *  gallery starter kit as in-memory drafts. */
export function templateIdFromUrl(): string | null {
    if (typeof window === "undefined") return null;
    try {
        const value = new URLSearchParams(window.location.search).get("template");
        return value && /^[a-z0-9-]{1,60}$/i.test(value) ? value : null;
    } catch {
        return null;
    }
}
