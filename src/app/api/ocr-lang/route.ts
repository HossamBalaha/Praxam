import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {
    FormatPackBytes,
    HasGzipMagicBytes,
    IsAllowedOcrLang,
    OCR_LANG_ALLOWLIST,
    OCR_LANG_LABELS,
    OCR_LANG_DOWNLOAD_TIMEOUT_MS,
    OCR_LANG_PACK_MAX_BYTES,
    OcrLangDownloadUrl,
    OcrLangFileName,
    type OcrLangCode,
} from "@/lib/ocr-langs";

/**
 * /api/ocr-lang — the OCR tool's optional language-pack surface (the
 * "Image → text" toolbox's ① OCR, src/components/toolbox/
 * image-to-text.tsx).
 *
 * The engine itself is fully offline: the worker, the WASM core and the
 * English model are VENDORED under public/tesseract (Apache-2.0 — see
 * ATTRIBUTION.md). Additional tessdata language models are an optional,
 * EXPLICIT download the user confirms first ("Add language…" — the
 * dialog names the size cap and the one-time network note; after a
 * pack lands, the OCR stays offline exactly like English).
 *
 *   GET                       → the packs PRESENT in public/tesseract
 *                                ({lang, label, bytes} for each
 *                                allowlisted <lang>.traineddata.gz).
 *   POST { lang }             → download https://tessdata.projectnaptha.com/4.0.0_best/<lang>.traineddata.gz
 *                                through the server, with every guard:
 *                                · the lang code must be EXACTLY one of
 *                                  the nine allowlisted tessdata codes
 *                                  (no paths, no case games);
 *                                · a pack that already exists is NOT
 *                                  re-downloaded ({alreadyPresent: true});
 *                                · a hard 30 MB size cap — declared
 *                                  Content-Length checked up front and
 *                                  the streamed byte count enforced as
 *                                  it arrives (a lying header or a
 *                                  hostile stream never writes a byte);
 *                                · the gzip MAGIC BYTES (0x1f 0x8b) of
 *                                  the assembled buffer — an HTML error
 *                                  page or a proxy response can never
 *                                  masquerade as a language pack;
 *                                · an atomic tmp + rename write.
 *                              → { ok: true, lang, bytes }.
 *
 * The downloaded file lands at public/tesseract/<lang>.traineddata.gz —
 * the exact URL the OCR worker already loads its models from
 * (langPath = /tesseract/), so the next createWorker(<lang>) picks it
 * up with no further wiring.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The on-disk pack directory (the vendored engine assets' home). */
function packsDir(): string {
    return path.join(process.cwd(), "public", "tesseract");
}

/** The on-disk path of one language's pack file. */
function packPath(lang: OcrLangCode): string {
    return path.join(/* turbopackIgnore: true */ packsDir(), OcrLangFileName(lang));
}

/** GET — the present packs (the dropdown's source of truth; the
 *  English pack ships with the app, so eng is always there). */
export async function GET() {
    const packs: Array<{lang: OcrLangCode; label: string; bytes: number}> = [];
    for (const lang of OCR_LANG_ALLOWLIST) {
        try {
            const stat = await fs.stat(/* turbopackIgnore: true */ packPath(lang));
            if (stat.isFile()) {
                packs.push({lang, label: OCR_LANG_LABELS[lang], bytes: stat.size});
            }
        } catch {
            /* not installed — simply absent from the list */
        }
    }
    return NextResponse.json({
        ok: true,
        packs,
        maxBytes: OCR_LANG_PACK_MAX_BYTES,
    });
}

/** POST — download one allowlisted language pack with the size cap +
 *  gzip magic-byte verification (nothing else ever reaches the disk). */
export async function POST(request: Request) {
    let body: {lang?: unknown};
    try {
        body = (await request.json()) as {lang?: unknown};
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    // ── the allowlist gate — exact, case-sensitive tessdata codes only.
    const lang = body.lang;
    if (!IsAllowedOcrLang(lang)) {
        return NextResponse.json(
            {ok: false, error: `Unknown language code — the supported packs are: ${OCR_LANG_ALLOWLIST.join(", ")}.`},
            {status: 400}
        );
    }
    // ── an existing pack is never re-downloaded (the dialog refreshes
    //    its list from GET after this).
    let existingBytes = 0;
    try {
        const stat = await fs.stat(/* turbopackIgnore: true */ packPath(lang));
        if (stat.isFile()) {
            existingBytes = stat.size;
        }
    } catch {
        /* not installed — the download may proceed */
    }
    if (existingBytes > 0) {
        return NextResponse.json({ok: true, lang, bytes: existingBytes, alreadyPresent: true});
    }
    // ── the transfer — the whole download (headers + body) must finish
    //    inside the deadline; an upstream that trickles forever loses.
    const abortController = new AbortController();
    const deadline = setTimeout(() => abortController.abort(), OCR_LANG_DOWNLOAD_TIMEOUT_MS);
    try {
        const res = await fetch(OcrLangDownloadUrl(lang), {
            redirect: "follow",
            credentials: "omit",
            signal: abortController.signal,
        });
        if (!res.ok || !res.body) {
            return NextResponse.json(
                {ok: false, error: `The tessdata server answered HTTP ${res.status} — nothing was saved.`},
                {status: 502}
            );
        }
        // PRE-FLIGHT: a declared length over the cap is refused before a
        // single byte is read (an absent header falls through to the
        // streamed check below — the byte count is the real authority).
        const declaredRaw = Number(res.headers.get("content-length") ?? "");
        if (Number.isFinite(declaredRaw) && declaredRaw > OCR_LANG_PACK_MAX_BYTES) {
            return NextResponse.json(
                {ok: false, error: `The pack declares ${FormatPackBytes(declaredRaw)} — over the ${FormatPackBytes(OCR_LANG_PACK_MAX_BYTES)} cap. Nothing was saved.`},
                {status: 413}
            );
        }
        // Stream the body with the cap enforced as bytes arrive.
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;
        for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
                received += value.byteLength;
                if (received > OCR_LANG_PACK_MAX_BYTES) {
                    abortController.abort();
                    return NextResponse.json(
                        {ok: false, error: `The download passed the ${FormatPackBytes(OCR_LANG_PACK_MAX_BYTES)} cap — aborted, nothing was saved.`},
                        {status: 413}
                    );
                }
                chunks.push(value);
            }
        }
        // POST-FLIGHT: the magic bytes must say gzip — an HTML error page
        // or a proxy response is refused before it ever reaches disk.
        const total = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
            total.set(chunk, offset);
            offset += chunk.byteLength;
        }
        if (received === 0) {
            return NextResponse.json({ok: false, error: "The download was empty — nothing was saved."}, {status: 502});
        }
        if (!HasGzipMagicBytes(total)) {
            return NextResponse.json(
                {ok: false, error: "The download did not start with the gzip magic bytes — it is not a traineddata.gz pack. Nothing was saved."},
                {status: 502}
            );
        }
        // Atomic write: tmp + rename, with a direct-write fallback (the
        // pattern the project-settings and vector-index routes use).
        const dest = packPath(lang);
        const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
        try {
            await fs.writeFile(tmp, total);
            await fs.rename(tmp, dest);
        } catch {
            try {
                await fs.unlink(tmp);
            } catch {
                /* tmp never landed */
            }
            await fs.writeFile(dest, total);
        }
        return NextResponse.json({ok: true, lang, bytes: received});
    } catch (err) {
        const aborted = abortController.signal.aborted;
        return NextResponse.json(
            {
                ok: false,
                error: aborted
                    ? `The download timed out after ${Math.round(OCR_LANG_DOWNLOAD_TIMEOUT_MS / 1000)} seconds — nothing was saved.`
                    : (err as Error).message || "The download failed.",
            },
            {status: aborted ? 504 : 502}
        );
    } finally {
        clearTimeout(deadline);
    }
}
