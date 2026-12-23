"use client";

import * as React from "react";
import {
    Download,
    Eye,
    FileCode,
    FileText,
    Loader2,
    Shield,
    Upload,
} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {parseCsv} from "@/lib/csv-io";
import {
    anonymizeCsvText,
    anonymizeSqlDump,
    anonymizeTable,
    BuildCustomTransformScript,
    CUSTOM_ANONYMIZER_MAX_CHARS,
    detectPiiColumns,
    detectSqlDumpTargets,
    fnv1aPseudonym,
    ValidateCustomAnonymizer,
    type MaskStrategy,
    type PiiKind,
} from "@/lib/data-anonymize";

/**
 * anonymize-dialog.tsx — the Anonymize Data workbench (Tools ▸
 * Workbenches ▸ Anonymize Data…). Paste or upload a CSV / SQL dump, the
 * PII detectors propose the sensitive columns, each column gets a
 * masking strategy (redact / hash / shuffle / faker-lite — or CUSTOM,
 * a per-column Python expression written in an inline source editor,
 * gated live by ValidateCustomAnonymizer), a live before/after preview
 * shows the first 20 rows, and Export downloads the anonymized result
 * (plus the generated Transform wrappers as a companion .py when custom
 * columns exist).
 *
 * The pure core lives in src/lib/data-anonymize.ts; this component only
 * owns the IO (paste, file read, download) and the SubtleCrypto
 * SHA-256 path — the hash function is INJECTED into the pure core as a
 * precomputed lookup (the core stays synchronous; see makeShaHashFn).
 *
 * OPENING: the dialog opens itself on the "praxam:open-anonymize"
 * window event (dispatched by the Workbenches menu — the same
 * window-event pattern the format/lint menu items use). The host below
 * is mounted once inside the Data menu region of menu-bar.tsx and a
 * module-level singleton flag guarantees only the first instance ever
 * listens, so a doubly-mounted menu could never stack two dialogs.
 */

/** The window event that opens this dialog. */
export const ANONYMIZE_OPEN_EVENT = "praxam:open-anonymize";

/** The input's flavor, auto-detected from the content. */
type InputMode = "csv" | "sql";

/** The strategy labels the per-column dropdowns show. */
const STRATEGY_LABELS: Record<MaskStrategy, string> = {
    keep: "keep",
    redact: "redact",
    hash: "hash",
    shuffle: "shuffle",
    fake: "faker",
    custom: "custom",
};

/** Build the injectable SHA-256 hash lookup (the async half; the pure
 *  core receives the finished synchronous map). */
async function makeShaHashFn(values: readonly string[]): Promise<(value: string) => string> {
    const map = new Map<string, string>();
    const encoder = new TextEncoder();
    for (const value of new Set(values)) {
        if (value.length === 0) continue;
        const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
        const hex = [...new Uint8Array(digest)]
            .slice(0, 12)
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
        map.set(value, `sha-${hex}`);
    }
    return (value: string) => map.get(value) ?? fnv1aPseudonym(value);
}

/** The host — listens for the open event and renders the dialog. */
export function AnonymizeDialogHost() {
    const [open, setOpen] = React.useState(false);
    // singleton: only the FIRST mounted host listens + renders.
    const [active] = React.useState(() => {
        if (anonymizeHostActive) return false;
        anonymizeHostActive = true;
        return true;
    });
    React.useEffect(() => {
        if (!active) return;
        const onOpen = () => setOpen(true);
        window.addEventListener(ANONYMIZE_OPEN_EVENT, onOpen);
        return () => {
            anonymizeHostActive = false;
            window.removeEventListener(ANONYMIZE_OPEN_EVENT, onOpen);
        };
    }, [active]);
    if (!active) return null;
    return <AnonymizeDialog open={open} onOpenChange={setOpen}/>;
}

/** module-level singleton flag shared by every host instance. */
let anonymizeHostActive = false;

/* ─── the dialog ─────────────────────────────────────────────────────── */

export function AnonymizeDialog({open, onOpenChange}: { open: boolean; onOpenChange: (v: boolean) => void }) {
    const {toast} = useToast();
    const [inputText, setInputText] = React.useState("");
    const [sourceName, setSourceName] = React.useState<string | null>(null);
    const [mode, setMode] = React.useState<InputMode>("csv");
    const [plan, setPlan] = React.useState<Record<string, MaskStrategy>>({});
    /** The per-column Python expressions behind every "custom" strategy
     *  (keyed exactly like the plan — the index, or table.column). */
    const [customExpressions, setCustomExpressions] = React.useState<Record<string, string>>({});
    const [seed, setSeed] = React.useState(1337);
    const [useSha, setUseSha] = React.useState(true);
    const [preview, setPreview] = React.useState<{ before: string[][]; after: string[][]; headers: string[] } | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [hasResult, setHasResult] = React.useState(false);
    const fileInputRef = React.useRef<HTMLInputElement | null>(null);

    /** The parsed target the preview + export operate on. */
    const parsed = React.useMemo(() => {
        if (!inputText.trim()) return null;
        if (mode === "sql") {
            const targets = detectSqlDumpTargets(inputText);
            if (targets.length === 0) return null;
            return {kind: "sql" as const, target: targets[0]!, targets};
        }
        const {headers, rows} = parseCsv(inputText, sourceName?.toLowerCase().endsWith(".tsv") ? "\t" : ",");
        if (headers.length === 0) return null;
        return {kind: "csv" as const, headers, rows, targets: []};
    }, [inputText, mode, sourceName]);

    /** The detected PII columns of the active target. */
    const detected = React.useMemo(() => {
        if (!parsed) return [];
        if (parsed.kind === "sql") {
            return detectPiiColumns(parsed.target.columns, parsed.target.samples);
        }
        return detectPiiColumns(parsed.headers, parsed.rows);
    }, [parsed]);

    /** The columns offered for strategies (with their detection badge). */
    const columnRows = React.useMemo(() => {
        if (!parsed) return [];
        const headers = parsed.kind === "sql" ? parsed.target.columns : parsed.headers;
        const byIndex = new Map(detected.map((d) => [d.index, d]));
        return headers.map((header, index) => ({header, index, pii: byIndex.get(index) ?? null}));
    }, [parsed, detected]);

    // seed the plan with the detector's suggestions whenever a NEW input
    // lands (detected columns default to hash; everything else stays keep).
    React.useEffect(() => {
        const suggested: Record<string, MaskStrategy> = {};
        for (const column of columnRows) {
            const key = parsed && parsed.kind === "sql" ? `${parsed.target.table}.${column.header}` : String(column.index);
            suggested[key] = column.pii ? "hash" : "keep";
        }
        setPlan(suggested);
        // the expressions die with the columns they belonged to.
        setCustomExpressions({});
    }, [columnRows, parsed]);

    /** The custom columns whose expression is missing or invalid — the
     *  gate's reasons ride the editor rows; Export stays disabled while
     *  any is present (a privacy tool never exports an unverifiable
     *  transform silently). */
    const invalidCustom = React.useMemo(() => {
        const bad: Array<{key: string; reason: string}> = [];
        for (const [key, strategy] of Object.entries(plan)) {
            if (strategy !== "custom") continue;
            const check = ValidateCustomAnonymizer(customExpressions[key] ?? "");
            if (!check.ok) bad.push({key, reason: check.reason ?? "The expression is invalid."});
        }
        return bad;
    }, [plan, customExpressions]);

    /** True when at least one column uses the custom strategy. */
    const hasCustom = Object.values(plan).some((s) => s === "custom");

    /** The plan + expressions as the pure core's options payload. */
    const customOptions = React.useMemo(() => ({customExpressions}), [customExpressions]);

    /** Read an uploaded file into the input (text CSV/TSV/SQL dumps). */
    const readFile = async (file: File) => {
        setBusy(true);
        try {
            const text = await file.text();
            setInputText(text);
            setSourceName(file.name);
            setMode(/^\s*INSERT\s+INTO/im.test(text) ? "sql" : "csv");
            toast({title: "File loaded", description: `${file.name} — ${text.length.toLocaleString()} characters.`, variant: "success"});
        } catch (err) {
            toast({title: "Could not read the file", description: (err as Error).message, variant: "destructive"});
        } finally {
            setBusy(false);
        }
    };

    /** Recompute the before/after preview (and the export text) whenever
     *  the input, the plan, the seed or the hash flavor change. The
     *  SHA-256 path is async — a cancelled run is dropped. */
    const resultRef = React.useRef<string>("");
    React.useEffect(() => {
        if (!parsed || !open) {
            setPreview(null);
            setHasResult(false);
            return;
        }
        let cancelled = false;
        setBusy(true);
        void (async () => {
            try {
                // the injectable hash: SHA-256 (SubtleCrypto) or the sync
                // FNV-1a pseudonym — both feed the SAME pure core.
                let hashFn = fnv1aPseudonym;
                if (useSha && typeof crypto !== "undefined" && crypto.subtle) {
                    const values =
                        parsed.kind === "sql"
                            ? parsed.target.samples.flatMap((row) => row)
                            : parsed.rows.flatMap((row) => row);
                    hashFn = await makeShaHashFn(values);
                }
                if (parsed.kind === "sql") {
                    const after = anonymizeSqlDump(inputText, plan, {seed, hashFn, ...customOptions});
                    resultRef.current = after;
                    if (!cancelled) setHasResult(true);
                    if (cancelled) return;
                    // the preview tables: the target's samples, before and after.
                    const indexPlan: Record<string, MaskStrategy> = {};
                    const indexCustom: Record<string, string> = {};
                    for (const [key, strategy] of Object.entries(plan)) {
                        const column = key.split(".")[1] ?? "";
                        const index = parsed.target.columns.indexOf(column);
                        if (index >= 0) indexPlan[String(index)] = strategy;
                        const expression = customOptions.customExpressions[key];
                        if (index >= 0 && expression !== undefined) indexCustom[String(index)] = expression;
                    }
                    const masked = anonymizeTable(parsed.target.columns, parsed.target.samples, indexPlan, {seed, hashFn, customExpressions: indexCustom});
                    setPreview({
                        headers: parsed.target.columns,
                        before: parsed.target.samples.slice(0, 20),
                        after: masked.rows.slice(0, 20),
                    });
                } else {
                    const after = anonymizeCsvText(inputText, plan, {seed, hashFn, ...customOptions});
                    resultRef.current = after;
                    if (!cancelled) setHasResult(true);
                    if (cancelled) return;
                    const masked = anonymizeTable(parsed.headers, parsed.rows, plan, {seed, hashFn, ...customOptions});
                    setPreview({
                        headers: parsed.headers,
                        before: parsed.rows.slice(0, 20),
                        after: masked.rows.slice(0, 20),
                    });
                }
            } finally {
                if (!cancelled) setBusy(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [parsed, plan, seed, useSha, inputText, open, customOptions]);

    /** Download the anonymized result. */
    const exportResult = () => {
        const result = resultRef.current;
        if (!result) {
            toast({title: "Nothing to export", description: "Load a CSV or SQL dump first.", variant: "destructive"});
            return;
        }
        const base = (sourceName ?? "data").replace(/\.[^.]+$/, "");
        const ext = mode === "sql" ? "sql" : "csv";
        const blob = new Blob([result], {type: mode === "sql" ? "application/sql" : "text/csv"});
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${base}-anonymized.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
        toast({title: "Anonymized file downloaded", description: `${base}-anonymized.${ext}`, variant: "success"});
    };

    /** Download the companion Python script with every custom column's
     *  generated `def <name>(value): return (<expr>)` wrapper — the same
     *  transforms the export applied, runnable offline in a real Python. */
    const exportTransformScript = () => {
        const blocks: string[] = ["# Generated by Praxam — the custom anonymization transforms.", "# Each function wraps one column's expression as def <name>(value): return (<expr>).", ""];
        let n = 0;
        for (const [key, strategy] of Object.entries(plan)) {
            if (strategy !== "custom") continue;
            const expression = customExpressions[key] ?? "";
            const column = key.includes(".") ? (key.split(".")[1] ?? key) : key;
            const safeName = `transform_${column.replace(/[^A-Za-z0-9_]/g, "_") || "column"}`;
            blocks.push(`# column: ${column}`, BuildCustomTransformScript(expression, safeName));
            n++;
        }
        if (n === 0) {
            toast({title: "No custom transforms", description: "Pick the custom strategy for a column and write its expression first.", variant: "destructive"});
            return;
        }
        const blob = new Blob([blocks.join("\n")], {type: "text/x-python"});
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${(sourceName ?? "data").replace(/\.[^.]+$/, "")}-transforms.py`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
        toast({title: "Transform script downloaded", description: `${n} custom transform${n === 1 ? "" : "s"} as Python.`, variant: "success"});
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-4xl">
                <DialogHeader>
                    <DialogTitle className="flex flex-wrap items-center gap-2 pr-8">
                        <Shield className="size-4 shrink-0 text-emerald-500"/>
                        Anonymize Data
                        <Badge variant="secondary" className="text-[10px]">{mode === "sql" ? "SQL dump" : "CSV"}</Badge>
                    </DialogTitle>
                    <DialogDescription>
                        Paste or upload data, confirm the detected PII columns, pick per-column masking strategies and
                        export the anonymized result. Everything runs locally in your browser — nothing is uploaded.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 min-h-0 space-y-3 overflow-y-auto pr-1">
                    {/* ── the input: paste or file */}
                    <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={() => fileInputRef.current?.click()}
                                    title="Load a .csv / .tsv / .sql / .txt file">
                                <Upload className="size-3"/> Upload file
                            </Button>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".csv,.tsv,.sql,.txt"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) void readFile(file);
                                    e.target.value = "";
                                }}
                            />
                            <Label className="text-[11px] text-muted-foreground" htmlFor="anonymize-seed">Seed</Label>
                            <Input
                                id="anonymize-seed"
                                type="number"
                                value={seed}
                                onChange={(e) => setSeed(Number(e.target.value) || 0)}
                                className="h-7 w-24 text-xs"
                                title="The deterministic RNG seed the shuffle / faker strategies use"
                            />
                            <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none"
                                   title="Hash with SubtleCrypto SHA-256 (a stable pseudonym per value) instead of the built-in FNV-1a">
                                <input
                                    type="checkbox"
                                    checked={useSha}
                                    onChange={(e) => setUseSha(e.target.checked)}
                                    className="size-3 accent-emerald-500"
                                />
                                SHA-256 hashing
                            </label>
                        </div>
                        <textarea
                            value={inputText}
                            onChange={(e) => {
                                setInputText(e.target.value);
                                setSourceName(null);
                                setMode(/^\s*INSERT\s+INTO/im.test(e.target.value) ? "sql" : "csv");
                            }}
                            placeholder={"Paste CSV text…\n\nname,email,card\nAda Lovelace,ada@example.com,4111 1111 1111 1111\n\n…or a SQL dump:\nINSERT INTO users (name, email) VALUES ('Ada', 'ada@example.com');"}
                            className="min-h-24 w-full rounded-md border bg-muted/30 p-2 font-mono text-xs resize-y"
                            aria-label="The data to anonymize"
                            spellCheck={false}
                        />
                    </div>

                    {/* ── the per-column strategy table */}
                    {parsed && columnRows.length > 0 && (
                        <div className="rounded-md border">
                            <div className="flex items-center gap-2 border-b bg-muted/40 px-2 py-1.5">
                                <Eye className="size-3.5 text-emerald-500"/>
                                <p className="text-xs font-medium">
                                    Columns {parsed.kind === "sql" ? `of ${parsed.target.table}` : ""}
                                </p>
                                <Badge variant="outline" className="ml-auto text-[10px]">{detected.length} PII detected</Badge>
                            </div>
                            <div className="max-h-52 overflow-auto">
                                <table className="w-full text-xs">
                                    <thead className="sticky top-0 bg-muted">
                                    <tr className="[&>th]:border-b [&>th]:py-1 text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                                        <th className="px-2 font-normal">Column</th>
                                        <th className="px-2 font-normal">Detected</th>
                                        <th className="px-2 font-normal">Confidence</th>
                                        <th className="px-2 font-normal">Strategy</th>
                                    </tr>
                                    </thead>
                                    <tbody>
                                    {columnRows.map((column) => {
                                        const key = parsed && parsed.kind === "sql" ? `${parsed.target.table}.${column.header}` : String(column.index);
                                        const isCustom = (plan[key] ?? "keep") === "custom";
                                        const expression = customExpressions[key] ?? "";
                                        const gate = ValidateCustomAnonymizer(expression);
                                        return (
                                            <React.Fragment key={key}>
                                            <tr className={cn("[&>td]:border-b [&>td]:py-1", column.pii && "bg-amber-500/5")}>
                                                <td className="px-2 font-mono">{column.header}</td>
                                                <td className="px-2">{column.pii ? <PiiBadge kind={column.pii.kind}/> : <span className="text-muted-foreground">—</span>}</td>
                                                <td className="px-2 text-muted-foreground">{column.pii?.confidence ?? "—"}</td>
                                                <td className="px-2">
                                                    <Select
                                                        value={plan[key] ?? "keep"}
                                                        onValueChange={(v) => setPlan((prev) => ({...prev, [key]: v as MaskStrategy}))}
                                                    >
                                                        <SelectTrigger className="h-7 w-28 text-xs" aria-label={`Strategy for ${column.header}`}>
                                                            <SelectValue/>
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {(Object.keys(STRATEGY_LABELS) as MaskStrategy[]).map((s) => (
                                                                <SelectItem key={s} value={s} className="text-xs">{STRATEGY_LABELS[s]}</SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                </td>
                                            </tr>
                                            {/* ── the custom strategy's source editor — a per-column
                                                Python expression over `value`, gated live by the pure
                                                validator (the reason shows until it passes; a value that
                                                errors at export time redacts, never leaks). */}
                                            {isCustom && (
                                                <tr className="bg-muted/30">
                                                    <td colSpan={4} className="px-2 pb-2 pt-1">
                                                        <div className="space-y-1">
                                                            <label className="flex items-baseline gap-1.5 text-[10px] text-muted-foreground" htmlFor={`custom-expr-${key}`}>
                                                                <code className="font-mono">{column.header}</code>
                                                                <span>— Python expression over</span>
                                                                <code className="font-mono">value</code>
                                                                <span className="text-[9px]">(value.lower() · value[:3] + "…" · str(int(value) * 2) · value if len(value) &gt; 2 else "—")</span>
                                                            </label>
                                                            <textarea
                                                                id={`custom-expr-${key}`}
                                                                value={expression}
                                                                onChange={(e) => setCustomExpressions((prev) => ({...prev, [key]: e.target.value}))}
                                                                className="min-h-16 w-full rounded-md border bg-background/70 p-2 font-mono text-xs resize-y"
                                                                aria-label={`Python expression for the ${column.header} column`}
                                                                title={`One Python expression computing the new value of ${column.header} from the old one (value)`}
                                                                maxLength={CUSTOM_ANONYMIZER_MAX_CHARS}
                                                                spellCheck={false}
                                                                placeholder={'value.lower()'}
                                                            />
                                                            {expression.trim() ? (
                                                                gate.ok ? (
                                                                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400" role="status">Valid Python expression — applied per row.</p>
                                                                ) : (
                                                                    <p className="text-[10px] text-red-600 dark:text-red-400" role="alert">{gate.reason}</p>
                                                                )
                                                            ) : (
                                                                <p className="text-[10px] text-muted-foreground" role="alert">Write the expression before exporting — an invalid transform never exports.</p>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                            </React.Fragment>
                                        );
                                    })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* ── the before/after preview (first 20 rows) */}
                    {preview && preview.headers.length > 0 && (
                        <div className="space-y-1.5">
                            <p className="flex items-center gap-1.5 text-xs font-medium">
                                {busy ? <Loader2 className="size-3 animate-spin"/> : <FileText className="size-3 text-emerald-500"/>}
                                Preview — first {Math.min(20, preview.before.length)} row{preview.before.length === 1 ? "" : "s"}, before → after
                            </p>
                            <div className="grid gap-2 md:grid-cols-2">
                                <PreviewTable title="Before" headers={preview.headers} rows={preview.before}/>
                                <PreviewTable title="After" headers={preview.headers} rows={preview.after} highlight/>
                            </div>
                        </div>
                    )}
                </div>

                {/* ── the footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                    <p className="text-[10px] text-muted-foreground">
                        redact → [redacted] · hash → {useSha ? "SHA-256" : "FNV-1a"} pseudonyms · shuffle → seeded permutation · faker → format-preserving dummies · custom → your Python expression
                        {mode === "sql" ? " · SQL mode rewrites string literals in INSERT VALUES only" : ""}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                        {hasCustom && (
                            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={exportTransformScript}
                                    disabled={invalidCustom.length > 0}
                                    title="Download every custom column's expression wrapped as def <name>(value): return (<expr>) — runnable offline in a real Python">
                                <FileCode className="size-3.5"/> Transforms .py
                            </Button>
                        )}
                        <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={exportResult} disabled={!hasResult || busy || invalidCustom.length > 0}
                                title={invalidCustom.length > 0 ? "Fix the invalid custom expressions first — an unverifiable transform never exports." : "Download the anonymized result"}>
                            <Download className="size-3.5"/> Export
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}

/** One preview pane — a compact mono table of the first rows. */
function PreviewTable({title, headers, rows, highlight}: { title: string; headers: string[]; rows: string[][]; highlight?: boolean }) {
    return (
        <div className={cn("rounded-md border overflow-hidden", highlight && "border-emerald-500/40")}>
            <p className={cn("border-b bg-muted/50 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider", highlight ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
                {title}
            </p>
            <div className="max-h-56 overflow-auto">
                <table className="w-full text-[11px] font-mono">
                    <thead className="sticky top-0 bg-muted">
                    <tr className="[&>th]:border-b">
                        {headers.map((h) => (
                            <th key={h} className="px-1.5 py-1 text-left font-medium whitespace-nowrap">{h}</th>
                        ))}
                    </tr>
                    </thead>
                    <tbody>
                    {rows.map((row, i) => (
                        <tr key={i} className={cn("[&>td]:border-b [&>td]:px-1.5 [&>td]:py-0.5", i % 2 === 1 && "bg-muted/30")}>
                            {headers.map((_, j) => (
                                <td key={j} className="max-w-40 truncate" title={row[j] ?? ""}>{row[j] ?? ""}</td>
                            ))}
                        </tr>
                    ))}
                    {rows.length === 0 && (
                        <tr>
                            <td colSpan={headers.length} className="px-2 py-4 text-center text-muted-foreground">No rows.</td>
                        </tr>
                    )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

/** The PII-kind badge (color per kind). */
function PiiBadge({kind}: { kind: PiiKind }) {
    const tones: Record<PiiKind, string> = {
        email: "text-icon-info dark:text-icon-info",
        phone: "text-violet-600 dark:text-violet-400",
        creditCard: "text-red-600 dark:text-red-400",
        ipv4: "text-amber-600 dark:text-amber-400",
        isoDate: "text-muted-foreground",
        name: "text-emerald-600 dark:text-emerald-400",
    };
    return <span className={cn("font-medium", tones[kind])}>{kind}</span>;
}
