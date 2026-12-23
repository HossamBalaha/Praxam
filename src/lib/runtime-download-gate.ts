/**
 * ASSISTED RUNTIME DOWNLOADS — the settings gate (default OFF).
 *
 * The opt-in switch behind the "Download for me" affordance in the
 * runtime provisioning dialog. It follows the runtime-settings store
 * pattern (localStorage under the shared STORAGE_PREFIX, defensive
 * parse, honest default) but lives under its OWN key: the main
 * Settings blob is schema-sanitized (unknown keys are dropped), so a
 * separate key keeps this capability opt-in without touching the
 * settings schema owned elsewhere.
 *
 * OFF by default — the copyable manual install command stays the
 * primary provisioning path; this gate only unlocks the server-side
 * download of the official installer.
 */
import {STORAGE_PREFIX} from "@/lib/config";

/** The storage key the gate persists under. */
const GATE_KEY = `${STORAGE_PREFIX}.assisted-runtime-downloads`;

/** Read the gate — OFF unless the stored value is exactly "1". */
export function isAssistedDownloadEnabled(): boolean {
    if (typeof window === "undefined") return false;
    try {
        return window.localStorage.getItem(GATE_KEY) === "1";
    } catch {
        return false;
    }
}

/** Persist the gate ("1" for on, removed for off). */
export function setAssistedDownloadEnabled(enabled: boolean): void {
    if (typeof window === "undefined") return;
    try {
        if (enabled) {
            window.localStorage.setItem(GATE_KEY, "1");
        } else {
            window.localStorage.removeItem(GATE_KEY);
        }
    } catch {
        /* storage unavailable — the gate stays whatever it was */
    }
}
