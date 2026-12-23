# Live collaboration — the remote display

Praxam's live collaboration is a **true remote-desktop-style remote display**: the owner's *actually running application* is captured as a live stream of frames and rendered inside every guest's own draggable popup — and the guests' clicks and keys are mapped back and injected into the owner's app. On top of that one screen the session now carries a full working layer: every participant's cursor, a shared whiteboard, spatial voice chat, a shared terminal, and asynchronous review threads.

```{admonition} Under development
:class: warning
Live collaboration ships early and improves every release — expect rough edges around frame pacing, mirroring fidelity and cursor behavior, and settings that may still move. The honest boundaries below say exactly what the current engines do and do not mirror; **Screen video** is the tier for anything that must feel pixel-live today.
```

```{admonition} TL;DR
:class: tip
Host a session (Collaborate ▸ Create Session…), share the invite link (or the QR). Guests open the thin `/join` page, get a draggable popup showing **your live screen**, and their input executes on your machine. Nothing is installed on the guest side, nothing syncs state — frames go out, input comes back. While the session runs you can also share a whiteboard, a microphone, a terminal and a review list — each is one button on the session card or the guest popup.
```

## The feature set at a glance

| Feature | Who can use it | Where in the UI | Limit |
|---------|----------------|-----------------|-------|
| Remote display (the frames) | Host streams; every guest watches | Collaborate ▸ Create Session…; guests join on `/join` | One broadcast per room; a read-only room refuses guest input |
| Guest input (clicks, keys, wheel) | Guests, when the host allows edit | The popup's **Interact** tool | Read-only rooms refuse ops at the relay; destructive clicks ask the host |
| Multi-cursor presence | Every participant | Popups paint every labeled arrow; host sees ghost cursors (`Settings → Collaboration → Show guest input cursors`) | Screen video paints no synthetic cursors — the real one is in the pixels |
| Follow Mode | Guests | The popup's **View** menu (Follow host) | Works while zoomed in; a manual pan or Fit turns it off |
| Mirror scope (content ↔ app) | Host controls; guests may ask | `Settings → Collaboration → DOM mirror scope`, the session card, the popup's View menu | DOM engine only; guest asks are honored while the host allows them |
| Shared whiteboard | Host and guests | Session card **Whiteboard**; popup Board toggle | Strokes in frame coordinates; non-droppable ops; snapshot for late joiners |
| Voice chat (spatial) | Any participant | The popup's voice toggle (microphone) | Needs the browser's microphone permission; chunks are droppable |
| Shared terminal | Host shares; guests type | Session card **Share terminal**; popup terminal pane | The commands run on the **host's** machine; read-only rooms refuse input |
| Review comments | Any participant | Collaborate ▸ Reviews…; the popup's Reviews panel | file:line threads; host-persisted; capped at 200 threads |
| Direct P2P transport | Automatic for one-on-one sessions | The host bar's **Direct P2P** chip | One host + exactly one guest; relay fallback is instant |

## The architecture

The remodel discarded the previous state-synchronization logic entirely (buffer mirroring, terminal sharing, structured view-sync actions). In its place, one loop:

| Stage | What happens |
|-------|--------------|
| **Capture** | The host continuously captures its application view with one of two engines (below), switchable live from the session card. |
| **Seal** | Every frame is AES-GCM sealed with the room's session secret (raw-DEFLATE compressed first on the DOM engine) — the relay only ever forwards ciphertext. |
| **Transport** | The sealed op rides the relay's SSE stream — or, in a one-on-one session, a direct WebRTC datachannel (see the transport stack below). |
| **Render** | The guest popup preloads and decodes each frame *before* it takes the screen (no blank gap), stitching the cached stylesheet over a stub via the CSS channel. |
| **Input** | Guest gestures map from the popup viewport into frame coordinates and back into the host's viewport; the host injects them into its live DOM and the next frames carry the visual change to everyone. |

**The DOM-frames engine (default).** The whole capture region is serialized into a self-contained SVG (the same technique the IDE's internal screenshot engine uses, CSS attached, images embedded) on every visual change — a MutationObserver + scroll + resize trigger with tier-scaled, fps-aware throttling, plus a slow heartbeat for timer-driven repaints. Vector-sharp at any zoom, works everywhere, and an idle screen emits zero traffic (identical consecutive frames are never re-sent). The observer ignores the host's own session chrome (`data-collab-chrome`: the session bar, the ghost-cursor overlay, the whiteboard canvas) — those mutations are stripped from every frame, so they never pay for a capture.

The **CSS channel** keeps frames small: the stylesheet (by far the heaviest part of a frame, and almost never changing) ships on its own channel — a frame carries a short hash of its stylesheet plus a stub, and the stylesheet text itself rides only the frames where it changed (a theme switch, a late sheet, a guest who joined mid-session, or a re-ship ask after a dropped frame); the guest stitches its cached copy over the stub before rendering. **Scrolling never touches the CSS channel** — the sheet travels only when it changes, while each scrolled region's position rides the frame body itself: every element's scroll offset is emulated with generated CSS rules (a scrolled container gets `overflow:hidden` and its direct children translated by −scrollTop/−scrollLeft — byte-identical to what the owner sees).

The **fidelity layer**: the capture root carries the `<html>` theme classes + inline CSS variables, so dark-mode frames render dark; every live `<canvas>` is snapshotted into a same-sized image (plots, charts, minimaps and previews survive) and videos ride their current frame — **in app scope**; the themeless content scope instead renders live canvases and videos as honestly labeled placeholder boxes (its contract is plain HTML: no host pixels, no per-capture encode cost); the live form state (input values, checkboxes, selected options, textarea text, progress fills) is mirrored into the frame; every scrolled region is reproduced at the owner's exact scroll position (the form/scroll pass covers the first 24,000 elements — a real workspace shell fits comfortably); and on the **Sharp** quality tier the workspace's webfonts are embedded so the guest renders the real fonts. Cross-origin `<iframe>`s and tainted canvases degrade to same-sized gray placeholders — measured from the **live tree** (a detached clone has no layout; its rects are all 0×0, which used to collapse every mirrored iframe into a 1×1 px box), and each placeholder is labeled with the frame's own URL so it says what is hidden behind it. Shadow-DOM subtrees and external CSS background images do not serialize either; the first 48 canvases / 8 videos ride as images while the rest degrade. The **Screen video** engine is the tier for everything pixel-live.

**The Screen-video engine (opt-in).** A WebRTC screen capture of the app window, rasterized to JPEG pixel frames at the merged frame-rate cap (1–30 fps) and resolution cap (640–1920 px; Auto caps at 1280 to protect the uplink — explicit picks go higher). The smoothest tier: a plain browser shows the OS share prompt once; the desktop build auto-picks its own window through its registered display-media handler. The engine reads the SOURCE track's device-pixel dimensions (`sw`/`sh` on the wire) — the share-shape detector classifies the share as whole-monitor, window or browser-tab from the true surface dims instead of the downscaled wire dims, which is what fixed the mouse-offset skew on whole-monitor shares; the source dims also carry the input-compensation math. Optional system audio rides the same relay as Opus-in-WebM chunks — a distinct, droppable op kind. A docked DevTools or side panel on the host honestly badges the popup **Cursor approximate** (`chromeSkew`) instead of silently skewing.

**Which engine when — the honest trade-off:**

| | DOM frames (default) | Screen video (opt-in) |
|---|----------------------|----------------------|
| What is captured | Serialized DOM, self-contained SVG | getDisplayMedia video, JPEG frames |
| Fidelity | Vector text, sharp at any zoom | Raster pixels, blur on zoom |
| Idle traffic | Zero on an unchanged screen | Continuous while sharing |
| Share prompt | None | Browser shows it once |
| Audio | No | Optional system audio, Opus in WebM |
| Cursor in the frame | Synthetic owner cursor from cx/cy | Real OS cursor in the pixels |
| Input mapping | Frame origin offsets (ox/oy) | Monitor vs window vs tab compensation |
| Best for | Reading code, tables, charts | Typing, dragging, animation |

**Presentation and pacing (both engines).** Popups never flash: every incoming frame is preloaded and decoded *before* it takes the screen, and decoded frames coalesce to ONE commit per animation frame — a burst never re-renders per decode. The stream is bounded-latency end to end: the host keeps at most **three** frame POSTs on the wire for DOM frames (**two** for the heavier screen JPEGs; a single awaited POST capped the stream at one-frame-per-round-trip — a 150 ms relay round trip was a hard ~7 fps ceiling; the pipeline doubles or triples it, and anything still newer coalesces into the next POST — the guest's sequence guard drops a late-landing older frame), and the relay skips a frame for any guest whose pipe is still draining — on a slow link the stream degrades to a lower frame rate that stays near-live instead of arriving perfectly but ever further behind. The host's congestion ladder steps the tier down at a 600 ms average round trip (and back up on recovery). Control traffic (roster, mode, board, review, input commands) always arrives.

### The transport stack — relay or datachannel

Two transports carry the same sealed op envelopes; both parse through ONE handler on each side, so a switch between them is invisible:

```mermaid
flowchart LR
    subgraph HOST["Host - the owner's IDE"]
        CAP["Capture engines<br/>DOM frames (default) · Screen video (opt-in)"]
        SEAL["AES-GCM seal<br/>+ DEFLATE on DOM"]
        DC["WebRTC datachannel<br/>ordered, reliable - praxam"]
    end
    REL["/api/collab relay<br/>SSE push + POST"]
    subgraph GUEST["Guest popup"]
        UNSEAL["Unseal + decode<br/>preload-then-swap"]
    end
    CAP --> SEAL
    SEAL -- "one-on-one session,<br/>channel open" --> DC
    SEAL -- "3+ participants, or no WebRTC,<br/>or the channel failed" --> REL
    DC -- "sealed frames, audio, voice, term" --> GUEST
    REL -- "sealed frames, audio, voice, term<br/>+ every presence kind" --> GUEST
    GUEST -- "input, terminput (to host alone)" --> REL
    GUEST -- "quality, scopereq, board, review,<br/>webrtc answers (presence)" --> REL
    DC <-.->|"signaling: offer / answer / ice / bye<br/>rides the relay presence channel"| REL
```

- **TURN (the strict-NAT fallback).** One-on-one sessions behind symmetric NATs sometimes cannot punch through STUN alone. Settings → Collaboration carries three TURN fields (server URL, username, credential — stored locally, sent nowhere but the TURN server during the handshake); a configured TURN entry rides the ICE list right after STUN, and the transport's oversize frames now travel the data channel in 200 KB chunks instead of silently falling back to the relay.

- **Relay (the default path).** Every op POSTs to `/api/collab` and is pushed to the room's SSE streams. This is the only path for three or more participants, and it stays the path for presence kinds (roster, quality, scope, board, review, the P2P signaling itself) even in a one-on-one session.
- **Direct P2P (one-on-one sessions).** When exactly one host and one guest are connected and both browsers have WebRTC, the host offers an ordered, reliable datachannel; SDP + ICE signaling rides the relay's `webrtc` presence ops, addressed to that guest alone. While the channel is open, the heavy kinds (frames, screen audio, voice chunks, terminal output) route through it and the relay POST is skipped. Flow control pauses above 1 MB of buffered data and resumes at 256 KB; a 5 s channel-open timeout, an error, or a second guest joining falls back to relay-only instantly and silently — the datachannel is an accelerator, never a dependency. The host's session bar shows the live transport as the **Direct P2P** chip (otherwise **Relay**).

The three transports at a glance:

| Transport               | When it applies                                  | Carries                                             | Fallback                                        |
|-------------------------|--------------------------------------------------|-----------------------------------------------------|-------------------------------------------------|
| **Relay** (default)     | Always — the only path for 3+ participants       | Every op via `POST /api/collab` + SSE push         | — (it *is* the fallback)                        |
| **Direct P2P**          | Exactly one host + one guest, both WebRTC        | The heavy kinds (frames, audio, voice, term)       | Relay-only, instantly and silently              |
| **TURN** (opt-in)       | Strict-NAT one-on-ones that STUN cannot punch     | The ICE path itself, behind STUN in the ICE list    | Relay if left unconfigured                      |

### The frame pipeline, end to end

Both engines feed one sealed wire — the capture step differs, everything from the seal to the popup's committed pixel is shared:

```mermaid
sequenceDiagram
    autonumber
    participant APP as Host app
    participant ENG as Capture engine
    participant TR as Transport (relay or datachannel)
    participant G as Guest popup

    alt DOM engine, the default
        APP->>ENG: visual change
        ENG->>ENG: MutationObserver fires
        ENG->>ENG: serialize DOM to SVG
        ENG->>ENG: raw DEFLATE compress
    else Screen engine, opt-in
        APP->>ENG: getDisplayMedia share
        ENG->>ENG: raster frame to JPEG
    end
    ENG->>ENG: AES-GCM seal
    ENG->>TR: sealed frame op
    TR->>G: push (droppable per guest)
    G->>G: unseal and decode
    G->>G: preload, swap two-frame ring
```

```{note}
The screen engine's optional system audio rides the same transports as Opus-in-WebM chunks — a separate op kind the relay may drop under congestion, exactly like a frame. Voice chunks and terminal output are droppable the same way; board and review ops never are.
```

## The join flow — probe, door, hello, frames, input

Guests open the invite link — `…/join?collab=<room-code>` — or scan the QR, or paste the code in **Collaborate ▸ Join Session…** (which navigates to the join page). The `/join` page is a thin surface that never boots the IDE and never runs the project locally. **The door is always password-gated**: a deep link carries the room code but never enters the room on its own — the entry card shows with the code prefilled and asks for the door password/key (the *Use the room code* button fills it in one tap for room-code rooms).

```mermaid
sequenceDiagram
    autonumber
    participant G as Guest (/join page)
    participant R as /api/collab relay
    participant H as Host (the owner)

    G->>R: GET probe=1&pw=… (before connecting)
    alt room not open yet
        R-->>G: 404 not-open — "waiting for the host", keep polling
    else wrong password
        R-->>G: 401 password — the door card
    else session full
        R-->>G: 409 full — "N of M participants are already connected"
    end
    G->>R: GET SSE stream (room, uid, name, color, pw)
    R-->>G: hello — peers, session secret, identity token,<br/>maxUsers, participants, guestPermission, mode, hostUser
    R-->>G: stored catch-up frame (the relay's at-rest cache)
    H-->>R: sealed frame ops (broadcast)
    R-->>G: sealed frame ops (SSE push)
    G->>R: POST input ops (sealed)
    R-->>H: input ops (to the host alone)
    H->>H: validate, inject into the live DOM
    H-->>R: next frames reflect the change
```

| Join state | What the guest sees |
|------------|---------------------|
| Room not open yet | "Waiting for the host…" — keeps polling, joins the moment the room appears |
| Wrong password | The door-password prompt ("the door needs its password") |
| Session full | "N of M participants are already connected" |
| Server unreachable | The honest NAT/firewall explanation — nothing a password can fix |

Once connected, the popup mounts: the remote display window over the owner's screen. The door password stays remembered per tab (an immediate refresh rejoins through it; a later visit asks again with it prefilled), and the popup's geometry (position, size, maximized) is remembered per room. A genuine mid-session refresh re-enters through the remembered door without re-prompting, and the relay's at-rest frame cache hands the reconnecting guest the current picture immediately in the hello sequence.

**The hello frame's identity token.** Every connection is handed a server-issued identity token in its hello; every POST from then on must present it. The client-claimed `user` object alone is never trusted — identity is resolved from the token, so one authenticated guest can never post, stream or act as another participant, least of all as the host. The token is per-connection, random, and dies with the room.

## The wire — every op kind and what it carries

| Kind | Channel | Sender | Routing | Droppable | Purpose |
|------|---------|--------|---------|-----------|---------|
| `frame` | op | Host only | Broadcast to every other client (meta-only mirror to the audio sidecars) | Yes | One sealed frame of the owner's screen (SVG or JPEG; carries `styleHash`/`cssData` for the CSS channel, `ox`/`oy` origin, `cx`/`cy` host cursor, `sw`/`sh` source dims, `scope`, `chromeSkew`) |
| `input` | op | Guests only | To the host alone | No (tiny) | Sealed guest events (click, wheel, key, text, drag); refused outright in a read-only room |
| `audio` | op | Host only | The audio sidecar connections | Yes | One chunk of the screen share's system audio (Opus-in-WebM, ≤64 KB sealed) |
| `voice` | op | Any participant | Every other main connection | Yes | One microphone chunk for voice chat (same shape and cap as `audio`); the receiver's per-sender player flushes and re-anchors on a seq gap |
| `term` | op | Host only | Broadcast to the main audience | Yes | Shared-terminal output, sealed ~4 KB chunks; never stored at rest |
| `terminput` | op | Guests only | To the host alone | No (tiny) | Guest keystrokes into the shared terminal's stdin; refused in a read-only room |
| `pointer` | presence | Host | Broadcast | Yes | The host's live cursor in frame coordinates (streams at the host's move cadence — the frame-carried cx/cy goes stale on a quiet screen) |
| `gpointer` | presence | Guests | Broadcast | Yes | A guest's live cursor position — the host paints its ghost-cursor overlay from it and every *other* guest's popup paints a labeled arrow, so multi-guest sessions show every participant's cursor |
| `viewport` | presence | Guests | Mirror mode only (dropped in Individual) | No | The popups' shared zoom level |
| `quality` | presence | Guests | Broadcast (the host consumes it) | No | Stream-quality request — resolution / fps / tier; the relay validates the bounds (1–30 fps, the offered resolutions, the three tiers) before relaying |
| `scopereq` | presence | Guests | Broadcast (the host consumes it) | No | A guest's ask to switch the DOM mirror scope (content ↔ app); honored while the host's settings allow guest scope requests |
| `board` | presence | Any participant | Broadcast | **Never** | One whiteboard op — a finished stroke, an undo, a clear, or the host's snapshot for late joiners (a dropped stroke is a permanent visual gap) |
| `review` | presence | Any participant | Broadcast | **Never** | One review-comment action — add / reply / resolve / list / snapshot (a dropped comment is lost forever; the relay keeps no review history) |
| `webrtc` | presence | Either peer | Addressed to ONE participant (`to`); absent = broadcast | No | Direct-P2P signaling — offer / answer / ice / bye (SDP + ICE, ≤16 KB) |
| `ping` / `pong` | presence | Guest / host echo | Broadcast (the pinging guest filters) | No | Live link telemetry: the guest measures the relay's round-trip time and jitter |

The remaining presence kinds are plumbing: `uiaction` (the "what are they doing" activity labels), `cryptocap` (secure-context capability announcement) and `cssmiss` (a guest's ask to re-ship a stylesheet the CSS channel dropped).

## Mirror scope — content or app

The DOM engine serializes the region picked by its mirror scope. **Workspace content** — the default — streams only the workspace region (`[data-screenshot-root]`) as clean themeless plain HTML: a neutral baseline stylesheet instead of the host's theme classes and CSS variables, no IDE chrome around it, inline styles and classes removed — the "view without themes, like plain html only" tier. **Whole app** streams the whole document body — the shell, the host's theme, every body-level portal overlay. The scope affects only the DOM engine (Screen video always captures the window).

| | Content scope (default) | App scope |
|---|------------------------|-----------|
| Region serialized | The workspace region only | The whole document body |
| Styling | Neutral baseline stylesheet | Host theme plus CSS channel |
| IDE chrome visible | No — stripped before the frame | Yes, plus portal overlays |
| Payload size | A small plain-HTML subtree | The whole shell, CSS ships on change |
| Capture cadence | Quarter of the tier baseline, 40 ms floor | Full tier baseline, 80 ms floor |

**The scope is a live switch.** The host flips it from the session card (**Workspace content** / **Whole app** buttons, applied on the very next capture) or from `Settings → Collaboration → DOM mirror scope` (the default new sessions start with). A guest can ask for the other scope from the popup's **View** menu — the ask rides a `scopereq` presence, and the host applies it only while its Collaboration settings explicitly allow guest scope requests (**off by default**: the themeless content scope is the contract, so a guest can no longer silently flip what the host shares). Every frame carries its scope, and the popup badges which scope it is actually watching.

## Guest input and the labeled cursors

The popup's **Interact** tool maps every gesture from the popup's own viewport into frame coordinates and then into the host's viewport — one op per action:

| Op | What it does |
|----|--------------|
| pointer | Hover position, throttled while the hand moves |
| click | A single click |
| dblclick | A double click |
| contextmenu | A right click, the context menu |
| wheel | Scroll wheel over the frame |
| key | Key presses |
| text | Text entry through the value-setter path |
| dragstart | A drag session begins |
| dragmove | Drag moves while the press holds |
| dragend | A drag session ends |

**The multi-cursor model.** Every participant's hand is visible to everyone while it MOVES. The host streams its own pointer as `pointer` presence plus the frame-carried cx/cy (the live stream wins once it exists — the frame's older position never yanks the arrow backwards); each guest streams its hand as `gpointer` presence. The result: the host renders every acting guest as a colored ghost cursor over its own screen, and every guest popup paints the host's labeled arrow plus a labeled arrow for each *other* guest — a three-person session shows up to three cursors in every popup, each honestly labeled with its owner's name and color. Every arrow fades roughly 800 ms after its hand rests (the host's own 800 ms self-heal echo is de-duplicated so it never re-arms the timer), so a still surface never carries stuck duplicate mice. Nothing echoes: the host's own session chrome (the ghost-cursor overlay, the session bar, the whiteboard canvas, the session card and the reviews dialog) is `data-collab-chrome` and stripped at capture time, so a moving guest never sees their own pointer mirrored back inside the picture.

| Cursor surface | DOM frames | Screen video |
|----------------|------------|--------------|
| Host's cursor | Synthetic labeled arrow from `pointer` + cx/cy | The real OS cursor, already in the pixels |
| Other guests' cursors | Labeled arrows from `gpointer` | Labeled arrows from `gpointer` (drawn over the pixels) |
| Your own hand | Your OS cursor is hidden over the surface; your own marker (your color + "You") hides ~800 ms after it rests — a ring on Screen video, a full arrow on DOM frames | Same |

A read-only room refuses guest input ops at the relay outright — the popup shows a view-only badge explaining it — and `Settings → Collaboration → Confirm destructive guest actions` (default on) makes a guest click on a delete/remove/clear-styled control ask the host for confirmation before it is injected; deny and nothing happens.

## Follow Mode

**How to:** zoom the popup in (Follow needs a non-fit viewport — fit has no pan to steer), open the **View** menu, tick **Follow host**. The viewport pans continuously with an eased rAF loop so the host's live cursor stays visible (centered when it nears an edge; the pure math lives in `lib/follow-mode.ts`). Zooming stays yours; a manual pan drag, the Fit button, or panning with the Pan tool turns Follow off — it never fights the user. When the host's pointer hides (inside=false) the last position holds. The same View menu carries the mirror-scope radios; the badge above the picture shows the scope you are actually watching.

## The shared whiteboard

**How to (host):** open the session card and press **Whiteboard** — a transparent canvas covers the capture root's rect (content scope: the workspace region; app scope: the viewport), tracked on scroll/resize so it stays glued to the region. Pick a pen color (six preset swatches), a width (2/4/8/14 frame px), draw; **Undo** removes your last stroke; **Clear** asks a two-step confirm ("Really clear everyone?") because it clears for everyone. **How to (guest):** the popup's Board toggle overlays the same canvas above the frame surface — pointer events are captured, so drawing never reaches the host input path.

| Property | Behavior |
|----------|----------|
| Coordinates | Frame coordinates — strokes stay anchored to the content at any zoom/pan |
| Transport | Finished strokes ship as `board` presence ops, non-droppable, broadcast to everyone |
| Identity | Strokes carry the sender's id and color; a stroke without a color paints in the sender's color |
| Late joiners | The host snapshots the full state (≤200 strokes, bounded, trimmed to fit) — sent when a guest joins while the whiteboard is on |
| Points per stroke | ≤256 points, bounded coords/colors/ids |
| Capture | The canvas is `data-collab-chrome` — strokes never ride the frames (they would recursively mirror into the guests' pictures) |

## Voice chat with spatial audio

**How to:** press the popup's voice toggle. The browser asks for microphone permission once (echo cancellation + noise suppression on); the mic records Opus at 24 kbps in ~500 ms timeslices and every chunk ships sealed through the voice channel — over the relay, or over the datachannel in a one-on-one session. An AnalyserNode drives the little level meter; a denied permission shows the honest inline note instead of dead controls ("Microphone permission was denied — allow it in the browser's site settings to use voice", "No microphone is available on this device", "Voice is unavailable — this browser exposes no microphone API here").

| Property | Behavior |
|----------|----------|
| Senders | Any participant — every guest microphone, each on its own per-sender sequence |
| Playback | A per-sender **spatial mixer**: HRTF PannerNodes position each speaker at their LIVE cursor — you hear where their hand is (the host from the `pointer` stream, other guests from the `gpointer` map) |
| Congestion | Chunks are droppable exactly like frames; the receiver's player flushes and re-anchors on a seq gap |
| Persistence | Never stored at rest, never part of session replay |
| Teardown | A departed participant's player dies with their leave; a blocked autoplay retries on the "Tap to enable audio" gesture |

## The collaborative shared terminal

**How to (host):** press **Share terminal** on the session card. A real shell session is created (the same `/api/term` the panel uses) and its output stream is buffered and flushed as sealed ~4 KB `term` ops every 200 ms; the honest label says where the commands run. **How to (guest):** a terminal pane appears at the bottom of the popup; type — your input lines ride `terminput` ops to the host alone, which writes them into the shared session's stdin.

| Property | Behavior |
|----------|----------|
| Where commands run | On the **host's** machine — the session's stdin/stdout live there; the IDE itself stays local on the guest side |
| Stopping | The host pressing **Stop sharing** kills the session and every guest pane disables (a sealed `{"t":"end"}` marker) |
| Read-only rooms | Guest `terminput` is refused at the relay, exactly like input ops |
| Transport | `term` output rides the relay or the datachannel; never stored at rest |

```{warning}
Every command a guest types executes with the host user's privileges on the host machine. Share the terminal only with participants you trust — and prefer a read-only room for audiences you do not.
```

## Async review comments

**How to:** open **Collaborate ▸ Reviews…** (the session card's Reviews button, or the popup's Reviews panel). Threads anchor to a file:line position; add a comment, reply inside a thread, resolve it — every action broadcasts as a non-droppable `review` presence op, so every participant's list updates live.

| Property | Behavior |
|----------|----------|
| Model | PR-style threads — file (≤200 chars), line, body (≤2,000 chars), author, resolved flag, replies (≤64 per thread) |
| Persistence | The HOST persists the thread list in its localStorage (a collab-scoped key) and answers a guest's `list` ask with a `snapshot` — the same catch-up pattern the whiteboard uses, bounded to 200 threads |
| Caps | 200 threads, 2000-char bodies, 512 KB per serialized action |
| Authorship | The relay stamps the authenticated sender — the UI never trusts a claimed author |
| GitHub push | The host's Reviews dialog carries **Push to GitHub PR…** — a PR URL + a locally-stored token + a preview of the exact markdown body (one section per unresolved thread), and one explicit confirm posts the consolidated comment through `/api/github-pr-review`; the token never persists server-side |

## Stream quality — who tunes what

| Knob | Where it lives | What it drives |
|------|----------------|----------------|
| **Default targets** (resolution 640–1920 px · Auto, fps 1–30 · Auto, quality tier · Auto) | Settings → Collaboration → Default stream targets | Your hosted sessions' baseline AND your popup's request when you join someone else |
| **Live requests** | The guest popup's **Stream** menu (sent on connect + on every change, persisted as the guest's default) | The host's live engines — merged as the strongest of all asks |
| **Quality tiers** | Sharp / Balanced / Fast | Sharp: webfonts embedded in DOM frames + 0.85 JPEG + 300 ms capture spacing. Balanced: no fonts, 0.72 JPEG, 180 ms. Fast: 0.55 JPEG, 110 ms |

**Every knob carries an Auto option, and each one resolves live:**

| Auto knob | Resolution |
|-----------|------------|
| Auto resolution | Follows the actual viewport on the host side and this popup's own surface on the guest side, capped at 1280 px (one broadcast serves every participant; a concrete pick still goes all the way up — it is *your* explicit ask). Under congestion the screen engine's Auto raster steps DOWN the ladder (1280 → 960 → 640) alongside the quality tier and climbs back when the link recovers |
| Auto frame rate | Engine-aware: the on-change DOM engine resolves to 10 fps, the pixel-heavy screen engine to 12 fps (every screen frame is real bandwidth through the transport — a livelier feel is one explicit pick away) |
| Auto quality tier | Engine-aware: **Balanced** for both engines — the Sharp tier's DOM baseline read laggier than the screen engine, so a concrete Sharp pick is the explicit fidelity ask |

A concrete pick anywhere overrides its Auto; the wire always carries the resolved concrete numbers, and the host's engines re-read the merged targets on every tick. The frame-rate ask also scales the DOM engine's capture cadence (tightening toward the floor on high asks, relaxing on low ones), and the screen engine's captures are frame-synced to the source video callback. The host's session bar and card display the live merged targets ("1280px · 5 fps · Sharp"), and every maximize/restore/minimize — and any resize — of a popup auto-fits its viewport to the new window box.

## Mirror and Individual modes

The **stream is identical in both modes** — every guest watches the same owner screen. The difference is the popups' viewport policy:

| | Mirror mode (broadcast) | Individual mode (independent viewports) |
|---|-------------------------|------------------------------------------|
| What guests see | The exact same stream of frames | The exact same stream of frames |
| Viewport (zoom / pan / fit) | **Shared** — the zoom level syncs across popups | **Local** — each popup's controls affect only that popup |
| Guest actions | Execute on the owner's machine | Execute on the owner's machine |
| Result frames | Broadcast to all participants simultaneously | Broadcast to all participants simultaneously |

The host owns the mode: set at creation, switchable live from the session card (the relay broadcasts a `{kind:"mode"}` frame and every popup's badge follows without a reconnect). Guest attempts to switch are refused (403). In the popup: **Interact** sends input to the owner; **Pan view** (and Ctrl+wheel zoom, and the zoom buttons) adjusts the local viewport only — the Individual-mode experience; in Mirror mode the zoom announcement syncs to the other popups.

## Where everything executes

Everything executes on the **owner's machine** — by definition. The guests' browsers send input events to the owner's relay; the owner's app processes them; the frames travel back. There is one screen in the room: the owner's. A read-only room refuses guest input at the relay outright (the popup shows a view-only badge explaining it). A guest's typing in the shared terminal runs on the host's machine. A guest's voice chunk is dropped by a congested pipe, never queued.

## Security and encryption

| Guarantee | Mechanism |
|-----------|-----------|
| The door is password-gated | Every room has a door password (the room code, or custom), verified as a salted hash on every GET and POST — the join page always asks for it; the invite link alone never enters a room |
| Guests never create rooms | A `/join` knock on a room that has not been opened yet gets `404 {error:"not-open"}` — the join card shows "waiting for the host" and keeps polling, so an early knocker cannot steal hostship |
| Payloads are sealed end to end | The hello frame hands authenticated clients a per-room session secret; frames and input ops travel AES-GCM sealed with it (v1 on secure origins; a v0 keystream fallback keeps plain-HTTP LAN origins working; mixed rooms interop on the lowest common envelope). The relay only ever forwards ciphertext |
| Identity cannot be spoofed | Server-issued identity tokens — every POST resolves the sender from the token, never from the claimed user object |
| Presence metadata is bounded | The presence channel carries small, clamped, non-sensitive metadata — the relay validates every quality request against the same bounds the clients do (1–30 fps, the offered resolutions, the three tiers) |
| The door can rotate | Optional password rotation swaps the door every N minutes — connected guests stay; the relay never 401s a client that was already through the door |
| Sensitive fields never ride frames | Field-level redaction inside the frames: password and secret-named inputs ride masked, and any `data-redact="block"` subtree (the settings dialog, for example) is removed from the frame entirely |

Rooms are ephemeral and capped: at most 20 rooms and 64 connections per room in the registry (least-recently-active pruning), 2–16 participants per room, a 15 s heartbeat with a 45 s TTL, and a per-IP join rate limit on failed door attempts. Frames are the owner's screen contents; input ops are the guests' keystrokes — both are sealed for exactly that reason.

See {doc}`Privacy <../privacy>` for the plain-language data map, {doc}`Security <../security>` for the full boundary policy, and the [release notes](https://github.com/HossamBalaha/Praxam/releases) feed for the collab change log.

## Getting past "no access" — public links

The relay is the host's own Praxam server. Guests on other networks can only join if they can *reach* that server:

| Path | What you do | What to watch for |
|------|-------------|-------------------|
| LAN / same machine | The default invite works as-is | — |
| A tunnel (recommended) | `cloudflared tunnel --url http://localhost:3333`, `ngrok http 3333`, or the bundled `Caddyfile`; then Settings → Collaboration → Access **External** with the tunnel's public base URL | Invites and the QR are built from it, and the reachability probe validates it before you share |
| A raw public IP | The *Use device public IP* button fills it | Most networks still need a firewall rule + router port-forward |

The `/api/collab` relay is exempt from the `APP_ACCESS_TOKEN` wall — the room's own door password is the credential a public-link guest holds.

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| Clicks land offset of target | Content root sits inside the shell, frame (0,0) is not viewport (0,0) | Built in — frames carry the root origin (ox/oy); a maximize or restore re-fits the viewport |
| Offset on a whole-monitor share | The share is the monitor, the app window sits inside it | Built in — the share-shape detector reads the source track's device-pixel dims; prefer the app window |
| Two cursors in the popup | Your own OS pointer plus the labeled owner cursor | Expected — the label names the owner; neither is an echo |
| Other guests' cursors missing | Screen video had no synthetic cursors, or the `gpointer` stream was dropped under congestion | Expected on Screen video for the host's own cursor; other guests' arrows still paint from `gpointer` |
| Flicker between frames | A heavy SVG re-raster can blank the swap | Built in — preload-then-swap over a two-frame ring buffer |
| Panels gray or missing | Iframes, tainted canvases, shadow DOM do not serialize | Switch the engine to Screen video |
| Mirror feels slow | Tier-scaled DOM cadence; the transport skips frames on a draining pipe | Ask for less — fps, resolution, tier; Auto steps itself down on congestion |
| Guest input does nothing | The host set the guest read-only, the relay refuses the ops | The host restores the guest's input permission |
| No frames at all | Relay unreachable (NAT/firewall) or room not open | Host starts the room; share a tunnel or public-IP invite, probe first |
| Voice toggle shows an error | Microphone permission denied, no device, or no API | Allow the permission in the browser's site settings; the note names the exact cause |
| Terminal pane disabled | The host stopped sharing (the end marker) | Ask the host to press Share terminal again |

```{warning}
Docked DevTools or a docked side panel on the host trip the screen engine's chrome compensation — the popup honestly badges "Cursor approximate" instead of silently skewing.
```
