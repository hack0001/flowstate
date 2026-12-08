---
name: soundmoney-motion
description: Use when planning or building 2D motion-graphics animations for the SoundMoney YouTube channel (long-form 16:9 or Shorts) in Remotion, from a script, a Flowstate Animation Plan build brief, or a Reference Bank recreation brief.
---

# SoundMoney Motion System (v0.3)

Produce 2D motion graphics in Remotion that match the channel's measured style. **Every visual decision is a number or a token from this system.** Never use an adjective as an instruction.

## Where things live

- **Code and rules:** the Flowstate repo (`hack0001/flowstate`). Rules in `motion/style/` (this folder), 16:9 code kit in `motion/kit/`, vertical template in `motion/templates/kinetic-short/`, every composition registered in `motion/remotion/Root.tsx`.
- **Planning:** Flowstate → **Animation Plans** (`/motion/plans`): script sections, shot ideas, status, attached Reference Bank clips. Its "Copy build brief" output is the normal starting point.
- **References:** Flowstate → **Reference Bank** (`/references`). A clip's notes say what to take from it; match the *motion*, never copy artwork, logos, footage or characters.
- **Assets and delivery:** SOUND MONEY HQ Google Drive (`FLOWSTATE.md` has folder IDs). Clips go to the video's `05_GRAPHICS/Animations/`.

## Inputs (ask only if missing)

1. A build brief from Animation Plans, or the script / VO (word timestamps if available; otherwise estimate 2.6 words/s and mark `est`).
2. Output: 16:9 1920x1080 (default) or Shorts 1080x1920.
3. Facts and sources for every number shown. **Never invent data.** Unsourced figures show `[SOURCE NEEDED]`.

## Workflow

1. **Read the system.** `README.md`, `01-principles.md`, `MOVES.md`, and the mode file(s) needed (`10`/`11`/`12`). Load `02`–`09` when a value is needed. Never rely on memory for values.
2. **Ideas (planning stage).** Per script section: split into beats of one claim each (120–150 f per composition, a micro-event every 15–30 f). Pick the mode (SIGNATURE ≥ 70% of runtime; DOCUMENT for people/places/dates/evidence, 8–25 s; LEDGER for numbers/comparisons, 5–25 s; max 1 mode change per 20 s). Prefer moves from `MOVES.md` and props from `ASSETS.md`. Vary moves across neighbouring sections.
3. **Shot Cards.** One per beat (`08` §3): camera codes, objects, beats in frames, NameTags with pixel anchors, ≤ 6 on-screen words, SFX frames, exit transition ID. Save them to `motion/style/projects/<video>-s<N>-shotcards.md`.
4. **Approval.** Build only shots marked *approved* in the plan (or approved in chat). Show the Shot Card list first when a piece is longer than 60 s.
5. **Build** in `motion/kit/<video>-s<N>/`, one component per composition, registered in `motion/remotion/Root.tsx` inside `withAccent(<accent>, …)`. Import easing tokens (no literal beziers) and colours only from `motion/kit/system/tokens.ts`.
6. **Reference clips — look at them.** Open the brief's Claude view (`/motion/claude?plan=<id>` on the live Flowstate site) with Claude in Chrome, signed in. For each attached clip, watch the recording if there is one and read every frame sheet (zoom into each sheet; frames are labelled `f<number>` at 30 fps from the clip's in point). Measure the move from the labels: start and end frame of each element, distances as a fraction of the frame, easing (where it speeds up and settles), overshoot. If a clip has no frames, ask the creator to press **Record for Claude** / **Make frames** on it rather than guessing from the notes. Read its **audio sheet** too (waveform, hit frames, BPM) and the plan's Audio panel (music, voiceover, SFX style), and time hits per `09-sound-sync.md`. Then implement it with this system's tokens. If it is reusable, make it a component in `motion/kit/sig|ledger|doc` or `motion/kit/assets/props` and add a row to `MOVES.md` → "Added from references".
7. **Check before rendering.** Stills at the 3–4 busiest frames and each transition midpoint; look at them. Fix overlaps, clipping, illegible text, wrong anchors.
8. **Render** `npm run motion:render -- <CompId> out/<name>.mp4 --crf=18` (`--scale=2` for 4K), then `python3 motion/tools/qa.py out/<name>.mp4 --mode <mode> --accent <accent>` and the manual checks in `14`. Fix any FAIL, re-render only that composition.
9. **Deliver** one MP4 per beat named `S<section>-<nn>-<Name>.mp4` with a 6 f clean hold at start and end, plus the Shot Cards and the VO/SFX cue list (`09`). Upload the MP4s to the video's Drive `05_GRAPHICS/Animations/`, then in the Claude view paste each clip's Drive link and press **Mark built**.

## Non-negotiables

- **No subtitles.** People, places and institutions get pixel-pinned NameTags (Inter 700 30 px in SIGNATURE, Plex Mono in DOCUMENT; 50 chars/s, one at a time).
- **SoundMoney brand kit**: base #16181C, text #F0ECE2, ONE accent per video (teal #2FB8AC for inflation/explainers, gold #B8935A for wealth/gold/history) ≤ 2% of pixels, red #C15049 sparingly. Cards #25282F, radius 20, 1 px rim rgba(255,255,255,.10).
- **Inter only** in SIGNATURE (600 / 700 / 900); editorial fonts only inside DOCUMENT and LEDGER segments.
- Moves `MOVE` (0.58,0.05,0.38,1) over 15–20 f; entries `ENTER` (0.16,1,0.3,1) over 10 f; exits accelerate; velocity matched across hand-offs; 0% overshoot except `POP` (max 1 per composition), `PAPER` and `STAMP`.
- No static hold > 45 f (SIGNATURE). DOCUMENT camera never stops (creep +0.7–3.6%/s).
- Visual changes lead the next VO phrase by 3–6 f and land in breaths. SFX hits sit on the settle frame.
- Banned: gradients on surfaces, grain in SIGNATURE, glass, neon, bounce, emoji badges, stock 3D, real screenshots, text on every beat, constant-speed Ken Burns, other creators' artwork or logos.

## Updating the system

When the creator approves or rejects something, record it **as a number** in the relevant `motion/style/*.md` file, add a line to `CHANGELOG.md` (date, file, old → new value, reason), add new reusable moves to `MOVES.md`, and keep this file's non-negotiables in sync.
