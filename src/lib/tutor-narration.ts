/**
 * tutor-narration — the Step-through tutor's rule-based narrator,
 * EXTRACTED from tutor-view.tsx ("export EVERYTHING" round) so
 * the page-level full-export collector can build the SAME
 * plain-language walkthrough text for the Tools ▸ Export family
 * (Markdown / HTML / PDF / TXT / JSON) without importing a client
 * component. The logic is verbatim — tutor-view re-exports nothing and
 * simply imports these helpers now.
 */

/** True for dunder names (__name__, __return__, …). */
export function isDunder(name: string): boolean {
    return name.length > 4 && name.startsWith("__") && name.endsWith("__");
}

/** The non-dunder locals as [name, value] pairs. */
export function visibleLocals(locals: Record<string, string>): Array<[string, string]> {
    return Object.entries(locals).filter(([k]) => !isDunder(k));
}

/** Clip a value preview to n characters with an ellipsis. */
export function truncateValue(s: string, n: number): string {
    return s.length > n ? `${s.slice(0, Math.max(0, n - 1))}…` : s;
}

/** Compact numeric formatting for narration deltas. */
export function formatNarrationNumber(n: number): string {
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/** Short value preview (18 chars by default). */
export function shortVal(v: string, n = 18): string {
    return truncateValue(v, n);
}

/** The minimal event shape the narrator reads (both the tutor and the
 *  debugger traces satisfy it structurally). */
export interface NarratableEvent {
    line: number;
    event: string;
    locals: Record<string, string>;
    func?: string;
}

/** Plain-language description of one trace event, driven by the event
 *  kind, the source line text and the locals before/after. Verbatim
 *  move from tutor-view.tsx. */
export function narrate(
    ev: NarratableEvent,
    prev: NarratableEvent | undefined,
    srcLine: string | undefined,
    printedNow: string
): string {
    const fn = ev.func && ev.func !== "<module>" ? ev.func : "the module";
    if (ev.event === "call") {
        if (fn === "the module") return "The program starts — the module frame opens.";
        const params = visibleLocals(ev.locals)
            .slice(0, 3)
            .map(([k, v]) => `${k}=${shortVal(v, 10)}`)
            .join(", ");
        return params ? `Calling ${fn} with ${params}.` : `Calling ${fn} with no arguments.`;
    }
    if (ev.event === "return") {
        const ret = ev.locals["__return__"];
        if (ret !== undefined) return `${fn} returns ${shortVal(ret)} — its frame goes away.`;
        return `${fn} finishes — its frame goes away.`;
    }
    if (ev.event === "exception") {
        return `An exception is raised on line ${ev.line} — the run stops there.`;
    }
    const line = (srcLine ?? "").trim();
    const defMatch = /^def\s+([A-Za-z_]\w*)/.exec(line);
    if (defMatch) return `Line ${ev.line} defines the function ${defMatch[1]} — calling it opens a new frame.`;
    const classMatch = /^class\s+([A-Za-z_]\w*)/.exec(line);
    if (classMatch) return `Line ${ev.line} defines the class ${classMatch[1]}.`;
    if (/^print\s*\(/.test(line)) {
        return printedNow
            ? `Line ${ev.line} prints "${shortVal(printedNow.trim(), 22)}" to the terminal below.`
            : `Line ${ev.line} prepares a print — the text lands once the line finishes.`;
    }
    const aug = /^([A-Za-z_]\w*)\s*([+\-*/%]{1,2})=(?!=)/.exec(line);
    if (aug) {
        const name = aug[1]!;
        const op = aug[2]!;
        const to = ev.locals[name];
        const from = prev?.locals?.[name];
        if (to !== undefined && from !== undefined) {
            const a = Number(from);
            const b = Number(to);
            if (Number.isFinite(a) && Number.isFinite(b)) {
                const d = b - a;
                if (op === "+" && d >= 0) return `Line ${ev.line} adds ${formatNarrationNumber(d)} to ${name}, so ${name} becomes ${shortVal(to)}.`;
                if (op === "-" && d <= 0) return `Line ${ev.line} subtracts ${formatNarrationNumber(-d)} from ${name}, so ${name} becomes ${shortVal(to)}.`;
                if (op === "*") return `Line ${ev.line} multiplies ${name}, so it becomes ${shortVal(to)}.`;
            }
            return `Line ${ev.line} updates ${name} with ${op}=, so it becomes ${shortVal(to)}.`;
        }
        return `Line ${ev.line} runs the ${op}= step on ${name}.`;
    }
    const assign = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(line);
    if (assign) {
        const name = assign[1]!;
        const to = ev.locals[name];
        if (to !== undefined) {
            const existed = prev?.locals?.[name] !== undefined;
            return existed
                ? `Line ${ev.line} sets ${name} to ${shortVal(to)}.`
                : `Line ${ev.line} creates ${name} and sets it to ${shortVal(to)}.`;
        }
        return `Line ${ev.line} assigns to ${name}.`;
    }
    if (/^if\b/.test(line)) return `Line ${ev.line} tests a condition — the indented block runs when it holds.`;
    if (/^while\b/.test(line)) return `Line ${ev.line} checks the loop condition for another lap.`;
    const forMatch = /^for\s+([A-Za-z_]\w*)/.exec(line);
    if (forMatch) {
        const v = ev.locals[forMatch[1]!];
        return v !== undefined
            ? `Line ${ev.line} advances the loop — ${forMatch[1]} is now ${shortVal(v)}.`
            : `Line ${ev.line} starts a for loop.`;
    }
    if (/^return\b/.test(line)) return `Line ${ev.line} gets ready to return from ${fn}.`;
    return `Line ${ev.line} runs inside ${fn}.`;
}
