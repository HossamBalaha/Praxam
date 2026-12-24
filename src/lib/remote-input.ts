"use client";

/**
 * remote-input.ts — the HOST-side input injection engine.
 *
 * Every guest input op that arrives over the relay (mapped by the
 * guest's popup from ITS viewport into the frame's coordinate space)
 * lands here: the coordinates are mapped into THIS window's viewport
 * (mapFrameToHost — the frame IS this app's screen), the element
 * under the point is resolved with elementFromPoint, and a full,
 * trusted-looking event sequence is synthesized and dispatched into
 * the live DOM. The host processes the action for real; the next
 * transmitted frames carry the visual change back to every popup.
 *
 * Synthetic events are isTrusted:false — browsers refuse their
 * default actions — so the engine implements the default behaviors
 * the app relies on itself: focusing focusables on click, and
 * SCROLLING the nearest scrollable ancestor on wheel (a dispatched
 * WheelEvent never scrolls anything by itself).
 *
 * Everything here is pure DOM code, unit-tested through jsdom where
 * practical (findScrollableAncestor + the label mapping) and guarded
 * so one hostile op can never throw into the transport loop.
 */

import {
    clampWheelDelta,
    mapFrameToHost,
    parseRemoteInput,
    REMOTE_INPUT_BURST_TOKENS,
    REMOTE_INPUT_MIN_INTERVAL_MS,
    type RemoteInputOp,
} from "@/lib/remote-display";

/* ── Scrollable-target resolution ───────────────────────────────── */

/** Is this element actually scrollable right now (an overflow
 *  container whose content exceeds its box in this axis)? */
function isScrollable(el: Element, axis: "x" | "y"): boolean {
    const style = window.getComputedStyle(el);
    const overflow = axis === "y" ? style.overflowY : style.overflowX;
    if (!/(auto|scroll|overlay)/.test(overflow)) return false;
    return axis === "y" ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1;
}

/** The nearest ancestor (starting AT the element itself) that can
 *  consume a wheel on the given axis — null when the point under the
 *  cursor belongs to a fixed surface (the page body then scrolls). */
export function findScrollableAncestor(start: Element | null, axis: "x" | "y"): HTMLElement | null {
    let el: Element | null = start;
    let hops = 0;
    while (el && hops < 64) {
        if (isScrollable(el, axis)) return el as HTMLElement;
        el = el.parentElement;
        hops += 1;
    }
    return null;
}

/* ── Event synthesis helpers ────────────────────────────────────── */

function eventInit(x: number, y: number, extra?: MouseEventInit): MouseEventInit {
    return {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: Math.round(x),
        clientY: Math.round(y),
        button: 0,
        buttons: 1,
        ...(extra ?? {}),
    };
}

function dispatch(target: EventTarget, ev: Event): void {
    try {
        target.dispatchEvent(ev);
    } catch {
        /* a listener threw — the injection loop must survive */
    }
}

function pointerAndMouseSequence(target: EventTarget, x: number, y: number, button: number, up: boolean, buttons = 0): void {
    const base = {button, buttons: up ? 0 : buttons || 1};
    dispatch(target, new PointerEvent(up ? "pointerup" : "pointerdown", eventInit(x, y, base)));
    dispatch(target, new MouseEvent(up ? "mouseup" : "mousedown", eventInit(x, y, base)));
}

/* ── rAF-COALESCED POINTER MOVES (host re-render storm fix) ────────
 * Every guest pointer op used to fire pointermove + mousemove +
 * mouseover synchronously — on a 16k-line host page each triple
 * re-rendered the whole surface per hand movement. The coalescer
 * keeps only the LATEST pending move per target and flushes ONE
 * triple per animation frame: a 60 Hz stream of guest moves becomes
 * at most 60 dispatch triples, and the browser's own event pipeline
 * stops being the bottleneck. */
const pendingPointerMoves = new Map<EventTarget, {x: number; y: number}>();
let pointerMoveFlushScheduled = false;

function coalescedPointerMove(target: EventTarget, x: number, y: number): void {
    pendingPointerMoves.set(target, {x, y});
    if (pointerMoveFlushScheduled) return;
    pointerMoveFlushScheduled = true;
    const flush = () => {
        pointerMoveFlushScheduled = false;
        for (const [t, p] of pendingPointerMoves) {
            dispatch(t, new PointerEvent("pointermove", eventInit(p.x, p.y, {buttons: 0})));
            dispatch(t, new MouseEvent("mousemove", eventInit(p.x, p.y, {buttons: 0})));
            dispatch(t, new MouseEvent("mouseover", eventInit(p.x, p.y, {buttons: 0})));
        }
        pendingPointerMoves.clear();
    };
    try {
        window.requestAnimationFrame(flush);
    } catch {
        /* no rAF (detached) — flush now */
        flush();
    }
}

/** Synchronous hover refresh used by the click path — the move must
 *  land BEFORE the press resolves the final target (hover-dependent
 *  UI: menus that open on hover shift the element under the point
 *  between capture and injection). */
function immediatePointerHover(target: EventTarget, x: number, y: number): void {
    dispatch(target, new PointerEvent("pointermove", eventInit(x, y, {buttons: 0})));
    dispatch(target, new MouseEvent("mousemove", eventInit(x, y, {buttons: 0})));
}

/* ── Focus resolution (interactive-only) ─────────────────────────── */

/** The selector of elements a synthetic click may legitimately FOCUS.
 *  The old `tabIndex >= 0` walk-up matched ANY focusable ancestor —
 *  Radix scroll containers and plain divs carry tabIndex 0, so a
 *  guest clicking panel chrome stole the host's activeElement from
 *  the editor without touching a single interactive control. Only
 *  true interactive controls qualify now. */
const FOCUSABLE_SELECTOR = "button, a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable='true'], [contenteditable=''], [role='button'], [role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio'], [role='tab'], [role='option'], [role='combobox'], [role='searchbox'], [role='textbox']";

/** Is this element an interactive control the engine may focus? */
export function isInteractiveFocusable(el: Element): boolean {
    if (!(el instanceof HTMLElement)) return false;
    if (el.hasAttribute("disabled") || (el as HTMLButtonElement).disabled === true) return false;
    return el.matches(FOCUSABLE_SELECTOR);
}

/** Focus the deepest interactive control at/around the point —
 *  synthetic clicks do not focus by default, and typing needs a real
 *  focus owner. DESCENDANTS FIRST (the actual clicked control — a
 *  label wrapping an input, a menubar item wrapping its text), then
 *  the element itself, then the nearest interactive ANCESTOR (a
 *  button's inner span). Returns the element that actually took
 *  focus (null when nothing interactive was found — the host's
 *  activeElement is left alone, no more hijack). */
function focusAt(target: Element | null): HTMLElement | null {
    if (!target) return null;
    // Deepest interactive descendant AT the point.
    try {
        const inner = target.matches(FOCUSABLE_SELECTOR)
            ? null
            : target.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        if (inner && !inner.hasAttribute("disabled")) {
            try {
                inner.focus();
                return inner;
            } catch {
                /* not focusable after all — keep walking */
            }
        }
    } catch {
        /* matches/querySelector on exotic elements — ignore */
    }
    let el: Element | null = target;
    let hops = 0;
    while (el && hops < 6) {
        if (isInteractiveFocusable(el)) {
            try {
                (el as HTMLElement).focus();
                return el as HTMLElement;
            } catch {
                /* not focusable after all — walk up */
            }
        }
        el = el.parentElement;
        hops += 1;
    }
    return null;
}

/** Text-bearing element? (the "text" op inserts through the native
 *  value setter + an input event — the path real typing takes). */
function asTextBearable(el: Element | null): HTMLInputElement | HTMLTextAreaElement | null {
    if (el instanceof HTMLInputElement) {
        const type = el.type;
        if (type === "text" || type === "search" || type === "url" || type === "email" || type === "password" || type === "number" || type === "tel") {
            return el;
        }
        return null;
    }
    if (el instanceof HTMLTextAreaElement) return el;
    return null;
}

/* ── Flood control (token bucket per sender × kind) ──────────────── */

const lastInjectedAt = new Map<string, number>();
const burstTokens = new Map<string, number>();

/** Token-bucket admission: the long-run rate stays one op per
 *  REMOTE_INPUT_MIN_INTERVAL_MS, but a bucket of
 *  REMOTE_INPUT_BURST_TOKENS lets genuine bursts through — a fast
 *  typist's key/text ops and a chunked paste arrive well under 24 ms
 *  apart and used to be silently dropped (the fixed cooldown
 *  throttled exactly the legitimate users it never meant to). */
export function rateLimited(kind: string, senderId?: string): boolean {
    const now = Date.now();
    // PER-GUEST keys ("guestId:kind"): the map used to be keyed by event
    // kind alone, so ONE guest's pointer stream starved every OTHER
    // guest's inputs. With no sender identity (a local test harness),
    // the kind-only key preserves the old shape.
    const key = senderId ? `${senderId}:${kind}` : kind;
    const last = lastInjectedAt.get(key) ?? 0;
    const elapsed = now - last;
    if (elapsed < REMOTE_INPUT_MIN_INTERVAL_MS) {
        // Replenish-on-demand token bucket: tokens accrue at one per
        // interval, capped at the burst size; an op under the cooldown
        // spends a token or is refused.
        const tokens = Math.min(REMOTE_INPUT_BURST_TOKENS, Math.floor(elapsed / REMOTE_INPUT_MIN_INTERVAL_MS) + (burstTokens.get(key) ?? REMOTE_INPUT_BURST_TOKENS));
        if (tokens <= 0) return true;
        burstTokens.set(key, tokens - 1);
        // REFILL ANCHOR — the old code stamped lastInjectedAt ONLY on
        // the slow path, so a sustained ~20 ms op stream kept reaching
        // the slow path every few ops and RE-SETTING the burst tokens:
        // the documented one-op-per-interval long-run rate never
        // engaged. Stamping EVERY admitted op anchors the next elapsed
        // to the last admission, so the bucket only refills for real
        // elapsed time.
        lastInjectedAt.set(key, now);
        return false;
    }
    burstTokens.set(
        key,
        Math.min(REMOTE_INPUT_BURST_TOKENS, Math.floor(elapsed / REMOTE_INPUT_MIN_INTERVAL_MS) + (burstTokens.get(key) ?? REMOTE_INPUT_BURST_TOKENS)) - 1
    );
    lastInjectedAt.set(key, now);
    // BOUNDED MAP: the buckets are per guest×kind, so a long session with
    // many guests used to grow the map indefinitely (never pruned). Cap it
    // cheaply — drop the oldest half once the ceiling is hit. The pruned
    // keys go from BOTH maps — the old trim touched lastInjectedAt only,
    // leaving the burstTokens entries (guest×kind×key-name) to grow
    // unboundedly across a long multi-guest session anyway.
    if (lastInjectedAt.size > 512) {
        const sorted = [...lastInjectedAt.entries()].sort((a, b) => a[1] - b[1]);
        for (const [k] of sorted.slice(0, Math.floor(sorted.length / 2))) {
            lastInjectedAt.delete(k);
            burstTokens.delete(k);
        }
    }
    return false;
}

/* ── PER-GUEST FOCUS ISOLATION ──────────────────────────────────────
 * The host's document.activeElement is ONE resource — when guest A
 * clicks a text field and guest B clicks another, every later key from
 * EITHER of them used to land on whatever activeElement holds. Each
 * guest's own last-clicked focusable is remembered, and their key/text
 * ops dispatch at THEIR element. Dead entries are pruned on EVERY
 * record (not only on use — a guest who closes a panel and never
 * types again used to leave their dead element in the map forever). */
const guestFocus = new Map<string, HTMLElement>();

/** A recorded focus target is only usable while it still lives in the
 *  document and is not disabled. Pure predicate (unit-tested). */
export function usableGuestFocus(el: Element | null): boolean {
    return (
        el !== null &&
        (el as Element).isConnected === true &&
        (el as unknown as {disabled?: boolean}).disabled !== true
    );
}

function recordGuestFocus(senderId: string | undefined, el: HTMLElement | null): void {
    // Sweep dead entries on every record — the map only grows while a
    // guest keeps clicking live elements (bounded + accurate).
    if (guestFocus.size > 0) {
        for (const [k, v] of guestFocus) {
            if (!usableGuestFocus(v)) guestFocus.delete(k);
        }
    }
    if (!senderId || !el) return;
    guestFocus.set(senderId, el);
    if (guestFocus.size > 64) {
        // Bounded map — drop the oldest-recorded half (insertion order).
        const drop = Math.floor(guestFocus.size / 2);
        let n = 0;
        for (const key of guestFocus.keys()) {
            guestFocus.delete(key);
            n += 1;
            if (n >= drop) break;
        }
    }
}

/** The element this guest's keys/text should target: THEIR recorded
 *  focus while it is still usable, the live activeElement otherwise. */
function guestFocusTarget(senderId: string | undefined): HTMLElement {
    if (senderId) {
        const recorded = guestFocus.get(senderId);
        if (recorded && usableGuestFocus(recorded)) return recorded;
        if (recorded) guestFocus.delete(senderId); // stale — forget it
    }
    return (document.activeElement as HTMLElement) ?? document.body;
}

/* ── The guest-input UNDO journal ──────────────────────────────────
 * The host needs one click's worth of "undo guest input" beyond the
 * per-file editor undo: every successful TEXT injection records the
 * element's pre-op value; undoLastGuestInput() restores the most
 * recent record (the native value-setter path + an input event, the
 * same road the injection took). Bounded to 32 entries. */
export interface GuestInputJournalEntry {
    senderId: string;
    element: HTMLInputElement | HTMLTextAreaElement;
    before: string;
    after: string;
    at: number;
}
const guestInputJournal: GuestInputJournalEntry[] = [];
const GUEST_INPUT_JOURNAL_MAX = 32;

/** The journal's current entries (newest last) — read-only view for
 *  the host card's "Undo guest input" affordance. */
export function guestInputJournalEntries(): readonly GuestInputJournalEntry[] {
    return guestInputJournal;
}

/** Undo the most recent guest TEXT injection (host-side affordance —
 *  per-file Ctrl+Z only covered editor buffers). Returns true when a
 *  record was restored. */
export function undoLastGuestInput(): boolean {
    while (guestInputJournal.length > 0) {
        const entry = guestInputJournal.pop() as GuestInputJournalEntry;
        if (!usableGuestFocus(entry.element)) continue;
        try {
            const proto = entry.element instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
            descriptor?.set?.call(entry.element, entry.before);
            dispatch(entry.element, new InputEvent("input", {bubbles: true, cancelable: true, data: null, inputType: "deleteContentBackward"}));
            return true;
        } catch {
            /* element went read-only — try the next record */
        }
    }
    return false;
}

function journalTextOp(senderId: string | undefined, el: HTMLInputElement | HTMLTextAreaElement, before: string, after: string): void {
    guestInputJournal.push({senderId: senderId ?? "guest", element: el, before, after, at: Date.now()});
    if (guestInputJournal.length > GUEST_INPUT_JOURNAL_MAX) guestInputJournal.shift();
}

/* ── Ordered text-op reassembly (chunked pastes) ────────────────────
 * Large guest pastes split into multiple text ops (each ≤ the wire
 * cap); under congestion the relay can land them out of order. Each
 * op carries the sender's monotonic `seq`; the host delivers them to
 * the injector IN seq ORDER per sender, holding an out-of-order
 * arrival for at most TEXT_REORDER_HOLD_MS before accepting wire
 * order (a dropped middle chunk must not wedge the stream). */
const TEXT_REORDER_HOLD_MS = 160;
/** A held text queue whose every item is older than this is a WEDGE —
 *  its sender left mid-paste (the 160 ms hold only expires at the next
 *  drain, which never comes). Swept on every text-op arrival so the
 *  maps cannot accumulate dead senders across a long session. */
const TEXT_WEDGE_SWEEP_MS = 30_000;
function sweepStaleTextQueues(): void {
    const cutoff = Date.now() - TEXT_WEDGE_SWEEP_MS;
    for (const [sender, queue] of textPending) {
        if (queue.length > 0 && queue.every((item) => item.at < cutoff)) {
            textPending.delete(sender);
            textNextSeq.delete(sender);
        }
    }
}
interface TextPending {
    seq: number;
    op: RemoteInputOp;
    at: number;
}
const textPending = new Map<string, TextPending[]>();
const textNextSeq = new Map<string, number | undefined>();

/** Pure reorder decision — unit-tested. Returns the ops READY to
 *  deliver (in order) given the pending queue, the next expected seq,
 *  and now (for the hold timeout). Mutates nothing. */
export function drainTextQueue(pending: TextPending[], nextSeq: number | undefined, now: number): {ready: RemoteInputOp[]; next: number | undefined; held: TextPending[]} {
    const sorted = [...pending].sort((a, b) => a.seq - b.seq);
    const ready: RemoteInputOp[] = [];
    let next = nextSeq;
    const held: TextPending[] = [];
    for (const item of sorted) {
        if (next === undefined || item.seq === next) {
            ready.push(item.op);
            next = item.seq + 1;
        } else if (now - item.at > TEXT_REORDER_HOLD_MS) {
            // Held too long — the missing chunk was likely dropped;
            // accept this one (and anything after it, recursively).
            ready.push(item.op);
            next = item.seq + 1;
        } else {
            held.push(item);
        }
    }
    return {ready, next, held};
}

/* ── Destructive-click gate (NON-BLOCKING) ─────────────────────────
 * The gate used to call window.confirm() synchronously — the host's
 * whole capture/transport loop froze while the dialog sat open, and
 * headless environments denied silently. The gate is now a QUEUE: a
 * gated click is parked with a callback; the host UI (the session
 * card) renders the approvals and answers them; the op re-injects
 * WITHOUT the gate on Allow, or is dropped on Deny. A 15 s timeout
 * denies (fail-closed for destructive actions). */
export interface DestructiveApprovalRequest {
    id: number;
    senderName: string;
    action: "click" | "dblclick" | "contextmenu";
    label: string;
    at: number;
}
interface DestructiveApproval extends DestructiveApprovalRequest {
    op: RemoteInputOp;
    ctx: InjectionContext;
}
const destructiveApprovals: DestructiveApproval[] = [];
let destructiveApprovalSeq = 0;
let approvalListener: ((reqs: DestructiveApprovalRequest[]) => void) | null = null;
const DESTRUCTIVE_APPROVAL_TIMEOUT_MS = 15_000;

/** Subscribe the host UI to the pending-approval queue (one listener —
 *  the session card). Returns an unsubscribe function. */
export function subscribeDestructiveApprovals(cb: (reqs: DestructiveApprovalRequest[]) => void): () => void {
    approvalListener = cb;
    cb(destructiveApprovals.map(({op: _op, ctx: _ctx, ...rest}) => rest));
    return () => {
        if (approvalListener === cb) approvalListener = null;
    };
}

function notifyApprovals(): void {
    if (!approvalListener) return;
    try {
        approvalListener(destructiveApprovals.map(({op: _op, ctx: _ctx, ...rest}) => rest));
    } catch {
        /* the UI threw — the queue survives */
    }
}

/** Answer one pending approval: `allow` re-runs the injection WITHOUT
 *  the destructive gate; deny (or an unknown id) drops it. Timed-out
 *  requests are swept on every notify. */
export function answerDestructiveApproval(id: number, allow: boolean): void {
    const idx = destructiveApprovals.findIndex((a) => a.id === id);
    if (idx < 0) return;
    const [entry] = destructiveApprovals.splice(idx, 1);
    notifyApprovals();
    if (allow) {
        // The gate is bypassed for THIS re-injection only.
        injectRemoteInput(entry.op, {...entry.ctx, guardDestructive: false});
    }
}

function sweepTimedOutApprovals(): void {
    const now = Date.now();
    const before = destructiveApprovals.length;
    for (let i = destructiveApprovals.length - 1; i >= 0; i--) {
        if (now - destructiveApprovals[i].at > DESTRUCTIVE_APPROVAL_TIMEOUT_MS) destructiveApprovals.splice(i, 1);
    }
    if (destructiveApprovals.length !== before) notifyApprovals();
}

/** Park one gated click; returns false so the caller counts it as
 *  not-injected (the re-injection on Allow reports its own result). */
function parkDestructiveApproval(op: RemoteInputOp, ctx: InjectionContext, label: string, senderName: string): boolean {
    sweepTimedOutApprovals();
    destructiveApprovalSeq += 1;
    destructiveApprovals.push({
        id: destructiveApprovalSeq,
        senderName,
        action: op.type as "click" | "dblclick" | "contextmenu",
        label,
        at: Date.now(),
        op,
        ctx,
    });
    if (destructiveApprovals.length > 4) destructiveApprovals.shift(); // bounded queue
    notifyApprovals();
    return false;
}

/* Destructive-click gate - heuristic labels/roles that mark a control
 * as potentially DESTRUCTIVE (delete / remove / clear / drop ...). A
 * guest click landing on such a control is confirmed by the HOST
 * first. The heuristic only fires on INTERACTIVE controls whose OWN
 * label carries a destructive verb — count/stat labels ("3 removed
 * files", "Removed files: 12") are informational text, not actions,
 * and must never trip the gate. */
const DESTRUCTIVE_WORD_RE = /\b(delete|remove|clear|drop|erase|uninstall|wipe|reset|format|destroy|purge|trash)\b/i;
/** Informational contexts the verb appears in WITHOUT being the
 *  action: counts ("12 removed"), stat labels ("Removed files:"),
 *  "removed files" as a noun phrase. */
const DESTRUCTIVE_STAT_RE = /\b\d+\s+(deleted|removed|cleared|dropped|erased|purged|trashed)\b|(deleted|removed|cleared|dropped|erased|purged|trashed)\s+files?\b/i;

/** The control's OWN label: aria-label > title > its direct text
 *  (NOT the inherited ancestor text — an entire panel containing the
 *  word "Clear" somewhere used to gate every click inside it). */
function ownControlLabel(el: Element): string {
    const aria = el.getAttribute("aria-label");
    if (aria && aria.trim()) return aria.trim();
    const title = el.getAttribute("title");
    if (title && title.trim()) return title.trim();
    // Buttons/menuitems carry their label as direct text.
    const text = (el.textContent ?? "").trim();
    if (text && text.length <= 80) return text;
    const value = el.getAttribute("value");
    return value ?? "";
}

/** Pure label decision (unit-tested in the node env — no DOM): a
 *  control's OWN label is destructive when it carries a destructive
 *  VERB and is not a count/stat phrase ("12 removed", "Removed
 *  files: 12" — informational text, never an action). */
export function isDestructiveLabel(label: string): boolean {
    const trimmed = label.trim();
    if (trimmed.length === 0) return false;
    return DESTRUCTIVE_WORD_RE.test(trimmed) && !DESTRUCTIVE_STAT_RE.test(trimmed);
}

/** Is this element (or its nearest interactive ancestor) a
 *  DESTRUCTIVE control? The DOM walk finds the nearest interactive
 *  control; the label decision itself is the pure helper above. */
export function isDestructiveTarget(target: Element): boolean {
    let el: Element | null = target;
    let hops = 0;
    while (el && hops < 4) {
        if (el instanceof HTMLElement && (isInteractiveFocusable(el) || el.closest("button"))) {
            // Explicit opt-out marker for controls the app knows are safe.
            if (el.hasAttribute("data-collab-safe")) return false;
            return isDestructiveLabel(ownControlLabel(el));
        }
        el = el.parentElement;
        hops += 1;
    }
    return false;
}

/* ── The stdin-redirect visibility check ──────────────────────────
 * The old redirect keyed on offsetParent alone — an visually hidden
 * (opacity:0 / clip-path / visibility:hidden-with-layout) stdin box
 * still has an offsetParent and used to steal focus from the guest's
 * real target. The element must be actually VISIBLE. */
export function stdinBoxVisible(el: HTMLElement | null): boolean {
    if (!el) return false;
    try {
        if (el.hasAttribute("hidden")) return false;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
        if (el.getClientRects().length === 0) return false;
        if (typeof el.checkVisibility === "function") {
            return el.checkVisibility({checkVisibilityCss: true} as CheckVisibilityOptions);
        }
        return el.offsetParent !== null;
    } catch {
        return false;
    }
}

/* ── The injector ───────────────────────────────────────────────── */

export interface InjectionContext {
    /** Frame dimensions of the CURRENT streamed frame (the coordinate
     *  space the op rides in). */
    frameWidth: number;
    frameHeight: number;
    /** The DOM frame's capture-root origin in client px (APP scope =
     *  0,0; the CONTENT scope's root sits inside the app shell — see
     *  mapFrameToHost). SCREEN frames ignore it. */
    frameOriginX?: number;
    frameOriginY?: number;
    /** The SCREEN frame's SOURCE track dims (device px, pre-downscale)
     *  — the share-shape detector reads them (monitor vs window vs
     *  browser tab); 0/undefined falls back to the shipped dims. */
    frameSourceW?: number;
    frameSourceH?: number;
    /** Which capture engine produced the frame — the DOM engine's frame
     *  space is host client space translated by the root origin; the
     *  SCREEN engine's carries the whole window and needs the
     *  viewport-origin compensation (see mapFrameToHost). */
    engine?: "dom" | "screen";
    /** The SENDING guest's identity - scopes the flood-control buckets
     *  per guest (see rateLimited). */
    senderId?: string;
    /** The SENDING guest's display name (destructive approvals). */
    senderName?: string;
    /** When true, potentially DESTRUCTIVE guest clicks park in the
     *  NON-BLOCKING approval queue before the injection runs (Settings
     *  > Collaboration > Confirm destructive guest actions; default
     *  on). */
    guardDestructive?: boolean;
}

/** Clamp one wheel delta to the per-op apply budget (pure — tested). */
export {clampWheelDelta};

/** Scroll one scroller with bounds clamping (a momentum-scroll spike
 *  can overshoot the document by thousands of px). */
function applyScrollDelta(el: HTMLElement, axis: "x" | "y", delta: number): void {
    try {
        if (axis === "y") {
            const max = el.scrollHeight - el.clientHeight;
            el.scrollTop = Math.max(0, Math.min(max, el.scrollTop + delta));
        } else {
            const max = el.scrollWidth - el.clientWidth;
            el.scrollLeft = Math.max(0, Math.min(max, el.scrollLeft + delta));
        }
    } catch {
        /* overflow hidden edge — ignore */
    }
}

/** Inject one guest input op into the host DOM. Returns true when the
 *  op was valid AND injected (used for the activity label + ghost
 *  cursor). Never throws. */
export function injectRemoteInput(op: RemoteInputOp, ctx: InjectionContext): boolean {
    const parsed = parseRemoteInput(op);
    if (!parsed) return false;
    const host = window;
    if (!host?.document?.body) return false;

    switch (parsed.type) {
        case "pointer": {
            if (rateLimited("pointer", ctx.senderId)) return true;
            const {x, y} = mapFrameToHost(parsed.x ?? 0, parsed.y ?? 0, ctx.frameWidth, ctx.frameHeight, window.innerWidth, window.innerHeight, ctx.engine, ctx.frameOriginX ?? 0, ctx.frameOriginY ?? 0, ctx.frameSourceW ?? 0, ctx.frameSourceH ?? 0);
            const target = document.elementFromPoint(x, y);
            if (!target) return true;
            // ONE coalesced triple per animation frame — not three
            // synchronous events per hand movement on a 16k-line page.
            coalescedPointerMove(target, x, y);
            return true;
        }
        case "dragstart":
        case "dragmove":
        case "dragend": {
            if (rateLimited("drag", ctx.senderId)) return true;
            const {x, y} = mapFrameToHost(parsed.x ?? 0, parsed.y ?? 0, ctx.frameWidth, ctx.frameHeight, window.innerWidth, window.innerHeight, ctx.engine, ctx.frameOriginX ?? 0, ctx.frameOriginY ?? 0, ctx.frameSourceW ?? 0, ctx.frameSourceH ?? 0);
            const target = document.elementFromPoint(x, y);
            if (!target) return true;
            const button = parsed.button ?? 0;
            if (parsed.type === "dragstart") {
                // Press-hold: pointerdown + mousedown with the button
                // held, then a hover move so hover-following UI tracks.
                pointerAndMouseSequence(target, x, y, button, false, 1);
                immediatePointerHover(target, x, y);
            } else if (parsed.type === "dragmove") {
                // The move WITH the button held (buttons:1) — the
                // signal every drag-resizer/tab-dragger listens for.
                dispatch(target, new PointerEvent("pointermove", eventInit(x, y, {buttons: 1, button})));
                dispatch(target, new MouseEvent("mousemove", eventInit(x, y, {buttons: 1, button})));
            } else {
                // Release: pointerup + mouseup ends the drag; a click
                // follows ONLY when the guest's own pointer stayed put
                // (the guest decides — it sends a separate click op).
                pointerAndMouseSequence(target, x, y, button, true);
            }
            return true;
        }
        case "click":
        case "dblclick":
        case "contextmenu": {
            // Click-family ops share ONE bucket per guest — they are
            // discrete user actions, but a runaway forwarder must not
            // inject unbounded press/release pairs either.
            if (rateLimited("click", ctx.senderId)) return true;
            const {x, y} = mapFrameToHost(parsed.x ?? 0, parsed.y ?? 0, ctx.frameWidth, ctx.frameHeight, window.innerWidth, window.innerHeight, ctx.engine, ctx.frameOriginX ?? 0, ctx.frameOriginY ?? 0, ctx.frameSourceW ?? 0, ctx.frameSourceH ?? 0);
            let target = document.elementFromPoint(x, y);
            if (!target) return true;
            // HOVER REFRESH BEFORE THE PRESS — host animations between
            // the guest's capture and this injection can shift the
            // element under the point; a synchronous hover move lets
            // hover-driven UI settle, then the point is RE-RESOLVED so
            // the press lands on what is under it NOW, not frames ago.
            immediatePointerHover(target, x, y);
            const resolved = document.elementFromPoint(x, y);
            if (resolved) target = resolved;
            // DESTRUCTIVE-CLICK GATE (NON-BLOCKING) — the op parks in
            // the approval queue; the host card answers it; nothing
            // freezes. Fails CLOSED (headless/no listener = deny).
            if (ctx.guardDestructive !== false && isDestructiveTarget(target)) {
                return parkDestructiveApproval(parsed, ctx, ownControlLabel(target).slice(0, 60) || "delete", ctx.senderName ?? "A guest");
            }
            const button = parsed.button ?? 0;
            if (parsed.type === "contextmenu") {
                pointerAndMouseSequence(target, x, y, button, false);
                pointerAndMouseSequence(target, x, y, button, true);
                dispatch(target, new MouseEvent("contextmenu", eventInit(x, y, {button: 2})));
                return true;
            }
            const double = parsed.type === "dblclick";
            // A full press → release → click; a double-click replays the
            // pair then the dblclick event (the DOM contract).
            for (let i = 0; i < (double ? 2 : 1); i++) {
                pointerAndMouseSequence(target, x, y, button, false);
                pointerAndMouseSequence(target, x, y, button, true);
                dispatch(target, new MouseEvent("click", eventInit(x, y, {button, detail: i + 1})));
            }
            if (double) dispatch(target, new MouseEvent("dblclick", eventInit(x, y, {button, detail: 2})));
            // FOCUS ISOLATION — remember THIS guest's focusable (their later
            // keys/text route to it — see guestFocusTarget), even though the
            // host's activeElement also physically took the focus. Only
            // INTERACTIVE controls take focus (no more scroll-container
            // hijack of the host's activeElement).
            recordGuestFocus(ctx.senderId, focusAt(target));
            return true;
        }
        case "wheel": {
            if (rateLimited("wheel", ctx.senderId)) return true;
            const {x, y} = mapFrameToHost(parsed.x ?? 0, parsed.y ?? 0, ctx.frameWidth, ctx.frameHeight, window.innerWidth, window.innerHeight, ctx.engine, ctx.frameOriginX ?? 0, ctx.frameOriginY ?? 0, ctx.frameSourceW ?? 0, ctx.frameSourceH ?? 0);
            const target = document.elementFromPoint(x, y);
            if (!target) return true;
            // PER-OP APPLY BUDGET — a trackpad momentum spike carried
            // deltas of thousands of px and scrolled host panels by
            // whole pages per event; each axis gets at most
            // REMOTE_WHEEL_APPLY_MAX px per op.
            const dx = clampWheelDelta(parsed.deltaX ?? 0);
            const dy = clampWheelDelta(parsed.deltaY ?? 0);
            // BOTH AXES, EACH INTO ITS OWN SCROLLER — the old
            // one-axis pick (|dy| >= |dx|) dropped diagonal scrolls'
            // minor axis entirely; x goes to the x-scroller and y to
            // the y-scroller, independently.
            if (dx !== 0) {
                const scrollerX = findScrollableAncestor(target, "x");
                if (scrollerX) applyScrollDelta(scrollerX, "x", dx);
            }
            if (dy !== 0) {
                const scrollerY = findScrollableAncestor(target, "y");
                if (scrollerY) applyScrollDelta(scrollerY, "y", dy);
            }
            dispatch(
                target,
                new WheelEvent("wheel", {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                    view: window,
                    clientX: Math.round(x),
                    clientY: Math.round(y),
                    // The BUDGETED deltas — the engine scrolls by the
                    // clampWheelDelta values; the dispatched event must
                    // carry the SAME numbers so host components with their
                    // own wheel handlers (canvas zoom, custom scrollers)
                    // never see the un-clamped wire values (up to
                    // REMOTE_WHEEL_MAX) that the per-op budget exists to
                    // stop (a trackpad flick used to over-scroll them by
                    // whole pages per event).
                    deltaX: dx,
                    deltaY: dy,
                    deltaMode: 0,
                })
            );
            return true;
        }
        case "key": {
            // ANTI-FLOOD for keys — bucketed PER KEY NAME + DIRECTION: a
            // legit typist never presses the SAME key twice inside 24 ms
            // (auto-repeat fires at ~33 ms and passes), while a runaway
            // forwarder spamming one key gets throttled. The token
            // bucket still admits a genuine burst of DIFFERENT keys.
            if (rateLimited(`key:${parsed.key}:${parsed.down === false ? "u" : "d"}`, ctx.senderId)) return true;
            // FOCUS ISOLATION — the key dispatches at THIS guest's recorded
            // focus target; no record (or a dead one) falls back to the
            // live activeElement, the old single-resource behavior.
            const keyTarget = guestFocusTarget(ctx.senderId);
            const init: KeyboardEventInit = {
                bubbles: true,
                cancelable: true,
                composed: true,
                view: window,
                key: parsed.key,
                ...(parsed.code ? {code: parsed.code} : {}),
                ctrlKey: parsed.ctrl === true,
                shiftKey: parsed.shift === true,
                altKey: parsed.alt === true,
                metaKey: parsed.meta === true,
            };
            dispatch(keyTarget, new KeyboardEvent(parsed.down === false ? "keyup" : "keydown", init));
            return true;
        }
        case "text": {
            // WEDGE SWEEP — a departed sender's held chunks die here
            // instead of pinning the maps for the page's lifetime.
            sweepStaleTextQueues();
            // ORDERED REASSEMBLY — chunked pastes carry the sender's
            // monotonic seq; out-of-order arrivals are held briefly
            // and delivered in order (see drainTextQueue).
            if (parsed.seq !== undefined && ctx.senderId) {
                const sender = ctx.senderId;
                const queue = textPending.get(sender) ?? [];
                queue.push({seq: parsed.seq, op: parsed, at: Date.now()});
                textPending.set(sender, queue);
                const drained = drainTextQueue(queue, textNextSeq.get(sender), Date.now());
                if (drained.held.length === 0) {
                    // SENDER CLEANUP — the PENDING QUEUE goes when it
                    // empties, but textNextSeq STAYS: the next-expected
                    // marker is what makes out-of-order arrivals AFTER a
                    // fully-drained paste hold for reassembly (the drain
                    // treats `next === undefined` as "deliver everything
                    // now"). The old delete() here made every drain a cold
                    // map — the documented ordered-reassembly feature
                    // never engaged, and a reordered >2 KB guest paste
                    // injected garbled. The wedge sweep below retires the
                    // marker for senders that went quiet.
                    textPending.delete(sender);
                    if (drained.next !== undefined) {
                        textNextSeq.set(sender, drained.next);
                    }
                } else {
                    textPending.set(sender, drained.held);
                    textNextSeq.set(sender, drained.next);
                }
                for (const piece of drained.ready) {
                    injectTextPiece(piece, ctx);
                }
                return drained.ready.length > 0;
            }
            return injectTextPiece(parsed, ctx);
        }
    }
}

/** The text-op body: stdin redirect, focus isolation, the native
 *  value-setter insertion + journaling. Split from injectRemoteInput
 *  so the reassembled chunks of one paste share one code path. */
function injectTextPiece(parsed: RemoteInputOp, ctx: InjectionContext): boolean {
    if (rateLimited("text", ctx.senderId)) return true;
    const text = parsed.text ?? "";
    // STDIN REDIRECT - while a run is waiting for input(), a text op
    // lands in the run's stdin box REGARDLESS of what the host
    // happens to have focused — but only when the box is genuinely
    // VISIBLE (offsetParent alone let visually-hidden boxes steal
    // focus from the guest's real target).
    const stdinBox = document.querySelector<HTMLElement>("[data-run-stdin]");
    if (stdinBox && stdinBoxVisible(stdinBox)) {
        try {
            stdinBox.focus();
        } catch {
            /* not focusable - fall through */
        }
    } else {
        // No stdin wait — FOCUS ISOLATION: route the insert at THIS
        // guest's recorded text field first, the live activeElement
        // otherwise (two guests type into two fields at once).
        if (ctx.senderId) {
            const recorded = guestFocus.get(ctx.senderId);
            if (recorded && usableGuestFocus(recorded) && asTextBearable(recorded)) {
                try {
                    recorded.focus();
                } catch {
                    /* ignore — the fallback below applies */
                }
            }
        }
    }
    const active = document.activeElement;
    const bearable = asTextBearable(active);
    if (bearable) {
        // The native value setter path (React hears it through
        // the input event — the same road real typing takes).
        const proto = bearable instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
        const before = bearable.value;
        try {
            descriptor?.set?.call(bearable, before + text);
        } catch {
            return false;
        }
        // JOURNAL the pre-op value — the host's one-click "Undo guest
        // input" affordance restores it (per-file Ctrl+Z only covered
        // editor buffers, not inputs injected from guests).
        journalTextOp(ctx.senderId, bearable, before, before + text);
        dispatch(bearable, new InputEvent("input", {bubbles: true, cancelable: true, data: text, inputType: "insertText"}));
        return true;
    }
    // No text-bearing focus — fall back to per-character key
    // events so editors listening to keydown still receive them.
    for (const ch of text) {
        const target = document.activeElement ?? document.body;
        dispatch(
            target,
            new KeyboardEvent("keydown", {bubbles: true, cancelable: true, key: ch, view: window})
        );
        dispatch(
            target,
            new KeyboardEvent("keyup", {bubbles: true, cancelable: true, key: ch, view: window})
        );
    }
    return true;
}
