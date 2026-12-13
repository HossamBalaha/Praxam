/**
 * GET /api/hierarchy?name=<symbol>&kind=call|type[&refresh=1]
 *
 * One FIXED Python snippet (same trust model as /api/ast — never
 * user-supplied code) walks the project's .py files (bounded: 200
 * files, 1MB each) and emits def/class rows (+bases) and Call rows.
 * The pure tree building happens in lib/hierarchy-views.ts.
 */
import {NextResponse} from "next/server";
import {getScriptsRoot} from "@/lib/scripts";
import {findInterpreter} from "@/lib/python-interpreter";
import {lastJsonLine, runPyOnce} from "@/lib/py-exec";
import {workspaceTrustGate} from "@/lib/server-trust";
import {
    type HierarchyCallRow,
    type HierarchyDefRow,
    buildCallView,
    buildTypeView,
} from "@/lib/hierarchy-views";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WALK_PY = String.raw`
import ast, json, os, sys

MAX_FILES = 200
MAX_BYTES = 1_000_000

root = sys.argv[1]
defs, calls = [], []
n = 0
for dirpath, dirnames, filenames in os.walk(root):
    dirnames[:] = [d for d in dirnames if not d.startswith(".")]
    for fn in sorted(filenames):
        if not fn.endswith(".py"):
            continue
        if n >= MAX_FILES:
            break
        p = os.path.join(dirpath, fn)
        try:
            if os.path.getsize(p) > MAX_BYTES:
                continue
            with open(p, "r", encoding="utf-8", errors="replace") as fh:
                src = fh.read()
            tree = ast.parse(src)
        except Exception:
            continue
        n += 1
        rel = os.path.relpath(p, root).replace(os.sep, "/")

        def base_name(node):
            # LAST identifier of dotted bases. For Attribute bases (a.B,
            # pkg.mod.K) the RIGHTMOST attribute is the class name, so
            # resolve node.attr FIRST — the previous order returned the
            # module segment ("a" for "class A(a.B)") and only 3-part
            # names (pkg.mod.K) hit .attr by accident. The trailing
            # value.id fallback also covers Subscript bases (Generic[T]).
            t = getattr(node, "attr", None) or getattr(node, "id", None) or getattr(getattr(node, "value", None), "id", None)
            return t if isinstance(t, str) else None

        def walk(node, cls):
            for child in ast.iter_child_nodes(node):
                if isinstance(child, ast.FunctionDef) or isinstance(child, ast.AsyncFunctionDef):
                    defs.append({"kind": "def", "name": child.name, "cls": cls, "file": rel, "line": child.lineno, "bases": []})
                    walk(child, (cls + "." + child.name) if cls else child.name)
                elif isinstance(child, ast.ClassDef):
                    bs = [b for b in (base_name(x) for x in child.bases) if b]
                    defs.append({"kind": "class", "name": child.name, "cls": cls, "file": rel, "line": child.lineno, "bases": bs})
                    walk(child, (cls + "." + child.name) if cls else child.name)
                elif isinstance(child, ast.Call):
                    # The callee's bare name as written.
                    fn = child.func
                    nm = getattr(fn, "id", None) or getattr(fn, "attr", None)
                    if isinstance(nm, str):
                        calls.append({"name": nm, "caller": cls or "<module>", "file": rel, "line": child.lineno})
                else:
                    walk(child, cls)

        walk(tree, None)

print(json.dumps({"ok": True, "defs": defs, "calls": calls}))
`;

/**
 * WALK CACHE (#36): the walk spawns Python on EVERY GET, so two dialog
 * opens walked the project twice. The payload {defs, calls} is cached
 * per scripts root for WALK_TTL_MS; a `?refresh=1` request (the dialog's
 * Refresh button) BYPASSES a live entry and replaces it. The response
 * shape is unchanged — only whether the walk runs differs. Entries for
 * other roots (project switches) are dropped once they exceed the TTL.
 */
const WALK_TTL_MS = 15_000;
const walkCache = new Map<string, {stamp: number; payload: {defs: HierarchyDefRow[]; calls: HierarchyCallRow[]}}>();

export async function GET(request: Request) {
    const {searchParams} = new URL(request.url);
    const name = (searchParams.get("name") ?? "").trim();
    const kind = searchParams.get("kind") === "type" ? "type" : "call";
    if (!name || !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) {
        return NextResponse.json({ok: false, error: "Missing or invalid 'name'."}, {status: 400});
    }
    const root = getScriptsRoot();
    // #90 — server-side trust gate (fail-open mirror): this route
    // spawns Python; an explicitly declined workspace gets a 403.
    const trustGate = workspaceTrustGate(root);
    if (trustGate) return trustGate;
    // #36 — serve a cached walk when one is live; refresh=1 forces a
    // fresh walk (and becomes the new cached entry).
    const forceRefresh = searchParams.get("refresh") === "1";
    const live = forceRefresh ? undefined : walkCache.get(root);
    let defs: HierarchyDefRow[];
    let calls: HierarchyCallRow[];
    if (live && Date.now() - live.stamp < WALK_TTL_MS) {
        defs = live.payload.defs;
        calls = live.payload.calls;
    } else {
        const interpreter = await findInterpreter(undefined);
        const result = await runPyOnce(interpreter, ["-c", WALK_PY, root], {timeoutMs: 20_000, cwd: root});
        const parsed = lastJsonLine<{ok?: boolean; defs?: HierarchyDefRow[]; calls?: HierarchyCallRow[]}>(
            result.ok ? result.stdout : ""
        );
        if (!parsed?.ok || !Array.isArray(parsed.defs) || !Array.isArray(parsed.calls)) {
            return NextResponse.json(
                {ok: false, error: `The Python runtime failed to walk the project: ${result.stderr.slice(0, 300)}`},
                {status: 500}
            );
        }
        defs = parsed.defs;
        calls = parsed.calls;
        for (const [key, entry] of walkCache) {
            if (Date.now() - entry.stamp >= WALK_TTL_MS) walkCache.delete(key);
        }
        walkCache.set(root, {stamp: Date.now(), payload: {defs, calls}});
    }
    if (kind === "call") {
        const view = buildCallView(defs, calls, name);
        if (!view) return NextResponse.json({ok: true, found: false, kind});
        return NextResponse.json({ok: true, found: true, kind, view});
    }
    const typeView = buildTypeView(defs, name);
    if (!typeView) return NextResponse.json({ok: true, found: false, kind});
    return NextResponse.json({ok: true, found: true, kind, view: typeView});
}
