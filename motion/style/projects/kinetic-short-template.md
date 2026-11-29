# Kinetic Short template (vertical, 60 s)

Rebuilt frame by frame from a reference Short (480x752 screen recording, 62 s). Timing, layout, type sizes and motion were measured from the original frames. Content and media are swappable.
Code: `motion/templates/kinetic-short/KineticShort.tsx`, composition **KineticShort** (1080x1920 @ 30 fps, 1800 f).

## What was kept vs replaced

| Kept exactly (measured) | Replaced |
|---|---|
| Scene order, start/end frames, holds and gaps | Third-party logos and wordmarks → text wordmarks / generic icons |
| Type: heavy italic caps, sizes (cap 117–200 px @1080), white + one red | App-icon set → generic two-letter tiles in brand colours |
| Element positions (tile grid, ring radius 340, list pitch 157 px, cards) | Other people's posts, photos and game footage → labelled media slots |
| Motion: settle-in, slam-in, count-ups, highlight swipes, card dissolves | Claim text → your own script (Video 01 inflation figures, checked) |

Colours follow the SoundMoney brand kit: base #16181C, text #F0ECE2, red #C15049 for emphasis words, with teal and gold on the tiles.

## Motion vocabulary (frames @30)

| Move | Spec |
|---|---|
| **Settle** (most text) | opacity 0→1 in 3 f; colour #6E6E70 → final over 8 f; blur 5 → 0 px over the first 6 f |
| **Slam** (stamps, VS, lock) | scale 1.6–1.8 → 1.0, opacity 0.5 → 1 over 5 f, cubic ease-out |
| **Banner** | full-width red bar at −5°, slides from x −900 px and scales 1.25 → 1 over 5 f |
| **Card dissolve** | opacity 0→1 and scale 1.06 → 1 over 8 f, while the previous scene fades over 8 f |
| **Highlight swipe** | red (38% alpha) box grows L→R behind the words over 8 f |
| **Count** | linear-eased number change over 16 f; starts grey, turns white over 6 f |
| **Tile pop** | scale 0.6 → 1 and opacity over 5 f, stagger 3 f (grid), 2 f (ring), 4 f (list) |
| **Scene out** | fade to background over 8–10 f |

## Scene map

| # | Global frames | Beat | Slots / text |
|---|---|---|---|
| 1 | 0–128 | Wordmark → 7 tiles pop → price counts down → stamp | wordmark, tiles, from/to, suffix, stamp |
| — | 128–156 | Empty hold (meme or cut point) | — |
| 2 | 156–262 | Icon + name → pill → two-tone big line → pointer | icon, name, pill, big[2] |
| 3 | 254–328 | Post card with highlight + video slot | post text, media |
| 4 | 326–484 | "TITLE ×" + red word swaps ×3 over B-roll | title, words[3], media[3], credit |
| 5 | 480–620 | Post card + image card rises + banner | text, highlight words, image, banner |
| 6 | 620–660 | Three stacked lines | lines[3] |
| 7 | 656–740 | Two-line title (white / red) + reaction image | lines[2], media |
| 8 | 738–870 | Article card → moves up, mono card slides in, highlights, banner | article, mono lines, banner |
| 9 | 880–1032 | Pill → big number counts → "TO" → second number → red unit + reaction | pill, a, b, unit, media[2] |
| 10 | 1032–1218 | Ring of 7 tiles around person → lock → big red word → pill → "?" | pill, word |
| 11 | 1218–1376 | Pill + list card, lines highlighted one by one | head, lines[8], foot |
| 12 | 1380–1478 | 7 rows: tile → arrow → word, then pill | items[7], pill |
| 13 | 1476–1566 | Info card with highlight | title, sub, body |
| 14 | 1564–1646 | Icon + big stat + label + reaction image | icon, number, label, media |
| — | 1646–1662 | Empty hold | — |
| 15 | 1662–1722 | Name A → VS slam → name B slides in | a, b, icon |
| 16 | 1720–1800 | Small brand line + 3-line closing question (white / red / white) | top, lines[3] |

## Using it for a new video

1. Open Flowstate → **Motion Studio**, start a new project from a preset and edit each scene's text, numbers, icons and media. It autosaves.
2. Put media in `public/motion/media/` and set `src` on each slot (`video: true` for clips). Empty slots show a labelled placeholder.
3. Attach Reference Bank clips to scenes and use **Copy recreation brief** when a scene needs a new move.
4. Render: download the props JSON, then `npm run motion:render -- KineticShort out/short.mp4 --props=./short.json --crf=18` (one segment: `KS-01`…`KS-16`).
5. To retime to a voiceover, change the scene `from`/`to` frames in `SCENES` and `meta.ts`.

QA notes: white screenshot cards and the 2 s stat hold (scene 14) are deliberate for this format, so this template is exempt from QA checks A3/A5.
