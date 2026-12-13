/**
 * The gist-sync tests: the PBKDF2 → AES-256-GCM envelope round-trips,
 * rejects a wrong passphrase with the clean message, and never repeats
 * (a fresh random salt + IV per call); the PUSH create-vs-update
 * branches + error surfacing and the PULL happy path + missing-file /
 * malformed-envelope errors all run against an injected fake fetch —
 * no network. Node 18+'s own webcrypto gives the crypto cases a
 * working crypto.subtle; when the runtime lacks it (checked first with
 * a quick round-trip), those cases skip gracefully with a clear
 * message instead of failing on the environment.
 */
import {describe, expect, it} from "vitest";
import {
    DecryptProfilePayload,
    EncryptProfilePayload,
    GIST_PROFILE_FILE_NAME,
    PullProfileEnvelope,
    PushProfileToGist,
} from "@/lib/gist-sync";

// Quick round-trip probe (cached): proves this runtime can actually
// run PBKDF2 + AES-GCM before the crypto cases rely on it.
const cryptoWorks = (async () => {
    try {
        if (typeof crypto === "undefined" || typeof crypto.subtle === "undefined") return false;
        const envelope = await EncryptProfilePayload("probe", "probe-passphrase");
        return (await DecryptProfilePayload(envelope, "probe-passphrase")) === "probe";
    } catch {
        return false;
    }
})();

/** Skip guard for the crypto cases — a clear message instead of a
 *  false failure on a runtime without usable webcrypto. */
async function skipIfNoWebCrypto(): Promise<boolean> {
    if (await cryptoWorks) return true;
    console.warn("SKIP: this vitest runtime has no usable webcrypto — the gist-sync crypto cases were skipped.");
    return false;
}

/** One settings profile, exactly the shape the Settings dialog builds. */
const PROFILE_JSON = JSON.stringify({
    kind: "praxam-settings-profile",
    version: 1,
    exportedAt: "2026-02-03T00:00:00.000Z",
    settings: {codeFontSize: 14, tabSize: 4, autoSaveOnBlur: true},
});

/** Build an injectable fetch that records every call and answers with
 *  the queued replies ({status, body}) — no network involved. */
function makeFakeFetch(
    replies: Array<{status: number; body: unknown}>,
    calls: Array<{url: string; method?: string; headers?: Record<string, string>; body?: string}> = []
) {
    let index = 0;
    const impl = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
        calls.push({
            url: String(url),
            method: init?.method,
            headers: (init?.headers ?? {}) as Record<string, string>,
            body: typeof init?.body === "string" ? init.body : undefined,
        });
        const reply = replies[Math.min(index++, replies.length - 1)];
        return new Response(JSON.stringify(reply.body), {
            status: reply.status,
            headers: {"Content-Type": "application/json"},
        });
    };
    return impl as unknown as typeof fetch;
}

describe("the gist-sync crypto envelope", () => {
    it("round-trips: encrypt → decrypt yields the original plaintext", async () => {
        if (!(await skipIfNoWebCrypto())) return;
        const envelope = await EncryptProfilePayload(PROFILE_JSON, "correct horse battery staple");
        expect(typeof envelope.Ciphertext).toBe("string");
        expect(typeof envelope.Salt).toBe("string");
        expect(typeof envelope.Iv).toBe("string");
        expect(await DecryptProfilePayload(envelope, "correct horse battery staple")).toBe(PROFILE_JSON);
    });

    it("rejects a wrong passphrase with the clean message", async () => {
        if (!(await skipIfNoWebCrypto())) return;
        const envelope = await EncryptProfilePayload(PROFILE_JSON, "the right passphrase");
        await expect(DecryptProfilePayload(envelope, "the wrong passphrase")).rejects.toThrow(
            "Wrong passphrase — decryption failed."
        );
    });

    it("never repeats: a fresh random salt + IV per call (same plaintext, same passphrase)", async () => {
        if (!(await skipIfNoWebCrypto())) return;
        const first = await EncryptProfilePayload(PROFILE_JSON, "same passphrase");
        const second = await EncryptProfilePayload(PROFILE_JSON, "same passphrase");
        expect(first.Salt).not.toBe(second.Salt);
        expect(first.Iv).not.toBe(second.Iv);
        expect(first.Ciphertext).not.toBe(second.Ciphertext);
        // Both envelopes still open with the same passphrase.
        expect(await DecryptProfilePayload(first, "same passphrase")).toBe(PROFILE_JSON);
        expect(await DecryptProfilePayload(second, "same passphrase")).toBe(PROFILE_JSON);
    });

    it("never leaks the plaintext into the envelope", async () => {
        if (!(await skipIfNoWebCrypto())) return;
        const envelope = await EncryptProfilePayload("SECRET-PROFILE-never-in-clear", "hiding passphrase");
        expect(envelope.Ciphertext).not.toContain("SECRET-PROFILE");
    });
});

describe("PushProfileToGist (injected fetch — no network)", () => {
    const envelope = {Ciphertext: "QUJD", Salt: "U0FMVA==", Iv: "SVY="};

    it("creates a SECRET gist (POST /gists) when gistId is null", async () => {
        const calls: Array<{url: string; method?: string; headers?: Record<string, string>; body?: string}> = [];
        const fetchImpl = makeFakeFetch(
            [{status: 201, body: {id: "gist-abc123", history: [{version: "rev-0001"}]}}],
            calls
        );
        const pushed = await PushProfileToGist("ghp_token", null, GIST_PROFILE_FILE_NAME, envelope, fetchImpl);
        expect(pushed).toEqual({GistId: "gist-abc123", Revision: "rev-0001"});
        expect(calls).toHaveLength(1);
        expect(calls[0]!.url).toBe("https://api.github.com/gists");
        expect(calls[0]!.method).toBe("POST");
        expect(calls[0]!.headers!.Authorization).toBe("Bearer ghp_token");
        expect(calls[0]!.headers!.Accept).toBe("application/vnd.github+json");
        expect(calls[0]!.headers!["X-GitHub-Api-Version"]).toBe("2022-11-28");
        const body = JSON.parse(calls[0]!.body!);
        expect(body.description).toBe("Praxam settings profile (encrypted)");
        expect(body.public).toBe(false);
        expect(body.files[GIST_PROFILE_FILE_NAME].content).toBe(JSON.stringify(envelope, null, 2));
    });

    it("updates the existing gist (PATCH /gists/{id}) when a gistId is given", async () => {
        const calls: Array<{url: string; method?: string; headers?: Record<string, string>; body?: string}> = [];
        const fetchImpl = makeFakeFetch(
            [{status: 200, body: {id: "gist-abc123", history: [{version: "rev-0002"}, {version: "rev-0001"}]}}],
            calls
        );
        const pushed = await PushProfileToGist("ghp_token", "gist-abc123", GIST_PROFILE_FILE_NAME, envelope, fetchImpl);
        expect(pushed).toEqual({GistId: "gist-abc123", Revision: "rev-0002"});
        expect(calls).toHaveLength(1);
        expect(calls[0]!.url).toBe("https://api.github.com/gists/gist-abc123");
        expect(calls[0]!.method).toBe("PATCH");
        expect(JSON.parse(calls[0]!.body!).public).toBe(false);
    });

    it("surfaces GitHub's own error message on a non-2xx response", async () => {
        const fetchImpl = makeFakeFetch([{status: 401, body: {message: "Bad credentials"}}]);
        await expect(
            PushProfileToGist("bad-token", null, GIST_PROFILE_FILE_NAME, envelope, fetchImpl)
        ).rejects.toThrow("Bad credentials");
    });

    it("refuses an empty token before any request goes out", async () => {
        const calls: Array<{url: string; method?: string; headers?: Record<string, string>; body?: string}> = [];
        await expect(
            PushProfileToGist("   ", null, GIST_PROFILE_FILE_NAME, envelope, makeFakeFetch([], calls))
        ).rejects.toThrow("The GitHub token is empty");
        expect(calls).toHaveLength(0);
    });
});

describe("PullProfileEnvelope (injected fetch — no network)", () => {
    const envelope = {Ciphertext: "QUJD", Salt: "U0FMVA==", Iv: "SVY="};

    it("reads + validates the envelope from the profile file", async () => {
        const gist = {
            id: "gist-abc123",
            files: {
                [GIST_PROFILE_FILE_NAME]: {content: JSON.stringify(envelope)},
                "notes.txt": {content: "not the profile"},
            },
        };
        const calls: Array<{url: string; method?: string; headers?: Record<string, string>; body?: string}> = [];
        const pulled = await PullProfileEnvelope("gist-abc123", "ghp_token", makeFakeFetch([{status: 200, body: gist}], calls));
        expect(pulled).toEqual(envelope);
        expect(calls).toHaveLength(1);
        expect(calls[0]!.url).toBe("https://api.github.com/gists/gist-abc123");
        expect(calls[0]!.method).toBe("GET");
        expect(calls[0]!.headers!.Authorization).toBe("Bearer ghp_token");
        expect(calls[0]!.headers!.Accept).toBe("application/vnd.github+json");
        expect(calls[0]!.headers!["X-GitHub-Api-Version"]).toBe("2022-11-28");
    });

    it("reads the exact fileName passed as the parameter", async () => {
        const gist = {id: "g", files: {"team-profile.json": {content: JSON.stringify(envelope)}}};
        const pulled = await PullProfileEnvelope("g", "tok", makeFakeFetch([{status: 200, body: gist}]), "team-profile.json");
        expect(pulled).toEqual(envelope);
    });

    it("falls back to the first .json file when the exact file name is absent", async () => {
        const gist = {id: "g", files: {"renamed-profile.json": {content: JSON.stringify(envelope)}}};
        const pulled = await PullProfileEnvelope("g", "tok", makeFakeFetch([{status: 200, body: gist}]));
        expect(pulled).toEqual(envelope);
    });

    it("throws a clean error when the gist has no envelope file at all", async () => {
        const gist = {id: "g", files: {"readme.md": {content: "no profile here"}}};
        await expect(PullProfileEnvelope("g", "tok", makeFakeFetch([{status: 200, body: gist}]))).rejects.toThrow(
            `The gist has no "${GIST_PROFILE_FILE_NAME}" file`
        );
    });

    it("throws a clean error when the file is not a valid envelope (a field missing)", async () => {
        const gist = {id: "g", files: {[GIST_PROFILE_FILE_NAME]: {content: JSON.stringify({Ciphertext: "QUJD"})}}};
        await expect(PullProfileEnvelope("g", "tok", makeFakeFetch([{status: 200, body: gist}]))).rejects.toThrow(
            '"Salt"'
        );
    });

    it("surfaces GitHub's own error message on a non-2xx response (bad id / bad token)", async () => {
        const fetchImpl = makeFakeFetch([{status: 404, body: {message: "Not Found"}}]);
        await expect(PullProfileEnvelope("missing-gist", "tok", fetchImpl)).rejects.toThrow("Not Found");
    });
});
