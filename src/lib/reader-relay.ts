/**
 * reader-relay.ts — the ONE script the reader frame is allowed to run,
 * plus the frame bootstrap it boots from.
 *
 * The reader frame is a sandboxed iframe WITHOUT allow-same-origin, so
 * its document gets an opaque origin: the parent can never touch
 * frame.contentDocument, which is why the old progressive-paint path
 * (direct contentDocument writes) could not work in any real engine —
 * every stream silently fell back to the full srcDoc on Done. What CAN
 * cross that boundary is postMessage, and the frame's own relay script
 * CAN document.write() into its own document. So the relay gained a
 * second job: PAINT RECEIVER.
 *
 *   parent                                    sandboxed reader frame
 *   ─────                                    ─────────────────────
 *   set srcDoc = BuildReaderBootstrapDoc() →  relay boots, posts relay-ready
 *   postMessage {paint, begin}            →  document.open() (wipes bootstrap)
 *   postMessage {paint, chunk, Html} …    →  document.write(Html) — the
 *                                             sanitized document renders
 *                                             progressively inside the frame,
 *                                             while it is still downloading
 *   postMessage {paint, done}             →  document.close() + posts
 *                                             relay-done (the handshake the
 *                                             parent waits for before trusting
 *                                             the live document)
 *   postMessage {paint, reset, Html}      →  the authoritative document for a
 *                                             stream whose early prefix
 *                                             destabilized (rare tree
 *                                             reshaping across a chunk
 *                                             boundary): re-open, write, close
 *
 * The same script is ALSO what the server injects into every sanitized
 * document (injectReaderRelay), so the freshly-written document can
 * itself receive the NEXT stream's paint (in-reader link navigation) —
 * and it carries the NAVIGATION half: every http(s) link click and
 * form submit inside the frame is postMessage-relayed to the parent
 * instead of navigating the frame or popping out to the browser.
 *
 * Security shape (unchanged from the navigation-only relay):
 * — the paint receiver only accepts messages from window.parent
 *   (ev.source !== window.parent returns), and only the exact
 *   {PraxamReader: "paint", Op: …} envelope with a string Html;
 * — the CSP that ships beside it (READER_FRAME_CSP) admits exactly
 *   this one inline script and nothing else: no remote loads
 *   (default-src 'none'), no form submission (form-action 'none'),
 *   no connections (connect-src stays unset under default-src 'none');
 * — the written document is the SAME parser-sanitized snapshot the
 *   buffered path ever produced — the receiver only transcribes what
 *   the server pipeline already stripped and absolutized.
 */

/** The restrictive CSP shared by the injected reader document and the
 * bootstrap frame: exactly one inline script (the relay) may run and
 * nothing else may load, connect or submit. */
export const READER_FRAME_CSP = `default-src 'none'; script-src 'unsafe-inline'; img-src http: https: data:; style-src http: https: 'unsafe-inline' data:; font-src http: https: data:; media-src http: https: data:; form-action 'none'; frame-ancestors 'none'; base-uri *;`;

/** The CSP meta tag injected into every reader document. */
export const READER_FRAME_CSP_TAG = `<meta http-equiv="Content-Security-Policy" content="${READER_FRAME_CSP}">`;

/** The relay — navigation relay + paint receiver, the only executable
 * surface the reader frame ever runs. Written as one continuous inline
 * script; the parent waits for its relay-ready ack before streaming. */
export const READER_RELAY_SCRIPT = `<script>(function () {
  "use strict";
  var PARENT = window.parent;
  if (PARENT === window) return;
  var painting = false;
  function RelayPaint(data) {
    if (data.Op === "begin") {
      painting = true;
      document.open();
    } else if (data.Op === "chunk" && painting && typeof data.Html === "string") {
      document.write(data.Html);
    } else if (data.Op === "reset" && typeof data.Html === "string") {
      painting = true;
      document.open();
      document.write(data.Html);
      document.close();
    } else if (data.Op === "done" && painting) {
      document.close();
      painting = false;
      try { PARENT.postMessage({PraxamReader: "relay-done"}, "*"); } catch (err) {}
    }
  }
  window.addEventListener("message", function (ev) {
    if (ev.source !== PARENT) return;
    var data = ev.data;
    if (!data || typeof data !== "object" || data.PraxamReader !== "paint") return;
    RelayPaint(data);
  });
  function RelayNav(href) {
    if (/^https?:/i.test(href)) {
      try { PARENT.postMessage({Source: "praxam-reader-nav", Href: href}, "*"); } catch (err) {}
    }
  }
  document.addEventListener("click", function (ev) {
    var node = ev.target;
    if (!node || typeof node.closest !== "function") return;
    var anchor = node.closest("a[href]");
    if (!anchor) return;
    var raw = anchor.getAttribute("href") || "";
    if (raw.charAt(0) === "#") return;
    var href = anchor.href || "";
    if (!/^https?:/i.test(href)) return;
    ev.preventDefault();
    RelayNav(href);
  }, true);
  document.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = ev.target;
    var href = (form && typeof form.action === "string" && form.action) || "";
    RelayNav(href);
  }, true);
  try { PARENT.postMessage({PraxamReader: "relay-ready"}, "*"); } catch (err) {}
})();</script>`;

/** The bootstrap document the reader frame boots from: the shared CSP
 * (the only script it admits is the relay itself) plus the relay. On
 * the first {paint, begin} the relay wipes this document and writes the
 * streamed snapshot in its place — the final painted document is
 * byte-identical to what the buffered srcDoc fallback would render. */
export function BuildReaderBootstrapDoc(): string {
    return `<!DOCTYPE html><html><head>${READER_FRAME_CSP_TAG}${READER_RELAY_SCRIPT}</head><body></body></html>`;
}
