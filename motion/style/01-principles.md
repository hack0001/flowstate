# 01 Principles: how the story is told on screen

## 1. Show, don't tell (hard rules)

| Rule | Number |
|---|---|
| **Subtitles / burnt-in captions** | **0.** Never. Narration is never repeated as on-screen text in SIGNATURE or DOCUMENT. The LEDGER mode headline is the single exception (§4) |
| On-screen words visible at once (SIGNATURE) | **≤ 6** (labels and numbers only) |
| On-screen words visible at once (DOCUMENT) | ≤ 10, not counting text baked into props |
| Labels per 30 s (SIGNATURE) | 4–8. The reference used 6 in 27 s |
| Max characters per label | 14 (SIGNATURE), 24 (name tag), 32 (LEDGER headline line) |
| Each beat proves **one** claim | 1 claim → 1 visual metaphor → ≤ 1 label |

Ideas are told with **objects that change state**. Each state change carries the meaning. Approved metaphor patterns, measured in the references:

| Idea | On-screen object and state change |
|---|---|
| Overload / scale | 1 card → clones explode ring by ring to fill the frame (v56 S1) |
| Process / conversion | Messy pile (±10° rotation) → processor window → neat slot grid (v56 S2) |
| Categorise / resolve | Skeleton placeholder → line icon, 4 f stagger (v56) |
| Scarcity / locked | Twin window blurred 14 px at 40% opacity + modal + counter ticking up (v56 S3) |
| Ranking / trend | Ranked rows + sparkline drawing L→R + accent "#1" (v56 S4) |
| Judgement / audit | Agent sparkle visits each card → check (OK green) or ban (accent) (v56 S5) |
| Before → after | Strike-through old claim (grey #616668) → new claim resolves (v58/v59) |
| Per-person scale | Icon array 21x6, one hero icon in accent, ringed (v59) |
| Time passing | Year odometer / split-flap counter (v58/v59) |
| Feedback becomes rule | Items stream along an arc into a document (v57) |

## 2. Name tags, not captions

People, places, institutions and objects are identified with **name tags pinned to exact pixel coordinates** on the subject. A name tag is never a caption.

| Spec | Value |
|---|---|
| Anchor | Exact px point on the subject (face centre, building, document line). Stored in the Shot Card as `anchor: [x,y]` |
| Leader line | 1 px, rgba(255,255,255,0.6) in SIGNATURE and DOCUMENT, at 30° up-right, length 60–120 px |
| Box | 18 px horizontal padding, height 58 px. SIGNATURE: `card` #1E2023, radius 10. DOCUMENT: #252F2D at 85%, radius 0 |
| Accent bar | 3 px left edge. SIGNATURE: `accent`. DOCUMENT: #C46355 |
| Type | SIGNATURE: Inter 700 30 px, UPPERCASE, +0.06em. DOCUMENT: IBM Plex Mono 600 32 px, +0.08em |
| Line 2 (optional) | Role/date, 22 px (Inter 600 / Plex Mono 400), `textSecondary` |
| In | The box grows from 18x58 to full width as the text types at **50 chars/s** (`floor((f-f0)*50/30)` chars). Leader draws first, over 6 f |
| Out | Types off in reverse at 50 chars/s, then the leader retracts over 6 f |
| On-screen time | min 45 f, max 120 f. **One tag on screen at a time** |
| Optional face box | 1 px dashed #D4E08A around the subject's face (DOCUMENT only) |

## 3. Cadence (engagement numbers)

| Metric | Target | Source |
|---|---|---|
| Micro-event interval (something enters/changes) | **every 15–30 f** (0.5–1.0 s) | v56 1.3 events/s, v59 0.4–0.8 s |
| Composition length | 120–150 f (4–5 s) | v56 4.6 s, v57 4.5 s |
| Longest allowed static hold | **45 f** in SIGNATURE (60 f only for a deliberate "let it land" beat) | v56 ≤ 1.5 s; v57 2.7 s was the weakest moment |
| Build-up before a reveal | **Accelerating cadence**: gaps 15, 10, 8, 5, 5, 4, 3 f | v56 pipeline |
| Hard cuts | 0 inside a composition. Between compositions only at a VO breath, with a blur-in (`07` T1) | v56, v57 |

## 4. LEDGER exception: editorial headline

In LEDGER mode only, the narrated sentence is set as **one editorial headline line** (Playfair Italic, ≤ 32 chars), revealed word by word on the spoken word (±1 f). It is a design element, not a subtitle. It is never at the bottom, never longer than one line plus a keyword, and never used outside LEDGER.

## 5. Originality rules (anti-generic)

This system must not look like an AI template or a copy of the references. These deltas are **mandatory**:

| Delta | Reference had | Channel has |
|---|---|---|
| Signature accent | Terracotta #C97A5D (v56) / lime #D3FC6B (v57) | **SoundMoney brand accents**: teal #2FB8AC (inflation/explainers) or gold #B8935A (wealth/gold/history), one per video, on brand base #16181C |
| Props | Generic SaaS UI (folders, players, repo cards) | **Finance artefacts in UI form**: ledger cards, banknote skeletons, deed cards, vault doors, price tickers, central-bank windows (`04` §5) |
| Identification | Floating labels | **Pixel-pinned name tags** (§2) in every mode |
| Section marker | None / brand logo | **Ledger rule**: a 1 px accent hairline that draws L→R across the frame (0.75–1.00 of W) over 18 f at each new chapter, with the chapter number in Inter 600 22 px |
| Data numbers | Anton red (v59) | Anton is kept in LEDGER, but the **currency symbol is set in gold in SIGNATURE** and red/black in LEDGER |
| Sting | Product logo | Channel sting (`10` §7): ledger rule + wordmark |

Avoid these generic-AI tells: purple/blue gradients, glassmorphism, neon glow, bouncy elastic pops (overshoot > 9%), stock 3D blobs, emoji badges, text on every beat, and constant-speed Ken Burns.

## 6. Memes, GIFs and edit transitions

These are added in Premiere **between** compositions, never inside one. Every composition therefore starts and ends on a **clean 6 f hold** (no motion), so it can be cut, re-ordered or overlaid in the edit.
