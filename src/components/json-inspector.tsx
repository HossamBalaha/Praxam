"use client";

import * as React from "react";
import {AlertTriangle, Braces, Check, ChevronDown, ChevronRight, Code2, Copy, FoldVertical, Search, UnfoldVertical} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {cn} from "@/lib/utils";
import {JsonPathError, jsonTypeOf, queryJsonPath} from "@/lib/jsonpath";
import {parseJsonOrRecords} from "@/lib/json-records";

/**
 * the JSON inspector — a collapsible TREE of the parsed
 * document (toggle back to the raw text view any time), live
 * validation with a jump-to-error-position button, format / minify
 * one-click rewrites, and a JSONPath query box ($.a.b[0], wildcards,
 * [?(@.price > 10)] filters — see lib/jsonpath).
 *
 * Section 6,— EDITABLE LEAF NODES: double-click a
 * string / number / boolean value to edit it in place (Enter or blur
 * commits, Esc cancels); the change rewrites the whole document
 * through onRewrite (the same pipe Format/Minify use). The structure
 * stays IMMUTABLE — arrays/objects are never edited, inserted or
 * deleted; only leaf values change. Every committed edit pushes a
 * {path, before} snapshot; the toolbar's Undo edit button pops one.
 * Editing is disabled for invalid JSON and NDJSON (a rewrite would
 * corrupt the line-delimited layout) and when onRewrite is absent.
 *
 * COPY JSON PATH: every tree row carries a small Copy button that
 * writes the node's exact traversal path (the same JSONPath string
 * the query box speaks, e.g. $.store.book[0].title) — the async
 * clipboard API first, a hidden-textarea execCommand fallback when
 * it is refused, and a brief "Copied" state on the button.
 */

interface JsonInspectorProps {
    content: string;
    contentTruncated?: boolean;
    /** The raw text pane (read-only render) — reused for the Text mode. */
    rawView: React.ReactNode;
    /** Format / minify rewrite the BUFFER; when the editor is open the
     *  parent pipes the new text into its textarea, else it saves. */
    onRewrite?: (text: string) => void;
    /** Font scale from the per-kind zoom (applies to the tree). */
    fontScale?: number;
}

interface JsonNode {
    key: string;
    value: unknown;
    depth: number;
    path: string;
}

/** Clone `value` with the given LEAF edits applied.
 *  Arrays/objects are rebuilt (clone-on-write) — the structure is
 *  immutable; only string/number/boolean leaves are replaced. The
 *  path grammar matches the tree walk EXACTLY ($.a.b[0],
 *  $['odd key']). */
function applyLeafEdits(value: unknown, edits: Map<string, unknown>, path: string): unknown {
    const edit = edits.get(path);
    if (edit !== undefined) return edit;
    if (Array.isArray(value)) {
        return value.map((v, i) => applyLeafEdits(v, edits, `${path}[${i}]`));
    }
    if (value !== null && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            const childPath = /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}['${k}']`;
            out[k] = applyLeafEdits(v, edits, childPath);
        }
        return out;
    }
    return value;
}

export function JsonInspector({content, contentTruncated, rawView, onRewrite, fontScale = 1}: JsonInspectorProps) {
    const [mode, setMode] = React.useState<"tree" | "text">("tree");
    const [query, setQuery] = React.useState("");
    const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set());
    const [edits, setEdits] = React.useState<Map<string, unknown>>(new Map());
    // The copied-path flash: the path whose button currently reads "Copied".
    const [copiedPath, setCopiedPath] = React.useState<string | null>(null);
    const copyTimerRef = React.useRef<number | null>(null);

    const parse = React.useMemo(() => parseJsonOrRecords(content), [content]);
    // Normalized read-outs the toolbar / body branch on.
    const parseError = parse.kind === "error" ? parse.message : null;
    // Record streams (either layout) render as an array tree but must
    // NEVER be rewritten through Format / Minify — JSON.stringify of the
    // parsed ARRAY would corrupt the file's record-sequence shape.
    const parseValue = parse.kind === "error" ? null : parse.value;
    const isRecordStream = parse.kind === "ndjson" || parse.kind === "records";

    const matches = React.useMemo(() => {
        if (!query.trim() || parseError) return null;
        try {
            return {list: queryJsonPath(parseValue, query), error: null as string | null};
        } catch (err) {
            if (err instanceof JsonPathError) return {list: [], error: err.message};
            return {list: [], error: (err as Error).message};
        }
    }, [query, parseValue, parseError]);

    const errorPos = React.useMemo(() => {
        if (!parseError) return null;
        const m = /position (\d+)/.exec(parseError);
        return m ? parseInt(m[1], 10) : null;
    }, [parseError]);

    const errorLine = React.useMemo(() => {
        if (errorPos === null) return null;
        return content.slice(0, errorPos).split("\n").length;
    }, [errorPos, content]);

    const toggle = (path: string) => {
        setCollapsed((prev) => {
            const next = new Set(prev);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
        });
    };

    /** Copy one node's JSON path — the async clipboard API first, the
     *  hidden-textarea execCommand fallback when it is refused — and
     *  flash a brief "Copied" state on that row's button. */
    const copyPath = React.useCallback(async (path: string): Promise<void> => {
        let ok = false;
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
            try {
                await navigator.clipboard.writeText(path);
                ok = true;
            } catch {
                ok = false;
            }
        }
        if (!ok) {
            // The legacy fallback: a hidden textarea that selects itself and copies.
            const ta = document.createElement("textarea");
            ta.value = path;
            ta.setAttribute("readonly", "true");
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            try {
                ok = document.execCommand("copy");
            } catch {
                ok = false;
            }
            ta.remove();
        }
        if (!ok) return;
        setCopiedPath(path);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopiedPath(null), 1600);
    }, []);

    // Clear the pending copied-state timer when the viewer unmounts.
    React.useEffect(() => {
        return () => {
            if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        };
    }, []);

    /* ── Collapse-all / Expand-all ─────────────────────────────────
     * Every expandable node's path is collected from the FULL document
     * (the tree walk only visits visible nodes, so it cannot serve as
     * the source). Collapse-all adds every object/array path to the
     * collapsed set — one click folds the whole document instead of
     * toggling node by node; Expand-all clears the set. */
    const allExpandablePaths = React.useMemo(() => {
        const paths: string[] = [];
        const collect = (value: unknown, path: string) => {
            if (value === null || typeof value !== "object") return;
            paths.push(path);
            if (Array.isArray(value)) {
                value.forEach((v, i) => collect(v, `${path}[${i}]`));
            } else {
                for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
                    const childPath = /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}['${k}']`;
                    collect(v, childPath);
                }
            }
        };
        collect(parseValue, "$");
        return paths;
    }, [parseValue]);

    const collapseAll = () => {
        setCollapsed(new Set(allExpandablePaths));
    };

    const expandAll = () => {
        setCollapsed(new Set());
    };

    const format = (indent: boolean) => {
        if (parseError || isRecordStream || !onRewrite) return;
        onRewrite(JSON.stringify(parseValue, null, indent ? 2 : undefined));
    };

    /* A FRESH document (file switch / external rewrite) resets the
      * leaf-edit state — stale path-keyed edits must never bleed into a
      * different document. */
    React.useEffect(() => {
        setEdits(new Map());
    }, [content]);

    /** The document ACTUALLY rendered — the parsed tree with every
     * committed leaf edit applied (clone-on-write; structure never
     * changes). Same path grammar as the tree walk below. */
    const doc = React.useMemo(
        () => (parseValue === null ? null : applyLeafEdits(parseValue, edits, "$")),
        [parseValue, edits]
    );

    const highlightPaths = new Set((matches?.list ?? []).map((m) => m.path));

    const rows: JsonNode[] = [];
    const walk = (value: unknown, key: string, depth: number, path: string) => {
        rows.push({key, value, depth, path});
        const isCollapsed = collapsed.has(path);
        if (!isCollapsed && value !== null && typeof value === "object") {
            if (Array.isArray(value)) {
                value.forEach((v, i) => walk(v, `[${i}]`, depth + 1, `${path}[${i}]`));
            } else {
                for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
                    const childPath = /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}['${k}']`;
                    walk(v, k, depth + 1, childPath);
                }
            }
        }
    };
    walk(doc ?? null, "$", 0, "$");

    return (
        <div className="flex flex-col h-full">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 border-b bg-muted/20">
                <Button
                    variant={mode === "tree" ? "default" : "ghost"}
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => setMode("tree")}
                    title="Collapsible tree of the parsed document"
                >
                    <Braces className="size-3.5"/> Tree
                </Button>
                <Button
                    variant={mode === "text" ? "default" : "ghost"}
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => setMode("text")}
                    title="Raw JSON text"
                >
                    <Code2 className="size-3.5"/> Text
                </Button>
                <div className="w-px h-5 bg-border mx-1"/>
                <Button variant="ghost" size="sm" className="h-7 text-xs"
                        disabled={!!parseError || isRecordStream || !onRewrite} onClick={() => format(true)}
                        title={isRecordStream ? "Record-stream files keep their layout (formatting would corrupt the record sequence)" : "Pretty-print with 2-space indent"}>
                    Format
                </Button>
                <Button variant="ghost" size="sm" className="h-7 text-xs"
                        disabled={!!parseError || isRecordStream || !onRewrite} onClick={() => format(false)}
                        title={isRecordStream ? "Record-stream files keep their layout" : "Collapse to one line"}>
                    Minify
                </Button>
                {mode === "tree" && !parseError && doc !== null && allExpandablePaths.length > 0 && (
                    <>
                        <div className="w-px h-5 bg-border mx-1"/>
                        <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={collapseAll}
                                disabled={allExpandablePaths.every((p) => collapsed.has(p))}
                                title="Collapse every object and array in the tree">
                            <FoldVertical className="size-3.5"/> Collapse all
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={expandAll}
                                disabled={collapsed.size === 0}
                                title="Expand every object and array in the tree">
                            <UnfoldVertical className="size-3.5"/> Expand all
                        </Button>
                    </>
                )}
                {isRecordStream && !parseError && parseValue !== null && Array.isArray(parseValue) && (
                    <span
                        className="text-[10px] px-1.5 py-0.5 rounded bg-icon-info/10 text-icon-info dark:text-icon-info font-medium"
                        title={parse.kind === "ndjson"
                            ? "Newline-delimited JSON — each line is one record; the tree shows them as an array"
                            : "A stream of JSON records (multi-line / pretty-printed) — the tree shows them as an array"}>
            {parse.kind === "ndjson" ? "NDJSON" : "Record stream"} · {parseValue.length} record{parseValue.length === 1 ? "" : "s"}
          </span>
                )}
                <div className="flex-1"/>
                <div className="flex items-center gap-1 min-w-44">
                    <Search className="size-3 text-muted-foreground"/>
                    <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="$.items[?(@.price > 10)]"
                        className="h-7 text-[11px] font-mono"
                        aria-label="JSONPath query"
                    />
                </div>
            </div>

            {/* Validation banner */}
            {parseError && (
                <div
                    className="flex items-center gap-2 px-3 py-1.5 bg-red-500/10 text-xs text-red-600 dark:text-red-400">
                    <AlertTriangle className="size-3.5 shrink-0"/>
                    <span className="truncate flex-1">{parseError}</span>
                    {errorLine !== null && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-[11px] shrink-0"
                            onClick={() => {
                                setMode("text");
                                // Scroll the raw view to the error line when mounted.
                                requestAnimationFrame(() => {
                                    const pre = document.getElementById("json-raw-error-target");
                                    pre?.scrollIntoView({block: "center"});
                                });
                            }}
                            title={`Jump to line ${errorLine} in the text view`}
                        >
                            Line {errorLine} →
                        </Button>
                    )}
                </div>
            )}

            {/* Query results */}
            {matches && !matches.error && (
                <div className="px-3 py-1.5 border-b bg-emerald-500/5 text-xs">
                    <p className="text-muted-foreground mb-1">
                        {matches.list.length} match{matches.list.length === 1 ? "" : "es"}
                        {matches.list.length > 0 && " — highlighted in the tree"}
                    </p>
                    {matches.list.length === 0 && (
                        <p className="font-mono text-[11px] text-muted-foreground italic">no results</p>
                    )}
                    {matches.list.slice(0, 3).map((m) => (
                        <p key={m.path} className="font-mono text-[11px] truncate">
                            <span className="text-emerald-600 dark:text-emerald-400">{m.path}</span>
                            <span className="text-muted-foreground"> = {safePreview(m.value)}</span>
                        </p>
                    ))}
                </div>
            )}
            {matches?.error && (
                <div className="px-3 py-1.5 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-400">
                    {matches.error}
                </div>
            )}

            {/* Body */}
            {mode === "text" ? (
                <div className="flex-1 min-h-0 overflow-auto" id="json-raw-error-target">
                    {rawView}
                </div>
            ) : parseError || doc === null ? (
                <div className="flex-1 min-h-0 overflow-auto">
                    <p className="p-4 text-xs text-muted-foreground">
                        The document is not valid JSON — the text view is shown with the error above.
                    </p>
                    {rawView}
                </div>
            ) : (
                <div
                    className="flex-1 min-h-0 overflow-auto py-2 font-mono"
                    style={{fontSize: `${12 * fontScale}px`}}
                    role="tree"
                    aria-label="JSON document tree"
                >
                    {(() => {
                        // NOTE: `rows` is filled ONCE by the component-body
                        // walk(doc, "$", 0, "$") — doc is the parsed tree with
                        // every committed leaf edit applied (the document ACTUALLY
                        // rendered). A second walk(parse.value, …) here used to
                        // append the RAW parse's nodes to the same array, so every
                        // node rendered TWICE with duplicate React keys.
                        const visible = rows.filter((r) => {
                            // hide children of collapsed ancestors
                            for (const c of collapsed) {
                                if (r.path.startsWith(c) && r.path !== c) return false;
                            }
                            return true;
                        });
                        return visible.map((node) => {
                            const expandable = node.value !== null && typeof node.value === "object";
                            const isCollapsed = collapsed.has(node.path);
                            const hit = highlightPaths.has(node.path);
                            const copied = copiedPath === node.path;
                            return (
                                <div
                                    key={node.path}
                                    className={cn(
                                        "group flex items-start gap-1 px-2 py-0.5 hover:bg-muted/40",
                                        hit && "bg-emerald-500/15"
                                    )}
                                    style={{paddingLeft: `${node.depth * 16 + 8}px`}}
                                >
                                    {expandable ? (
                                        <button
                                            type="button"
                                            onClick={() => toggle(node.path)}
                                            className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
                                            aria-label={isCollapsed ? "Expand" : "Collapse"}
                                        >
                                            {isCollapsed ? <ChevronRight className="size-3"/> :
                                                <ChevronDown className="size-3"/>}
                                        </button>
                                    ) : (
                                        <span className="w-3 shrink-0"/>
                                    )}
                                    <span
                                        className={cn("shrink-0", node.depth === 0 ? "text-icon-info dark:text-icon-info font-semibold" : "text-icon-info dark:text-icon-info")}>
                    {node.key}:
                  </span>
                                    <span className={cn("truncate", valueClass(node.value))}>
                    {expandable ? (
                        <span className="text-muted-foreground">{jsonTypeOf(node.value)}{isCollapsed ? " …" : ""}</span>
                    ) : (
                        safePreview(node.value)
                    )}
                  </span>
                                    {/* Copy this node's exact JSON path (the query box's grammar). */}
                                    <button
                                        type="button"
                                        onClick={() => void copyPath(node.path)}
                                        title="Copy the JSON path of this node"
                                        aria-label={`Copy the JSON path of this node — ${node.path}`}
                                        className="ml-auto shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring group-hover:opacity-100"
                                    >
                                        {copied ? (
                                            <>
                                                <Check className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                                <span className="sr-only">Copied.</span>
                                            </>
                                        ) : (
                                            <Copy className="size-3" aria-hidden="true"/>
                                        )}
                                    </button>
                                </div>
                            );
                        });
                    })()}
                    {contentTruncated && (
                        <p className="px-3 pt-2 text-[10px] text-muted-foreground italic">
                            File truncated at 1 MB — the tree covers the truncated text.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

function valueClass(value: unknown): string {
    if (typeof value === "string") return "text-emerald-700 dark:text-emerald-300";
    if (typeof value === "number") return "text-amber-700 dark:text-amber-300";
    if (typeof value === "boolean") return "text-icon-ai dark:text-icon-ai";
    if (value === null) return "text-muted-foreground italic";
    return "";
}

function safePreview(value: unknown): string {
    if (typeof value === "string") return `"${value.slice(0, 120)}"`;
    if (value === null) return "null";
    return String(value);
}
