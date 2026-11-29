# 07 Transitions

**Two layers:**
- **Inside a chapter** (rendered in one clip): compositions hand off with T1–T8 below. No hard cuts.
- **Between chapters** (cut in Premiere, with memes and GIFs): every exported clip starts and ends on a **6 f clean hold**, so the edit can cut, re-order and overlay freely.

## SIGNATURE transitions

| ID | Name | Mechanics (frame-exact) | When | Src |
|---|---|---|---|---|
| **T1** | Breath cut + blur-in | Hard cut at a VO breath. The new scene starts at blur 5 px / opacity 0.85 and reaches 0 px / 1.0 over 3 f (frame 1: 5 px, frame 2: 2 px, frame 3: 0) | Topic shift with a clear pause in VO | v56 |
| **T2** | Dip to stage | 2–4 f of pure `bg`, then the new scene enters with `ENTER` | Lighter topic shift | v56/v57 |
| **T3** | Fade-sink | Outgoing: opacity 1→0, scale 1→0.92, y 0→+40 px, 10 f `EXIT_FADE`. Hold 5 f `bg`. Incoming headline via TX-TRACK | Into a chapter title | v57 |
| **T4** | **Momentum hand-off** (signature move) | Outgoing composition: translateY 0 → −1100 px over 18 f `EXIT_OFF` (drift 2,2,2,4,4,8,14 px/f, then up to ~146 px/f). 2 f `bg`. Incoming: translateY +774 → 0 over 17 f `ENTER_OFF`, opacity 0→1 over the first 3 f. Check the velocity match (`06` §2.2) | Default between compositions in a chapter. Directions: up (default), left (sequence/timeline) | v57 |
| **T5** | Slit reveal | Outgoing text dies via TX-BLUR-OUT. On the same frame a 2 px hairline appears (width 0.89 → 1.0 of target over 3 f), then `clip-path: inset()` opens vertically to full height over 19 f `MOVE`, while the container scales 1.037 → 1.0 | Revealing media, a chart or a window | v57 |
| **T6** | FLIP morph | Elements keep identity (stable keys). x/y/w/h interpolate from the old layout to the new over 12 f `MOVE`, plus a 1 f per-index stagger | Same objects, new arrangement (pile → grid, node → panel) | v56 |
| **T7** | Push | The current scene slides −485 px (or −25%W) over 17 f `MOVE` while the next element enters from the right with `ENTER_OFF` | Side-by-side comparison / "meanwhile" | v56 |
| **T8** | Focus push-in / pull-back | Camera scale 1.00 → 1.12 + translate the target to ~45%W/55%H over 10 f `ZOOM`; others dim to 0.45. Pull-back is the exact reverse over 9 f | Zoom into one item's detail | v56 |
| T9 | Clone explosion + zoom-out | Origin card → clones spawn 1 f per ring (fade 3 f) while the camera goes 1.43 → 1.00 over 39 f `ZOOM` | Opening an "overload" beat | v56 |
| T10 | Dolly-back + slide-in | Subject scales to 0.52 and drifts to the upper-left over 23 f `MOVE`; the next UI rises from the bottom starting 10 f into the move | Adding a tool/step next to the subject | v57 |
| T11 | Scan-line state flip | A 3 px `accent` vertical line sweeps each item L→R over 7 f `MOVE`, 6 f stagger; state flips at 50% | Batch "resolved/approved" | v57 |
| T12 | Whip | ~12 f vertical whip with 1 f `bg` mid-way, `<CameraMotionBlur samples={16}>`; the new scene sharpens over 7 f | Max 1 per video, for a punchline | v57 |
| T13 | Ledger rule | 1 px gold line draws L→R across the frame over 18 f `MOVE`, chapter number types on, then T3 into the title | New chapter (channel signature) | channel |

## Mode-switch transitions

| ID | From → To | Mechanics |
|---|---|---|
| **M1** | SIGNATURE → DOCUMENT | 15 f blur-dissolve: outgoing blur 0 → 10 px + opacity 1 → 0; incoming wall fades 0 → 1 with blur 10 → 0 px. The red/gold HUD timeline draws in over 12 f as the "mode badge" |
| **M2** | DOCUMENT → SIGNATURE | 15 f crossfade, or a pull-back to x0.2 that dissolves into `bg` |
| **M3** | SIGNATURE → LEDGER | **Torn-paper wipe**: a cream sheet with a deckled leading edge (12 px white rim, `drop-shadow(0 0 8px rgba(0,0,0,.25))`) crosses 100%W in **9 f** `STORY`, direction R→L; outgoing layer ramps blur 0 → 10 px and brightness 1 → 0.85 starting 2 f before |
| **M5** | LEDGER → DOCUMENT | Torn wipe B→T (9 f) to a `docBgFar` sheet; the wall fades in 0→1 over 10 f underneath; HUD draws 12 f |
| **M4** | LEDGER → SIGNATURE | Torn wipe B→T to a `bg` sheet (9 f), or the LEDGER inversion page (`12` §5) used as the bridge |

## DOCUMENT internal transitions

| ID | Mechanics |
|---|---|
| D1 | **Pull-back → travel → push-in** on the wall (the only "cut"): pull x0.2–0.4 in 30–54 f, push x1.4–2.2 in 36–58 f, `CAM_DOC` |
| D2 | Materialise (prop arrives): see `06` §5 |
| D3 | Glitch slam (6 f), only for verdicts/negations ("FAILED", "DEFAULTED") |
| D4 | Background dim-and-blur to set up a statement: −35% luma, +6 px blur over 6 f |
| D5 | Text-card blur-dissolve out: 9 f |

## LEDGER internal transitions

| ID | Mechanics |
|---|---|
| L1 | Torn-page wipe, **8–9 f**, alternating R→L, B→T, R→L, B→T…; new elements start 3–5 f after the wipe ends. The live counter tag stays **above** the wipe |
| L2 | Data morph: objects collapse to the centre (6 f), then a particle burst flies on quadratic arcs to new positions (15 f, stagger 0.12 f/item ± 3 f jitter) |
| L3 | Hero zoom 1.0 ↔ 1.68 anchored on the hero item, 13 f; neighbouring columns slide ±0.5 pitch to open a gap |
| L4 | Chart rescale: domain interpolates over 12 f `STORY`; old annotations fade 6 f |
| L5 | Shrink-to-corner badge: the finished object moves to the top-left at scale 0.42 over 6 f and stays as context |
| L6 | Inversion: B→T tear to `ledgerNight`; prior claims dim to 0.35 and get struck, never removed |

## Banned

Cross-dissolves inside SIGNATURE (except M1/M2), wipes with soft gradient edges, star/iris/page-curl presets, zoom transitions with visible ghosting, and any hard cut that doesn't fall on a VO breath.
