/**
 * http-error.ts — ONE place that turns a failed HTTP response into a
 * message a HUMAN can read.
 *
 * The API routes answer errors as JSON `{"error": "..."}` (and Next
 * itself answers some 500s as an HTML page). A dozen client sites used
 * to surface the RAW body — users saw `{"error":"Request body too
 * large."}` or a fragment of an HTML stack page in a red toast. This
 * helper extracts the JSON `.error` when the body carries one, strips
 * it to a sane length, and otherwise falls back to a plain
 * "HTTP {status}" line — never raw JSON, never HTML.
 */

/** The longest message we surface — an HTML 500 page trimmed to this
 * is still noise, but a bounded one. */
const MAX_MESSAGE_CHARS = 300;

/** True when the text looks like an HTML page (Next's default error
 * pages, proxies' 502 pages) — never worth showing verbatim. */
function looksLikeHtml(text: string): boolean {
    const head = text.slice(0, 200).trimStart().toLowerCase();
    return head.startsWith("<!doctype html") || head.startsWith("<html") || head.includes("<body");
}

/**
 * Build the readable message for a non-OK response.
 *
 * @param status  the HTTP status code (res.status)
 * @param bodyText the raw body text (already read, may be "")
 */
export function messageOfHttpError(status: number, bodyText: string): string {
    const text = (bodyText ?? "").trim();
    if (text) {
        let wasJson = false;
        try {
            const parsed = JSON.parse(text) as {error?: unknown; message?: unknown};
            wasJson = true;
            const candidate =
                typeof parsed.error === "string" ? parsed.error
                    : typeof parsed.message === "string" ? parsed.message
                        : null;
            if (candidate && candidate.trim()) {
                return candidate.length > MAX_MESSAGE_CHARS
                    ? `${candidate.slice(0, MAX_MESSAGE_CHARS)}…`
                    : candidate;
            }
        } catch {
            /* not JSON — check for an HTML page below */
        }
        // Valid JSON without a readable string field ({error:{code:7}},
        // [1,2], "raw string" wrappers) — showing the raw body is
        // exactly what this helper exists to stop.
        if (wasJson) return `HTTP ${status}`;
        if (!looksLikeHtml(text) && text.length <= MAX_MESSAGE_CHARS) {
            return text;
        }
        if (!looksLikeHtml(text)) {
            return `${text.slice(0, MAX_MESSAGE_CHARS)}…`;
        }
    }
    return `HTTP ${status}`;
}
