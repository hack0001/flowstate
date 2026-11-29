# 10 Mode: SIGNATURE (default, ≥ 70% of runtime)

**In one line:** finance artefacts drawn as dark skeleton UI on the flat SoundMoney base #16181C, one brand accent (teal or gold, per video), Inter only, `MOVE`-eased layout morphs, and momentum hand-offs between compositions.

## 1. Twelve traits (all numeric)

1. Stage `bg` #16181C (brand base), flat, 0 grain, no vignette (optional vignette, −42% corners).
2. Grey ladder #1B1E23 → #1F2228 → #25282F → #363A43 / #4A4F59 / #626873 → #7A808B → text #F0ECE2 (brand).
3. Copy is drawn as skeleton pills (15–20 px tall). ≤ 6 real words on screen, ≤ 14 chars per label.
4. One brand accent per video (**teal #2FB8AC** or **gold #B8935A**), ≤ 2% of pixels, marks the subject of the beat and "done/up". Red #C15049 = problem (once per composition).
5. Radius 20 px everywhere; 1 px rim rgba(255,255,255,0.10); shadow `0 40px 120px rgba(0,0,0,.5)` + 1 px dark halo.
6. Moves `MOVE` (0.58,0.05,0.38,1) over 15–20 f; entries `ENTER` (0.16,1,0.3,1) over 10 f; 0% overshoot (`POP` max 1 per composition).
7. Camera: `LOCK`, plus `OPEN-ZOOM` 1.43→1.00 / 39 f and `PUSH-S` 1.12 / 10 f with dim to 0.45.
8. Stagger: 1 f/ring, 2 f/row, 3 f/card, 4 f/icon. Accelerating build gaps 15-10-8-5-5-4-3 f.
9. A micro-event every 15–30 f; no static hold > 45 f.
10. Compositions of 120–150 f, joined by T4 momentum hand-off / T5 slit / T6 FLIP; T1 breath cuts on VO pauses.
11. Text resolves with TX-BLUR (1 f/char, blur 14→0, 8 f); display text uses TX-TRACK.
12. Pixel-pinned name tags (Inter 700 30 px uppercase, +0.06em, 3 px accent bar) instead of captions.

## 2. Composition recipes

| Recipe | Beats (frames from the composition start) |
|---|---|
| **Overload** | 0: hero card, 6 f hold → 6: clones spawn 1 f/ring + `OPEN-ZOOM` 39 f → 50: hold 30 f → 80: cursor glides 20 f → 100: hover on target (3 f) → 110: badge |
| **Pipeline** | 0: pile (±10° rot) left, processor window centre, empty slot grid right (all `ENTER` 10 f, 3 f stagger) → 30: items fly pile→window→slot, 15 f each `MOVE`, gaps 15-10-8-5-5-4-3 → +6: window fades 6 f → T6 FLIP into a centred grid 12 f → icon swaps 4 f stagger |
| **Locked/scarce** | 0: window rises 8 px `ENTER` 7 f → 30: interaction (cursor click) → 60: T7 push −485 px, twin window from right, blurred 14 px at 0.40 → 78: modal `ENTER` 10 f; counter ticks +6.7/s |
| **Ranking** | 0: detail card rises 13 px / 6 f → 12: node → 20: connector draws 15 f → 40: node grows into pill row (T6) → 60: panel grows (T6) → 66: rows stagger 2 f → 72: sparklines draw 18 f → 90: "#1" in `accent` |
| **Audit** | 0: main card → 8: 5 cards fan out from behind, 3 f stagger, 10 f `ENTER` → 20: `AgentSparkle` appears → 30+: visits each card 12 f/hop; tint `accentTint`, badge ✓/✕ → `PUSH-S` on the exception → scan line 24 f → pull-back 9 f |
| **Numeral flank** | 0: object centre-right (POP 13 f) → 10: numeral Inter 900 340 px at x = 36 counts up 26 f (TX-COUNT) → unit word TX-BLUR 14 f |

## 3. Finance prop set (use these instead of generic UI)

`LedgerCard`, `BanknoteSkeleton`, `DeedCard`, `VaultDoor`, `Ticker`, `BankWindow`, `Sparkline` + `Connector` + `Badge` + `AgentSparkle` (specs in `04` §5).

## 4. Chapter open (T13 → T3)

0: `bg` 6 f → 6: ledger rule draws x 96→1824 over 18 f `MOVE` at y = 540 → 12: chapter code "CH.03" Inter 600 22 px in the accent types at 50 chars/s above the rule's left end → 30: title TX-TRACK (Inter 900, 150 px) centred at y = 470 → hold 30 f → T3 fade-sink.

## 5. Don'ts

Pure black, gradients, grain, glass, neon, any second saturated accent, bouncing, text on every beat, real screenshots, elements clipped by the frame edge (except deliberate "overload" fills), tiny text < 22 px, and holds > 45 f.

## 6. Shorts (1080x1920)

Same tokens. Focal (540, 860); grids reflow to 2–3 columns; keep y < 220 and y > 1500 free.

## 7. Channel sting (end of video, 75 f)

The ledger rule draws (18 f) → the wordmark (Inter 900 64 px, `textPrimary`) TX-BLUR above it → an accent sweep (a 120 px wide linear-gradient highlight at 25% alpha) travels along the rule over 12 f → hold 24 f.
