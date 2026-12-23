/**
 * webrtc-transport.test.ts — unit tests for the PURE parts of the
 * direct P2P datachannel transport (src/lib/webrtc-transport.ts):
 *
 *   • BuildWebrtcSignal / ParseWebrtcSignal — the signal envelope the
 *     relay's presence channel carries (phase enum, optional `to`
 *     target ≤64 chars, JSON body ≤16 KB);
 *   • BuildSignalBody / ParseSignalBody — the SDP/ICE body codec;
 *   • SendFlowController — the bufferedAmount flow-control state
 *     machine (pause above 1 MB, resume at/below 256 KB);
 *   • WebRTCDirectTransport — the class itself against a MOCKED
 *     RTCPeerConnection (offer → answer exchange, the channel-open
 *     timeout fallback, the send gate).
 */
import {describe, expect, it, vi} from "vitest";
import {
    BuildSignalBody,
    BuildWebrtcSignal,
    ParseSignalBody,
    ParseWebrtcSignal,
    SendFlowController,
    WEBRTC_CHANNEL_NAME,
    WEBRTC_SIGNAL_BODY_MAX_CHARS,
    WebRTCDirectTransport,
    type DataChannelLike,
    type PeerConnectionLike,
} from "@/lib/webrtc-transport";

/** One well-formed SDP signal body. */
const SDP_BODY = BuildSignalBody({sdp: {type: "offer", sdp: "v=0 fake"}});

describe("BuildWebrtcSignal / ParseWebrtcSignal (the signal envelope)", () => {
    it("round-trips an addressed signal.", () => {
        const envelope = BuildWebrtcSignal("offer", SDP_BODY, "guest-1");
        const parsed = ParseWebrtcSignal(envelope);
        expect(parsed).toEqual({phase: "offer", body: SDP_BODY, to: "guest-1"});
    });

    it("round-trips an unaddressed (broadcast) signal with no `to`.", () => {
        const parsed = ParseWebrtcSignal(BuildWebrtcSignal("bye", "bye"));
        expect(parsed).toEqual({phase: "bye", body: "bye"});
    });

    it("refuses unknown phases and non-webrtc payloads.", () => {
        expect(ParseWebrtcSignal({kind: "webrtc", phase: "renegotiate", body: "x"})).toBeNull();
        expect(ParseWebrtcSignal({kind: "presence", phase: "offer", body: "x"})).toBeNull();
        expect(ParseWebrtcSignal(null)).toBeNull();
    });

    it("refuses an empty or over-long body.", () => {
        expect(ParseWebrtcSignal({kind: "webrtc", phase: "ice", body: ""})).toBeNull();
        expect(ParseWebrtcSignal({kind: "webrtc", phase: "ice", body: "x".repeat(WEBRTC_SIGNAL_BODY_MAX_CHARS + 1)})).toBeNull();
    });

    it("refuses a malformed `to` target.", () => {
        expect(ParseWebrtcSignal({kind: "webrtc", phase: "answer", body: SDP_BODY, to: ""})).toBeNull();
        expect(ParseWebrtcSignal({kind: "webrtc", phase: "answer", body: SDP_BODY, to: "t".repeat(65)})).toBeNull();
        // A null `to` reads as broadcast (absent).
        expect(ParseWebrtcSignal({kind: "webrtc", phase: "answer", body: SDP_BODY, to: null})).toEqual({phase: "answer", body: SDP_BODY});
    });
});

describe("BuildSignalBody / ParseSignalBody (the SDP/ICE codec)", () => {
    it("round-trips an SDP description.", () => {
        const parsed = ParseSignalBody(BuildSignalBody({sdp: {type: "answer", sdp: "v=0"}}));
        expect(parsed).toEqual({sdp: {type: "answer", sdp: "v=0"}});
    });

    it("round-trips an ICE candidate.", () => {
        const body = BuildSignalBody({candidate: {candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0}});
        const parsed = ParseSignalBody(body);
        expect(parsed?.candidate?.candidate).toBe("candidate:1");
        expect(parsed?.candidate?.sdpMid).toBe("0");
    });

    it("refuses malformed JSON and empty bodies.", () => {
        expect(ParseSignalBody("not json")).toBeNull();
        expect(ParseSignalBody("{}")).toBeNull();
        expect(ParseSignalBody(JSON.stringify({sdp: {type: "offer"}}))).toBeNull();
    });
});

describe("SendFlowController (the flow-control state machine)", () => {
    it("allows sends below the pause threshold.", () => {
        const flow = new SendFlowController();
        expect(flow.canSend(0)).toBe(true);
        expect(flow.canSend(1_048_576)).toBe(true);
        expect(flow.isPaused).toBe(false);
    });

    it("pauses once buffered data crosses the pause threshold.", () => {
        const flow = new SendFlowController();
        expect(flow.canSend(1_048_577)).toBe(false);
        expect(flow.isPaused).toBe(true);
        // Still paused while draining above the resume threshold.
        expect(flow.canSend(500_000)).toBe(false);
    });

    it("resumes when the buffer drains to the resume threshold.", () => {
        const flow = new SendFlowController();
        flow.canSend(2_000_000);
        expect(flow.canSend(262_144)).toBe(true);
        expect(flow.isPaused).toBe(false);
    });

    it("stays paused between the two thresholds until it drains.", () => {
        const flow = new SendFlowController();
        flow.canSend(2_000_000);
        expect(flow.canSend(262_145)).toBe(false);
        expect(flow.canSend(900_000)).toBe(false);
        expect(flow.canSend(262_144)).toBe(true);
    });
});

/* ── The transport class against a MOCKED RTCPeerConnection ─────── */

/** One fake datachannel — the fields the transport touches. */
function fakeChannel(): DataChannelLike {
    return {
        ordered: true,
        readyState: "connecting",
        bufferedAmount: 0,
        bufferedAmountLowThreshold: 0,
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        onbufferedamountlow: null,
        send: vi.fn(),
        close: vi.fn(),
    };
}

/** One fake peer connection recording the signaling exchange. */
function fakePc(): PeerConnectionLike & {channels: DataChannelLike[]; remoteDescriptions: Array<{type: string; sdp: string}>} {
    const channels: DataChannelLike[] = [];
    const remoteDescriptions: Array<{type: string; sdp: string}> = [];
    return {
        channels,
        remoteDescriptions,
        createDataChannel: (label: string, options?: {ordered?: boolean}) => {
            expect(label).toBe(WEBRTC_CHANNEL_NAME);
            expect(options?.ordered).toBe(true);
            const channel = fakeChannel();
            channels.push(channel);
            return channel;
        },
        createOffer: async () => ({type: "offer", sdp: "v=0 host-offer"}),
        createAnswer: async () => ({type: "answer", sdp: "v=0 guest-answer"}),
        setLocalDescription: async () => {
        },
        setRemoteDescription: async (desc: {type: string; sdp: string}) => {
            remoteDescriptions.push(desc);
        },
        addIceCandidate: async () => {
        },
        onicecandidate: null,
        onconnectionstatechange: null,
        ondatachannel: null,
        close: vi.fn(),
        getStats: async () => [{type: "candidate-pair", currentRoundTripTime: 0.037}] as ArrayLike<Record<string, unknown>>,
        connectionState: "new",
    };
}

describe("WebRTCDirectTransport (against the mocked peer connection)", () => {
    it("creates the ordered channel + offer and signals them addressed to the peer.", async () => {
        const pc = fakePc();
        const signals: Array<{kind: "webrtc"; phase: string; body: string; to?: string}> = [];
        const transport = new WebRTCDirectTransport({
            selfId: "host",
            peerId: "guest-1",
            sendSignal: (envelope) => signals.push(envelope),
            peerConnectionFactory: () => pc,
        });
        await transport.createOffer();
        expect(pc.channels).toHaveLength(1);
        expect(signals).toHaveLength(1);
        expect(signals[0].phase).toBe("offer");
        expect(signals[0].to).toBe("guest-1");
        expect(ParseSignalBody(signals[0].body)?.sdp?.sdp).toBe("v=0 host-offer");
        transport.close(false);
    });

    it("answers an arriving offer and sends the answer.", async () => {
        const pc = fakePc();
        const signals: Array<{kind: "webrtc"; phase: string; body: string; to?: string}> = [];
        const transport = new WebRTCDirectTransport({
            selfId: "guest-1",
            peerId: "host",
            sendSignal: (envelope) => signals.push(envelope),
            peerConnectionFactory: () => pc,
        });
        await transport.handleSignal({phase: "offer", body: BuildSignalBody({sdp: {type: "offer", sdp: "v=0 host-offer"}})});
        expect(pc.remoteDescriptions[0].type).toBe("offer");
        expect(signals[0].phase).toBe("answer");
        transport.close(false);
    });

    it("queues ICE candidates that arrive before the remote description.", async () => {
        const pc = fakePc();
        const addIce = vi.fn();
        pc.addIceCandidate = addIce;
        const transport = new WebRTCDirectTransport({
            selfId: "guest-1",
            peerId: "host",
            sendSignal: () => {
            },
            peerConnectionFactory: () => pc,
        });
        // The candidate lands BEFORE the offer — it must queue, not throw.
        await transport.handleSignal({phase: "ice", body: BuildSignalBody({candidate: {candidate: "candidate:early"}})});
        expect(addIce).not.toHaveBeenCalled();
        await transport.handleSignal({phase: "offer", body: BuildSignalBody({sdp: {type: "offer", sdp: "v=0"}})});
        expect(addIce).toHaveBeenCalledWith({candidate: "candidate:early", sdpMid: null, sdpMLineIndex: null});
        transport.close(false);
    });

    it("opens on the channel's open event, delivers messages, and routes sends through the flow gate.", async () => {
        const pc = fakePc();
        const received: string[] = [];
        const onOpen = vi.fn();
        const transport = new WebRTCDirectTransport({
            selfId: "host",
            peerId: "guest-1",
            sendSignal: () => {
            },
            onOpen,
            onMessage: (text) => received.push(text),
            peerConnectionFactory: () => pc,
        });
        await transport.createOffer();
        const channel = pc.channels[0];
        // Not open yet — sends refuse.
        expect(transport.isOpen()).toBe(false);
        expect(transport.send("x")).toBe(false);
        // The channel opens.
        channel.readyState = "open";
        channel.onopen?.();
        expect(onOpen).toHaveBeenCalled();
        expect(transport.isOpen()).toBe(true);
        expect(transport.send(JSON.stringify({kind: "op", payload: {kind: "input"}}))).toBe(true);
        expect(channel.send).toHaveBeenCalled();
        // Inbound traffic reaches onMessage.
        channel.onmessage?.({data: JSON.stringify({kind: "op", payload: {kind: "frame"}})});
        expect(received).toHaveLength(1);
        // The flow gate pauses past 1 MB buffered.
        channel.bufferedAmount = 2_000_000;
        expect(transport.send("y")).toBe(false);
        channel.bufferedAmount = 0;
        expect(transport.send("y")).toBe(true);
        transport.close(false);
    });

    it("falls back silently after the 5 s channel-open timeout.", () => {
        vi.useFakeTimers();
        try {
            const pc = fakePc();
            const onError = vi.fn();
            const transport = new WebRTCDirectTransport({
                selfId: "host",
                peerId: "guest-1",
                sendSignal: () => {
                },
                onError,
                peerConnectionFactory: () => pc,
            });
            expect(onError).not.toHaveBeenCalled();
            vi.advanceTimersByTime(5_001);
            expect(onError).toHaveBeenCalledWith("webrtc: channel-open timeout");
            expect(pc.close).toHaveBeenCalled();
            expect(transport.isOpen()).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it("reports the RTT from getStats.", async () => {
        const pc = fakePc();
        const transport = new WebRTCDirectTransport({
            selfId: "host",
            peerId: "guest-1",
            sendSignal: () => {
            },
            peerConnectionFactory: () => pc,
        });
        expect(await transport.getStatsRtt()).toBe(37);
        transport.close(false);
    });
});
