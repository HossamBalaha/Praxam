"use client";

import * as React from "react";
import {Loader2, MessageCircleQuestion, Wand2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {useToast} from "@/hooks/use-toast";
import {getActiveChatProvider, loadSettings} from "@/lib/settings";

/**
 * nl2sql-question-row.tsx — the "Ask in plain English" row shared by the
 * two SQL workbenches (SQLite + DuckDB).
 *
 * The user types a natural-language question ("top 5 customers by
 * orders") and presses Enter (or the wand button); the row POSTs
 * { dialect, question, tables, provider } to the minimal /api/ai-nl2sql
 * route, which answers { sql, explanation }. The returned SQL is handed
 * to the host through `onSql` — the host fills its own editor and shows
 * the explanation as a dismissible hint; the user still presses Run
 * themselves (nothing executes automatically).
 *
 * Gating (the same pattern the other AI surfaces use): the row resolves
 * the active chat provider (Settings → AI → Chat model providers) at
 * submit time; with NO provider configured the wand button renders
 * disabled with an explanatory tooltip and a submit attempt toasts the
 * setup guidance. The server-side guard returns the same message as a
 * backstop (it reaches the error toast below verbatim).
 */

/** The success payload handed to the host. */
export interface Nl2sqlResult {
    sql: string;
    explanation: string;
}

interface Nl2sqlQuestionRowProps {
    /** Which workbench is asking — names the dialect in the prompt. */
    dialect: "sqlite" | "duckdb";
    /** Schema summary embedded in the prompt when the host has one. */
    tables?: string;
    /** Receives the generated SQL + its explanation. */
    onSql: (result: Nl2sqlResult) => void;
    /** Extra disabled reasons from the host (e.g. no target file). */
    disabled?: boolean;
    /** Placeholder override (defaults to a generic example). */
    placeholder?: string;
}

export function Nl2sqlQuestionRow({
                                       dialect,
                                       tables,
                                       onSql,
                                       disabled = false,
                                       placeholder = "top 5 customers by orders…",
                                   }: Nl2sqlQuestionRowProps) {
    const {toast} = useToast();
    const [question, setQuestion] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    // NO KEY → the disabled wand state (the tooltip explains the
    // Settings → AI path; the submit handler additionally toasts the
    // guidance if the provider vanished between render and submit).
    const aiProviderReady = getActiveChatProvider(loadSettings()) !== null;

    const ask = async () => {
        const text = question.trim();
        if (!text || busy || disabled) return;
        const chatProvider = getActiveChatProvider(loadSettings());
        if (!chatProvider) {
            toast({
                title: "No AI provider configured",
                description: "Open Settings → AI, add an OpenAI-compatible provider (a local inference server or a hosted API), and select it as the active provider — then ask again.",
                variant: "destructive",
            });
            return;
        }
        setBusy(true);
        try {
            const res = await fetch("/api/ai-nl2sql", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    dialect,
                    question: text,
                    ...(tables ? {tables} : {}),
                    provider: {
                        kind: chatProvider.kind,
                        baseUrl: chatProvider.baseUrl,
                        apiKey: chatProvider.apiKey,
                        model: chatProvider.model,
                    },
                }),
            });
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                sql?: unknown;
                explanation?: unknown;
                error?: unknown;
            };
            if (!res.ok || data.ok !== true || typeof data.sql !== "string") {
                throw new Error(
                    typeof data.error === "string" ? data.error : `HTTP ${res.status}`
                );
            }
            const sql = data.sql.trim();
            if (!sql) throw new Error("The AI returned an empty query — rephrase and try again.");
            const explanation =
                typeof data.explanation === "string" ? data.explanation.trim() : "";
            onSql({sql, explanation});
            setQuestion("");
        } catch (err) {
            toast({
                title: "Could not turn that into SQL",
                description: (err as Error).message,
                variant: "destructive",
            });
        } finally {
            setBusy(false);
        }
    };

    const rowDisabled = disabled || busy;

    return (
        <div
            className="flex items-center gap-2"
            aria-label={`Ask in plain English (${dialect} workbench)`}
        >
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border bg-muted/20 px-2 py-1.5">
                <MessageCircleQuestion className="size-3.5 shrink-0 text-icon-info" aria-hidden/>
                <Input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            void ask();
                        }
                    }}
                    placeholder={`Ask in plain English — ${placeholder}`}
                    aria-label="Natural language SQL question"
                    disabled={rowDisabled}
                    className="h-6 border-0 bg-transparent px-0 text-xs focus-visible:ring-0 focus-visible:ring-offset-0"
                    maxLength={500}
                />
            </div>
            <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 shrink-0 gap-1.5 text-xs"
                onClick={() => void ask()}
                disabled={rowDisabled || !question.trim() || !aiProviderReady}
                aria-label="Turn the plain-English question into a read-only SQL query with the configured AI provider"
                title={
                    aiProviderReady
                        ? "Turn the question into a read-only SQL query — it lands in the editor below; you still press Run yourself"
                        : "No AI provider configured — open Settings → AI, add an OpenAI-compatible provider and select it, then ask again"
                }
            >
                {busy ? (
                    <Loader2 className="size-3 animate-spin"/>
                ) : (
                    <Wand2 className="size-3 text-violet-500"/>
                )}
                {busy ? "Thinking…" : "Ask"}
            </Button>
        </div>
    );
}
