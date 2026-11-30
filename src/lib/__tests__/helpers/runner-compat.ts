/**
 * runner-compat.ts — the tiny runner-agnostic shim that lets the SAME
 * test files run under BOTH test runners the project gates on:
 *
 *   ▸ `vitest run`  — the `bun run check` / `bun run test:unit` pipeline
 *     (vitest.config.ts, one isolated worker per file), and
 *   ▸ `bun test`    — Bun's own built-in runner, which executes every
 *     `*.test.ts` it discovers in ONE shared process.
 *
 * Why a shim at all: Bun remaps `import … from "vitest"` onto its
 * `bun:test` module, which implements the Jest-compatible surface
 * (fn / spyOn / useFakeTimers / advanceTimersByTime / …) but NOT the
 * vitest-only additions the suite had grown used to:
 *
 *   vi.stubGlobal(name, value)      → replace with stubGlobal(…) below
 *   vi.unstubAllGlobals()           → replace with unstubAllGlobals()
 *   vi.advanceTimersByTimeAsync(ms) → replace with advanceTimersByTimeAsync(ms)
 *
 * The replacements here are implemented on the primitives BOTH runners
 * share — plain `globalThis` assignment and synchronous fake-timer
 * advancement — so their behavior is identical under vitest and bun:
 *
 *   ▸ stubGlobal records the previous own-value (or its absence) on a
 *     stack; unstubAllGlobals pops it back, deleting keys that were not
 *     own before the stub (that is exactly vitest's contract: after
 *     unstubbing `window`, `typeof window` is `"undefined"` again in a
 *     node environment).
 *   ▸ advanceTimersByTimeAsync delegates to the real vitest primitive
 *     when it exists; under bun it settles the microtask queue FIRST
 *     (an awaited continuation scheduled before the call may itself
 *     arm the next timer — vitest interleaves jobs with clock ticks,
 *     bun does not), advances the fake clock, settles again, then does
 *     one more 0 ms sweep for timers armed BY the continuations it just
 *     flushed. That covers the debounce → run → publish → rerun chains
 *     the watch-engine tests exercise.
 *
 * Import shape inside a test file:
 *
 *   import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
 *   import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
 *
 * (`vi` stays for the APIs both runners implement — vi.fn, vi.spyOn,
 * vi.useFakeTimers, …; only the three shimmed calls change name.)
 */
import {vi} from "vitest";

/** globalThis with an index signature (stub keys are dynamic). */
type GlobalRecord = typeof globalThis & Record<string, unknown>;

/** LIFO of stubbed globals — [{key, had, previous}, …]. */
const stubStack: Array<{
    key: string;
    had: boolean;
    previous: unknown;
}> = [];

/**
 * Replace a global (window / fetch / KeyboardEvent / …) for the current
 * test. Runner-agnostic equivalent of vitest's `vi.stubGlobal`; pair
 * with {@link unstubAllGlobals} in `afterEach`.
 */
export function stubGlobal(key: string, value: unknown): void {
    const had = Object.prototype.hasOwnProperty.call(globalThis, key);
    stubStack.push({key, had, previous: (globalThis as GlobalRecord)[key]});
    (globalThis as GlobalRecord)[key] = value;
}

/**
 * Restore every {@link stubGlobal} in reverse order. Keys that were not
 * own properties before their stub are deleted, so SSR guards observe
 * `typeof window === "undefined"` again — vitest's exact unstub
 * semantics, implemented on plain globalThis so bun's runner agrees.
 */
export function unstubAllGlobals(): void {
    while (stubStack.length > 0) {
        const entry = stubStack.pop();
        if (!entry) continue;
        if (entry.had) {
            (globalThis as GlobalRecord)[entry.key] = entry.previous;
        } else {
            delete (globalThis as GlobalRecord)[entry.key];
        }
    }
}

/**
 * Yield the microtask queue a bounded number of turns so awaited
 * continuations chained off resolved promises (and the microtasks THOSE
 * schedule) settle before / after the clock moves. Microtasks are not
 * faked by either runner's fake timers, so this is runner-agnostic.
 */
async function settleMicrotasks(turns = 25): Promise<void> {
    for (let i = 0; i < turns; i++) {
        await Promise.resolve();
    }
}

/**
 * Advance the (fake) clock by `ms` AND let the async continuations of
 * everything that fired settle before returning — vitest's
 * `vi.advanceTimersByTimeAsync` semantics. Under vitest the real
 * primitive is used directly; under `bun test` (no async variant) the
 * sequence is: settle → advance(ms) → settle → sweep 0 ms → settle.
 */
export async function advanceTimersByTimeAsync(ms: number): Promise<void> {
    if (typeof vi.advanceTimersByTimeAsync === "function") {
        await vi.advanceTimersByTimeAsync(ms);
        return;
    }
    // Bun path — bun:test only ships the synchronous advancement.
    await settleMicrotasks();
    vi.advanceTimersByTime(ms);
    await settleMicrotasks();
    // A continuation flushed above may have armed an already-due (0 ms)
    // timer — e.g. the watch runner's rerun-after-in-flight shot. Fire
    // those and settle once more so callers observe their side effects.
    vi.advanceTimersByTime(0);
    await settleMicrotasks();
}
