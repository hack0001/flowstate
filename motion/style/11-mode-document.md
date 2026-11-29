# 11 Mode: DOCUMENT (mini-segments, 8–25 s each)

**In one line:** a single virtual camera travels a large dark "evidence wall" (map, teal-tinted halftone photos, cream torn documents, red string) with **no cuts**, eased log-space zooms, constant creep, layered depth of field and typed-on mono name tags.

## 1. Twelve traits

1. One continuous camera; 0 hard cuts inside the segment. Camera beats every 30–75 f (mean 55 f).
2. `TRAVEL`: pull x0.20–0.40 / 30–54 f → push x1.40–2.20 / 36–58 f, `CAM_DOC` in log zoom.
3. `CREEP` in every hold: +0.7…+3.6%/s, never 0. No shake (≤ 0.7 px measured).
4. Depth of field: focal plane sharp; ±1 layer 4–6 px; far 8–12 px. Rack focus 4–13 f on arrival.
5. Radial zoom blur on fast moves (20–30 px streak at the edges).
6. Photos: B&W, contrast 1.35, teal tint #030505 → #D2E8E1, halftone 3.2 px, border 2.5% #D0D4CC.
7. Paper: #E2E2C5, torn edge ±4–8 px, inner burn 20 px; typewritten sheets #FBFAF1.
8. Ground: near-black teal #040B0A (corners) → #12181A (near subject); map #252E2F with 45° hatch.
9. One red family (#C15049 brand red for string/strike/tag bar, #D67366 pen) ≤ 3%; **timeline caret in the video accent** (channel delta).
10. Persistent HUD timeline: 1 px ruler at y = 97%H from 8% to 89%W; caret + year (Plex Mono 19 px) slides to the current era over 12 f `MOVE`.
11. Name tags type on at 50 chars/s (Plex Mono 600 32 px, box #252F2D 85%, 3 px red bar, leader 1 px at 30°).
12. Two voices: Plex Mono for facts, Cormorant Garamond caps (+0.12em, years +0.6em) for big ideas.

## 2. Wall construction

- Canvas 6000x4000 px. Props have (x, y, z, rot). The camera is a keyframe list `{f, cx, cy, zoom, rot}`.
- Layer depths: map 1.0, board/docs 1.0, props 1.08–1.25, dust 1.5, HUD 0.
- Props: `ArchivePhoto` (polaroid with surname strip 15% height), `TornDoc`, `NewsClipping`, `Pin` (6–8 px dot, glow core #FAF2CC r 60 px for the active pin), `RedString` (1.5 px, draws 12–18 f), `DashedArc` (6/6 dash, spark travels 15 f per hop), `PenCircle` (4 px #D67366, overlaps its start by 10%, 8 f `EASE_OUT_QUAD`), `Stamp` (`STAMP` spring, −4° rotation).

## 3. Segment recipe (example 15 s = 450 f)

| f | Beat |
|---|---|
| 0 | M1 blur-dissolve in (15 f); HUD ruler draws 12 f |
| 15 | Wall wide at zoom 0.25; year odometer "1 9 4 4" Cormorant at centre, TX-ODOMETER; creep +1.5%/s |
| 60 | `TRAVEL` push x2.2 / 58 f onto the document; title line pen-circled at f 110 (8 f) |
| 130 | Name tag "BRETTON WOODS" types on (50 chars/s), hold 60 f |
| 200 | `TRAVEL` pull x0.35 / 30 f; the photo materialises during the pull's tail (D2) |
| 230 | Push x1.4 / 36 f onto the photo; rack focus 10 f; tag "J.M. KEYNES" |
| 330 | D4 dim-and-blur 6 f → statement types at 18 chars/s "GOLD AT $35." → red strike over "$35." 8 f → Cormorant "UNTIL 1971." TX-SERIF |
| 420 | D5 blur-dissolve 9 f → M2 out (15 f) |

## 4. Optional moments

- **Red wash** (one per segment max): #7A3A2C soft-light 0 → 0.7 → 0 over 27 f (9 in / 18 out).
- **Glitch slam** D3 (verdicts only).
- **Camcorder HUD**: ●REC at (1.5%W, 10%H), timecode at 94%W, 40 px corner brackets 1 px, fading in over 10 f. Use it for "found footage" only.
- **HANDHELD** (`08` §1): crisis beats only, ≤ 90 f.

## 5. Don'ts

Hard cuts, linear zooms, dead-still holds, shake presets, colour photos, sepia photos, glow on paper, rounded corners, sans-serif display type, more than one tag at once.

## 6. 16:9 framing

The reference is 2.32:1 scope. In 16:9, keep the full frame and position the HUD at y = 1047 (97%H). Letterbox only if you want a cinematic accent: 126 px bars top and bottom, in #000, cut in on a breath.
