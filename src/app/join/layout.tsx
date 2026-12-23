import type {Metadata} from "next";
import type {ReactNode} from "react";

/**
 * /join metadata — the guest join page is a client component (it never
 * imports the IDE and always renders client-side), so a client page
 * cannot export metadata itself; this thin server layout owns it.
 * A collaboration invite link shared into a chat or a browser shows a
 * title and description that say what the link IS (a live session of
 * the host's screen) instead of the site-wide default — and `noindex`
 * keeps crawlers out of a URL that only ever carries a session id.
 */
export const metadata: Metadata = {
    title: "Join a live session — Praxam",
    description:
        "You were invited to watch a live collaboration session: the host's screen or workspace, shared in your browser with your own cursor and voice. No account and no install — the link opens the guest view.",
    robots: {
        index: false,
        follow: false,
    },
};

export default function JoinLayout({children}: {children: ReactNode}) {
    return children;
}
