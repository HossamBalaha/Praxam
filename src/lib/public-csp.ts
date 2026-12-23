/**
 * The PUBLIC Content-Security-Policy — ONE string shared by the HTTP
 * header (next.config.ts, served by the local/desktop server) and the
 * <meta http-equiv="Content-Security-Policy"> tag (src/app/layout.tsx,
 * the only mechanism the static GitHub Pages export has — Pages cannot
 * set response headers). Keeping one constant means the two enforcement
 * points can never drift apart.
 *
 * The policy is deliberately the ENFORCED server policy minus the
 * directives a <meta> cannot carry (frame-ancestors, report-only twins).
 * See next.config.ts for the full per-directive commentary.
 */
export const PUBLIC_CSP_META = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://www.googletagmanager.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://www.googletagmanager.com https://www.google-analytics.com https://analytics.google.com",
    "frame-src 'self' data: blob: https:",
    "worker-src 'self' blob:",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
].join("; ");
