# 12 Mode: LEDGER (data break-ups, 5–25 s each)

**In one line:** an editorial newspaper desk. Cream grid paper, Anton numbers rising from a mask, a Playfair italic headline word by word, marker underlines, highlighter, torn-paper bars and cards, a source line on every page, and torn-page wipes between pages. The camera is locked: **stillness is the contrast to SIGNATURE**.

## 1. Twelve traits

1. Paper #ECE5DE; 2 px grid #D7D2C8 at 46 px; vignette corners −22 to −25%; flecks ≤ 4%.
2. Accents: brand red #C15049 (the answer), ink #181511 (facts), the video accent as highlighter (read this) and for "you" (channel delta).
3. Numbers and keywords: Anton 230 / 200 px, TX-GLYPH (1 f stagger, 5 f rise from the baseline mask).
4. Headline: Playfair italic 88 px, ≤ 32 chars, TX-WORD on the spoken word; stressed words 800 italic + highlighter (10 f `EASE_OUT_QUAD`).
5. Marker underline: 16 px #D0442C, round caps, 4 px sag, 9 f draw. Strike-through: 10 px at −2°, 4 f.
6. Kicker (Special Elite, +0.15em) at the top; source line (Courier Prime 22 px #8A8378, x 114, y 1026) on every page.
7. One claim per page: 1 headline + 1 keyword/number + 1 visual proof + 1 source.
8. Visual proofs: icon array (21x6, pitch 69x84, hero ringed), line chart (6 px red, 52 f `STORY`, a year pill rides the head), receipt (#F7F2ED, `PAPER` spring), torn bars (92 px tall, 13 f grow, 5 f stagger, 17 f `RERANK`), split-flap (2 f/flip), stamp (`STAMP`).
9. Persistent live counter tag top-right (x 1482–1878, y 6–120): torn label, "BORROWED SINCE YOU HIT PLAY", Anton figure ticking every frame. Always above wipes.
10. Page changes: torn wipe 8–9 f alternating R→L / B→T; outgoing page blur 10 px.
11. Prior claims are never removed: dim to 0.35 and strike through.
12. Beat interval 12–24 f; ≥ 45% empty paper.

## 2. Page templates (y positions @1080)

| Zone | y | Content |
|---|---|---|
| Kicker | 46 | Special Elite caps |
| Hero number / keyword | 120–285 | Anton |
| Headline / sub-line | 335–380 | Playfair italic |
| Proof block | 420–930 | Chart / array / bars / receipt |
| Source | 1026 baseline | Courier Prime |

Chart frame: origin (243, 879), X axis to x 1745, Y axis top y 240. Event stems: 1 px with Courier Prime 26 px labels. Reference line: dashed 6/6, 1.5 px ink at 70%.

## 3. Page recipe (example 6 s = 180 f)

| f | Beat |
|---|---|
| 0 | L1 tear in (9 f) |
| 12 | Kicker "THE GOLD PRICE" fades 6 f |
| 15 | Headline words "and it never came back." TX-WORD on the VO |
| 30 | Axes draw (Y top→bottom 6 f, X L→R 8 f), year ticks fade 6 f |
| 45 | Line draws 1971→2026 over 52 f `STORY`; year pill rides the head; event stems pop as the head passes |
| 100 | Hero "$35 → $2,400" TX-GLYPH; underline 9 f |
| 115 | Highlighter on "never" (10 f) |
| 125 | Source line fades 6 f |
| 150 | Hold → L1 tear out |

## 4. Live counter maths

`value = base + rate x (frame / 30)`, formatted with `Intl.NumberFormat('en-GB')`, `tabular-nums`. The rate must be **sourced** (shown in a footnote on the final page).

## 5. Inversion finale (bridge back to SIGNATURE)

B→T tear to `ledgerNight` → the old claim in white italic, dimmed to #565452 at 0.35 + red strike (4 f) → the new keyword in an ink Anton inside a yellow box (#EFCA48, radius 10, scaleX wipe 4 f) → the live counter hands off to a big red total → M4 to SIGNATURE.

## 6. Don'ts

Pure white or black on paper, extra hues (blue, purple), gradients or rounded bars, a sans-serif headline, fades or scale pops on Anton, linear chart draws, any camera drift, cross-dissolves, removing earlier claims, or a page without a source.
