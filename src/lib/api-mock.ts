/**
 * The API PLAYGROUND's auto-mock generator — when the "Mock" button is
 * pressed, the Interactive API Playground fabricates a plausible,
 * deterministic response for the current request WITHOUT any network
 * call: the URL's path nouns pick the entity, the query string hints
 * pagination, and the request body's own shape is echoed with sample
 * values — so frontends can be drafted against a mock before the real
 * endpoint exists.
 *
 * Pure and deterministic (same request in, same mock out): unit-tested;
 * the "random" ids are derived from a string hash, never Math.random.
 */

/** One mock response (the shape of /api/http-proxy's success). */
export interface MockApiResult {
    status: number;
    statusText: string;
    headers: Record<string, string>;
    bodyText: string;
    sizeBytes: number;
}

/** A stable 32-bit string hash (deterministic ids per request). */
function hashString(text: string): number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** Singularize a crude plural ("users" → "user"). */
function singularize(word: string): string {
    if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
    if (word.endsWith("ses") && word.length > 4) return word.slice(0, -2);
    if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) return word.slice(0, -1);
    return word;
}

/** The sample value for one inferred field name. */
function sampleValue(name: string, seed: number): string | number | boolean {
    const n = name.toLowerCase();
    if (/(^id$|_id$|id$|^id)/.test(n)) return seed % 100_000;
    if (n.endsWith("count") || n.startsWith("total") || n.startsWith("num")) return seed % 500;
    if (/^(is|has|can|should|enabled|active|ok|done)/.test(n)) return seed % 2 === 0;
    if (n.endsWith("at") || n.includes("date") || n.includes("time")) {
        return new Date(seed % 1_700_000_000_000).toISOString();
    }
    if (n.includes("email")) return `user${seed % 100}@example.com`;
    if (n.includes("url") || n.includes("link")) return `https://example.com/items/${seed % 100}`;
    if (n.endsWith("price") || n.endsWith("amount") || n.includes("score")) return (seed % 10000) / 100;
    return `${name} ${seed % 50 + 1}`;
}

/** Fabricate one mock record for an entity noun. */
function mockRecord(entity: string, seed: number): Record<string, string | number | boolean> {
    const fields = ["id", "name", "email", "createdAt", "active"];
    const record: Record<string, string | number | boolean> = {};
    fields.forEach((f, i) => {
        record[f] = sampleValue(`${entity}${f}`, seed + i * 7919);
    });
    return record;
}

/** Echo the request body's shape with sample values (arrays of one,
 *  objects walked one level, scalars replaced by their kind's sample). */
function mockFromShape(shape: unknown, seed: number, depth = 0): unknown {
    if (depth > 4) return null;
    if (Array.isArray(shape)) {
        return shape.slice(0, 3).map((item) => mockFromShape(item, seed, depth + 1));
    }
    if (typeof shape === "object" && shape !== null) {
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(shape).slice(0, 24)) {
            out[key] = mockFromShape(value, seed + hashString(key) % 997, depth + 1);
        }
        return out;
    }
    if (typeof shape === "number" && Number.isFinite(shape)) return shape;
    if (typeof shape === "boolean") return shape;
    if (typeof shape === "string") return shape.slice(0, 200);
    return null;
}

/** Generate the mock response for one request — deterministic per
 *  (method + url + body), no network involved. */
export function generateMockResponse(
    url: string,
    method: string,
    body?: string
): MockApiResult {
    // Parse the URL best-effort (a bare path is fine too).
    let path = url;
    let query = "";
    try {
        const parsed = new URL(url);
        path = parsed.pathname;
        query = parsed.search;
    } catch {
        const cut = url.indexOf("?");
        if (cut >= 0) {
            path = url.slice(0, cut);
            query = url.slice(cut);
        }
    }
    // The path nouns, e.g. /api/v2/users/42/orders → ["users", "orders"].
    const nouns = path
        .split("/")
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && /[a-z]/i.test(s))
        .filter((s) => !/^(api|v\d+|REST|rest)$/i.test(s))
        .filter((s) => !/^\d+$/.test(s));
    const lastNoun = nouns[nouns.length - 1] ?? "item";
    const entity = singularize(lastNoun.toLowerCase());
    const seed = hashString(`${method} ${url} ${(body ?? "").length}`);
    // Parse the body shape when it is JSON (GraphQL {query, variables}
    // envelopes count — their "variables" carry the shape).
    let shape: unknown = null;
    let graphqlQuery: string | null = null;
    if (body && body.trim().length > 0) {
        try {
            const parsed = JSON.parse(body) as unknown;
            if (
                typeof parsed === "object" && parsed !== null &&
                typeof (parsed as {query?: unknown}).query === "string"
            ) {
                graphqlQuery = (parsed as {query: string}).query;
                shape = (parsed as {variables?: unknown}).variables ?? null;
            } else {
                shape = parsed;
            }
        } catch {
            /* non-JSON body — shape stays null */
        }
    }
    // Build the payload: a method-appropriate envelope.
    let payload: unknown;
    const bodyEcho = shape !== null ? mockFromShape(shape, seed) : null;
    if (method === "DELETE") {
        payload = {ok: true, deleted: entity, id: seed % 100_000};
    } else if (method === "POST" || method === "PUT" || method === "PATCH") {
        payload = bodyEcho ?? mockRecord(entity, seed);
        if (graphqlQuery) {
            // A GraphQL mock answers the operation name with a plausible
            // data envelope for its top-level selection.
            const opMatch = graphqlQuery.match(/(?:query|mutation)\s+(\w+)/);
            const fieldMatch = graphqlQuery.match(/\{\s*(\w+)/);
            const field = fieldMatch?.[1] ?? "data";
            payload = {
                data: {[field]: bodyEcho ?? mockRecord(singularize(field), seed)},
                ...(opMatch ? {__typename: opMatch[1]} : {}),
            };
        }
    } else {
        // GET/HEAD/OPTIONS — a paginated list envelope.
        const page = Math.max(1, Number(new URLSearchParams(query).get("page") ?? "1"));
        const count = query.includes("limit") ? 5 : 3;
        payload = {
            [lastNoun]: Array.from({length: count}, (_, i) => mockRecord(entity, seed + i * 104729)),
            page,
            total: count * 40,
            ...(bodyEcho !== null ? {echo: bodyEcho} : {}),
        };
    }
    const bodyText = `${JSON.stringify(
        {
            __mock: true,
            note: "Auto-generated mock response — no request left this machine.",
            ...(payload as Record<string, unknown>),
        },
        null,
        2
    )}\n`;
    return {
        status: method === "DELETE" ? 200 : method === "POST" ? 201 : 200,
        statusText: method === "POST" ? "Created (mock)" : "OK (mock)",
        headers: {
            "content-type": "application/json; charset=utf-8",
            "x-praxam-mock": "1",
        },
        bodyText,
        sizeBytes: bodyText.length,
    };
}
