# 05 Texture and finish

These were measured on flat areas (noise = residual std after a 3 px high-pass, in luma 0–255).

## SIGNATURE: clean

| Effect | Value |
|---|---|
| Grain / noise | **0** (measured std 0.0). None |
| Gradient on surfaces | None |
| Vignette | Optional, off by default. If on: `radial-gradient(ellipse at center, transparent 60%, rgba(0,0,0,0.42) 120%)` (v57) |
| Depth | Shadow + 1 px rim only |
| Blur as meaning | "Locked/unavailable": Gaussian **14 px** at opacity 0.40 |
| Blur as transition | Scene blur-in: 5 px → 0 over 3 f (`07` T1). Per-char text blur 14 px (`03` TX-BLUR) |
| Glow | One allowed: `accent` outer glow 32 px spread at 25% alpha while an object "receives" items (≤ 30 f) |
| Motion blur | Off. On whips only: `<CameraMotionBlur samples={16} shutterAngle={180}>` (16 samples, so no visible ghost copies) |
| Banned | Chromatic aberration, light leaks, film scratches, glassmorphism, neon, lens flares |

## DOCUMENT: archival

| Effect | Value |
|---|---|
| Vignette | Elliptical `radial-gradient(ellipse 70% 80% at 50% 50%, transparent 35%, rgba(0,0,0,.6) 100%)`: corners –55 to –60% luma |
| Photo grade | `grayscale(1) contrast(1.35) brightness(0.95)` + tint overlay #BFE6DC at 35% `mix-blend-mode: color` (maps to #030505 → #D2E8E1) |
| Halftone on photos | Dot screen **3.2 px period**: `radial-gradient(circle, rgba(0,0,0,.35) 0.9px, transparent 1.3px) 0 0/3.2px 3.2px`, multiply, 60% |
| Photo print border | Padding = 2.5% of print width, `photoBorder`; shadow `0 8px 24px rgba(0,0,0,.6)` |
| Torn paper | SVG clip polygon, 120–200 vertices, edge jitter ±4–8 px (seeded), wavelength 6–14 px |
| Paper edge burn | `inset 0 0 20px rgba(80,70,40,.35)` (luma 165 → 128 over the last 20 px) |
| Map hatch | `repeating-linear-gradient(45deg, rgba(255,255,255,.025) 0 1px, transparent 1px 9px)` |
| Depth of field | Focal plane sharp; adjacent layers 4–6 px blur; far/near layers 8–12 px |
| Radial zoom blur | On fast camera moves (|Δln zoom| > 0.03/f): a second wall copy at scale 1.03, blur 4 px, 35% opacity, masked `radial-gradient(transparent 25%, black 70%)` |
| Dust | 40 particles, 3–8 px, blur 2–4 px, #E07A5F at 10–30%, drift 10–20 px/s, parallax depth 1.5 |
| Grain | None measurable. Do not add film grain |
| Glitch (verdict only) | 6 f: 8 horizontal slices 8–30 px tall, offset ±20–80 px decaying to 0, red/cyan copies ±6 px `screen`, brightness 1.15 on frames 1–2 |

## LEDGER: grid paper

| Effect | Value |
|---|---|
| Grid | 2 px lines `ledgerGrid` at **46 px pitch**, no major/minor hierarchy |
| Paper flecks | `feTurbulence` baseFrequency 0.9, static (not animated), opacity **≤ 4%** (measured high-pass std 1.24) |
| Vignette | `radial-gradient(ellipse at 50% 45%, transparent 45%, rgba(60,45,30,0.28) 100%)` (corners –22 to –25%, bottom heavier) |
| Deckled edges | ±4–8 px amplitude, 6–14 px wavelength; tear sheets get a 12 px white fibrous rim |
| Card shadow | `0 4px 12px rgba(40,30,20,0.25)` |
| Sticker cut-outs | 4–6 px white outline + `0 4px 10px rgba(0,0,0,.25)` |
| Blur | Transitions only (outgoing page 10 px) |
| Banned | Glow, gradients on bars, rounded "SaaS" bars, CA, light leaks |
