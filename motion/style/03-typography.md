# 03 Typography

Fonts are free Google Fonts loaded with `@remotion/google-fonts`. Sizes are **font-size in px @1080p**, derived from measured cap heights (cap ≈ 0.727 x size for Inter).

## 1. Families per mode

| Mode | Voice | Family | Weights |
|---|---|---|---|
| SIGNATURE | Everything: UI, labels, numbers, display, tags | **Inter only** (SoundMoney brand kit) | 600 SemiBold, 700 Bold, 900 Black |
| DOCUMENT | Facts, tags, HUD | **IBM Plex Mono** | 400, 500, 600, 700 |
| DOCUMENT | Years, big ideas | **Cormorant Garamond** | 600, caps |
| DOCUMENT | Props (baked in) | Special Elite (typewriter), Old Standard TT (newsprint) | 400/700 |
| LEDGER | Numbers, keywords | **Anton** | 400 (it is a heavy face) |
| LEDGER | Headline line | **Playfair Display Italic** | 400 italic, 800 italic for stressed words |
| LEDGER | Kickers, labels, axes, sources | **Courier Prime** (sources/axes), **Special Elite** (kickers/receipts) | 400/700 |

A composition may use **at most 2 families** (props excluded).

## 2. SIGNATURE type scale

| Role | Size | Weight | Tracking | Case | Colour |
|---|---|---|---|---|---|
| Display headline (rare: chapter titles) | 150 | Inter 900 (Black) | −0.02em (enters at +0.30em, `06` §4) | UPPER | `textPrimary` |
| Hero numeral (big stat) | 340 | Inter 900 (Black) | −0.02em | — | `textPrimary`; accent only on the unit/symbol (e.g. "%") |
| Numeral unit word ("every year") | 75 | Inter 600 | 0 | lower | #C7C6C3 |
| Panel title ("Trending") | 47 | Inter 600 | −0.01em | Sentence | `textPrimary` |
| Big stat in UI ("48,191") | 46 | Inter 700, tabular-nums | 0 | — | `textPrimary` + unit in 400 `textSecondary` |
| Rank / badge ("#1") | 44 | Inter 700 | 0 | — | `accent` |
| Card label | 33 | Inter 600 | 0 | Sentence | `textPrimary` |
| Button label | 32 | Inter 600 | 0 | Sentence | `textPrimary` on `skeleton2` |
| Secondary label | 30 | Inter 600 | 0 | Sentence | `textSecondary` |
| Name tag | 30 | Inter 700 | +0.06em | UPPER | `textPrimary` |
| Chapter number / code | 22 | Inter 600 | +0.15em | UPPER | `accent` |

Rules:
- Labels are 1–2 words, ≤ 14 chars, single line.
- Line-height is 1.1 for display and 1.0 for numeral + unit stacks.
- Real copy is replaced by **skeleton pills**: heights 17–20 px (title) / 15 px (body), widths 152–165 / 75–100 / 200–255 px, fully rounded, 15–20 px vertical rhythm.

## 3. DOCUMENT type scale

| Role | Size | Spec |
|---|---|---|
| Year | cap 115 px (Cormorant ~160) | Tracking **+0.6em**, flanked by 1 px rules 130 px long, last digit tip in red |
| Big idea ("TRAIN IT.") | cap 106 px (~148) | Cormorant 600 caps, +0.12em, `docWhite`, final "." in `redString` |
| Statement | cap 48 px (Plex Mono ~66) | 700, +0.15em, UPPER |
| Name tag | cap 23 px (32) | Plex Mono 600, +0.08em; the larger tag variant is cap 29 px (40) |
| Map label | cap 19 px (26) | Plex Mono 500, +0.2em, highlighted #F5B199 / dim #938078 |
| HUD year | cap 14 px (19) | Plex Mono 400, +0.15em, `redHud` |
| Counter | cap 48 px + label 14 px | Plex Mono 600, tabular, label +0.25em |

## 4. LEDGER type scale

| Role | Size | Spec |
|---|---|---|
| Hero number ("$117,000") | 230 (cap ~165) | Anton, 0 to −0.01em, `ledgerRed` (answer) or `ledgerInk` (fact), ~37%W wide |
| Keyword ("THE INTEREST") | 200 (cap ~142) | Anton, UPPER |
| Headline line | 88 (cap ~62) | Playfair 400 italic; stressed words 800 italic; ≤ 32 chars; lowercase start |
| Sub-line ("for every American") | 58 | Playfair italic |
| Kicker | cap 24 px | Special Elite, +0.15em, UPPER, `ledgerKicker` |
| Chart labels / axis years | 26 | Courier Prime 700, UPPER |
| Receipt rows | cap 18 px | Special Elite |
| Source line | 22 | Courier Prime, `ledgerSource`, x = 114, baseline y = 1026 (95%H) |
| Bar-end / chart tags | cap 22–32 px | Anton |

## 5. Text animation (pick by mode; never mix within one line)

| ID | Mode | Mechanics |
|---|---|---|
| **TX-BLUR** | SIGNATURE (default) | Per char: delay `i x 1 f`, opacity 0→1 and blur 14→0 px over 8 f, `EASE_OUT_CUBIC`. Line 2 starts +3 f |
| **TX-BLUR-OUT** | SIGNATURE | Per char L→R: delay `i x 1 f`, blur 0→20 px, opacity 1→0, 6 f |
| **TX-TRACK** | SIGNATURE display only | TX-BLUR + letter-spacing +0.30em → −0.02em over 11 f, `ENTER` |
| **TX-FADE-RISE** | SIGNATURE labels | opacity 0→1 over 3 f + translateY 8→0 px over 6 f, `ENTER` |
| **TX-COUNT** | SIGNATURE / LEDGER | Count-up, `EASE_OUT_QUAD`, 26–30 f, tabular-nums; lands on an audio hit |
| **TX-TYPE** | DOCUMENT tags | 50 chars/s (tags), 18 chars/s (statements); no caret |
| **TX-SERIF** | DOCUMENT big idea | Per letter: opacity 0→1 + blur 8→0 over 6 f, stagger 1.5 f |
| **TX-ODOMETER** | DOCUMENT years | Each changing digit scrolls 1 em in 4 f, `inOut(cubic)`, vertical blur 2 px while moving |
| **TX-WORD** | LEDGER headline | Per word on the spoken word: opacity 0→1 + y 14→0 over 6 f, `EASE_OUT_CUBIC`, colour #9C958B → #181511 |
| **TX-GLYPH** | LEDGER numbers/keywords | Per glyph in an overflow-hidden span: y 110% → 0 over 5 f, stagger 1 f, `EASE_OUT_CUBIC`, ±1.5° rotation and ±3 px jitter per glyph |
| **TX-RECEIPT** | LEDGER values | Typewriter at 23 chars/s |

**Banned everywhere:** whole-line opacity pops, per-letter bounce, scale-pop text, rainbow or gradient text, typewriter carets in DOCUMENT and LEDGER.
