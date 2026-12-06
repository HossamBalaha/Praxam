# Live collaboration — the remote display

Praxam's live collaboration is a **true remote-desktop-style remote display**: the owner's *actually running application* is captured as a live stream of frames and rendered inside every guest's own draggable popup — and the guests' clicks and keys are mapped back and injected into the owner's app.

```{admonition} Under development
:class: warning
Live collaboration ships early and improves every release — expect rough edges around frame pacing, mirroring fidelity and cursor behavior, and settings that may still move. The honest boundaries below say exactly what the current engines do and do not mirror; **Screen video** is the tier for anything that must feel pixel-live today.
```

```{admonition} TL;DR
:class: tip
Host a session (Collaborate ▸ Create Session…), share the invite link (or the QR). Guests open the thin `/join` page, get a draggable popup showing **your live screen**, and their input executes on your machine. Nothing is installed on the guest side, nothing syncs state — frames go out, input comes back.
```

## The architecture

The remodel discarded the previous state-synchronization logic entirely (buffer mirroring, terminal sharing, structured view-sync actions). In its place, one loop:

1. **View / frame transfer** — the host captures its application view continuously and streams the frames to every connected guest's popup. Two capture engines, switchable live from the session card:
   - **DOM frames** (default) — the whole document body is serialized into a self-contained SVG (the same technique the IDE's internal screenshot engine uses, CSS attached, images embedded) on every visual change — a MutationObserver + scroll + resize trigger with tier-scaled, fps-aware throttling, a slow heartbeat for timer-driven repaints, raw-DEFLATE compression, and identical consecutive frames are never re-sent (an idle screen emits zero traffic). The observer ignores the host's own session chrome (the ghost-cursor overlay, the session bar's live stats): its mutations are stripped from every frame anyway, so they never pay for a capture. Vector-sharp at any zoom, works everywhere. **The CSS channel:** the stylesheet (by far the heaviest part of a frame, and almost never changing) ships on its own channel — a frame carries a short hash of its stylesheet plus a stub, the stylesheet text itself rides only the frames where it changed (a theme switch, a late sheet, a guest who joined mid-session, or a re-ship ask after a dropped frame); the guest stitches its cached copy over the stub before rendering. A frame is therefore mostly the changed DOM, not the whole app's CSS every time. **Fidelity layer:** the capture root is the whole `document.body`, so every body-level portal overlay — open dialogs, menus, popovers, tooltips, toasts — streams too; the frame wrapper carries the `<html>` theme classes + inline CSS variables, so dark-mode frames render dark; every live `<canvas>` is snapshotted into a same-sized image (plots, charts, minimaps and previews survive), videos ride their current frame, the live form state (input values, checkboxes, selected options, textarea text, progress fills) is mirrored into the frame, every scrolled region is reproduced at the owner's exact scroll position (the form/scroll pass covers the first 24,000 elements — a real workspace shell fits comfortably), and on the **Sharp** quality tier the workspace's webfonts are embedded so the guest renders the real fonts. **Host-only chrome is never captured:** the host's floating session bar and the acting guests' ghost-cursor overlay are marked `data-collab-chrome` and stripped at capture time — the popups render their own chrome, a moving guest never sees their own pointer echoed back inside the frame, and host-only controls never cover the mirrored screen. The honest boundaries: cross-origin `<iframe>`s and tainted canvases degrade to same-sized gray placeholders (they cannot be serialized at all), shadow-DOM subtrees and external CSS background images do not serialize either, and the first 48 canvases / 8 videos ride as images while the rest degrade — the **Screen video** engine is the tier for everything pixel-live.
   - **Screen video** — a WebRTC screen capture of the app window, rasterized to JPEG pixel frames at the merged frame-rate cap (1–30 fps) and resolution cap (640–1920 px; Auto caps at 1280 to protect the uplink — explicit picks go higher). The smoothest tier: a plain browser shows the OS share prompt once; the desktop build auto-picks its own window through its registered display-media handler.
2. **Input mapping & injection** — when a guest clicks, scrolls or types inside their popup, the coordinates are mapped from the popup's viewport into the frame's coordinate space, relayed to the host, and injected directly into the host's live DOM (a full pointer/mouse event sequence, `elementFromPoint` resolution, focus management, and the value-setter path for text). The host processes the action for real; the next transmitted frames reflect the visual change back to every popup.
3. **Multi-collaborator popups** — every guest gets their own independent draggable popup window (drag, resize, minimize, maximize — with **auto-fit** on every maximize/restore/minimize — per-room geometry). The host renders each acting guest as a colored ghost cursor over its own screen (`Settings → Collaboration → Show guest input cursors` — hidden while Screen video streams: the flags would ride the shared pixels back and echo each guest's own pointer to them; the roster and activity feed keep telling the story). Every DOM frame carries the host's own pointer position so the popups paint the owner's cursor — the host's *physical* pointer only, **labeled with the owner's name**: pointer events injected on behalf of guests are synthetic and never echo back as the owner's cursor. **Why you may see two pointers in your popup:** one is *your own* real cursor (yours, on your machine), the other is the labeled, owner-colored synthetic cursor of the *owner's* pointer — not an echo of yours, and not recursion; the label is there so the two are told apart at a glance. In **Screen video** the popup paints no synthetic cursor at all: the captured pixels already carry the owner's real OS cursor, and painting a second one doubled it.
4. **Stream-quality requests** — each guest popup carries a **Stream** menu (resolution / frame rate / quality tier); requests ride the relay's presence channel to the host, which serves the **strongest of its own defaults and every active guest ask** (the stream is one broadcast — a lower ask never degrades anyone's picture). The card and bar show the live targets.

**Which engine when — the honest trade-off.** The two engines optimize different things. **DOM frames** is fidelity-first: vector-sharp text at any zoom, exact theme colors and form state, and zero traffic while idle — but each capture serializes the whole app shell, so on a busy screen its cadence (tier-scaled, on visual change) is visibly calmer than pixel video, and raising the fps ask tightens it only toward the 100 ms floor. **Screen video** is smoothness-first: the OS compositor hands it frames at the merged fps cap (up to 30 fps), so it feels the most live — at the cost of raster blur on zoom, JPEG banding on text, and a share prompt. When a demonstration needs to feel live (typing, dragging, animations), switch the engine to Screen video from the session card; when it needs to be read (code, tables, charts) or must run with no share permission, DOM frames is the right tier.

**Presentation and pacing (both engines).** Popups never flash: every incoming frame is preloaded and decoded *before* it takes the screen, so the picture swaps instantly with no blank gap in between — a calmer DOM-frame cadence reads as a slideshow that steps, not a screen that flickers. The stream is also **bounded-latency** end to end: the host keeps at most **two** frame POSTs on the wire (a single awaited POST capped the stream at one-frame-per-round-trip — a 150 ms relay round trip was a hard ~7 fps ceiling; two double it, and anything still newer coalesces into the next POST — the guest's sequence guard drops a late-landing older frame, so pipelining never shows stale state), and the relay skips a frame for any guest whose pipe is still draining — on a slow link the stream degrades to a lower frame rate that stays near-live, instead of arriving perfectly but ever further behind. Control traffic (roster, mode, input commands) always arrives.

## Hosting a session

**Collaborate ▸ Create Session…** opens the dialog: a fresh room code, the door password (the room code itself in room-code mode, or your custom one), the participant cap (2–16), the interaction mode, and the invite link with its QR (phone guests scan straight into `/join`). Press Start and the floating session bar appears — the capture engine starts streaming to whoever joins.

The session card holds the live controls: the roster, the room code + door password (with copy buttons and rotation notice), the invite link + QR, the mode switch, the capture-engine switch, the activity feed, and the read-only/permission story.

## Joining a session

Guests open the invite link — `…/join?collab=<room-code>` — or scan the QR, or paste the code in **Collaborate ▸ Join Session…** (which navigates to the join page). The `/join` page is a thin surface that never boots the IDE and never runs the project locally. **The door is always password-gated**: a deep link carries the room code but never enters the room on its own — the entry card shows with the code prefilled and asks for the door password/key (the *Use the room code* button fills it in one tap for room-code rooms; hosts with a custom password hand theirs over separately). A genuine **mid-session refresh** (a remembered door written within the last 90 seconds) re-enters through the remembered door without re-prompting; revisiting the link later shows the door card again with the remembered door prefilled and a "remembered from your last visit" hint — the guest always *sees* the door being knocked on. Knocking is diagnosed honestly before connecting:

| State | What the guest sees |
| --- | --- |
| Room not open yet | "Waiting for the host…" — keeps polling, joins the moment the room appears |
| Wrong password | The door-password prompt ("the door needs its password") |
| Session full | "N of M participants are already connected" |
| Server unreachable | The honest NAT/firewall explanation — nothing a password can fix |

Once connected, the popup mounts: the remote display window over the owner's screen. The door password stays remembered per tab (an immediate refresh rejoins through it; a later visit asks again with it prefilled), and the popup's geometry (position, size, maximized) is remembered per room.

## Stream quality — who tunes what

| Knob | Where it lives | What it drives |
| --- | --- | --- |
| **Default targets** (resolution 640–1920 px · Auto, fps 1–30 · Auto, quality tier · Auto) | Settings → Collaboration → Stream defaults | Your hosted sessions' baseline AND your popup's request when you join someone else |
| **Live requests** | The guest popup's **Stream** menu (sent on connect + on every change, persisted as the guest's default) | The host's live engines — merged as the strongest of all asks |
| **Quality tiers** | Sharp / Balanced / Fast / Auto | Sharp: webfonts embedded in DOM frames + 0.85 JPEG + 400 ms capture spacing. Balanced: no fonts, 0.72 JPEG, 250 ms. Fast: 0.55 JPEG, 150 ms |

**Every knob carries an Auto option, and each one resolves live:**

- **Auto resolution** — the raster cap follows the actual viewport on the host side and this popup's own surface on the guest side, **capped at 1280 px**: a maximized popup raises the ask only to the cap, because one broadcast serves every participant and a 1920-px raster ask is real uplink bandwidth on every frame (a concrete pick still goes all the way up — it is *your* explicit ask).
- **Auto frame rate** — engine-aware: the on-change DOM engine resolves to 8 fps, the pixel-heavy screen engine to 10 fps (every screen frame is real bandwidth through the POST relay — a livelier feel is one explicit pick away).
- **Auto quality tier** — engine-aware: fidelity-first (Sharp) for DOM frames, bandwidth-first (Balanced) for screen video.
- A concrete pick anywhere overrides its Auto; the wire always carries the resolved concrete numbers, and the host's engines re-read the merged targets on every tick.

The frame-rate ask now also **scales the DOM engine's capture cadence** (tightening toward a 100 ms floor on high asks, relaxing on low ones) — the fps picker visibly changes the stream's liveliness in the default DOM engine, not only in screen video.

The host's session bar and card display the live merged targets ("1280px · 5 fps · Sharp"), and every maximize/restore/minimize — and any resize — of a popup **auto-fits** its viewport to the new window box (a live ResizeObserver re-measures the fit viewport).

## Mirror and Individual modes

The **stream is identical in both modes** — every guest watches the same owner screen. The difference is the popups' viewport policy:

| | Mirror mode (broadcast) | Individual mode (independent viewports) |
| --- | --- | --- |
| What guests see | The exact same stream of frames | The exact same stream of frames |
| Viewport (zoom / pan / fit) | **Shared** — the zoom level syncs across popups | **Local** — each popup's controls affect only that popup |
| Guest actions | Execute on the owner's machine | Execute on the owner's machine |
| Result frames | Broadcast to all participants simultaneously | Broadcast to all participants simultaneously |

The host owns the mode: set at creation, switchable live from the session card (the relay broadcasts a `{kind:"mode"}` frame and every popup's badge follows without a reconnect). Guest attempts to switch are refused (403).

In the popup: **Interact** tool sends input to the owner (clicks, wheel, keys — the default); **Pan view** tool adjusts the local viewport only (as does Ctrl+wheel zoom and the zoom buttons — the Individual-mode experience; in Mirror mode the zoom announcement syncs to the other popups).

## Where everything executes

Everything executes on the **owner's machine** — by definition now. The guests' browsers send input events to the owner's relay; the owner's app processes them; the frames travel back. There is one screen in the room: the owner's. A read-only room refuses guest input at the relay outright (the popup shows a view-only badge explaining it).

## Security and encryption

- Every room has a **door password** (the room code, or custom), verified as a salted hash on every GET and POST — and the join page always asks for it (the invite link alone never enters a room).
- **Guests never create rooms**: a `/join` knock on a room that has not been opened yet gets `404 {error:"not-open"}` — the join card shows "waiting for the host" and keeps polling until the host's IDE opens the room (otherwise an early knocker would become the room's host and the real host's frames would be refused with 403 for the rest of the session).
- The hello frame hands authenticated clients a per-room **session secret**; **frames and input ops travel AES-GCM sealed** with it (v1 on secure origins; a v0 keystream fallback keeps plain-HTTP LAN origins working; mixed rooms interop on the lowest common envelope). The relay only ever forwards ciphertext. The presence channel (activity labels, viewport announcements, stream-quality requests) carries small, clamped, non-sensitive metadata — the relay validates every quality request against the same bounds the clients do (1–30 fps, the offered resolutions, the three tiers) before relaying it.
- Optional password rotation swaps the door every N minutes — connected guests stay.
- Frames are the owner's screen contents; input ops are the guests' keystrokes — both are sealed for exactly that reason.

See the [collaboration reference](https://praxam.readthedocs.io/) and [SECURITY.md](../SECURITY.md) for the full policy.

## Getting past "no access" — public links

The relay is the host's own Praxam server. Guests on other networks can only join if they can *reach* that server:

1. **LAN / same machine** — the default invite works as-is.
2. **A tunnel** (recommended) — `cloudflared tunnel --url http://localhost:3333`, `ngrok http 3333`, or the bundled `Caddyfile`; then Settings → Collaboration → Access **External** with the tunnel's public base URL. Invites and the QR are built from it, and the reachability probe validates it before you share.
3. **A raw public IP** — the *Use device public IP* button fills it (most networks still need a firewall rule + router port-forward).

The `/api/collab` relay is exempt from the `PRAXAM_ACCESS_TOKEN` wall — the room's own door password is the credential a public-link guest holds.
