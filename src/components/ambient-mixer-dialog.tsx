"use client";

import * as React from "react";
import {Button} from "@/components/ui/button";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Switch} from "@/components/ui/switch";
import {useToast} from "@/hooks/use-toast";
import {
    AudioWaveform,
    ChevronsDown,
    ChevronsUp,
    CloudRain,
    Coffee,
    Eraser,
    Factory,
    Flame,
    GripHorizontal,
    Music4,
    Power,
    Rocket,
    Trees,
    Volume2,
    VolumeX,
    Wand2,
    Waves,
    X,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {STORAGE_PREFIX} from "@/lib/config";
import {loadSettings, saveSettings} from "@/lib/settings";
import {
    AMBIENT_DEFAULT_TRACK_VOL,
    AMBIENT_TRACK_COUNT,
    type AmbientCategoryId,
    ambientTracksByCategory,
    clearAmbientTracks,
    getAmbientAnalyser,
    setAmbientMaster,
    setAmbientTrack,
    toggleAmbient,
    useAmbientState,
} from "@/lib/ambient";

/* ================================================================== */
/*  Window-event API                                                   */
/* ================================================================== */

/** Dispatching this event opens the mixer panel — the Focus menu, the
 *  floating widget and Settings → Focus all use the helper below, so
 *  no prop drilling is needed anywhere. */
export const AMBIENT_MIXER_EVENT = "praxam:ambient-mixer";

/** Open the ambient mixer panel from anywhere (menu item, button…). */
export function openAmbientMixer(): void {
    window.dispatchEvent(new CustomEvent(AMBIENT_MIXER_EVENT));
}

/* ================================================================== */
/*  Quick mixes — one click replaces the whole blend                   */

/* ================================================================== */

interface AmbientPreset {
    id: string;
    label: string;
    hint: string;
    /** track id → volume; everything else is silenced. */
    vols: Record<string, number>;
}

const PRESETS: AmbientPreset[] = [
    {
        id: "rainy-cafe",
        label: "Rainy café",
        hint: "Steady rain over distant café murmur — the classic writing blend",
        vols: {rain: 55, cafe: 40},
    },
    {
        id: "deep-forest",
        label: "Deep forest",
        hint: "Rustling leaves, birdsong and a soft stream",
        vols: {forest: 50, birds: 30, stream: 35},
    },
    {
        id: "night-storm",
        label: "Night storm",
        hint: "A distant thunderstorm rolling over a night field",
        vols: {thunderstorm: 55, "night-field": 30},
    },
    {
        id: "cozy-fire",
        label: "Cozy fire",
        hint: "A crackling fireplace with wind outside the window",
        vols: {fireplace: 55, wind: 25, "rain-on-roof": 20},
    },
    {
        id: "airplane-focus",
        label: "Airplane focus",
        hint: "Cabin drone + brown noise — the deep-work masking blend",
        vols: {airplane: 50, "brown-noise": 35},
    },
    {
        id: "zen-drone",
        label: "Zen drone",
        hint: "Om drone with a soft singing bowl for meditation",
        vols: {"om-drone": 45, "singing-bowl": 25},
    },
    {
        id: "midnight-train",
        label: "Midnight train",
        hint: "Railway rhythm through a sleeping city",
        vols: {train: 45, "city-night": 35},
    },
    {
        id: "study-room",
        label: "Study room",
        hint: "Quiet office typing and a ticking clock",
        vols: {"office-typing": 40, "clock-ticking": 25},
    },
    /* ── sixteen more one-click blends ── */
    {
        id: "laundromat-sunday",
        label: "Laundromat Sunday",
        hint: "Tumbling washers with warm pink noise — chores without chores",
        vols: {laundromat: 45, "pink-noise": 20},
    },
    {
        id: "monsoon-market",
        label: "Monsoon market",
        hint: "A downpour over a busy street market",
        vols: {"heavy-rain": 50, "night-market": 35},
    },
    {
        id: "snowed-in-cabin",
        label: "Snowed-in cabin",
        hint: "Blizzard outside, bonfire and a candle inside",
        vols: {blizzard: 40, bonfire: 50, "candle-hiss": 20},
    },
    {
        id: "library-hush",
        label: "Library hush",
        hint: "Reading-room quiet with a wall clock",
        vols: {library: 45, "clock-ticking": 20},
    },
    {
        id: "harbor-morning",
        label: "Harbor morning",
        hint: "Docks, gulls and a fresh breeze",
        vols: {"harbor-docks": 45, seagulls: 30, wind: 15},
    },
    {
        id: "deep-space-bridge",
        label: "Deep space bridge",
        hint: "Starship reactor, comms chatter and hull hum",
        vols: {"reactor-core": 45, "comms-beeps": 20, "spaceship-hum": 30},
    },
    {
        id: "iron-workshop",
        label: "Iron workshop",
        hint: "A rhythmic factory press over cooling fans",
        vols: {"factory-floor": 40, "computer-fans": 20},
    },
    {
        id: "ocean-temple",
        label: "Ocean temple",
        hint: "Slow waves, distant temple bells and gulls above",
        vols: {"ocean-waves": 50, "temple-bells": 25, seagulls: 15},
    },
    {
        id: "lofi-desk",
        label: "Lo-fi desk",
        hint: "A dusty beat on vinyl with a desk fan",
        vols: {"lo-fi-beat": 45, "vinyl-crackle": 25, fan: 15},
    },
    {
        id: "night-savanna",
        label: "Night savanna",
        hint: "Insects, crickets and an owl over dry grass",
        vols: {"savanna-dusk": 45, crickets: 25, "owl-hoots": 15},
    },
    {
        id: "metro-commute",
        label: "Metro commute",
        hint: "Platform rumble under dense traffic",
        vols: {"subway-platform": 45, "traffic-hum": 25},
    },
    {
        id: "server-basement",
        label: "Server basement",
        hint: "Racks of fans, mains hum and the odd Geiger tick",
        vols: {"server-room": 45, "electrical-hum": 20, "geiger-counter": 10},
    },
    {
        id: "rainy-rooftop",
        label: "Rainy rooftop",
        hint: "Rain on the roof above a humming city",
        vols: {"rooftop-evening": 40, rain: 40, "city-rain-street": 25},
    },
    {
        id: "cave-of-pools",
        label: "Cave of pools",
        hint: "Echoing drips deep underwater",
        vols: {"dripping-cave": 45, underwater: 20},
    },
    {
        id: "alpine-dawn",
        label: "Alpine dawn",
        hint: "Mountain gusts, birdsong and a rushing stream",
        vols: {"mountain-gust": 40, birds: 30, stream: 25},
    },
    {
        id: "mothership-meditation",
        label: "Mothership meditation",
        hint: "Nebula drone under an Om chant and singing bowl",
        vols: {"nebula-drone": 40, "om-drone": 30, "singing-bowl": 20},
    },
    /* ── fourteen more one-click REAL blends (every track id verified
       against the 121-channel catalog) ── */
    {
        id: "rainy-study",
        label: "Rainy study",
        hint: "Rain on the window of a quiet library, clock softly ticking",
        vols: {rain: 45, library: 40, "clock-ticking": 20},
    },
    {
        id: "beach-house",
        label: "Beach house",
        hint: "Rolling waves, gulls and a light breeze through the porch",
        vols: {"ocean-waves": 50, seagulls: 30, wind: 15},
    },
    {
        id: "tropical-night",
        label: "Tropical night",
        hint: "Dense jungle hum with frogs and crickets after dark",
        vols: {jungle: 45, frogs: 25, crickets: 20},
    },
    {
        id: "cabin-retreat",
        label: "Cabin retreat",
        hint: "A fireplace deep in the woods beside a stream",
        vols: {fireplace: 50, forest: 30, stream: 25},
    },
    {
        id: "desert-dusk",
        label: "Desert dusk",
        hint: "Warm desert wind as crickets and an owl take over the night",
        vols: {"desert-wind": 45, crickets: 25, "owl-hoots": 15},
    },
    {
        id: "arctic-outpost",
        label: "Arctic outpost",
        hint: "Blizzard against the walls, wind and distant wolf howls",
        vols: {blizzard: 50, wind: 30, "wolf-howls": 20},
    },
    {
        id: "temple-garden",
        label: "Temple garden",
        hint: "A monastery courtyard with bells and morning birdsong",
        vols: {"monastery-courtyard": 40, "temple-bells": 25, birds: 20},
    },
    {
        id: "late-night-diner",
        label: "Late-night diner",
        hint: "Kitchen clatter over the hum of a city that never sleeps",
        vols: {"restaurant-kitchen": 40, "city-night": 30, "traffic-hum": 20},
    },
    {
        id: "deep-sea-station",
        label: "Deep-sea station",
        hint: "Underwater pressure hum with a slow sonar heartbeat",
        vols: {underwater: 45, "electrical-hum": 20, heartbeat: 10},
    },
    {
        id: "starship-bridge",
        label: "Starship bridge",
        hint: "Warp idle, shuttle-cabin rumble and comms chatter",
        vols: {"warp-idle": 40, "shuttle-cabin": 30, "comms-beeps": 25},
    },
    {
        id: "morning-jungle",
        label: "Morning jungle",
        hint: "Waking birds over the jungle and a distant waterfall",
        vols: {birds: 35, jungle: 40, waterfall: 25},
    },
    {
        id: "balcony-rain",
        label: "City balcony rain",
        hint: "Rain drifting over a wet street far below",
        vols: {rain: 45, "city-rain-street": 35, "traffic-hum": 20},
    },
    {
        id: "lofi-study-room",
        label: "Lo-fi study room",
        hint: "A slow lo-fi beat with vinyl crackle in a quiet library",
        vols: {"lo-fi-beat": 45, library: 30, "vinyl-crackle": 25},
    },
    {
        id: "fireflies-field",
        label: "Fireflies field",
        hint: "A night field of crickets under gentle wind chimes",
        vols: {"night-field": 40, crickets: 25, "wind-chimes": 20},
    },
];

const CATEGORY_ICONS: Record<AmbientCategoryId, React.ReactNode> = {
    "Rain & Water": <CloudRain className="size-3.5 text-icon-info"/>,
    "Fire & Air": <Flame className="size-3.5 text-orange-500"/>,
    Nature: <Trees className="size-3.5 text-emerald-500"/>,
    Places: <Coffee className="size-3.5 text-amber-600 dark:text-amber-400"/>,
    "Urban & Machines": <Factory className="size-3.5 text-slate-500 dark:text-slate-400"/>,
    "Noise & Tones": <AudioWaveform className="size-3.5 text-violet-500"/>,
    "Space & Sci-Fi": <Rocket className="size-3.5 text-icon-ai"/>,
    "Rhythmic & Tonal": <Music4 className="size-3.5 text-pink-500"/>,
};

const MIXER_POS_KEY = `${STORAGE_PREFIX}.ambient-mixer-pos`;
/** Persisted dragged size of the mixer panel (w/h in px). */
const MIXER_SIZE_KEY = `${STORAGE_PREFIX}.ambient-mixer-size`;

function clampNum(v: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, v));
}

/* ================================================================== */
/*  Sound-wave strip — a live visualization of the REAL mix             */
/* ================================================================== */

/** The ten drawing styles, each visually distinct (persisted choice). */
const WAVE_STYLES = [
    "bars",
    "wave",
    "mirror",
    "bubbles",
    "radar",
    "ribbon",
    "dots",
    "tunnel",
    "sunburst",
    "equalizer-mirror",
] as const;
type WaveStyle = (typeof WAVE_STYLES)[number];

/** Dropdown labels, kept beside the ids so the Select stays dumb. */
const WAVE_STYLE_LABELS: Record<WaveStyle, string> = {
    bars: "Bars",
    wave: "Wave",
    mirror: "Mirror",
    bubbles: "Bubbles",
    radar: "Radar",
    ribbon: "Ribbon",
    dots: "Dots",
    tunnel: "Tunnel",
    sunburst: "Sunburst",
    "equalizer-mirror": "Equalizer mirror",
};

const WAVE_STYLE_KEY = `${STORAGE_PREFIX}.ambient-wave-style`;
const WAVE_MINIMIZED_KEY = `${STORAGE_PREFIX}.ambient-mixer-minimized`;

/** RMS (in byte units, 128 = silence center) below which the mix counts
 *  as flat and the strip falls back to its idle animation. */
const WAVE_SILENCE_RMS = 0.5;

/** The frame budget — 30 fps reads plenty smooth for a wave and keeps
 *  the loop cheap (an oscilloscope does not need 120 Hz redraws). */
const WAVE_FRAME_MS = 1000 / 30;

/** Read + validate the persisted wave style (anything unknown or a
 *  corrupted value falls back to the classic oscilloscope line). */
function loadWaveStyle(): WaveStyle {
    try {
        const raw = window.localStorage.getItem(WAVE_STYLE_KEY);
        if (raw && (WAVE_STYLES as readonly string[]).includes(raw)) {
            return raw as WaveStyle;
        }
    } catch { /* storage blocked — default below */
    }
    return "wave";
}

/** Root-mean-square deviation from the 128 silence center, in byte
 *  units, over one slice of the waveform. */
function waveBandRms(data: Uint8Array, from: number, to: number): number {
    let sum = 0;
    for (let i = from; i < to; i++) {
        const dev = data[i] - 128;
        sum += dev * dev;
    }
    return to > from ? Math.sqrt(sum / (to - from)) : 0;
}

/** Gentle synthetic samples — the idle animation shown when the engine
 *  is off or the mix is silent, so the strip never looks frozen: a slow
 *  traveling sine pair under a center-weighted envelope. */
function fillIdleSamples(out: Uint8Array, t: number): void {
    const n = out.length;
    const phase = t / 1500;
    for (let i = 0; i < n; i++) {
        const p = i / n;
        const envelope = 0.3 + 0.7 * Math.sin(p * Math.PI);
        const v =
            Math.sin(p * Math.PI * 4 + phase) * 0.6 +
            Math.sin(p * Math.PI * 9 - phase * 0.7) * 0.28;
        out[i] = 128 + v * envelope * 13;
    }
}

/** One rising circle (the Bubbles style's particle). */
interface WaveBubble {
    x: number;
    y: number;
    r: number;
    speed: number;
    life: number;
}

/** Mutable drawing state that survives across frames. */
interface WaveRenderState {
    bubbles: WaveBubble[];
    sweep: number;
    /** Tunnel rings' progress from the center (0) to the rim (1). */
    rings: number[];
}

/** Bars — an equalizer-style column field: the waveform is cut into
 *  bands and each band's RMS deviation becomes that bar's height. */
function drawWaveBars(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    _render: WaveRenderState
): void {
    const bars = 56;
    const gap = 2;
    const bandSize = Math.floor(data.length / bars);
    const barWidth = w / bars;
    g.fillStyle = accent;
    for (let b = 0; b < bars; b++) {
        const from = b * bandSize;
        const rms = waveBandRms(data, from, Math.min(from + bandSize, data.length));
        const level = Math.min(1, rms / 40);
        const barHeight = Math.max(2, level * (h - 6));
        g.globalAlpha = 0.35 + 0.65 * level;
        g.fillRect(b * barWidth + gap / 2, h - 3 - barHeight, Math.max(1, barWidth - gap), barHeight);
    }
    g.globalAlpha = 1;
}

/** Wave — the classic scrolling oscilloscope line. */
function drawWaveLine(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    _render: WaveRenderState
): void {
    const n = data.length;
    const step = 2;
    g.strokeStyle = accent;
    g.lineWidth = 2;
    g.lineJoin = "round";
    g.beginPath();
    for (let i = 0; i < n; i += step) {
        const x = (i / (n - 1)) * w;
        const y = h / 2 + ((data[i] - 128) / 128) * (h / 2 - 4);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
    }
    g.stroke();
}

/** Mirror — the waveform and its vertical mirror around the center,
 *  filled as one symmetric ribbon that breathes with the sound. */
function drawWaveMirror(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    _render: WaveRenderState
): void {
    const n = data.length;
    const step = 2;
    const amp = (h / 2 - 4) / 128;
    g.beginPath();
    // Upper edge: the deviation shrinks the ribbon toward the center.
    for (let i = 0; i < n; i += step) {
        const x = (i / (n - 1)) * w;
        const y = h / 2 - (data[i] - 128) * amp;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
    }
    // Lower edge: the mirrored counterpart, walked back to close the shape.
    for (let i = n - 1; i >= 0; i -= step) {
        const x = (i / (n - 1)) * w;
        const y = h / 2 + (data[i] - 128) * amp;
        g.lineTo(x, y);
    }
    g.closePath();
    g.fillStyle = accent;
    g.globalAlpha = 0.25;
    g.fill();
    g.globalAlpha = 0.9;
    g.strokeStyle = accent;
    g.lineWidth = 1.5;
    g.stroke();
    g.globalAlpha = 1;
}

/** Bubbles — amplitude-blown circles rising through the strip: a louder
 *  mix spawns more and bigger bubbles that drift up and fade. */
function drawWaveBubbles(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    render: WaveRenderState
): void {
    const level = Math.min(1, waveBandRms(data, 0, data.length) / 36);
    // Spawn — capped so the loop stays cheap even at full blast.
    if (render.bubbles.length < 48 && Math.random() < 0.2 + level * 0.8) {
        render.bubbles.push({
            x: 2 + Math.random() * Math.max(1, w - 4),
            y: h + 4,
            r: 1.5 + level * (h / 5) + Math.random() * 2.5,
            speed: 0.35 + level * 1.4 + Math.random() * 0.5,
            life: 1,
        });
    }
    g.fillStyle = accent;
    for (const bubble of render.bubbles) {
        bubble.y -= bubble.speed;
        bubble.life -= 0.007;
        g.globalAlpha = Math.max(0, bubble.life) * 0.55;
        g.beginPath();
        g.arc(bubble.x, bubble.y, Math.max(0.5, bubble.r), 0, Math.PI * 2);
        g.fill();
    }
    g.globalAlpha = 1;
    render.bubbles = render.bubbles.filter((b) => b.life > 0 && b.y + b.r > -2);
}

/** Radar — the waveform wrapped around a dial, swept by a rotating beam
 *  with a fading tail; each sample's deviation pushes the radius out. */
function drawWaveRadar(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    render: WaveRenderState
): void {
    const cx = w / 2;
    const cy = h / 2;
    const base = Math.min(w, h) / 2 - 6;
    // Faint range rings frame the dial.
    g.strokeStyle = accent;
    g.lineWidth = 1;
    g.globalAlpha = 0.15;
    for (const scale of [0.55, 1]) {
        g.beginPath();
        g.arc(cx, cy, base * scale, 0, Math.PI * 2);
        g.stroke();
    }
    g.globalAlpha = 1;
    // The signal loop, rotating with the sweep.
    const n = data.length;
    const step = 8;
    g.beginPath();
    for (let i = 0; i < n; i += step) {
        const angle = (i / n) * Math.PI * 2 + render.sweep;
        const dev = (data[i] - 128) / 128;
        const r = base * (0.55 + dev * 0.4);
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
    }
    g.closePath();
    g.lineWidth = 1.5;
    g.stroke();
    // The sweep beam plus its fading tail (one revolution ≈ 10 s).
    render.sweep = (render.sweep + 0.02) % (Math.PI * 2);
    g.lineWidth = 1.5;
    for (let k = 0; k < 20; k++) {
        const angle = render.sweep - k * 0.04;
        g.globalAlpha = 0.5 * (1 - k / 20);
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(angle) * base, cy + Math.sin(angle) * base);
        g.stroke();
    }
    g.globalAlpha = 1;
}

/** Ribbon — the waveform smoothed into a silk band: a moving-average
 *  curve is filled against a parallel copy of itself shifted down, so
 *  the strip sways and breathes instead of buzzing. */
function drawWaveRibbon(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    _render: WaveRenderState
): void {
    const n = data.length;
    const step = 16;
    if (n < step * 2) return;
    const amp = (h / 2 - 5) / 128;
    const thickness = Math.max(4, h * 0.22);
    // Smoothed sample points — one averaged deviation per stride.
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < n; i += step) {
        const to = Math.min(i + step, n);
        let sum = 0;
        for (let k = i; k < to; k++) sum += data[k] - 128;
        pts.push([(i / (n - 1)) * w, h / 2 + (sum / (to - i)) * amp]);
    }
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    // Midpoint quadratics keep the upper edge silky instead of jagged.
    for (let i = 1; i < pts.length; i++) {
        const [px, py] = pts[i - 1];
        const [x, y] = pts[i];
        g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
    }
    g.lineTo(w, pts[pts.length - 1][1]);
    // The lower edge walks the same points back, translated down.
    for (let i = pts.length - 1; i >= 0; i--) {
        g.lineTo(pts[i][0], pts[i][1] + thickness);
    }
    g.closePath();
    g.fillStyle = accent;
    g.globalAlpha = 0.28;
    g.fill();
    g.globalAlpha = 0.85;
    g.strokeStyle = accent;
    g.lineWidth = 1.5;
    g.stroke();
    g.globalAlpha = 1;
}

/** Dots — the waveform as a bead string: each slice's mean deviation
 *  places a dot off the center line and its RMS sizes it, so the mix
 *  reads as scattered beads that swell as it gets loud. */
function drawWaveDots(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    _render: WaveRenderState
): void {
    const dots = 48;
    const stride = Math.max(1, Math.floor(data.length / dots));
    const amp = (h / 2 - 5) / 128;
    g.fillStyle = accent;
    for (let d = 0; d < dots; d++) {
        const from = d * stride;
        const to = Math.min(from + stride, data.length);
        if (to <= from) continue;
        const level = Math.min(1, waveBandRms(data, from, to) / 40);
        let sum = 0;
        for (let i = from; i < to; i++) sum += data[i] - 128;
        const x = ((d + 0.5) / dots) * w;
        const y = h / 2 + (sum / (to - from)) * amp;
        g.globalAlpha = 0.3 + 0.7 * level;
        g.beginPath();
        g.arc(x, y, 1 + level * 3.5, 0, Math.PI * 2);
        g.fill();
    }
    g.globalAlpha = 1;
}

/** Tunnel — rings born at the core and receding toward the rim, each
 *  ring warped by the waveform so the passage pulses with the mix; a
 *  louder mix pushes the rings outward faster. */
function drawWaveTunnel(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    render: WaveRenderState
): void {
    const cx = w / 2;
    const cy = h / 2;
    const rx = Math.max(2, w / 2 - 2);
    const ry = Math.max(2, h / 2 - 2);
    const level = Math.min(1, waveBandRms(data, 0, data.length) / 36);
    // A fresh ring is born once the newest one has cleared the core.
    const newest = render.rings.length > 0 ? render.rings[render.rings.length - 1] : 1;
    if (render.rings.length < 14 && newest > 0.12) {
        render.rings.push(0.02);
    }
    const segments = 24;
    const segIdx = Math.max(1, Math.floor(data.length / segments));
    g.strokeStyle = accent;
    g.lineWidth = 1.5;
    for (const ring of render.rings) {
        // Alpha ramps in at the core and fades near the rim.
        g.globalAlpha = 0.15 + Math.sin(ring * Math.PI) * 0.6;
        g.beginPath();
        for (let s = 0; s <= segments; s++) {
            const angle = (s / segments) * Math.PI * 2;
            const dev = (data[(s * segIdx) % data.length] - 128) / 128;
            const wobble = 1 + dev * 0.3;
            const x = cx + Math.cos(angle) * ring * rx * wobble;
            const y = cy + Math.sin(angle) * ring * ry * wobble;
            if (s === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
        }
        g.closePath();
        g.stroke();
    }
    g.globalAlpha = 1;
    // Advance the rings, then retire the ones that reached the rim.
    for (let i = 0; i < render.rings.length; i++) {
        render.rings[i] += 0.006 + level * 0.012;
    }
    render.rings = render.rings.filter((p) => p < 1);
}

/** Sunburst — rays shooting from a small core: the waveform is cut
 *  into sectors, each sector's RMS becomes its ray's length, and the
 *  whole burst rotates slowly so it appears to shimmer. */
function drawWaveSunburst(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    render: WaveRenderState
): void {
    const cx = w / 2;
    const cy = h / 2;
    const rays = 36;
    const maxX = Math.max(4, w / 2 - 3);
    const maxY = Math.max(4, h / 2 - 3);
    const innerX = maxX * 0.14;
    const innerY = maxY * 0.14;
    const stride = Math.max(1, Math.floor(data.length / rays));
    g.strokeStyle = accent;
    g.lineWidth = 1.5;
    g.lineCap = "round";
    for (let r = 0; r < rays; r++) {
        const from = r * stride;
        const level = Math.min(1, waveBandRms(data, from, Math.min(from + stride, data.length)) / 40);
        const angle = (r / rays) * Math.PI * 2 + render.sweep;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const outX = innerX + level * (maxX - innerX);
        const outY = innerY + level * (maxY - innerY);
        g.globalAlpha = 0.25 + 0.75 * level;
        g.beginPath();
        g.moveTo(cx + cos * innerX, cy + sin * innerY);
        g.lineTo(cx + cos * outX, cy + sin * outY);
        g.stroke();
    }
    // The bright core the rays spring from.
    g.globalAlpha = 0.9;
    g.fillStyle = accent;
    g.beginPath();
    g.arc(cx, cy, Math.max(1.5, Math.min(innerX, innerY) * 0.5), 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    // Restore the shared context's default cap for the other drawers.
    g.lineCap = "butt";
    render.sweep = (render.sweep + 0.004) % (Math.PI * 2);
}

/** Equalizer mirror — the Bars style folded around the center line:
 *  every column grows up AND down from the middle, one symmetric
 *  pulse per band. */
function drawWaveEqualizerMirror(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    _render: WaveRenderState
): void {
    const bars = 56;
    const gap = 2;
    const bandSize = Math.floor(data.length / bars);
    const barWidth = w / bars;
    g.fillStyle = accent;
    for (let b = 0; b < bars; b++) {
        const from = b * bandSize;
        const rms = waveBandRms(data, from, Math.min(from + bandSize, data.length));
        const level = Math.min(1, rms / 40);
        const half = Math.max(1, (level * (h - 6)) / 2);
        g.globalAlpha = 0.35 + 0.65 * level;
        g.fillRect(b * barWidth + gap / 2, h / 2 - half, Math.max(1, barWidth - gap), half * 2);
    }
    g.globalAlpha = 1;
}

/** Style id → drawing function (every drawer shares one signature). */
const WAVE_DRAWERS: Record<WaveStyle, (
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    data: Uint8Array,
    accent: string,
    render: WaveRenderState
) => void> = {
    bars: drawWaveBars,
    wave: drawWaveLine,
    mirror: drawWaveMirror,
    bubbles: drawWaveBubbles,
    radar: drawWaveRadar,
    ribbon: drawWaveRibbon,
    dots: drawWaveDots,
    tunnel: drawWaveTunnel,
    sunburst: drawWaveSunburst,
    "equalizer-mirror": drawWaveEqualizerMirror,
};

/**
 * The live wave canvas — one <canvas> fed by the engine's analyser tap
 * (getByteTimeDomainData), redrawn at ~30 fps.
 *
 * • REAL audio, not fake data: the analyser hangs off the master gain,
 *   so every track in the mix shapes the wave — per-track mixes visibly
 *   change the drawing.
 * • The rAF loop is tied to the PANEL'S OPEN STATE, not to minimized:
 *   a minimized mixer keeps dancing (that is the whole point of the
 *   compact wave bar) while closing the panel unmounts this component
 *   and cancels the loop.
 * • Theme awareness is read live from the canvas's own computed color
 *   (the text-emerald-500 class below) every frame, so a light/dark
 *   switch recolors the next frame with zero React churn.
 * • Engine off, analyser null or a silent (flat) mix → the gentle idle
 *   animation takes over so the strip never looks frozen.
 */
function AmbientWaveCanvas({style}: {style: WaveStyle}) {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const g = canvas.getContext("2d");
        if (!g) return;

        const data = new Uint8Array(2048);
        const render: WaveRenderState = {bubbles: [], sweep: 0, rings: []};
        let raf = 0;
        let stopped = false;
        let lastFrame = 0;
        let cssW = 0;
        let cssH = 0;

        // Match the device pixels (crisp lines) and track size changes —
        // the canvas width follows the panel, the DPR follows the screen.
        const resize = () => {
            const dpr = window.devicePixelRatio || 1;
            const rect = canvas.getBoundingClientRect();
            cssW = rect.width;
            cssH = rect.height;
            const width = Math.max(1, Math.round(cssW * dpr));
            const height = Math.max(1, Math.round(cssH * dpr));
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
            }
            // Setting width/height resets the transform — re-apply so
            // every drawer can keep thinking in CSS pixels.
            g.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        resize();
        // The observer reference the unmount cleanup disconnects — the
        // reduced-motion branch below swaps it (one observer is live at
        // a time: the resizer or the static repainter).
        let activeObserver = new ResizeObserver(resize);
        activeObserver.observe(canvas);

        const frame = (t: number) => {
            if (stopped) return;
            raf = requestAnimationFrame(frame);
            // Throttle to the frame budget (~30 fps).
            if (t - lastFrame < WAVE_FRAME_MS) return;
            lastFrame = t;
            if (cssW < 2 || cssH < 2) return;

            // Read the REAL post-master mix; fall back to the idle
            // animation whenever the engine is off or the mix is flat.
            const analyser = getAmbientAnalyser();
            let live = false;
            if (analyser) {
                analyser.getByteTimeDomainData(data);
                live = waveBandRms(data, 0, data.length) > WAVE_SILENCE_RMS;
            }
            if (!live) fillIdleSamples(data, t);

            g.clearRect(0, 0, cssW, cssH);
            WAVE_DRAWERS[style](g, cssW, cssH, data, getComputedStyle(canvas).color, render);
        };

        /* PREFERS-REDUCED-MOTION — the wave strip is decorative
         * animation; a user who asked the OS for less motion gets ONE
         * static idle trace (repainted on resize) instead of the
         * continuous 30 fps loop. The strip still shows a shape — it
         * just never animates. */
        let reducedMotion = false;
        try {
            reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        } catch {
            /* matchMedia unavailable — animate as usual */
        }
        if (reducedMotion) {
            const paintStatic = () => {
                if (cssW < 2 || cssH < 2) return;
                const analyser = getAmbientAnalyser();
                if (analyser) analyser.getByteTimeDomainData(data);
                else fillIdleSamples(data, 0);
                g.clearRect(0, 0, cssW, cssH);
                WAVE_DRAWERS[style](g, cssW, cssH, data, getComputedStyle(canvas).color, render);
            };
            paintStatic();
            // Swap the resizer observer for the static repainter — ONE
            // live observer reference, so the cleanup below disconnects
            // whichever of the two is active.
            activeObserver.disconnect();
            activeObserver = new ResizeObserver(paintStatic);
            activeObserver.observe(canvas);
        } else {
            raf = requestAnimationFrame(frame);
        }

        return () => {
            stopped = true;
            cancelAnimationFrame(raf);
            activeObserver.disconnect();
        };
    }, [style]);

    return (
        <canvas
            ref={canvasRef}
            role="img"
            aria-label="Live sound wave of the ambient mix"
            title="Live waveform of everything currently playing"
            className="block h-16 w-full text-emerald-500"
        />
    );
}

/**
 * The Ambient Mixer — a FLOATING, DRAGGABLE, NON-MODAL panel.
 *
 * Requirements that shaped this design:
 * • "i need this in a modal — ambient sounds (no timer needed) …
 * selecting multiple of them by going multiple times to the navbar
 * is not a good idea" → one surface holding ALL the tracks
 * (121 after; 36 before).
 * • "when opening the ambient mixer and the deep work is on; i can't
 * move it any more and the focus went to the mixer" → the old
 * RADIX MODAL overlaid the whole screen (the floating focus timer
 * could no longer be dragged) and its focus trap yanked the caret
 * out of the editor. This panel is NON-MODAL: no overlay, no focus
 * trap, nothing behind it is blocked. It moves like the focus
 * timer (drag the header grip), remembers where you dropped it,
 * and closes with its × button or Escape.
 *
 * It drives the SAME shared engine as the Focus menu, the floating
 * widget and Settings → Focus (lib/ambient), so a mix started here
 * keeps playing everywhere — fully independent of any focus timer.
 */
export function AmbientMixerDialog() {
    const {toast} = useToast();
    const [open, setOpen] = React.useState(false);
    const ambient = useAmbientState();
    const groups = React.useMemo(() => ambientTracksByCategory(), []);

    /* ── Minimized mode: header + wave strip only ──────────────────────
     * The compact "wave bar" — everything below the strip folds away,
     * the panel hugs its content and stays draggable, and the wave
     * keeps dancing (the whole point). Persisted so the next open
     * restores the same shape. */
    const [minimized, setMinimized] = React.useState<boolean>(() => {
        try {
            return window.localStorage.getItem(WAVE_MINIMIZED_KEY) === "1";
        } catch {
            return false;
        }
    });
    const toggleMinimized = () => {
        setMinimized((prev) => {
            const next = !prev;
            try {
                window.localStorage.setItem(WAVE_MINIMIZED_KEY, next ? "1" : "0");
            } catch { /* storage — session-only fallback */
            }
            return next;
        });
    };

    /* ── The wave drawing style (validated on load, persisted on pick) ── */
    const [waveStyle, setWaveStyle] = React.useState<WaveStyle>(() => loadWaveStyle());
    const changeWaveStyle = (next: string) => {
        const style = (WAVE_STYLES as readonly string[]).includes(next)
            ? (next as WaveStyle)
            : "wave";
        setWaveStyle(style);
        try {
            window.localStorage.setItem(WAVE_STYLE_KEY, style);
        } catch { /* storage — keep the choice for the session only */
        }
    };

    /* ── Any surface can open the panel via the window event ──────── */
    React.useEffect(() => {
        const onOpen = () => setOpen(true);
        window.addEventListener(AMBIENT_MIXER_EVENT, onOpen);
        return () => window.removeEventListener(AMBIENT_MIXER_EVENT, onOpen);
    }, []);

    /* ── Escape closes (WITHOUT trapping focus anywhere else) ─────── */
    // KEY ORDER NOTE (the clipboard-history guard): a Radix modal (the
    // settings dialog, a workbench…) consumes its own Escape on the
    // DOCUMENT CAPTURE phase — before this window-level listener ever
    // fires — and marks the event defaultPrevented. When that happens
    // the mixer must NOT also dismiss itself: the first Escape closes
    // only the modal, and the mixer survives as the non-modal window
    // underneath. The DOM query is the belt-and-braces fallback for
    // consumers that close without preventDefault (it never matches
    // THIS panel — the mixer carries no data-state attribute).
    React.useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            // A modal open ABOVE the panel already took this Escape.
            if (e.defaultPrevented) return;
            if (document.querySelector('[role="dialog"][data-state="open"]')) return;
            e.stopPropagation();
            setOpen(false);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open]);

    /* ── Dragging (pointer events — mouse + touch + pen) ─────────── */
    const panelRef = React.useRef<HTMLDivElement | null>(null);
    const dragStateRef = React.useRef<{
        pointerId: number;
        offsetX: number;
        offsetY: number;
    } | null>(null);
    // Position lives in a ref + state pair: state for rendering, ref for
    // the move handler (no re-render per pixel).
    const [pos, setPos] = React.useState<{ x: number; y: number } | null>(null);

    // Restore the last position on mount, clamped to today's viewport.
    React.useEffect(() => {
        try {
            const raw = window.localStorage.getItem(MIXER_POS_KEY);
            if (raw) {
                const p = JSON.parse(raw) as { x?: number; y?: number };
                if (typeof p.x === "number" && typeof p.y === "number") {
                    const w = window.innerWidth;
                    const h = window.innerHeight;
                    setPos({
                        x: clampNum(p.x, 8, Math.max(8, w - 120)),
                        y: clampNum(p.y, 8, Math.max(8, h - 80)),
                    });
                }
            }
        } catch { /* corrupted — default position */
        }
    }, []);

    const persistPos = React.useCallback((x: number, y: number) => {
        try {
            window.localStorage.setItem(MIXER_POS_KEY, JSON.stringify({x, y}));
        } catch { /* storage */
        }
    }, []);
    /* ── Default position: dodge the floating focus timer ──────────
     *  Both panels default to the top-right corner; the timer floats
     *  at a HIGHER z-index, so without this the timer would land ON the
     *  mixer's header grip and swallow its drag (the "deep work is on
     *  and I can't move the mixer" trap). When there is no persisted
     *  position yet and the timer is visible nearby, the mixer opens
     *  BELOW it instead. */
    React.useEffect(() => {
        if (!open || pos) return;
        const timer = document.querySelector('[data-tutorial="focus-widget"]');
        if (!(timer instanceof HTMLElement)) return;
        const r = timer.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return; // hidden
        const w = window.innerWidth;
        const width = Math.min(840, w - 32);
        // Overlap test against the mixer's CSS default (top-20 right-4).
        const defaultLeft = w - width - 16;
        const overlaps = r.right > defaultLeft + 40 && r.bottom > 64;
        if (!overlaps) return;
        const next = {
            x: defaultLeft,
            y: Math.min(Math.max(8, r.bottom + 12), Math.max(8, window.innerHeight - 240)),
        };
        setPos(next);
        persistPos(next.x, next.y);
    }, [open, pos, persistPos]);

    // Keep the panel inside the viewport when the window shrinks.
    React.useEffect(() => {
        const onResize = () => {
            setPos((prev) => {
                if (!prev) return prev;
                const w = window.innerWidth;
                const h = window.innerHeight;
                const el = panelRef.current;
                const width = el?.offsetWidth ?? 520;
                const height = el?.offsetHeight ?? 400;
                const next = {
                    x: clampNum(prev.x, 8, Math.max(8, w - width - 8)),
                    y: clampNum(prev.y, 8, Math.max(8, h - height - 8)),
                };
                if (next.x !== prev.x || next.y !== prev.y) persistPos(next.x, next.y);
                return next;
            });
        };
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [persistPos]);

    const onGripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        // Only the header bar drags — switches, sliders, buttons and the
        // close button stay clickable.
        if ((e.target as HTMLElement).closest("button, input, a, [role=\"switch\"]")) return;
        const el = panelRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const base = pos ?? {x: rect.left, y: rect.top};
        dragStateRef.current = {
            pointerId: e.pointerId,
            offsetX: e.clientX - rect.left,
            offsetY: e.clientY - rect.top,
        };
        setPos(base);
        // Capture on the HEADER (the element that owns the move/up
        // handlers below) — capturing on the panel root would retarget
        // every move to the root and the handlers would never fire.
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch { /* capture unsupported — the page-level fallback below */
        }
    };

    const onGripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragStateRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        const el = panelRef.current;
        if (!el) return;
        const width = el.offsetWidth;
        const height = el.offsetHeight;
        const next = {
            x: clampNum(e.clientX - drag.offsetX, 8, Math.max(8, window.innerWidth - width - 8)),
            y: clampNum(e.clientY - drag.offsetY, 8, Math.max(8, window.innerHeight - height - 8)),
        };
        setPos(next);
    };

    const onGripPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragStateRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        dragStateRef.current = null;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch { /* already released */
        }
        setPos((prev) => {
            if (prev) persistPos(prev.x, prev.y);
            return prev;
        });
    };

    const warnIfBlocked = (ok: boolean) => {
        if (!ok) {
            toast({
                title: "Ambient sounds unavailable",
                description: "This browser blocked WebAudio.",
            });
        }
    };

    /* ── Resizing (like the Dependency Manager's resizable dialog) ──
     * Right edge / bottom edge / corner grip with pointer capture;
     * Free mode moves the edges independently, Ratio mode grows
     * width AND height together. The choice follows the app-wide
     * modalResizeMode setting (the corner chip flips it live) and the
     * dragged size persists at praxam.ambient.mixer.size so the
     * mixer reopens where the user left it. */
    const [size, setSize] = React.useState<{ w: number; h: number } | null>(() => {
        try {
            const raw = window.localStorage.getItem(MIXER_SIZE_KEY);
            if (!raw) return null;
            const p = JSON.parse(raw) as { w?: unknown; h?: unknown };
            if (typeof p.w !== "number" || typeof p.h !== "number") return null;
            if (p.w < 360 || p.h < 240) return null;
            return {w: p.w, h: p.h};
        } catch {
            return null;
        }
    });
    const [ratioMode, setRatioMode] = React.useState(false);
    React.useEffect(() => {
        const read = () => setRatioMode(loadSettings().modalResizeMode === "ratio");
        read();
        window.addEventListener("praxam:settings-saved", read);
        return () => window.removeEventListener("praxam:settings-saved", read);
    }, []);
    const persistSize = React.useCallback((w: number, h: number) => {
        try {
            window.localStorage.setItem(MIXER_SIZE_KEY, JSON.stringify({w, h}));
        } catch { /* storage */
        }
    }, []);
    const resizeModeRef = React.useRef<"e" | "s" | "se" | null>(null);
    const resizeStartRef = React.useRef<{ x: number; y: number; w: number; h: number } | null>(null);
    const onResizePointerDown = (mode: "e" | "s" | "se") => (e: React.PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const el = panelRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        // Seed from the RENDERED box so the first drag starts where the
        // panel actually is (content-driven height before any drag).
        const startW = Math.round(rect.width);
        const startH = Math.round(rect.height);
        resizeModeRef.current = mode;
        resizeStartRef.current = {x: e.clientX, y: e.clientY, w: startW, h: startH};
        setSize({w: startW, h: startH});
        try {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch { /* capture unsupported */
        }
    };
    const onResizePointerMove = (e: React.PointerEvent) => {
        const mode = resizeModeRef.current;
        const start = resizeStartRef.current;
        if (!mode || !start) return;
        const minW = 360;
        const minH = 240;
        const maxW = Math.max(minW, Math.round(window.innerWidth * 0.94));
        const maxH = Math.max(minH, Math.round(window.innerHeight * 0.88));
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!ratioMode) {
            // FREE — each edge moves independently.
            const w = Math.max(minW, Math.min(maxW, start.w + dx));
            const h = Math.max(minH, Math.min(maxH, start.h + dy));
            setSize((prev) =>
                mode === "e" ? {w, h: prev?.h ?? h} : mode === "s" ? {w: prev?.w ?? w, h} : {w, h}
            );
            return;
        }
        // RATIO — width and height grow together, keeping the shape.
        const ratio = start.w / start.h || 1;
        let scale: number;
        if (mode === "se") {
            scale = Math.abs(dx) > Math.abs(dy) ? (start.w + dx) / start.w : (start.h + dy) / start.h;
        } else if (mode === "e") {
            scale = (start.w + dx) / start.w;
        } else {
            scale = (start.h + dy) / start.h;
        }
        if (!Number.isFinite(scale) || scale <= 0) return;
        let w = start.w * scale;
        let h = start.h * scale;
        if (w > maxW) {
            w = maxW;
            h = w / ratio;
        }
        if (h > maxH) {
            h = maxH;
            w = h * ratio;
        }
        if (w < minW || h < minH) {
            const lift = Math.max(minW / w, minH / h);
            w = Math.min(maxW, w * lift);
            h = Math.min(maxH, h * lift);
        }
        w = Math.round(w);
        h = Math.round(h);
        setSize((prev) => (w !== prev?.w || h !== prev?.h ? {w, h} : prev));
    };
    const onResizePointerUp = (e: React.PointerEvent) => {
        resizeModeRef.current = null;
        resizeStartRef.current = null;
        try {
            (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        } catch { /* not captured */
        }
        setSize((prev) => {
            if (prev) persistSize(prev.w, prev.h);
            return prev;
        });
    };
    /** Flip Free ⇄ Ratio from the mixer itself — persists app-wide
     * (Settings → Editor → Modal resizing) and broadcasts so every
     * resizable dialog follows. */
    const toggleResizeMode = React.useCallback(() => {
        const next = ratioMode ? "free" : "ratio";
        const settings = loadSettings();
        settings.modalResizeMode = next;
        saveSettings(settings);
        setRatioMode(next === "ratio");
        try {
            window.dispatchEvent(new CustomEvent("praxam:settings-saved"));
        } catch { /* older browsers */
        }
    }, [ratioMode]);

    const handleToggle = () => warnIfBlocked(toggleAmbient());

    const handleTrackVol = (id: string, label: string, v: number) => {
        const ok = setAmbientTrack(id, v);
        warnIfBlocked(ok);
        if (!ok) return;
        if (v > 0) return; // no toast noise while sliding
        toast({title: `${label} muted`});
    };

    const applyPreset = (preset: AmbientPreset) => {
        // Replace the whole blend with the preset's mix.
        for (const [id, v] of Object.entries(ambient.vols)) {
            if (v > 0 && !(id in preset.vols)) setAmbientTrack(id, 0);
        }
        for (const [id, v] of Object.entries(preset.vols)) {
            warnIfBlocked(setAmbientTrack(id, v));
        }
        toast({
            title: `Preset: ${preset.label}`,
            description: `${Object.keys(preset.vols).length} sounds blended.`,
        });
    };

    const activeCount = ambient.activeCount;

    /* ── The ACTIVE blend chip ─────────────────────────────────────
     * The presets are OPTIONS, not a mode: a blend is "selected" only
     * while the live mix still EXACTLY equals its volumes. The match
     * is derived from the current volumes on every render, so the
     * first manual adjustment (slider move, track toggle, mute all)
     * immediately deselects the chip — the user's own mix is never
     * silently kept labeled as a preset, and re-clicking a blend is
     * the only way to re-select one. */
    const activePresetId = React.useMemo(() => {
        const active = Object.entries(ambient.vols).filter(([, v]) => v > 0);
        for (const preset of PRESETS) {
            const presetEntries = Object.entries(preset.vols);
            if (presetEntries.length !== active.length) continue;
            const exactMatch = presetEntries.every(([id, v]) => (ambient.vols[id] ?? 0) === v);
            if (exactMatch) return preset.id;
        }
        return null;
    }, [ambient.vols]);

    if (!open) return null;

    return (
        <div
            ref={panelRef}
            role="dialog"
            aria-label="Ambient mixer"
            data-tutorial="ambient-mixer"
            /* Radix modal mode freezes body (pointer-events:none) and
               would swallow every click on this panel even though it
               renders above the overlay — the floating-utility marker
               + pointer-events-auto keep it alive and let ui/dialog's
               dismissal guard route clicks to US, not to the modal. */
            data-floating-utility
            style={{
                ...(pos ? {left: pos.x, top: pos.y, right: "auto", bottom: "auto"} : undefined),
                /* Resizable (like the Dependency Manager): a dragged
                   size is the authority — width capped at 94vw, height
                   only while not minimized (the compact wave bar sizes
                   to its content). No size yet → the classic content-
                   driven defaults below. */
                ...(size
                    ? {
                        width: `min(${Math.round(size.w)}px, 94vw)`,
                        ...(minimized ? {} : {height: `min(${Math.round(size.h)}px, 88vh)`}),
                    }
                    : undefined),
            }}
            className={cn(
                "pointer-events-auto fixed z-[68] top-20 right-4 select-none rounded-xl border shadow-xl overflow-hidden",
                "bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80",
                // Default width when no dragged size exists yet.
                !size && "w-[min(840px,calc(100vw-2rem))]",
                "flex flex-col",
                // Minimized, the panel hugs the compact wave bar — no
                // forced ceiling so it shrinks to its real height.
                !minimized && !size && "max-h-[82vh]"
            )}
        >
            {/* Header — the grip. The whole bar drags (controls excluded). */}
            <div
                className={cn(
                    "flex items-center gap-1.5 px-2.5 py-1.5 border-b cursor-grab active:cursor-grabbing touch-none",
                )}
                onPointerDown={onGripPointerDown}
                onPointerMove={onGripPointerMove}
                onPointerUp={onGripPointerUp}
                onPointerCancel={onGripPointerUp}
                title="Drag to move — the mixer keeps playing wherever you drop it"
            >
                <GripHorizontal className="size-3.5 text-muted-foreground shrink-0"/>
                <AudioWaveform className="size-4 text-emerald-500 shrink-0"/>
                <span className="text-xs font-semibold shrink-0">Ambient mixer</span>
                <span className="text-[10px] font-normal text-muted-foreground truncate hidden sm:inline">
          {AMBIENT_TRACK_COUNT} sounds · no timer needed
        </span>
                {activeCount > 0 && (
                    <span
                        className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
            {activeCount} in mix
          </span>
                )}
                {/* Minimize → the compact wave bar (maximize restores). */}
                <Button
                    variant="ghost"
                    size="icon"
                    className="size-6 shrink-0 ml-auto"
                    onClick={toggleMinimized}
                    aria-label={minimized ? "Restore the full mixer" : "Minimize to the wave bar"}
                    title={minimized ? "Restore the full mixer" : "Minimize to the wave bar — the wave keeps dancing"}
                >
                    {minimized ? <ChevronsUp className="size-3.5"/> : <ChevronsDown className="size-3.5"/>}
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    className="size-6 shrink-0"
                    onClick={() => setOpen(false)}
                    aria-label="Close the ambient mixer"
                    title="Close the mixer (it keeps playing — reopen any time)"
                >
                    <X className="size-3.5"/>
                </Button>
            </div>

            {/* ── Master controls ─────────────────────────────────── */}
            {/* Folded away while minimized — the wave bar carries no
                controls; only the header + the wave strip survive. */}
            {!minimized && (
            <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-muted/30 px-3 py-2">
                <div className="flex items-center gap-2">
                    <Power
                        className={cn(
                            "size-4 shrink-0",
                            ambient.on ? "text-emerald-500" : "text-muted-foreground"
                        )}
                    />
                    <Switch
                        checked={ambient.on}
                        onCheckedChange={handleToggle}
                        aria-label="Ambient sounds master switch"
                        title={ambient.on ? "Stop the whole mix" : "Start the mix with the current selection"}
                    />
                    <span className="text-xs font-medium">
            {ambient.on ? "Playing" : "Paused"}
          </span>
                </div>
                <div className="flex items-center gap-2 flex-1 min-w-44">
                    <Volume2 className="size-4 text-muted-foreground shrink-0"/>
                    <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={ambient.master}
                        onChange={(e) => setAmbientMaster(Number(e.target.value))}
                        className="flex-1 h-1.5 rounded-full appearance-none bg-muted-foreground/25 accent-emerald-500 cursor-pointer"
                        aria-label="Ambient master volume"
                        title="Overall loudness of the whole mix"
                    />
                    <span className="w-8 text-right text-[10px] tabular-nums text-muted-foreground">
            {ambient.master}%
          </span>
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => {
                        clearAmbientTracks();
                        toast({title: "All sounds muted", description: "The selection and volumes were cleared."});
                    }}
                    disabled={activeCount === 0}
                    title="Remove every sound from the mix (the master switch and volume stay)"
                >
                    <Eraser className="size-3.5"/>
                    Mute all
                </Button>
            </div>
            )}

            {/* ── Live sound-wave strip ───────────────────────
                The REAL mix, drawn from the engine's analyser tap.
                It is the one section that survives minimizing — the
                compact wave bar IS the minimized mixer. */}
            <div className={cn("shrink-0 bg-muted/20 px-3 py-2", !minimized && "border-b")}>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <Waves className="size-3"/>
                        Sound wave
                        <span className="font-normal normal-case tracking-normal">
                            live from the mix
                        </span>
                    </p>
                    <Select value={waveStyle} onValueChange={changeWaveStyle}>
                        <SelectTrigger
                            size="sm"
                            className="h-7 w-32 px-2 text-xs"
                            aria-label="Wave style"
                            title="How the live sound wave is drawn"
                        >
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent className="z-[80]">
                            {WAVE_STYLES.map((style) => (
                                <SelectItem key={style} value={style} className="py-1 text-xs">
                                    {WAVE_STYLE_LABELS[style]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <AmbientWaveCanvas style={waveStyle}/>
            </div>

            {/* ── One-click presets ───────────────────────────────── */}
            {/* The blend list grew to 38 scenes — fixed wrapping rows
                (the old flex-wrap block) pushed the track mixer off the
                panel and made the whole thing too long. The chips now
                live in their OWN inner vertical scroller (roughly five
                rows visible, the rest scroll) so the presets never eat
                more than a fixed slice of the panel height. */}
            {!minimized && (
            <div className="shrink-0 px-3 pt-2.5 pb-2">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Wand2 className="size-3"/>
                    One-click blends
                    <span className="font-normal normal-case tracking-normal">
                        {PRESETS.length} ready scenes
                    </span>
                </p>
                <div
                    className="max-h-[11.5rem] overflow-y-auto overflow-x-hidden overscroll-contain pr-0.5"
                    role="group"
                    aria-label="One-click ambient blends (scroll for more)"
                >
                    <div className="flex flex-wrap gap-1.5">
                        {PRESETS.map((p) => (
                            <Button
                                key={p.id}
                                variant={activePresetId === p.id ? "default" : "outline"}
                                size="sm"
                                className={cn(
                                    "h-8 px-2.5 text-xs",
                                    activePresetId === p.id && "font-medium"
                                )}
                                onClick={() => applyPreset(p)}
                                aria-pressed={activePresetId === p.id}
                                title={
                                    activePresetId === p.id
                                        ? `${p.hint} — currently applied (any manual adjustment deselects it)`
                                        : `${p.hint} — applies this blend as a starting point`
                                }
                            >
                                {p.label}
                            </Button>
                        ))}
                    </div>
                </div>
            </div>
            )}

            {/* ── The full-track mixer body ────────────────────────── */}
            {!minimized && (
            /* @container turns this scroller into the query container for
               the track grid below, so the column count follows the
               PANEL's own width (a dialog dragged to 360 px drops to one
               column) instead of the viewport's media breakpoints.
               overflow-x-hidden is the hard guarantee that no sideways
               scrollbar can ever appear — rows re-flow and grow taller
               instead of spilling out. */
            <div className="@container flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-2.5 space-y-2.5">
                {groups.map((group) => {
                    const inGroup = group.tracks.filter((t) => (ambient.vols[t.id] ?? 0) > 0).length;
                    return (
                        <section key={group.category}>
                            <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                {CATEGORY_ICONS[group.category]}
                                {group.category}
                                <span className="font-normal normal-case">
                  {inGroup}/{group.tracks.length} on
                </span>
                            </p>
                            {/* Container-query columns: 1 → 2 at 460 px → 3 at
                                660 px of the panel's own content width. */}
                            <div className="grid grid-cols-1 @min-[460px]:grid-cols-2 @min-[660px]:grid-cols-3 gap-x-4">
                                {group.tracks.map((t) => {
                                    const vol = ambient.vols[t.id] ?? 0;
                                    const active = vol > 0;
                                    return (
                                        <div key={t.id} className="flex items-center gap-2 py-1">
                                            <button
                                                type="button"
                                                onClick={() => handleTrackVol(t.id, t.label, active ? 0 : AMBIENT_DEFAULT_TRACK_VOL)}
                                                className={cn(
                                                    "size-6 shrink-0 rounded flex items-center justify-center transition-colors",
                                                    active
                                                        ? "text-emerald-500 hover:bg-emerald-500/10"
                                                        : "text-muted-foreground/60 hover:bg-foreground/5"
                                                )}
                                                aria-pressed={active}
                                                aria-label={`${active ? "Mute" : "Play"} ${t.label}`}
                                                title={t.hint}
                                            >
                                                {active ? <Volume2 className="size-3.5"/> :
                                                    <VolumeX className="size-3.5"/>}
                                            </button>
                                            <span
                                                className={cn(
                                                    "text-xs flex-1 min-w-0 truncate",
                                                    active ? "font-medium text-foreground" : "text-muted-foreground"
                                                )}
                                                title={t.hint}
                                            >
                        {t.label}
                      </span>
                                            <input
                                                type="range"
                                                min={0}
                                                max={100}
                                                step={1}
                                                value={vol}
                                                onChange={(e) => handleTrackVol(t.id, t.label, Number(e.target.value))}
                                                className="flex-1 min-w-12 max-w-28 h-1.5 rounded-full appearance-none bg-muted-foreground/25 accent-emerald-500 cursor-pointer"
                                                aria-label={`${t.label} volume`}
                                                title={active ? `${t.label} volume — ${vol}%` : `Set ${t.label}'s volume — any value above zero enables the sound`}
                                            />
                                            <span
                                                className="w-7 text-right text-[9px] tabular-nums text-muted-foreground shrink-0">
                        {vol}%
                      </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    );
                })}
            </div>
            )}

            {!minimized && (
            <p className="shrink-0 border-t px-3 py-1.5 text-[10px] leading-snug text-muted-foreground">
                {AMBIENT_TRACK_COUNT} sounds synthesized locally with WebAudio — works offline, and every
                track loops cleanly (no start/stop seams). The mix runs with or without a focus timer
                and survives reloads. Drag the header to move the mixer; the editor and the focus timer
                stay fully usable while it is open.
            </p>
            )}

            {/* ── RESIZE GRIPS (like the Dependency Manager's resizable
                dialog): right edge, bottom edge, corner grip + the
                Free ⇄ 1:1 ratio chip. Ratio mode follows the shared
                modalResizeMode setting so every resizable surface stays
                in sync. */}
            <div
                role="separator"
                aria-label={ratioMode ? "Resize width and height in ratio" : "Resize width"}
                onPointerDown={onResizePointerDown("e")}
                onPointerMove={onResizePointerMove}
                onPointerUp={onResizePointerUp}
                onPointerCancel={onResizePointerUp}
                className="absolute top-3 bottom-5 right-0 w-1.5 cursor-ew-resize touch-none z-10 bg-transparent hover:bg-emerald-500/50 transition-colors"
            />
            <div
                role="separator"
                aria-label={ratioMode ? "Resize height and width in ratio" : "Resize height"}
                onPointerDown={onResizePointerDown("s")}
                onPointerMove={onResizePointerMove}
                onPointerUp={onResizePointerUp}
                onPointerCancel={onResizePointerUp}
                className="absolute left-3 right-5 bottom-0 h-1.5 cursor-ns-resize touch-none z-10 bg-transparent hover:bg-emerald-500/50 transition-colors"
            />
            <div
                role="separator"
                aria-label={ratioMode ? "Resize width and height in ratio" : "Resize width and height"}
                title={ratioMode
                    ? "Drag to resize — keeps the panel's aspect ratio (Settings → Editor → Modal resizing)"
                    : "Drag to resize (free) — switch to Ratio mode with the chip below or Settings → Editor → Modal resizing"}
                onPointerDown={onResizePointerDown("se")}
                onPointerMove={onResizePointerMove}
                onPointerUp={onResizePointerUp}
                onPointerCancel={onResizePointerUp}
                className={cn(
                    "absolute bottom-0 right-0 size-4 touch-none z-10",
                    ratioMode ? "cursor-alias" : "cursor-nwse-resize"
                )}
            >
                <svg viewBox="0 0 16 16" className="size-4 text-muted-foreground/70" aria-hidden="true">
                    <path d="M14 6 6 14M14 10l-4 4M14 12l-2 2" stroke="currentColor" strokeWidth="1.5"
                          strokeLinecap="round" fill="none"/>
                </svg>
            </div>
            {/* Free ⇄ 1:1 ratio quick toggle — sits a touch above the
                bottom edge (mt from the corner) so it never overlaps the
                corner grip; flips the app-wide modal resize mode. */}
            <button
                type="button"
                onClick={toggleResizeMode}
                aria-pressed={ratioMode}
                title={
                    ratioMode
                        ? "Ratio resizing is ON — drags grow width AND height together. Click for Free (independent edges). Also in Settings → Editor → Modal resizing."
                        : "Free resizing is ON — edges move independently. Click for 1:1 Ratio (proportional growth). Also in Settings → Editor → Modal resizing."
                }
                className="absolute bottom-1.5 right-5 z-10 rounded border border-border/70 bg-muted/60 px-1 py-px text-[9px] font-semibold leading-tight text-muted-foreground opacity-80 transition-opacity hover:opacity-100 hover:bg-muted focus-visible:opacity-100"
            >
                {ratioMode ? "1:1 ratio" : "free"}
            </button>
        </div>
    );
}
