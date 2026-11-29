# 02 Colour

All hex values were sampled from the references (5x5 or larger patch medians). The "Src" column shows the clip each value came from. **Usage caps are percentages of frame pixels**; check them with `14-qa-checklist.md`.

## 0. Source of truth: SoundMoney brand kit

Colours come from the SoundMoney brand kit (`flowstate/SoundMoney-Visual-Brand-Kit.md`; Drive: `SOUND MONEY HQ/01_BRAND`). If they ever disagree, the **brand kit wins**: update this file and `motion/kit/system/tokens.ts`, and log the change in CHANGELOG.

| Brand role | Hex | Use in motion |
|---|---|---|
| Base | **#16181C** | Stage background in every SIGNATURE frame |
| Text | **#F0ECE2** | Primary text and line icons |
| Gold accent | **#B8935A** | Accent for wealth-protection, gold and monetary-history videos |
| Teal accent | **#2FB8AC** | Accent for inflation-data and "how money works" explainer videos |
| Red | **#C15049** | Problem / loss / urgency. Sparingly: max once per composition in SIGNATURE |

**One accent per video**, chosen by content type and set once per composition with `setAccent('teal' | 'gold')`. Never use gold and teal together. Red is the only second colour allowed alongside the accent.

## 1. SIGNATURE palette (built on the brand base)

| Token | Hex | Use |
|---|---|---|
| `bg` | **#16181C** | Stage. Flat: no gradient, no grain |
| `vignetteEdge` | #0F1114 | Optional vignette corner |
| `surface0` | #1B1E23 | Container, window body, empty slots |
| `surface1` | #1F2228 | Panels, strips |
| `card` | **#25282F** | Raised card, modal, highlighted row |
| `cardHover` | #2A2E36 | Hover/active card |
| `rim` | rgba(255,255,255,0.10) | 1 px border on every surface |
| `divider` | #2E3138 | Dividers |
| `halo` | #0E0F12 | 1 px dark halo outside the rim |
| `skeleton1` / `2` / `3` | #363A43 / #4A4F59 / #626873 | Skeleton pills and placeholders (dark → light) |
| `iconMuted` | #7A808B | Inactive icons |
| `connector` | #50545C | Node connector lines |
| `textPrimary` | **#F0ECE2** | Brand text: type and line icons |
| `textSecondary` | #8A8D94 | Secondary labels |
| `accent` | **teal #2FB8AC or gold #B8935A** (per video) | Subject of the beat: one element at a time |
| `accentTint` | accent at 12% over `surface1` (teal → #233739, gold → #30302F) | Highlighted card fill |
| `ok` / `okBadge` | = `accent` | Done / approved / up (no separate green; brand allows max 2 colours) |
| `loss` | **#C15049** | Problem / loss / down. Max once per composition |
| `traffic` | #E15D4D, #F3BC4D, #5FC350 | macOS window dots only |

Caps per frame:
- `bg` 23–81%
- surfaces 16–62%
- light greys/text 2–15%
- **`accent` ≤ 2.0%**
- `loss` ≤ 1.0%

Never colour a whole card; the most you can do is `accentTint`. Big numerals are set in `textPrimary` with the accent only on the unit or symbol (e.g. "2" in text colour and "%" in teal).

Colour means the same thing in every video:
- **accent** = the subject / the answer / done
- **red** = problem / down
- **blur + 40% opacity** = unavailable / locked

## 2. DOCUMENT palette (archive wall)

| Token | Hex | Use |
|---|---|---|
| `docBgFar` | #040B0A | Corners (luma 4–9) |
| `docBgNear` | #12181A | Ground near the subject (luma 22) |
| `docMapLand` | #252E2F | Map land |
| `docMapWater` | #0B100F | Map lakes/sea silhouettes, 1 px rim +40 luma |
| `photoHi` | #D2E8E1 | Photo highlight (mint-teal tint) |
| `photoLo` | #030505 | Photo shadow (crushed) |
| `photoBorder` | #D0D4CC | Print border |
| `paper` | #E2E2C5 | Newspaper / document paper |
| `paperBurn` | #B5B79F | Paper edge burn |
| `paperBright` | #FBFAF1 | Typewritten sheet ("light table") |
| `inkNews` | #2F2E1F | Newspaper ink |
| `inkType` | #4C5048 | Typewriter ink |
| `redInk` | #D67366 | Red pen circles/underlines on paper, 4 px |
| `redString` | #C15049 (brand red) | String, strike, arcs, pins |
| `redTag` | #C15049 (brand red) | Name-tag bar |
| `redHud` | #B0503F | Timeline HUD year |
| `tagBox` | #252F2D @ 85% | Name-tag box |
| `docWhite` | #EEFDF7 | Tag/headline white (cool) |
| `docGrey` | #616668 | Struck / de-emphasised text |
| `glowCore` | #FAF2CC | Pin glow core (halo r = 60 px) |
| `redWash` | #7A3A2C, soft-light, peak 0.7 | Full-frame emphasis wash, 27 f |

Caps:
- dark teal ground ~70%
- archival cream/grey ~20%
- white type ~7%
- **red family ≤ 3%**

Photos are always teal-tinted B&W. Never sepia them, and never show them in full colour.

## 3. LEDGER palette (grid paper)

| Token | Hex | Use |
|---|---|---|
| `ledgerPaper` | **#ECE5DE** | Ground centre |
| `ledgerEdge` | #DCD6CC (mid-edge), #C8C1B7 (corner) | Vignette, bottom-weighted |
| `ledgerGrid` | #D7D2C8 | 2 px grid lines, 45.7 px pitch (use 46) |
| `ledgerCard` | #F7F2ED | Receipts, cards |
| `ledgerTag` | #E6E1DC | Torn counter tag |
| `ledgerRed` | **#C15049** (brand red) | The answer / danger: numbers, bars, underline, stamp |
| `ledgerInk` | **#181511** | Warm black: icons, bars, text (never #000 on paper) |
| `ledgerKicker` | #27221B | Kicker text |
| `ledgerSource` | #8A8378 | Source lines |
| `ledgerHighlight` | **= accent** (teal or gold) | Highlighter, keyword box (replaces the reference's yellow to stay within brand colours) |
| `ledgerMoneyDark` / `Light` | #537658 / #8AAE8E | Inside banknote imagery only |
| `ledgerNight` | #16181C (brand base) | Inversion finale ground |
| `ledgerNightText` | #F4F2F0 | White italic on night |
| `ledgerNightDim` | #565452 | Dimmed prior claims |

Caps:
- paper 78–85%
- ink 6–12%
- **red 3–8%** (≤ 10% with a red bar)
- **yellow ≤ 2%**
- green only inside money imagery

**Channel delta:** in LEDGER, the "you" hero icon, the highlighter and the live-counter currency sign use the video's `accent`, so the channel colour carries through every mode.

## 4. Cross-mode constants

- The video's accent (teal or gold) appears in **every** mode: the SIGNATURE accent, the DOCUMENT HUD caret, the LEDGER highlighter and "you" icon.
- Brand red #C15049 means "problem" in every mode.
- Pure #FFFFFF and pure #000000 are banned everywhere.
