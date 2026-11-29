# 04 Layout and components

## 1. Frame, margins, safe areas (16:9, 1920x1080)

| Item | Value |
|---|---|
| Outer margin (content block) | 176 px L / 184 px R (9.2% / 9.6%W); top and bottom 108 px (10%H) |
| Title-safe (labels, tags) | x 96–1824, y 54–1026 (5%) |
| Premiere overlay zone (keep clear for memes/GIFs) | **Lower-right 480x270 px** (x 1440–1920, y 810–1080) is never used for key info |
| Default focal point | (960, 540). Secondary zones at 13% / 48% / 82%W for 3-step processes, or 25% / 75%W for comparisons |
| Empty background | 55–80% of the frame in sparse beats. Dense "overload" beats may fill edge to edge and crop at the frame |
| Symmetry | Centre-symmetric by default. Asymmetry only for a flanking numeral (numeral left at x = 36, object centre-right) |

## 2. Spacing rhythm

| Token | px |
|---|---|
| `gutterDense` | 33 (dense grids) |
| `gutterHero` | 46 (hero grids, 2.4%W) |
| `objectToLabel` | 60 |
| `cardPadding` | 12% of card width (42–45 px for a 356 px card) |
| `pillRhythm` | 15–20 vertical |

## 3. Shape tokens (SIGNATURE)

| Token | Value |
|---|---|
| `radiusCard` | **20 px** (cards, windows, players, strips) |
| `radiusPanel` | 24 px (≥ 900 px wide panels) |
| `radiusButton` | 16 px |
| `radiusInset` | 11 px (screens inside cards) |
| `radiusTag` | 10 px |
| `radiusPill` | 999 px |
| Border | 1 px `rim` rgba(255,255,255,0.10), applied to every surface |
| Shadow (`shadowCard`) | `0 0 0 1px rgba(0,0,0,.55), 0 2px 4px rgba(0,0,0,.40), 0 40px 120px rgba(0,0,0,.50)` |
| Window title bar | 60 px high, divider 1 px #272729, traffic dots 12 px at 20 px spacing, inset 22 px |
| Icon | 68 px box, 4 px stroke, round caps (Lucide / Phosphor "regular" style), `textPrimary` |

## 4. Element size presets (SIGNATURE)

| Preset | Size (px) | %W |
|---|---|---|
| `heroCard` | 457x279 | 23.8 |
| `gridCard` | 316x193 | 16.5 |
| `iconCard` | 356x213 | 18.5 |
| `statusCard` | 284x180 | 14.8 |
| `slot` | 163x98 | 8.5 |
| `window` | 844x585 | 44 |
| `player` | 712x400 | 37 |
| `panel` | 969x787 | 50 |
| `button` | 323x73 | 16.8 |
| Grid examples | 6x5 of `gridCard` (pitch 349.5 x 226.5); 4x2 of `iconCard` with gap 46 | |

## 5. Component library (channel props)

Every component is built from §3 tokens. **Finance props are the channel's identity**: prefer them over generic SaaS UI.

| Component | Construction |
|---|---|
| `Card` | `card` fill, `radiusCard`, rim, `shadowCard`; optional 2–3 skeleton pills and a 48x38 glyph top-left |
| `SkeletonPill` | Rounded bar (`skeleton1/2/3`), heights per `03` §2 |
| `Window` | Card + title bar + traffic dots; body `surface0` |
| `LedgerCard` (prop) | Card with 4 rows: label pill left, right-aligned tabular amount (Inter 600 30 px), 1 px `divider` between rows, top row amount in `accent` |
| `BanknoteSkeleton` (prop) | 316x150 card, radius 12, inner 1 px rim inset 10 px, centre oval 70x70 `skeleton2`, denomination top-left in Inter 700 33 px, serial in Inter 600 18 px |
| `DeedCard` (prop) | 457x279 card, title "DEED" Inter 600 22 px +0.15em, 3 pills, 40 px seal circle in `accent` bottom-right |
| `VaultDoor` (prop) | 420 px circle `surface1`, 3 concentric 1 px rims, 8 bolts (16 px circles `skeleton2`) at 45°, handle cross 120 px; spins 90° over 20 f `MOVE` to open |
| `Ticker` (prop) | 1 px rim strip 1920x64 `surface0`, Inter 600 26 px items at 40 px gaps, scrolling 60 px/s linear; up = `ok`, down = `loss` |
| `BankWindow` (prop) | Window titled with an institution name tag; body holds a ledger or chart |
| `Sparkline` | 3 px `accent` stroke + fill gradient `accent` 15% → 0%; draws L→R over 18 f `MOVE` |
| `Connector` | Cubic path `M x1 y1 C x1+dx/2 y1, x2-dx/2 y2, x2 y2`, 2 px `connector`, end dot 5 px `iconMuted` |
| `Cursor` | White hand/arrow 60 px, 2 px black outline; glides 20 f `MOVE`; press = scale 0.9 for 3 f |
| `AgentSparkle` | 4-point star 36 px `accent`, slight 0.95↔1.05 scale breathing (60 f period); visits targets, 12 f per hop `MOVE` |
| `Badge` | 34 px circle; check (`okBadge`) / ban (`loss`) / rank (`accent` text) |
| `NameTag` | See `01` §2 |
| `LedgerRule` | 1 px `accent` line, draws L→R from x = 96 to 1824 over 18 f `MOVE`; chapter number Inter 600 22 px left |
| `Modal` | Card at `radiusCard` + 46 px stat + `button` |

## 6. Vertical (Shorts) 1080x1920

| Item | Value |
|---|---|
| Caption/UI safe zones | Top 220 px and bottom 420 px are reserved for the YouTube Shorts UI; key content sits in y 220–1500 |
| Scale | Use the 16:9 presets x 1.0 (do not scale up); grids reflow to 2–3 columns |
| Focal point | (540, 860) |
| Tags | Same specs, max width 900 px |
