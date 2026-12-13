import type {Metadata} from "next";

/**
 * Route metadata for the interactive tour — the page itself is a
 * client island (the stepping state is interactive), so the canonical
 * entry lives here, exactly like the /ide route's layout.
 */
export const metadata: Metadata = {
    title: "The two-minute tour — Praxam",
    description:
        "An interactive, step-through walkthrough of the Praxam workflow: point it at a folder, press Run, read the captured output, and share only what you choose — eight steps, autoplay at your pace.",
    alternates: {
        canonical: "/tour",
    },
};

export default function TourLayout({children}: Readonly<{children: React.ReactNode}>) {
    return children;
}
