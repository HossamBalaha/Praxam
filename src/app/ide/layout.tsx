import type {Metadata} from "next";

/**
 * Route metadata for the IDE itself — the root layout carries the
 * marketing description; the /ide route overrides it with the
 * application framing (old bookmarks and the PWA start URL land
 * here, and the tab title should say what this surface IS).
 */
export const metadata: Metadata = {
    title: "Praxam — the IDE",
    description:
        "The Praxam IDE: edit and run Python and 29+ other languages entirely on your machine — projects on your disk, figures and DataFrames captured, live collaboration sessions optional.",
    robots: {
        // The IDE is a client application — indexing the shell adds no
        // value; the marketing pages carry the searchable content.
        index: false,
        follow: true,
    },
};

export default function IdeLayout({children}: Readonly<{ children: React.ReactNode }>) {
    return children;
}
