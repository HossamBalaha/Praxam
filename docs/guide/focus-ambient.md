# Focus & Ambient

```{admonition} TL;DR
The complete catalog of the focus timer and the ambient mixer: every setting of both, all 121 synthesized ambient sounds (grouped by their 8 categories), all 38 one-click blends with exactly what each mixes, and all 10 wave styles. Everything is synthesized locally with Web Audio — no audio files, no downloads, works offline. Open the mixer from the Focus menu, the focus timer's settings, or Settings ▸ Focus.
```


```{figure} /_static/ambient-categories.png
:alt: A horizontal bar chart of the ambient sounds per category.
:width: 100%

The 121 generated ambient sounds by category, counted from the `TRACKS` array in `src/lib/ambient.ts`.
```

## The focus timer

A floating, draggable Pomodoro-style timer with presets, session stats and its own settings (Settings ▸ Focus):
**Pomodoro 25/5**, the **52/17 rule**, **Deep work 90**, or **Custom**; focus and short-break lengths (1–240 / 1–60
minutes); a daily focus goal with a gentle chime + toast the first time the goal is reached; auto-chain (the next phase
starts on its own); chime and toast on every phase end; the countdown mirrored into the browser tab title; ring or bar
presentation; a compact widget; and **zen mode** — while a focus block runs, the sidebar, bottom panel and AI chat hide
themselves, and everything returns when the phase ends. Session statistics (per-day focus minutes) live under Focus ▸
Study Statistics….

The timer is independent of ambient sound; the opt-in "Start ambient sounds with focus sessions" switch is the only
coupling (beginning a focus block turns the ambient mix on).

## The ambient mixer

Open it three ways: **Focus ▸ Ambient Sounds ▸ Ambient Mixer…**, the floating timer's settings ("Open ambient mixer…"),
or Settings ▸ Focus. The panel is floating and non-modal — draggable by its header grip, **resizable** from the right
edge, bottom edge or corner grip (with the Free ⇄ 1:1 ratio chip, like every resizable dialog; position and size
persist), minimizable to the compact wave bar, and closable with Esc (a modal above it consumes its own Escape first).

Controls: the master power + master volume (0–100, a perceptual curve), **Mute all**, the live sound-wave canvas with
its wave-style picker, the 38 one-click blends, and the per-track body — 8 category sections in a responsive grid (1 →
2 → 3 columns by panel width), each track with a mute/play button (tooltip = the track's hint), a 0–100 volume slider
(any value above zero enables the sound on the spot, no pre-toggling) and a % readout. Any manual adjustment deselects a
blend that no longer matches.

Synthesis is pure Web Audio: cached noise beds (white / pink / brown) with crossfaded loop seams, each source starting
at a random offset with a randomized playback rate so loops never repeat in lockstep; biquad filter chains, slow LFOs,
oscillator drones, one-shot tones with exponential decays, filtered bursts, and a jittered event scheduler on the audio
clock (1.25 s lookahead) so background-tab throttling can never starve the crackles and chirps. Tracks build lazily when
their volume is above zero and dispose at zero — CPU scales with the mix, not the catalog. The mix survives reloads
(localStorage) and re-arms after the first user gesture (browser autoplay policy).

```{note}
121 sounds, 38 blends, 10 wave styles — all listed below, completely. The counts are pinned by unit tests against the catalog itself.
```

## All 121 sounds, by category

### Rain & Water (16)

| #  | Sound               | What it is                                                   |
|----|---------------------|--------------------------------------------------------------|
| 1  | Rain                | Steady rainfall — filtered white noise with a soft flutter   |
| 2  | Heavy rain          | A proper downpour — wider hiss plus a low rumble bed         |
| 3  | Thunderstorm        | Heavy rain with distant rolling thunder every so often       |
| 4  | Ocean waves         | Slow swelling surf — brown noise breathing through a lowpass |
| 5  | Stream              | A babbling brook — two wobbling band-passes over a soft bed  |
| 6  | Rain on roof        | Tight patter on a window with a muffled shelter rumble       |
| 7  | Drizzle             | A thin, intermittent sprinkle — light and distant            |
| 8  | Waterfall           | A wide cascade — roaring brown energy with spray hiss        |
| 9  | Fountain            | A garden fountain — bubbling burbles over a soft water bed   |
| 10 | Dripping cave       | Stalactite drips echoing in a dark hollow                    |
| 11 | Leaky faucet        | A stubborn drip in a quiet room — plink… plink…              |
| 12 | Rain through leaves | Rainfall softened by a canopy — patter plus leaf rustle      |
| 13 | Icicle melt         | Thaw drips with a cold breeze — early spring                 |
| 14 | River barge         | A low diesel boat pushing through lapping water              |
| 15 | Steady downpour     | An unbroken wall of rain — dense, even and relentless        |
| 16 | Night rain          | Soft rain well after midnight, hushed over a distant rumble  |

### Fire & Air (14)

| #  | Sound           | What it is                                                      |
|----|-----------------|-----------------------------------------------------------------|
| 17 | Fireplace       | Crackling fire — a low roar dotted with snapping pops           |
| 18 | Campfire        | An outdoor fire — sparser cracks, more hiss, wider space        |
| 19 | Wind            | A gentle breeze — pink noise breathing through a moving lowpass |
| 20 | Snowstorm       | Howling gusts — a higher, tighter band with sudden swells       |
| 21 | Desert wind     | Warm, wide wind across open sand — slow sweeping band-pass      |
| 22 | Fan             | A steady desk fan — smooth brown drone with a faint motor hum   |
| 23 | Bonfire         | A big outdoor blaze — deep roar with frequent snaps             |
| 24 | Candle hiss     | One tiny flame — faint sputter and flutter                      |
| 25 | Blizzard        | Whiteout wind — screaming gusts over a deep moan                |
| 26 | Hair dryer      | Steady hot airflow with a small motor whir                      |
| 27 | Furnace         | A basement heater — resonant rumble and burner thrum            |
| 28 | Mountain gust   | High-altitude wind — long slow gusts across open rock           |
| 29 | Cave draft      | A hollow breath of air moving through deep tunnels              |
| 30 | Distant tornado | A far-off funnel — a heavy roar that swells and sinks           |

### Nature (16)

| #  | Sound            | What it is                                                 |
|----|------------------|------------------------------------------------------------|
| 31 | Crickets         | A summer-night chorus of chirping crickets                 |
| 32 | Birdsong         | Songbirds chirping in the morning — random sweeping tweets |
| 33 | Forest           | Rustling leaves with the occasional distant bird           |
| 34 | Jungle           | Dense tropical ambience — insects, rumble and exotic calls |
| 35 | Night field      | Sparse crickets over a very low breeze — quiet darkness    |
| 36 | Frogs            | A pond at dusk — croaking frogs over a soft water bed      |
| 37 | Owl hoots        | A lone owl in the dark — soft round hoots                  |
| 38 | Wolf howls       | Far-away howls echoing over a quiet night                  |
| 39 | Whale song       | Deep-ocean calls — long bending moans through water        |
| 40 | Loon calls       | Tremolo loon laughter over a still lake                    |
| 41 | Dove coos        | Morning doves on a warm windowsill                         |
| 42 | Seagulls         | Coastal gulls crying over wind                             |
| 43 | Savanna dusk     | Warm evening insects over dry grass                        |
| 44 | Bamboo grove     | Stalks knocking and creaking in the breeze                 |
| 45 | Dawn chorus      | First light — a full chorus of waking songbirds            |
| 46 | Meadow afternoon | Warm grass, lazy insects and a bumblebee drifting past     |

### Places (19)

| #  | Sound               | What it is                                                      |
|----|---------------------|-----------------------------------------------------------------|
| 47 | Café murmur         | Distant chatter and cups — band-passed brown noise with a clink |
| 48 | Office typing       | Keyboards clattering in a quiet room tone                       |
| 49 | Train               | Railway rhythm — steady clacks over rolling steel hiss          |
| 50 | Airplane cabin      | Cruising-altitude drone — deep hull hum with air-vent hiss      |
| 51 | Car ride            | Highway driving — tire hum with a gently breathing road band    |
| 52 | City at night       | Distant traffic wash with the occasional passing car            |
| 53 | Library             | Reading-room hush with the occasional page turn                 |
| 54 | Restaurant kitchen  | Sizzling pans, clattering plates and kitchen bustle             |
| 55 | Laundromat          | Washers tumbling behind a warm machine hum                      |
| 56 | Bus ride            | A city bus — diesel idle, road hiss and a soft sway             |
| 57 | Subway platform     | Tunnel rumble, brake squeals and passing trains                 |
| 58 | Harbor docks        | Water lapping against hulls with rope creaks                    |
| 59 | Airport terminal    | Crowd murmur with PA chimes and rolling luggage                 |
| 60 | Museum gallery      | Marble halls — sparse footsteps and a lofty hush                |
| 61 | Night market        | A busy street market — chatter, wok clangs, sizzle              |
| 62 | Rooftop evening     | A quiet roof above the city hum                                 |
| 63 | Monastery courtyard | A cloister fountain, doves and a far-off bell                   |
| 64 | Study café corner   | A corner table — quiet chatter, cups and the espresso machine   |
| 65 | Bookshop            | Quiet aisles of books — page turns and a creaking floor         |

### Urban & Machines (12)

| #  | Sound                 | What it is                                                     |
|----|-----------------------|----------------------------------------------------------------|
| 66 | Rain on a city street | Rain over wet asphalt with traffic wash behind                 |
| 67 | Traffic hum           | Dense flowing traffic, heard from a few floors up              |
| 68 | Construction site     | Hammering, drills and crane machinery at work                  |
| 69 | Dot-matrix printer    | A retro line printer buzzing through a report                  |
| 70 | Computer fans         | A workstation cooling itself under a desk                      |
| 71 | Server room           | Racks and racks of fans, endlessly humming                     |
| 72 | Factory floor         | Presses, conveyors and clanking metal rhythm                   |
| 73 | Wind turbine          | A giant blade sweeping around, whoosh after whoosh             |
| 74 | Steam locomotive      | Chuffing rhythm, rail clacks and steam hiss                    |
| 75 | Car wash              | Spinning brushes and water spray all around the car            |
| 76 | Night bus             | The last bus home — diesel hum rolling through empty streets   |
| 77 | Elevator hum          | A slow ride between floors — motor hum and the occasional ding |

### Noise & Tones (16)

| #  | Sound            | What it is                                                     |
|----|------------------|----------------------------------------------------------------|
| 78 | White noise      | Classic broadband masking noise                                |
| 79 | Pink noise       | Softer 1/f noise — equal energy per octave, easier on the ears |
| 80 | Brown noise      | Deep, warm low-frequency noise for deep work                   |
| 81 | Spaceship hum    | A sci-fi deck — detuned low sines beating over a sub-bass bed  |
| 82 | Underwater       | Muffled depths with rising bubble blips                        |
| 83 | Electrical hum   | Mains transformer hum at 50 Hz with faint harmonics            |
| 84 | AM radio static  | Between stations — crackle, whistles and carrier hum           |
| 85 | Shortwave radio  | Heterodyne squeals and distant number-station beeps            |
| 86 | Geiger counter   | Random clicks over a faint radiation hiss                      |
| 87 | Tuning fork      | A 440 Hz A, struck softly now and then                         |
| 88 | Vinyl crackle    | A well-loved record — surface noise and warm pops              |
| 89 | Tape hiss        | Cassette deck rolling — hiss with a touch of wow               |
| 90 | Fluorescent lamp | That buzzing ceiling tube everyone tries to ignore             |
| 91 | Binaural beat    | 200 + 204 Hz — a slow 4 Hz theta pulsation                     |
| 92 | Soft static      | A gentle bed of radio static, softly breathing                 |
| 93 | Deep hum 60 Hz   | A 60 Hz power-line hum felt more than heard                    |

### Space & Sci-Fi (11)

| #   | Sound            | What it is                                                   |
|-----|------------------|--------------------------------------------------------------|
| 94  | Reactor core     | A starship reactor pulsing behind bulkheads                  |
| 95  | Warp idle        | The engine holding at station-keeping — detuned and restless |
| 96  | Nebula drone     | An airy, shifting pad floating through colored gas           |
| 97  | Radar sweep      | A scanning beam pinging into the distance                    |
| 98  | Comms chatter    | Console beeps and squelch from a busy comm station           |
| 99  | Droid beeps      | An excitable little robot chirping to itself                 |
| 100 | Hangar ambience  | A vast deck — distant machinery and hydraulic hisses         |
| 101 | Shuttle cabin    | Small-ship interior — hum, air recycler, rare console blip   |
| 102 | Black hole drone | An immense, slow mass bending everything around it           |
| 103 | Probe telemetry  | A deep-space probe phoning home — steady telemetry tones     |
| 104 | Ion storm        | Charged particles crackling past the hull in waves           |

### Rhythmic & Tonal (17)

| #   | Sound         | What it is                                                  |
|-----|---------------|-------------------------------------------------------------|
| 105 | Heartbeat     | A calm ~63 bpm double-thump — grounding and slow            |
| 106 | Clock ticking | An analog wall clock — tick… tock, once a second            |
| 107 | Metronome     | A steady 90 bpm practice click                              |
| 108 | Singing bowl  | Meditation bowl strikes with long, beating decays           |
| 109 | Om drone      | A low 136 Hz chant-like drone with soft overtones           |
| 110 | Music box     | Gentle random pentatonic plinks — a sleepy lullaby          |
| 111 | Hang drum     | Handpan taps in a slow, meditative pattern                  |
| 112 | Kalimba       | Thumb-piano plucks wandering a pentatonic scale             |
| 113 | Wind chimes   | Gusts stirring clusters of tubular chimes                   |
| 114 | Temple bells  | Far temple bells rolling over a mountain valley             |
| 115 | Deep gong     | One enormous gong, struck sparingly                         |
| 116 | Lo-fi beat    | Dusty kick, soft snare and vinyl warmth at ~66 bpm          |
| 117 | Synth pad     | A warm chord pad breathing through a slow filter            |
| 118 | Ocean drum    | Beads sloshing in a frame drum, wave after wave             |
| 119 | Taiko drum    | Big deep drums struck with ceremony                         |
| 120 | Gentle chimes | Sparsely struck chimes ringing long into the quiet          |
| 121 | Soft tamboura | A tambura's open strings droning under slow plucked strokes |

## All 38 one-click blends

Clicking a blend REPLACES the whole mix (everything not in the preset goes to zero); the active chip stays highlighted
only while the mix still matches exactly.

| #  | Blend                 | The mix (sound → volume)                                  |
|----|-----------------------|-----------------------------------------------------------|
| 1  | Rainy café            | Rain 55 · Café murmur 40                                  |
| 2  | Deep forest           | Forest 50 · Birdsong 30 · Stream 35                       |
| 3  | Night storm           | Thunderstorm 55 · Night field 30                          |
| 4  | Cozy fire             | Fireplace 55 · Wind 25 · Rain on roof 20                  |
| 5  | Airplane focus        | Airplane cabin 50 · Brown noise 35                        |
| 6  | Zen drone             | Om drone 45 · Singing bowl 25                             |
| 7  | Midnight train        | Train 45 · City at night 35                               |
| 8  | Study room            | Office typing 40 · Clock ticking 25                       |
| 9  | Laundromat Sunday     | Laundromat 45 · Pink noise 20                             |
| 10 | Monsoon market        | Heavy rain 50 · Night market 35                           |
| 11 | Snowed-in cabin       | Blizzard 40 · Bonfire 50 · Candle hiss 20                 |
| 12 | Library hush          | Library 45 · Clock ticking 20                             |
| 13 | Harbor morning        | Harbor docks 45 · Seagulls 30 · Wind 15                   |
| 14 | Deep space bridge     | Reactor core 45 · Comms chatter 20 · Spaceship hum 30     |
| 15 | Iron workshop         | Factory floor 40 · Computer fans 20                       |
| 16 | Ocean temple          | Ocean waves 50 · Temple bells 25 · Seagulls 15            |
| 17 | Lo-fi desk            | Lo-fi beat 45 · Vinyl crackle 25 · Fan 15                 |
| 18 | Night savanna         | Savanna dusk 45 · Crickets 25 · Owl hoots 15              |
| 19 | Metro commute         | Subway platform 45 · Traffic hum 25                       |
| 20 | Server basement       | Server room 45 · Electrical hum 20 · Geiger counter 10    |
| 21 | Rainy rooftop         | Rooftop evening 40 · Rain 40 · Rain on a city street 25   |
| 22 | Cave of pools         | Dripping cave 45 · Underwater 20                          |
| 23 | Alpine dawn           | Mountain gust 40 · Birdsong 30 · Stream 25                |
| 24 | Mothership meditation | Nebula drone 40 · Om drone 30 · Singing bowl 20           |
| 25 | Rainy study           | Rain 45 · Library 40 · Clock ticking 20                   |
| 26 | Beach house           | Ocean waves 50 · Seagulls 30 · Wind 15                    |
| 27 | Tropical night        | Jungle 45 · Frogs 25 · Crickets 20                        |
| 28 | Cabin retreat         | Fireplace 50 · Forest 30 · Stream 25                      |
| 29 | Desert dusk           | Desert wind 45 · Crickets 25 · Owl hoots 15               |
| 30 | Arctic outpost        | Blizzard 50 · Wind 30 · Wolf howls 20                     |
| 31 | Temple garden         | Monastery courtyard 40 · Temple bells 25 · Birdsong 20    |
| 32 | Late-night diner      | Restaurant kitchen 40 · City at night 30 · Traffic hum 20 |
| 33 | Deep-sea station      | Underwater 45 · Electrical hum 20 · Heartbeat 10          |
| 34 | Starship bridge       | Warp idle 40 · Shuttle cabin 30 · Comms chatter 25        |
| 35 | Morning jungle        | Birdsong 35 · Jungle 40 · Waterfall 25                    |
| 36 | City balcony rain     | Rain 45 · Rain on a city street 35 · Traffic hum 20       |
| 37 | Lo-fi study room      | Lo-fi beat 45 · Library 30 · Vinyl crackle 25             |
| 38 | Fireflies field       | Night field 40 · Crickets 25 · Wind chimes 20             |

## All 10 wave styles

The visualizer strip draws the live mix on a canvas (~30 fps, the engine's own analyser; an idle synthetic animation
when silent). The choice persists; every style is a pure drawer:

| #  | Style            | What it looks like                                                         |
|----|------------------|----------------------------------------------------------------------------|
| 1  | Bars             | 56-band RMS equalizer columns                                              |
| 2  | Wave             | The classic scrolling oscilloscope line — the default                      |
| 3  | Mirror           | The waveform plus its vertical mirror, a symmetric breathing ribbon        |
| 4  | Bubbles          | Amplitude-spawned rising circles — the louder the mix, the more and bigger |
| 5  | Radar            | The waveform wrapped around a dial with a rotating sweep beam              |
| 6  | Ribbon           | A moving-average-smoothed silk band that sways and breathes                |
| 7  | Dots             | 48 beads off a center line — dot size follows the band RMS                 |
| 8  | Tunnel           | Rings born at the core receding to the rim, warped by the waveform         |
| 9  | Sunburst         | 36 rotating rays from a bright core — ray length = sector RMS              |
| 10 | Equalizer mirror | Bars folded around the center line, growing up AND down                    |

```{tip}
There is no dedicated keyboard shortcut for the mixer — Esc closes the open panel. The focus TIMER has its own menu handling (Focus ▸ Arm A Session…).
```
