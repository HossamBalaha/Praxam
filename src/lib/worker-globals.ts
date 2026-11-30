/**
 * worker-globals — MUST be the FIRST import of the highlight worker.
 *
 * Prism's core, when it evaluates inside a worker (no `document`),
 * registers its OWN "message" listener that does JSON.parse on every
 * incoming message — designed for Prism's classic string-protocol
 * workers. OUR worker speaks structured-clone OBJECTS, so that
 * listener throws `SyntaxError: "[object Object]" is not valid JSON`
 * on the first message, the uncaught error fires worker.onerror, and
 * the whole worker gets torn down (this is the second half of why the
 * worker never worked — the first half was the broken Turbopack
 * production bootstrap; see scripts/build-highlight-worker.mjs).
 *
 * Prism reads `self.Prism.manual` and
 * `self.Prism.disableWorkerMessageHandler` synchronously while its
 * module evaluates, so the flags must exist on the global BEFORE the
 * prismjs import runs — which is exactly what being the first ESM
 * import of the worker entry guarantees.
 *
 * This module is worker-only: nothing in the main bundle imports it.
 */
(self as unknown as { Prism?: { manual?: boolean; disableWorkerMessageHandler?: boolean } }).Prism = {
    manual: true,
    disableWorkerMessageHandler: true,
};
