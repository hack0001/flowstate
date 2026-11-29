# 14 QA checklist (pass/fail before export)

Run `python3 motion/tools/qa.py <video.mp4> --mode signature|document|ledger`. It samples at 15 fps and checks the automated rows below. Check the manual rows by eye on the busiest stills.

## Automated

| # | Check | Pass |
|---|---|---|
| A1 | Accent pixels (RGB distance < 30 from the video accent: `--accent teal` #2FB8AC or `gold` #B8935A), per frame | max ≤ 2.0% (SIGNATURE) |
| A2 | Saturated pixels (HSV S > 0.45, V > 0.35) | ≤ 3% SIGNATURE, ≤ 4% DOCUMENT, ≤ 15% LEDGER |
| A3 | Longest static run (< 0.05% of pixels change by > 8 levels). Small typed text (receipts, tags) can read as static here, so confirm by eye | ≤ 45 f SIGNATURE / LEDGER; ≤ 15 f DOCUMENT (creep never stops) |
| A4 | Background median (SIGNATURE frames with ≥ 40% dark pixels) | #16181C ± 3 (brand base) |
| A5 | Pure white pixels (≥ 250 on all channels) | ≤ 0.2% |
| A6 | Hard cuts (frame diff spike > 4x median and > 18) | 0 inside a composition; each one must sit on a VO breath. Fast camera travel can also trigger it, so confirm each flag by eye on 8 consecutive frames |

## Manual

| # | Check |
|---|---|
| M1 | No subtitles. Words on screen ≤ 6 (SIGNATURE) / ≤ 10 (DOCUMENT) / one headline (LEDGER) |
| M2 | Every person, place and institution is identified with a pixel-pinned NameTag, and only one tag is on screen at a time |
| M3 | Every easing comes from a token in `06`; there are no literal beziers in scene code |
| M4 | Nothing overshoots except `POP` (max 1 per composition), `PAPER` and `STAMP` |
| M5 | Radius 20 / rim 1 px rgba(255,255,255,.10) on every SIGNATURE surface |
| M6 | Every LEDGER page has a source line; DOCUMENT facts are sourced in the Shot Card |
| M7 | The lower-right 480x270 zone is clear of key info (reserved for memes/GIFs) |
| M8 | Each exported clip starts and ends on a 6 f clean hold |
| M9 | Mode changes ≤ 1 per 20 s; each one uses its M-transition |
| M10 | Fonts render (no fallback serif or sans); text ≥ 22 px |
| M11 | Facts and numbers on screen are verified against a cited source. **No invented data** |
