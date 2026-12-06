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
    mapFrameToHost,
    parseRemoteInput,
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
 * consume a wheel on the given axis — null when the point under the
 * cursor belongs to a fixed surface (the page body then scrolls). */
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

function pointerAndMouseSequence(target: EventTarget, x: number, y: number, button: number, up: boolean): void {
    const base = {button, buttons: up ? 0 : 1};
    dispatch(target, new PointerEvent(up ? "pointerup" : "pointerdown", eventInit(x, y, base)));
    dispatch(target, new MouseEvent(up ? "mouseup" : "mousedown", eventInit(x, y, base)));
}

/** Focus the deepest focusable at/around the point — synthetic clicks
 *  do not focus by default, and typing needs a real focus owner. */
function focusAt(target: Element | null): void {
    let el: Element | null = target;
    let hops = 0;
    while (el && hops < 8) {
        if (el instanceof HTMLElement && el.tabIndex >= 0 && !el.hasAttribute("disabled")) {
            try {
                el.focus();
                return;
            } catch {
                /* not focusable after all — walk up */
            }
        }
        el = el.parentElement;
        hops += 1;
    }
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

/* ── Flood control ──────────────────────────────────────────────── */

const lastInjectedAt = new Map<string, number>();

function rateLimited(kind: string): boolean {
    const now = Date.now();
    const last = lastInjectedAt.get(kind) ?? 0;
    if (now - last < REMOTE_INPUT_MIN_INTERVAL_MS) return true;
    lastInjectedAt.set(kind, now);
    return false;
}

/* ── The injector ───────────────────────────────────────────────── */

export interface InjectionContext {
    /** Frame dimensions of the CURRENT streamed frame (the coordinate
     *  space the op rides in). */
    frameWidth: number;
    frameHeight: number;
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
            if (rateLimited("pointer")) return true;
            const {x, y} = mapFrameToHost(parsed.x ?? 0, parsed.y ?? 0, ctx.frameWidth, ctx.frameHeight, window.innerWidth, window.innerHeight);
            const target = document.elementFromPoint(x, y);
            if (!target) return true;
            dispatch(target, new PointerEvent("pointermove", eventInit(x, y, {buttons: 0})));
            dispatch(target, new MouseEvent("mousemove", eventInit(x, y, {buttons: 0})));
            dispatch(target, new MouseEvent("mouseover", eventInit(x, y, {buttons: 0})));
            return true;
        }
        case "click":
        case "dblclick":
        case "contextmenu": {
            const {x, y} = mapFrameToHost(parsed.x ?? 0, parsed.y ?? 0, ctx.frameWidth, ctx.frameHeight, window.innerWidth, window.innerHeight);
            const target = document.elementFromPoint(x, y);
            if (!target) return true;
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
            focusAt(target);
            return true;
        }
        case "wheel": {
            if (rateLimited("wheel")) return true;
            const {x, y} = mapFrameToHost(parsed.x ?? 0, parsed.y ?? 0, ctx.frameWidth, ctx.frameHeight, window.innerWidth, window.innerHeight);
            const target = document.elementFromPoint(x, y);
            if (!target) return true;
            const dx = parsed.deltaX ?? 0;
            const dy = parsed.deltaY ?? 0;
            // Default action emulation: synthetic wheel events never
            // scroll, so the nearest scrollable ancestor is scrolled
            // by hand before the event surfaces (app handlers run too).
            const axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
            const scroller = findScrollableAncestor(target, axis);
            if (scroller) {
                try {
                    scroller.scrollLeft += dx;
                    scroller.scrollTop += dy;
                } catch {
                    /* overflow hidden edge — ignore */
                }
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
                    deltaX: dx,
                    deltaY: dy,
                    deltaMode: 0,
                })
            );
            return true;
        }
        case "key": {
            const keyTarget = document.activeElement ?? document.body;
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
            if (rateLimited("text")) return true;
            const text = parsed.text ?? "";
            const active = document.activeElement;
            const bearable = asTextBearable(active);
            if (bearable) {
                // The native value setter path (React hears it through
                // the input event — the same road real typing takes).
                const proto = bearable instanceof HTMLTextAreaElement
                    ? HTMLTextAreaElement.prototype
                    : HTMLInputElement.prototype;
                const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
                try {
                    descriptor?.set?.call(bearable, bearable.value + text);
                } catch {
                    return false;
                }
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
    }
}
