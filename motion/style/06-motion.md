# 06 Motion

Every curve below was **fitted on tracked reference frames** (RMS error ≤ 0.03). Use the token, never an ad-hoc curve.

## 1. Easing tokens

| Token | cubic-bezier / spring | Default duration | Used for | Src |
|---|---|---|---|---|
| `MOVE` | **(0.58, 0.05, 0.38, 1.00)** | 15 f (< 400 px travel), 20 f (≥ 400 px or scene-level) | Layout moves, FLIP morphs, pushes, slit opens, dolly-backs, line draws | v57 (4 independent fits), ≈ v56 (0.65,0,0.35,1) |
| `ENTER` | (0.16, 1, 0.30, 1) | 10 f + opacity 3 f | Element appears in frame (rise 8–13 px) | v56 |
| `ENTER_OFF` | (0.20, 1, 0.50, 1) | 17 f | Element enters from off-frame | v57 |
| `EXIT_FADE` | `Easing.in(Easing.quad)` | 10 f | Fade-sink exit: opacity 1→0, scale 1→0.92, y +40 px | v57 |
| `EXIT_OFF` | (0.85, 0, 0.75, 0.10) | 16–18 f | Accelerating scroll-off (momentum hand-off) | v57 |
| `ZOOM` | (0.37, 0, 0.63, 1) | 10 f push / 39 f opening zoom-out | Virtual camera scale | v56 |
| `EASE_OUT_CUBIC` | (0.33, 1, 0.68, 1) | 6–13 f | Text, clip-path reveals, small UI | v56/v59 |
| `EASE_OUT_QUAD` | (0.5, 1, 0.89, 1) | 10 f | Highlighter, counters, bar grow | v59 |
| `SETTLE` | `spring({damping:200, stiffness:120, mass:1})` | ~12 f | Any spring that must not overshoot | v56 |
| `POP` | `spring({stiffness:390, damping:24, mass:1})` → peak 1.09 at f6, settled f10–13 | 13 f | Object arrives into empty space. **Max 1 per composition** | v57 |
| `CAM_DOC` | (0.55, 0, 0.60, 1), interpolated in **log zoom** | 30–58 f | DOCUMENT camera travel | v58 |
| `ARRIVE` | (0.25, 0.90, 0.40, 1) | 4–13 f | DOCUMENT props materialising | v58 |
| `STORY` | (0.65, 0, 0.35, 1) | 52 f | LEDGER chart draws, page tears | v59 |
| `RERANK` | (0.76, 0, 0.24, 1) | 17 f | LEDGER bar re-rank | v59 |
| `PAPER` | `spring({stiffness:170, damping:22})` → 1.1% overshoot | 13 f rise, 17 f settle | LEDGER receipt/card slides | v59 |
| `STAMP` | `spring({stiffness:400, damping:14})` from scale 1.5 → 1.0 (undershoot to 0.77 at f4.5) | 9 f | Rubber stamps (LEDGER, DOCUMENT) | v59 |

**What "smooth" means here, in numbers.** For `MOVE`, the first 15% of the time covers ≈ 5% of the distance, and the last 25% covers ≈ 5%. Overshoot is 0% everywhere except `POP` (9%), `PAPER` (1.1%) and `STAMP`.

## 2. Velocity rules

1. **Exits accelerate, entries decelerate.** Never decelerate an exit or accelerate an entry.
2. **Match velocity across a hand-off.** The outgoing element's last-frame delta must be within ±25% of the incoming element's first-frame delta (v57: 146 vs 160–186 px/f).
3. **Overlap.** The next element starts **0–5 f before** the previous move settles. There are no dead frames mid-composition.
4. Nothing moves at constant speed except tickers (60 px/s), live counters, and the DOCUMENT creep (§5).

## 3. Stagger tokens

| Pattern | Stagger | Src |
|---|---|---|
| Characters (TX-BLUR) | 1 f | v57 |
| Grid clone explosion | 1 f per Manhattan ring from the origin card | v56 |
| List rows | 2 f | v56 |
| Cards fanning out | 3 f | v56 |
| Labels under objects | 3 f | v57 |
| Icon swaps | 4 f, row-major | v56 |
| Words (flip-in / TX-WORD) | 5–6 f | v57 |
| Tiles / list rows with resolve | 6 f | v57 |
| LEDGER bars | 5 f | v59 |
| Accelerating build to a reveal | gaps 15, 10, 8, 5, 5, 4, 3 f | v56 |

The maximum stagger is 6 f per item. Anything slower reads as lag.

## 4. Micro-states

| Change | Duration |
|---|---|
| Hover on (fill → `cardHover`, glyph → `accent`, pill → #999FA9) | 3 f |
| Hover off | 4 f |
| Colour/state flip (✕ → ✓, tint) | 3 f |
| Badge appear | 3 f fade + 0.8 → 1 scale, `ENTER` |
| Dim non-focus elements on push-in | opacity 1 → 0.45 over 10 f |
| Locked state | blur 0 → 14 px + opacity 1 → 0.40 over 10 f, `MOVE` |
| Tracking collapse (display text) | +0.30em → −0.02em, 11 f, `ENTER` |

## 5. DOCUMENT motion specifics

| Move | Value |
|---|---|
| Pull-back | Zoom ratio 0.20–0.40 over 30–54 f, `CAM_DOC` in log space |
| Push-in | Zoom ratio 1.40–2.20 over 36–58 f, `CAM_DOC` (long ease-out variant (0.4,0.9,0.7,1) for the final settle) |
| Creep (holds) | +0.7 to +3.6% zoom per second; drift 2–14 px/s; rotation ≈ 0.15°·sin(f/120). **Never 0** |
| Prop materialise | opacity 0→1 (4 f) + blur 12→0 (4–13 f) + rotation −4…−6° → 0 + slide 200–400 px, `ARRIVE` |
| Rack focus | New prop 12 → 0 px blur over 4–13 f; previous plane 0 → 6–10 px |
| Shake | **None** (measured jitter ≤ 0.7 px). If ever used: ≤ 0.5 px, ≤ 0.03° |

## 6. Remotion helpers

```ts
// Helper: animate a 0→1 progress p, starting at frame `start`, over `dur` frames, with easing `ease`
const p = (f: number, start: number, dur: number, ease = MOVE) =>
  interpolate(f, [start, start + dur], [0, 1], {easing: ease, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

// Log-space zoom, so a zoom feels like constant camera travel
const zoomAt = (f, f0, f1, z0, z1) =>
  Math.exp(interpolate(f, [f0, f1], [Math.log(z0), Math.log(z1)], {easing: CAM_DOC, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}));
```
