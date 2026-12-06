"use client";

import * as React from "react";
import {ArrowLeftRight, FileDown, FileUp} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {
    notebookToScript,
    scriptToNotebook,
    type MarkdownMode,
    type NotebookCell,
} from "@/lib/notebook-refinery";

/**
 * NotebookRefineryDialog — the NOTEBOOK ⇄ SCRIPT REFINERY: a one-click
 * converter both ways, straight from the Tools menu:
 *   • Notebook → Script: import a .ipynb and get a clean SECTIONED
 *     script (markdown cells carried as Python docstrings — the
 *     Refinery's signature — or the classic commented `# %%` blocks);
 *   • Script → Notebook: the current buffer (or a picked .py) splits
 *     back into a .ipynb through the `# %%` cell convention, ready
 *     to download.
 *
 * The conversions live in lib/notebook-refinery (pure, unit-tested);
 * this dialog only moves text in and out.
 */

export function NotebookRefineryDialog({
    open,
    onOpenChange,
    currentScript,
    currentName,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The active .py buffer ("" when none is open). */
    currentScript: string;
    /** The active file's name ("HelloPraxam.py"). */
    currentName: string | null;
}) {
    // The direction of the current conversion.
    const [direction, setDirection] = React.useState<"nb2py" | "py2nb">("nb2py");
    // The markdown carrying mode (docstring = the Refinery's signature).
    const [markdownMode, setMarkdownMode] = React.useState<MarkdownMode>("docstring");
    // The source text being converted (the .ipynb JSON or the .py source).
    const [source, setSource] = React.useState("");
    const [sourceName, setSourceName] = React.useState<string | null>(null);
    // The converted result + its download name.
    const [result, setResult] = React.useState<string | null>(null);
    const [resultName, setResultName] = React.useState<string | null>(null);
    const [error, setError] = React.useState<string | null>(null);
    const nbFileRef = React.useRef<HTMLInputElement | null>(null);
    const pyFileRef = React.useRef<HTMLInputElement | null>(null);

    // Reset on every open.
    React.useEffect(() => {
        if (!open) return;
        setSource("");
        setSourceName(null);
        setResult(null);
        setResultName(null);
        setError(null);
    }, [open]);

    // Load the current buffer as the py2nb source when it opens.
    const useCurrentBuffer = () => {
        setSource(currentScript);
        setSourceName(currentName ?? "script.py");
        setError(null);
    };

    // Convert the current source.
    const convert = () => {
        setError(null);
        setResult(null);
        try {
            if (direction === "nb2py") {
                const parsed = JSON.parse(source) as {cells?: NotebookCell[]};
                const cells = Array.isArray(parsed?.cells) ? parsed.cells : [];
                if (cells.length === 0) throw new Error("That file holds no notebook cells.");
                setResult(notebookToScript(cells, {markdownMode}));
                const base = (sourceName ?? "notebook").replace(/\.ipynb$/i, "");
                setResultName(`${base || "notebook"}.py`);
            } else {
                if (source.trim().length === 0) throw new Error("Load a script first.");
                const nb = {
                    cells: scriptToNotebook(source).map((cell) => ({...cell})),
                    metadata: {
                        kernelspec: {display_name: "Python 3", language: "python", name: "python3"},
                        language_info: {name: "python", version: "3"},
                    },
                    nbformat: 4,
                    nbformat_minor: 5,
                };
                setResult(`${JSON.stringify(nb, null, 1)}\n`);
                const base = (sourceName ?? "script").replace(/\.py$/i, "");
                setResultName(`${base || "script"}.ipynb`);
            }
        } catch (err) {
            setError((err as Error).message);
        }
    };

    // Download the result.
    const download = () => {
        if (!result || !resultName) return;
        const blob = new Blob([result], {
            type: direction === "nb2py" ? "text/x-python" : "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = resultName;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] w-[min(44rem,94vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(44rem,94vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <ArrowLeftRight className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Notebook ⇄ Script refinery
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        One click both ways: notebooks become clean sectioned scripts (markdown
                        cells as docstrings), scripts split back into notebooks — figures and
                        cells included.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4">
                    {/* The direction toggle. */}
                    <div className="flex items-center gap-1 rounded-lg border border-border p-0.5 w-fit" role="tablist" aria-label="Conversion direction">
                        {(
                            [
                                {key: "nb2py", label: "Notebook → Script"},
                                {key: "py2nb", label: "Script → Notebook"},
                            ] as const
                        ).map((d) => (
                            <button
                                key={d.key}
                                type="button"
                                role="tab"
                                aria-selected={direction === d.key}
                                onClick={() => {
                                    setDirection(d.key);
                                    setResult(null);
                                    setError(null);
                                }}
                                className={cn(
                                    "rounded-md px-3 py-1 text-[12px] font-medium transition-colors",
                                    direction === d.key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-background/60"
                                )}
                            >
                                {d.label}
                            </button>
                        ))}
                    </div>

                    {/* The markdown mode (nb → py only). */}
                    {direction === "nb2py" && (
                        <div className="flex items-center gap-2">
                            <span className="text-[11.5px] text-muted-foreground">Markdown cells as:</span>
                            {(
                                [
                                    {key: "docstring", label: "Python docstrings"},
                                    {key: "comments", label: "commented blocks"},
                                ] as const
                            ).map((m) => (
                                <button
                                    key={m.key}
                                    type="button"
                                    aria-pressed={markdownMode === m.key}
                                    onClick={() => setMarkdownMode(m.key)}
                                    className={cn(
                                        "rounded-full border px-2.5 py-0.5 text-[11.5px] transition-colors",
                                        markdownMode === m.key
                                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                            : "border-border text-muted-foreground hover:bg-accent"
                                    )}
                                >
                                    {m.label}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* The source: load buttons + the loaded name. */}
                    <div className="flex flex-wrap items-center gap-2">
                        {direction === "nb2py" ? (
                            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => nbFileRef.current?.click()}>
                                <FileUp className="size-3.5"/>
                                Pick a .ipynb
                            </Button>
                        ) : (
                            <>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5 text-xs"
                                    onClick={useCurrentBuffer}
                                    disabled={currentScript.trim().length === 0}
                                    title={currentName ?? "No script open"}
                                >
                                    Use the open buffer{currentName ? ` (${currentName})` : ""}
                                </Button>
                                <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => pyFileRef.current?.click()}>
                                    <FileUp className="size-3.5"/>
                                    Pick a .py
                                </Button>
                            </>
                        )}
                        <input
                            ref={nbFileRef}
                            type="file"
                            accept=".ipynb,application/json"
                            className="hidden"
                            onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (f) {
                                    setSource(await f.text());
                                    setSourceName(f.name);
                                    setResult(null);
                                    setError(null);
                                }
                                e.target.value = "";
                            }}
                        />
                        <input
                            ref={pyFileRef}
                            type="file"
                            accept=".py,.pyw,text/x-python"
                            className="hidden"
                            onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (f) {
                                    setSource(await f.text());
                                    setSourceName(f.name);
                                    setResult(null);
                                    setError(null);
                                }
                                e.target.value = "";
                            }}
                        />
                        {sourceName && (
                            <span className="truncate font-mono text-[11.5px] text-muted-foreground">
                                loaded: {sourceName} ({source.length.toLocaleString()} chars)
                            </span>
                        )}
                    </div>

                    {/* The error. */}
                    {error && (
                        <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-600 dark:text-red-400">
                            {error}
                        </p>
                    )}

                    {/* The convert + download row. */}
                    <div className="flex flex-wrap items-center gap-2.5">
                        <Button
                            type="button"
                            size="sm"
                            className="h-9 gap-1.5 px-4 text-[12.5px]"
                            disabled={source.trim().length === 0}
                            onClick={convert}
                        >
                            <ArrowLeftRight className="size-4"/>
                            Convert
                        </Button>
                        {result && resultName && (
                            <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 px-3 text-[12.5px]" onClick={download}>
                                <FileDown className="size-4"/>
                                Download {resultName}
                            </Button>
                        )}
                        {result && (
                            <span className="text-[11.5px] text-muted-foreground">
                                {result.length.toLocaleString()} chars ready.
                            </span>
                        )}
                    </div>

                    {/* The result preview. */}
                    {result && (
                        <pre className="max-h-56 overflow-auto rounded-xl border border-border/60 bg-muted/40 p-3 font-mono text-[11.5px] leading-relaxed">
                            {result.slice(0, 4000)}
                            {result.length > 4000 ? "\n…" : ""}
                        </pre>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
