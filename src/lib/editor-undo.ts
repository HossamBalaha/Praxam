/**
 * editor-undo — the ONE sequenced undo/redo history engine every Praxam
 * editor uses ("CTRL+Z hallucinates" round).
 *
 * Why it exists: both editors (the Python CodeViewer and the FileViewer's
 * multi-language editor) hand-rolled their own snapshot stacks — two
 * copies of the same coalescing policy that had drifted apart, and each
 * with its own holes:
 *   ▸ the programmatic-rewrite paths (AI edit, completion accept, spell
 *     replace, format…) pushed their own snapshot but never closed the
 *     TYPING coalescing window — the first keystroke after such an edit
 *     silently merged into the PRE-edit typing group, so a later Ctrl+Z
 *     skipped over freshly typed characters ("places returned things in
 *     wrong places");
 *   ▸ some push sites forgot to clear the REDO stack — after an undo
 *     and a new programmatic edit, Ctrl+Shift+Z could pop a snapshot
 *     from an ABANDONED timeline back in ("it returns things from old
 *     history");
 *   ▸ nothing numbered the entries, so a mis-grouped restore was
 *     invisible in tests.
 *
 * The engine centralizes the policy in ONE pure, unit-tested class:
 *   ▸ every entry carries a strictly increasing `seq` — the history is
 *     PROVABLY sequenced (restores always walk it in order);
 *   `noteChange(prev, next, sel)` — the per-keystroke call: typing
 *     bursts within EDITOR_UNDO_COALESCE_MS merge into ONE group whose
 *     content is the buffer at the group's START, while STRUCTURAL
 *     edits (line-count change or a delta beyond a burst's) always
 *     start — and close — a fresh group;
 *   ▸ `pushGroup(prev, sel)` — the programmatic-rewrite call: ALWAYS a
 *     fresh group, ALWAYS clears the redo stack, and closes the typing
 *     window so the next keystroke begins its own group;
 *   ▸ `popUndo/popRedo(current, sel)` — the Ctrl+Z / Ctrl+Shift+Z pops:
 *     they move the current buffer onto the opposite stack and close
 *     the coalescing window (typing after an undo is a new group);
 *   ▸ `reset()` — file switch / edit-mode entry: the history belongs to
 *     exactly ONE buffer and never leaks across files.
 *
 * The class is PURE (no DOM, no React) so the whole policy is covered
 * by unit tests; the editors keep only their restore mechanics (the
 * stale-guarded caret placement and the native-undo seal stay where
 * they are).
 */

/** Typing bursts within this window merge into ONE undo group. */
export const EDITOR_UNDO_COALESCE_MS = 1500;

/** Undo entries kept per buffer (oldest evicted beyond this). */
export const EDITOR_UNDO_STACK_MAX = 300;

/* ── UNDO-EVICTION NOTICES ─────────────────────────────────────────
 * Three caps silently trimmed undo history before ("silent undo
 * eviction"): the IN-MEMORY depth cap (pushEntry shift), the session
 * persistence mirror's smaller 40-entry cap, and its 1.5 MB payload
 * drop. Every eviction now dispatches ONE throttled window event the
 * editors listen for (they surface it once per session per reason),
 * so the trim is never invisible. */

/** The window event an undo eviction dispatches (throttled per reason). */
export const UNDO_EVICTED_EVENT = "praxam:undo-evicted";

/** Why undo states were dropped:
 *  ▸ "depth"        — the in-memory stack hit its depth cap (oldest shift()ed);
 *  ▸ "persist-drop" — the session-persistence mirror dropped entries beyond
 *                    its smaller entry cap (they remain in memory only);
 *  ▸ "bytes"       — the persistence payload exceeded the byte cap and was
 *                    dropped entirely. */
export type UndoEvictReason = "depth" | "persist-drop" | "bytes";

/** The event's detail payload. */
export interface UndoEvictedDetail {
    reason: UndoEvictReason;
    /** The cap that was hit (entries for depth/persist-drop, bytes for bytes). */
    cap: number;
}

/** One event per reason per window — a long session that crosses the
 * cap repeatedly must not spam the listener. */
const UNDO_EVICT_THROTTLE_MS = 10_000;
const lastEvictDispatchAt: Partial<Record<UndoEvictReason, number>> = {};

/** Dispatch the throttled praxam:undo-evicted notice. SSR-safe no-op
 *  (and a no-op in any DOM-less test environment without a window). */
export function NotifyUndoEvicted(reason: UndoEvictReason, cap: number): void {
    if (typeof window === "undefined") return;
    const now = Date.now();
    if (now - (lastEvictDispatchAt[reason] ?? -Infinity) < UNDO_EVICT_THROTTLE_MS) return;
    lastEvictDispatchAt[reason] = now;
    window.dispatchEvent(new CustomEvent<UndoEvictedDetail>(UNDO_EVICTED_EVENT, {detail: {reason, cap}}));
}

/** Reset the eviction-throttle state (unit tests). */
export function ResetUndoEvictThrottleForTests(): void {
    lastEvictDispatchAt.depth = undefined;
    lastEvictDispatchAt["persist-drop"] = undefined;
    lastEvictDispatchAt.bytes = undefined;
}

/** One undo group: the buffer (and selection) as it was when the group
 *  STARTED. `seq` is assigned by the engine and strictly increases —
 *  restores provably walk the history in recording order. `recordedAt`
 *  carries the wall-clock stamp the Undo History modal displays (added
 *  — purely informational, never compared). */
export interface EditorUndoSnapshot {
    seq: number;
    content: string;
    selStart: number;
    selEnd: number;
    recordedAt?: number;
}

/** The live undo/redo view the Undo History modal renders :
 *  the undo states (OLDEST first, exactly the engine's stack order),
 *  the redo states (NEWEST first — Ctrl+Shift+Z pops from the front),
 *  and the CURRENT live buffer the editor sits on. */
export interface EditorUndoHistoryView {
    undo: EditorUndoSnapshot[];
    redo: EditorUndoSnapshot[];
    current: string;
}

/** True when the prev → next change is STRUCTURAL (line-count change,
 *  or a delta beyond a typing burst's): such an edit always starts its
 *  own undo group and closes the coalescing window for the typing that
 *  follows. Pure — shared by the engine and its tests. */
export function isStructuralEdit(prev: string, next: string): boolean {
    const delta = Math.abs(next.length - prev.length);
    if (delta > 2) return true;
    return next.split("\n").length !== prev.split("\n").length;
}

/**
 * The sequenced undo/redo history for ONE editor buffer. Construct one
 * per editor (a ref), feed it every content change, and walk it with
 * Ctrl+Z / Ctrl+Shift+Z. Zero DOM — see the module header.
 */
export class EditorUndoHistory {
    private readonly undoStack: EditorUndoSnapshot[] = [];
    private readonly redoStack: EditorUndoSnapshot[] = [];
    private lastEditAt = 0;
    private lastEditStructural = false;
    private seqCounter = 0;

    constructor(
        private maxDepth: number = EDITOR_UNDO_STACK_MAX,
        private coalesceMs: number = EDITOR_UNDO_COALESCE_MS
    ) {}

    /** The per-change call (from the editor's handleEditChange): records
     *  the PREVIOUS buffer per the coalescing policy. Typing bursts
     *  merge into the current group; structural edits start a fresh
     *  group and close the window; any fresh group clears the redo
     *  stack (a redo from an abandoned timeline must never restore). */
    noteChange(prev: string, next: string, selStart: number, selEnd: number): void {
        const now = Date.now();
        const structural = isStructuralEdit(prev, next);
        const coalesce =
            this.undoStack.length > 0 &&
            !this.lastEditStructural &&
            !structural &&
            now - this.lastEditAt < this.coalesceMs &&
            Math.abs(next.length - prev.length) <= 2;
        if (!coalesce) {
            this.pushEntry(this.undoStack, prev, selStart, selEnd);
            this.redoStack.length = 0;
        }
        this.lastEditStructural = structural;
        this.lastEditAt = now;
    }

    /** The programmatic-rewrite call (AI edit applied, completion
     *  accept, spell replace, format, replace-all…): ALWAYS its own
     *  undo group, ALWAYS clears the redo stack, and closes the typing
     *  window so the keystrokes that follow start a fresh group — the
     *  pre-fix code left the window open and the next keystroke merged
     *  into the PRE-edit typing group, silently swallowing the boundary. */
    pushGroup(prev: string, selStart: number, selEnd: number): void {
        this.pushEntry(this.undoStack, prev, selStart, selEnd);
        this.redoStack.length = 0;
        this.lastEditStructural = true;
        this.lastEditAt = 0;
    }

    /** Force the NEXT change to start a fresh undo group (the replace /
     *  format flows call this before their rewrite so a same-length
     *  swap is never coalesced into a typing burst). */
    breakCoalescing(): void {
        this.lastEditAt = 0;
        this.lastEditStructural = false;
    }

    /** Ctrl+Z: pop the newest undo group and move the CURRENT buffer
     *  onto the redo stack. Returns null when there is nothing to undo
     *  (the keystroke is then a no-op — never fall through to the
     *  browser's native undo, whose queue holds pre-reset states). */
    popUndo(current: string, selStart: number, selEnd: number): EditorUndoSnapshot | null {
        const snap = this.undoStack.pop();
        if (!snap) return null;
        this.pushEntry(this.redoStack, current, selStart, selEnd);
        // Typing after an undo is a fresh group (and must never coalesce
        // into the timeline that was just left).
        this.lastEditAt = 0;
        this.lastEditStructural = false;
        return snap;
    }

    /** Ctrl+Shift+Z / Ctrl+Y: pop the newest redo entry and move the
     *  current buffer back onto the undo stack. Symmetric with popUndo. */
    popRedo(current: string, selStart: number, selEnd: number): EditorUndoSnapshot | null {
        const snap = this.redoStack.pop();
        if (!snap) return null;
        this.pushEntry(this.undoStack, current, selStart, selEnd);
        this.lastEditAt = 0;
        this.lastEditStructural = false;
        return snap;
    }

    /** Apply new configuration at runtime (the Undo settings — Settings
     *  ▸ Editor): the grouping timeout takes effect on the very next
     *  change; a SHRINKING max depth evicts the oldest undo groups right
     *  away so the memory bound is honored immediately. */
    configure(opts: {maxDepth?: number; coalesceMs?: number}): void {
        if (Number.isFinite(opts.coalesceMs) && (opts.coalesceMs as number) > 0) {
            this.coalesceMs = opts.coalesceMs as number;
        }
        if (Number.isFinite(opts.maxDepth) && (opts.maxDepth as number) > 0) {
            this.maxDepth = opts.maxDepth as number;
            // A SHRINKING cap evicts right here too — the notice fires
            // only when entries actually fell off (throttled upstream).
            let evicted = false;
            while (this.undoStack.length > this.maxDepth) {
                this.undoStack.shift();
                evicted = true;
            }
            while (this.redoStack.length > this.maxDepth) {
                this.redoStack.shift();
                evicted = true;
            }
            if (evicted) NotifyUndoEvicted("depth", this.maxDepth);
        }
    }

    /** The live history view for the Undo History modal : copies
     *  of the undo stack (oldest first) and the redo stack (NEWEST first
     *  — the order Ctrl+Shift+Z re-applies them in), plus the current
     *  live buffer so the modal can render the "Now" row. */
    getHistoryView(current: string): EditorUndoHistoryView {
        return {
            undo: this.undoStack.map((s) => ({...s})),
            redo: [...this.redoStack].reverse().map((s) => ({...s})),
            current,
        };
    }

    /** JUMP to the undo snapshot with `seq` — the Undo History modal's
     *  "bypass the sequential Ctrl+Z limitation" action . The
     *  current buffer and every entry NEWER than the target move onto
     *  the redo stack in exactly the order N consecutive popUndo calls
     *  would have produced, and the target itself is popped and returned
     *  as the state to restore — the timeline stays walkable with
     *  Ctrl+Z / Ctrl+Shift+Z afterwards. Null when the seq is not on the
     *  undo stack (stale modal row). */
    jumpUndoTo(seq: number, current: string, selStart: number, selEnd: number): EditorUndoSnapshot | null {
        const index = this.undoStack.findIndex((s) => s.seq === seq);
        if (index < 0) return null;
        // The current buffer becomes the NEWEST redo state — the first
        // Ctrl+Shift+Z after the jump restores it.
        this.pushEntry(this.redoStack, current, selStart, selEnd);
        // Every entry newer than the target (newest first) follows it on
        // the redo stack, exactly like the popUndo sequence would.
        while (this.undoStack.length - 1 > index) {
            const newer = this.undoStack.pop();
            if (!newer) break;
            this.pushEntry(this.redoStack, newer.content, newer.selStart, newer.selEnd);
        }
        // The target itself is popped and becomes the live buffer.
        const target = this.undoStack.pop();
        if (!target) return null;
        this.lastEditAt = 0;
        this.lastEditStructural = false;
        return target;
    }

    /** JUMP to the redo snapshot with `seq` — the forward twin of
     *  jumpUndoTo: entries newer than the target re-enter the undo stack
     *  (with the intermediate buffers as their groups), the target is
     *  popped and returned as the state to restore. Equivalent to N
     *  consecutive popRedo calls. Null when the seq is not on the redo
     *  stack. */
    jumpRedoTo(seq: number, current: string, selStart: number, selEnd: number): EditorUndoSnapshot | null {
        const index = this.redoStack.findIndex((s) => s.seq === seq);
        if (index < 0) return null;
        // Walk the redo stack from its TOP down to the target, pushing
        // each intermediate buffer onto the undo stack as we go — the
        // exact state sequence popRedo would leave behind.
        let doc = current;
        let docSelStart = selStart;
        let docSelEnd = selEnd;
        while (this.redoStack.length - 1 > index) {
            const newer = this.redoStack.pop();
            if (!newer) break;
            this.pushEntry(this.undoStack, doc, docSelStart, docSelEnd);
            doc = newer.content;
            docSelStart = newer.selStart;
            docSelEnd = newer.selEnd;
        }
        // The target itself is popped; the buffer it replaces enters the
        // undo stack so Ctrl+Z walks back here.
        const target = this.redoStack.pop();
        if (!target) return null;
        this.pushEntry(this.undoStack, doc, docSelStart, docSelEnd);
        this.lastEditAt = 0;
        this.lastEditStructural = false;
        return target;
    }

    canUndo(): boolean {
        return this.undoStack.length > 0;
    }

    canRedo(): boolean {
        return this.redoStack.length > 0;
    }

    undoDepth(): number {
        return this.undoStack.length;
    }

    redoDepth(): number {
        return this.redoStack.length;
    }

    /** SESSION PERSISTENCE — serialize the stacks (oldest-first order is
     *  the engine's own stack order; `seq` numbers ride along so a
     *  restored timeline keeps its walkable ordering). The caller stamps
     *  the buffer identity (the on-disk code the history belongs to) and
     *  stores the JSON; `restore` re-hydrates ONLY when that identity
     *  still matches (a stale stack against a changed file would invent
     *  fake undo states). */
    serialize(): {undo: EditorUndoSnapshot[]; redo: EditorUndoSnapshot[]} {
        return {
            undo: this.undoStack.map((s) => ({...s})),
            redo: [...this.redoStack].map((s) => ({...s})),
        };
    }

    /** Re-hydrate a serialized timeline (see serialize). `expectedCode` is
     *  the CURRENT on-disk content — when the persisted timeline's last
     *  `code` stamp differs, the history is silently dropped (the file
     *  moved; the old states are meaningless against the new buffer). */
    restore(data: {undo?: unknown; redo?: unknown}, expectedCode: string, code: string): boolean {
        if (expectedCode !== code) return false;
        if (!Array.isArray(data.undo) || !Array.isArray(data.redo)) return false;
        const valid = (arr: unknown): arr is EditorUndoSnapshot[] =>
            Array.isArray(arr) && arr.every(
                (s) => s && typeof s === "object" &&
                    typeof (s as EditorUndoSnapshot).content === "string" &&
                    typeof (s as EditorUndoSnapshot).selStart === "number" &&
                    typeof (s as EditorUndoSnapshot).selEnd === "number" &&
                    typeof (s as EditorUndoSnapshot).seq === "number"
            );
        if (!valid(data.undo) || !valid(data.redo)) return false;
        if (data.undo.length === 0 && data.redo.length === 0) return false;
        this.undoStack.length = 0;
        this.redoStack.length = 0;
        for (const s of data.undo.slice(-this.maxDepth)) this.undoStack.push({...s});
        for (const s of data.redo.slice(-this.maxDepth)) this.redoStack.push({...s});
        // seqCounter must stay ABOVE every restored seq so future pushes
        // remain strictly increasing.
        let maxSeq = this.seqCounter;
        for (const s of [...this.undoStack, ...this.redoStack]) maxSeq = Math.max(maxSeq, s.seq);
        this.seqCounter = maxSeq;
        this.lastEditAt = 0;
        this.lastEditStructural = true;
        return true;
    }

    /** Drop the whole history (file switch, edit-mode entry, discard).
     *  The history belongs to exactly ONE buffer. */
    reset(): void {
        this.undoStack.length = 0;
        this.redoStack.length = 0;
        this.lastEditAt = 0;
        this.lastEditStructural = false;
    }

    /** Push onto a stack with the next seq number and depth eviction. */
    private pushEntry(
        stack: EditorUndoSnapshot[],
        content: string,
        selStart: number,
        selEnd: number
    ): void {
        this.seqCounter += 1;
        stack.push({
            seq: this.seqCounter,
            content,
            selStart: Math.min(Math.max(0, selStart), content.length),
            selEnd: Math.min(Math.max(0, selEnd), content.length),
            recordedAt: Date.now(),
        });
        if (stack.length > this.maxDepth) {
            stack.shift();
            // The depth cap evicted the oldest group — say so (throttled)
            // instead of silently trimming the history.
            NotifyUndoEvicted("depth", this.maxDepth);
        }
    }
}
