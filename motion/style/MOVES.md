# Moves library (built and approved)

The vocabulary to reach for **before inventing anything**. Every row exists as code. When a Reference Bank clip becomes a new move, build it as a reusable component, add a row under "Added from references", and note it in `CHANGELOG.md`.

Format: **ID · name** — what it does (frames @ 30 fps) — where the code is.

## Transitions (full specs: `07-transitions.md`)

- **T4 · Momentum hand-off** (default between compositions) — out ↑ −1100 px / 18 f `EXIT_OFF`, 2 f bg, in from +774 px / 17 f `ENTER_OFF` — `motion/kit/system/easing.ts`, used in `motion/kit/s7`, `s8`
- **T1 · Breath cut + blur-in** — blur 5 → 0 px over 3 f at a VO breath
- **T3 · Fade-sink** — out: opacity→0, scale→0.92, y+40 px / 10 f; into a chapter title
- **T5 · Slit reveal** — 2 px hairline, then clip opens over 19 f `MOVE`
- **T8 · Focus push-in** — camera 1.00 → 1.12 / 10 f `ZOOM`, others dim to 0.45 — S7-03 Shrinkflation
- **T13 · Ledger rule** — 1 px accent line L→R / 18 f + chapter number — `LedgerRule` (`motion/kit/sig`)
- **M3 / L1 · Torn-paper wipe** — 9 f `STORY` — `TornWipe` (`motion/kit/ledger`)

## Text

- **TX-BLUR** — 1 f/char, blur 14 → 0 over 8 f — `BlurText` (`motion/kit/sig`)
- **TX-TRACK** — tracking +0.30em → −0.02em / 11 f, for titles — `BlurText track`
- **TX-GLYPH** — big glyph slam — `GlyphSlam` (`motion/kit/ledger`)
- **NameTag** — pixel-pinned label, leader 6 f, types at 50 chars/s — `NameTag` (`motion/kit/sig`)
- **Highlighter / marker** — `Headline highlightAt`, `MarkerLine` (`motion/kit/ledger`)

## Numbers and data

- **Count** — number change over 16 f, grey → white over 6 f — Kinetic Short s1/s9, `LiveCounter` (16:9)
- **Value bar drain / fill** — `ValueBar` (`motion/kit/assets/props`) — S7-04
- **Gauge sweep** — `Gauge` — S7-06 Neighbours
- **Price tag count** — `PriceTag` — S7-01, S7-02

## Kinetic Short (vertical) — `motion/templates/kinetic-short/KineticShort.tsx`

- **Settle** — opacity 0→1 in 3 f, colour grey → final over 8 f, blur 5 → 0 over 6 f (most text)
- **Slam** — scale 1.6–1.8 → 1, opacity 0.5 → 1 over 5 f (stamps, VS, lock)
- **Banner** — full-width accent bar at −5°, from x −900 px, scale 1.25 → 1 over 5 f
- **Card dissolve** — opacity 0→1, scale 1.06 → 1 over 8 f
- **Highlight swipe** — accent box (38% alpha) grows L→R over 8 f
- **Tile pop** — scale 0.6 → 1 over 5 f; stagger 3 f grid / 2 f ring / 4 f list

## Templates

- **Price every year** (vertical, 30–90 s) — rolling counter that ticks through every value, chart that rescales as years pass, optional dashed comparison line (e.g. inflation), event tags (pop: scale 1.25 → 1 over 5 f, −3°), multiplier end card — `motion/templates/price-every-year/` (edit in Motion Studio → Price every year). First use: gold vs inflation 1913–2026.
- **Kinetic Short** — see below.

## Props (full list: `ASSETS.md`, code: `motion/kit/assets/props`, registry: `motion/kit/assets/registry.ts`)

Banknote, VaultDoor, PriceTag, ValueBar, Gauge, Ruler, IOUCard, PersonCard, ItemTile, CheckRow, ChocolateBar, SnackBag, Bottle, Lucide `Icon`.

## Added from references

| ID | Name | What it does (frames) | Code | Reference clip |
|---|---|---|---|---|
| — | — | — | — | — |
