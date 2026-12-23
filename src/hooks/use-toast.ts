"use client"

// Inspired by react-hot-toast library
import * as React from "react"

import type {ToastActionElement, ToastProps,} from "@/components/ui/toast"

// Allow up to 3 simultaneous toasts so a rapid succession of
// errors (e.g. "Failed to load code" + "Network error") isn't
// silently dropped. The previous limit of 1 replaced the first
// toast before the user could read it.
const TOAST_LIMIT = 3

/** The displacement rank of a toast: destructive and warning toasts
 *  out-rank success/default ones; the winner of a burst keeps its
 *  slot until its own lifetime ends. Pure (unit-tested shape). */
const toastPriority = (t: {variant?: string | null}): number => {
    if (t.variant === "destructive") return 3;
    if (t.variant === "warning") return 2;
    if (t.variant === "success") return 1;
    return 0;
};

/** Admit one toast into the bounded queue: under the limit it
 *  prepends; at the limit it replaces the lowest-priority (or, among
 *  equals, the OLDEST = the queue's tail) member. Pure. */
export function admitWithPriority<T extends {id: string; variant?: string | null}>(
    current: ReadonlyArray<T>,
    incoming: T
): Array<T> {
    if (current.length < TOAST_LIMIT) {
        return [incoming, ...current];
    }
    const incomingRank = toastPriority(incoming);
    let victimIndex = -1;
    let victimRank = Number.POSITIVE_INFINITY;
    for (let i = current.length - 1; i >= 0; i--) {
        const rank = toastPriority(current[i]);
        // Strictly lower rank loses its slot first; among equal ranks
        // the OLDEST (iterating from the tail) is the victim.
        if (rank < incomingRank && rank < victimRank) {
            victimRank = rank;
            victimIndex = i;
        }
    }
    if (victimIndex < 0) {
        // No one out-rankable. If the OLDEST member strictly out-ranks the
        // newcomer, the newcomer is the one dropped — "high-priority toasts
        // survive bursts": a "Saved" success toast arriving during an
        // active destructive error burst must never knock the error off
        // screen. Equal ranks keep the documented oldest-first displacement.
        const tailRank = toastPriority(current[current.length - 1]);
        if (tailRank > incomingRank) {
            return [...current];
        }
        // Equal ranks — the OLDEST (the tail) gives up its slot.
        victimIndex = current.length - 1;
    }
    const next = [...current];
    next[victimIndex] = incoming;
    // Keep newest-first order stable (the incoming is newest).
    return [incoming, ...next.filter((t) => t !== incoming)];
}
// Dismissed toasts only need to stay mounted long enough for the
// exit animation to finish (~400ms). The previous value of ~16
// minutes caused hidden DOM nodes to accumulate over a long session.
const TOAST_REMOVE_DELAY = 1000

type ToasterToast = ToastProps & {
    id: string
    title?: React.ReactNode
    description?: React.ReactNode
    action?: ToastActionElement
}

export const actionTypes = {
    ADD_TOAST: "ADD_TOAST",
    UPDATE_TOAST: "UPDATE_TOAST",
    DISMISS_TOAST: "DISMISS_TOAST",
    REMOVE_TOAST: "REMOVE_TOAST",
} as const

let count = 0

function genId() {
    count = (count + 1) % Number.MAX_SAFE_INTEGER
    return count.toString()
}

type ActionType = typeof actionTypes

type Action =
    | {
    type: ActionType["ADD_TOAST"]
    toast: ToasterToast
}
    | {
    type: ActionType["UPDATE_TOAST"]
    toast: Partial<ToasterToast>
}
    | {
    type: ActionType["DISMISS_TOAST"]
    toastId?: ToasterToast["id"]
}
    | {
    type: ActionType["REMOVE_TOAST"]
    toastId?: ToasterToast["id"]
}

interface State {
    toasts: ToasterToast[]
}

const toastTimeouts = new Map<string, ReturnType<typeof setTimeout>>()

const addToRemoveQueue = (toastId: string) => {
    if (toastTimeouts.has(toastId)) {
        return
    }

    const timeout = setTimeout(() => {
        toastTimeouts.delete(toastId)
        dispatch({
            type: "REMOVE_TOAST",
            toastId: toastId,
        })
    }, TOAST_REMOVE_DELAY)

    toastTimeouts.set(toastId, timeout)
}

export const reducer = (state: State, action: Action): State => {
    switch (action.type) {
        case "ADD_TOAST":
            return {
                ...state,
                // PRIORITY QUEUEING — a toast burst (the watcher
                // echoing a run that wrote 20 files) used to flood the
                // three slots with the newest default toasts while a
                // destructive warning scrolled away unseen. At the limit,
                // the newcomer displaces the LOWEST-priority toast
                // (default < success < warning < destructive); against
                // equals it displaces the OLDEST. High-priority toasts
                // survive bursts.
                toasts: admitWithPriority(state.toasts, action.toast),
            }

        case "UPDATE_TOAST":
            return {
                ...state,
                toasts: state.toasts.map((t) =>
                    t.id === action.toast.id ? {...t, ...action.toast} : t
                ),
            }

        case "DISMISS_TOAST": {
            const {toastId} = action

            // ! Side effects ! - This could be extracted into a dismissToast action,
            // but I'll keep it here for simplicity
            if (toastId) {
                addToRemoveQueue(toastId)
            } else {
                state.toasts.forEach((toast) => {
                    addToRemoveQueue(toast.id)
                })
            }

            return {
                ...state,
                toasts: state.toasts.map((t) =>
                    t.id === toastId || toastId === undefined
                        ? {
                            ...t,
                            open: false,
                        }
                        : t
                ),
            }
        }
        case "REMOVE_TOAST":
            if (action.toastId === undefined) {
                return {
                    ...state,
                    toasts: [],
                }
            }
            return {
                ...state,
                toasts: state.toasts.filter((t) => t.id !== action.toastId),
            }
    }
}

const listeners: Array<(state: State) => void> = []

let memoryState: State = {toasts: []}

function dispatch(action: Action) {
    memoryState = reducer(memoryState, action)
    listeners.forEach((listener) => {
        listener(memoryState)
    })
}

type Toast = Omit<ToasterToast, "id">

/* ------------------------------------------------------------------ */
/* Toast emission tap (the notification center's mirror)              */
/* ------------------------------------------------------------------ */
/* The EXACT emission point is the toast() function below — every
 * toast the app fires funnels through it before any rendering. This
 * optional tap lets an outside module (the notification center)
 * mirror each emitted toast into its own persisted store WITHOUT the
 * rendering pipeline here changing in any way: taps are invoked after
 * the dispatch, a broken tap is swallowed, and with no taps
 * registered the module behaves exactly as before. */
type ToastEmissionTap = (toast: ToasterToast) => void

const toastTaps = new Set<ToastEmissionTap>()

/** Register an emission tap. Returns the unregister function. */
export function subscribeToToastEmissions(tap: ToastEmissionTap): () => void {
    toastTaps.add(tap)
    return () => {
        toastTaps.delete(tap)
    }
}

/* ------------------------------------------------------------------ */
/* Auto variant inference */
/* ------------------------------------------------------------------ */
/* Call sites that don't pass an explicit `variant` still get a colored
 * toast: the variant is inferred from the TITLE text (title only, not
 * the description — descriptions often mention "0 errors" on success).
 * An explicit variant always wins, so themed call sites are unchanged.
 * Titles in this app are short, app-controlled English action names,
 * which makes keyword matching reliable. */
const DESTRUCTIVE_HINT =
    /\b(failed|fails|failure|error|errors|invalid|denied|not found|too large|malformed|cannot|can't|unable|forbidden|rejected|refused|missing|not a zip)\b/i
const WARNING_HINT =
    /\b(warning|warn|timeout|timed out|truncated|killed|stopped|stalled|nothing to|no-op|skipped|skipping|pending|deprecated|unsaved)\b/i
const SUCCESS_HINT =
    /\b(saved|create[d]?|copied|cut|moved|renamed|duplicated|duplicate[d]?|deleted|loaded|imported|exported|refreshed|complete[d]?|passed|applied|installed|generated|switched|uploaded|cleared|opened|pasted|formatted)\b/i

type InferredVariant = "default" | "success" | "warning" | "destructive"

function inferToastVariant(
    title: React.ReactNode | undefined
): InferredVariant {
    if (typeof title !== "string") return "default"
    // Order matters: a failure word anywhere ("Save failed", "Copy
    // failed") is destructive even if a success word also appears; then
    // warnings; plain success words last.
    if (DESTRUCTIVE_HINT.test(title)) return "destructive"
    if (WARNING_HINT.test(title)) return "warning"
    if (SUCCESS_HINT.test(title)) return "success"
    return "default"
}

function toast({...props}: Toast) {
    const id = genId()

    const update = (props: ToasterToast) =>
        dispatch({
            type: "UPDATE_TOAST",
            toast: {...props, id},
        })
    const dismiss = () => dispatch({type: "DISMISS_TOAST", toastId: id})

    // The fully-resolved toast (auto variant inference included) —
    // dispatched for rendering AND handed to the emission taps so the
    // notification center mirrors exactly what appeared on screen.
    const emitted: ToasterToast = {
        ...props,
        // Auto-color when the call site didn't pick a variant (explicit
        // variants — including "default" — are preserved).
        ...(props.variant
            ? {}
            : {variant: inferToastVariant(props.title)}),
        id,
        open: true,
        onOpenChange: (open) => {
            if (!open) dismiss()
        },
    }

    dispatch({
        type: "ADD_TOAST",
        toast: emitted,
    })

    for (const tap of toastTaps) {
        try {
            tap(emitted)
        } catch {
            /* a broken tap never breaks the toast pipeline */
        }
    }

    return {
        id: id,
        dismiss,
        update,
    }
}

function useToast() {
    const [state, setState] = React.useState<State>(memoryState)

    React.useEffect(() => {
        listeners.push(setState)
        return () => {
            const index = listeners.indexOf(setState)
            if (index > -1) {
                listeners.splice(index, 1)
            }
        }
    }, [])

    return {
        ...state,
        toast,
        dismiss: (toastId?: string) => dispatch({type: "DISMISS_TOAST", toastId}),
    }
}

export {useToast, toast}
