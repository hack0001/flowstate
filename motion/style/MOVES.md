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

### Ranking race (bar chart race) — `motion/templates/ranking-race/`
Composition `RankingRace` (props `{content: RaceContent}`), preset `GOLD_RESERVES_RACE` (`Short-GoldReserves`, `Short-GoldReserves30`).
Steps = one per year `{label, values, weight?}`; ranks ease (cubic in-out) between steps, values roll linearly, top N shown (default 10),
row 70 px + 12 px gap from y 640, name column 300 px right-aligned, bar max 470 px, value after the bar end. Event tags at y 1545 (rotate −3°, scale 1.25→1 in 5 f).
End card at the last 7% (≥ 90 f): bars fade to 8%, kicker + 3 big lines. Reference: youtube.com/shorts/iAro8sLvaBI.

### Ransom-note boxes + torn label card (vox-style map) — reference: x.com/bruceisrich/status/2129928851094388986
- **Ransom-note word**: each character on its own paper tile (pad 6–10 px), tiles alternate black-on-cream / cream-on-black / black-on-yellow,
  mixed serif + typewriter faces, rotation random ±4°, y-jitter ±6 px; tiles drop in one by one, 2–3 f apart, each scale 1.3→1 over 4 f with a 1 f overshoot. Use for 1–3 short hits ("1867", "$7.2M").
- **Torn label card**: cream card, rough torn bottom edge, yellow "FIG. 01" tab top-left; serif text types on at ~2 chars/f.
- **Vintage map fill**: engraved paper map with hatching; region goes crosshatch → solid ochre over 12–18 f while the camera pans/zooms (ease-in-out, 40–60 f).
- Don't copy the creator's artwork — rebuild the move in SoundMoney colours.
