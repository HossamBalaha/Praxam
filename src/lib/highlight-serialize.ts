/**
 * highlight-serialize — the Prism token → plain-JSON serializer shared
 * by the highlight WEB WORKER and the new MAIN-THREAD
 * synchronous tokenizer (src/lib/highlight-client.ts).
 *
 * Extracted from highlight-worker.ts so both sides serialize through
 * ONE code path (the worker used to own this function privately; the
 * edit-mode "keep colors while typing" fix needed the exact same
 * transform on the main thread).
 *
 * The shape is plain JSON (structured-clone safe):
 *   leaf   → { types: string[], value: string }
 *   branch → { types: string[], children: SerializedToken[] }
 */

/** Serialized Prism token — plain JSON (structured-clone safe). */
export interface SerializedToken {
    types: string[];
    value?: string;
    children?: SerializedToken[];
}

/** Prism token tree → plain JSON tree (aliases folded into types). */
export function serializeTokens(tokens: unknown[]): SerializedToken[] {
    const out: SerializedToken[] = [];
    for (const t of tokens) {
        if (typeof t === "string") {
            out.push({types: [], value: t});
            continue;
        }
        const tok = t as { type: string; alias?: string | string[]; content: unknown };
        const types = [tok.type];
        if (Array.isArray(tok.alias)) types.push(...tok.alias);
        else if (typeof tok.alias === "string") types.push(tok.alias);
        const content = tok.content;
        if (typeof content === "string") {
            out.push({types, value: content});
        } else {
            const kids = serializeTokens(Array.isArray(content) ? content : [content]);
            if (kids.length === 1 && kids[0].types.length === 0 && kids[0].value !== undefined) {
                // Single plain-text child → collapse to a leaf (fewer nodes).
                out.push({types, value: kids[0].value});
            } else {
                out.push({types, children: kids});
            }
        }
    }
    return out;
}
