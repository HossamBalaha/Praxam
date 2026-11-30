/**
 * Ambient module declaration for "refractor/core" — the shared Prism
 * singleton react-syntax-highlighter's PrismLight build registers the
 * app's grammars on (see src/lib/highlighter.ts). The package ships
 * no TypeScript types, so the tiny surface the main-thread
 * synchronous tokenizer reads is declared here.
 *
 * IMPORTANT: this MUST stay a `declare module` for the LITERAL
 * specifier "refractor/core" — prism-light.js imports the same
 * specifier, so both resolve to the ONE module instance and the
 * grammar registry PrismLight populated is the one we tokenize with
 * (zero extra bundle: the module is already in the client chunk).
 */
declare module "refractor/core" {
    /** The refractor singleton (a Prism instance). */
    const refractor: {
        /** The grammar registry — keys are language names/aliases. */
        languages: Record<string, unknown>;
        /** Synchronous Prism tokenize (inherited from prism-core). */
        tokenize(text: string, grammar: unknown): unknown[];
        /** Register a refractor grammar module. */
        register(grammar: unknown): void;
        /** Whether a language name is registered. */
        registered(language: string): boolean;
    };
    export default refractor;
}
