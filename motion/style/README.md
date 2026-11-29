# SoundMoney Motion System, v0.2 (Ledger Motion System)

> Colours and fonts follow the **SoundMoney brand kit** (base #16181C, text #F0ECE2, one accent per video: teal #2FB8AC or gold #B8935A, red #C15049 sparingly, Inter). See `02-color.md` §0.

A numeric style system for 2D motion graphics in a finance/history YouTube channel, built in **Remotion** (React/SVG/CSS). Three.js is reserved for later 3D work.
It was reverse-engineered frame by frame from four reference clips (`reference/`). The rule throughout is **numbers, never adjectives**: every look and move is a token with a value.

## The three modes

| Mode | Use | Share of runtime | Source | File |
|---|---|---|---|---|
| **SIGNATURE** | Default. The channel's look | ≥ 70% | v56 look + v57 transition engine | `10-mode-signature.md` |
| **DOCUMENT** | Mini-segments for evidence, people, places and dates | ≤ 15%, 8–25 s per segment | v58 | `11-mode-document.md` |
| **LEDGER** | Data break-ups for big numbers, charts and comparisons | ≤ 15%, 5–25 s per segment | v59 | `12-mode-ledger.md` |

Rules for switching modes:
- Never more than **one mode change per 20 s**.
- Always enter and exit a mode through its own transition (`07-transitions.md`).

## File map

| File | What it fixes |
|---|---|
| `01-principles.md` | Storytelling on screen: show-don't-tell, no subtitles, name tags, cadence, originality rules |
| `02-color.md` | Every colour token per mode, with usage % caps |
| `03-typography.md` | Fonts, sizes in px at 1080p, tracking, text animation |
| `04-layout-components.md` | Grid, safe areas, radii, shadows, component specs |
| `05-texture-finish.md` | Grain, vignette, blur, paper and photo grade (per mode) |
| `06-motion.md` | Easing tokens, durations, staggers, springs |
| `07-transitions.md` | Every transition with frame-exact mechanics |
| `08-camera-shot-language.md` | Camera vocabulary and the **Shot Card** format for writing scenes in numbers |
| `09-sound-sync.md` | How visuals lock to VO and SFX |
| `10–12-mode-*.md` | One-page cheat sheet per mode |
| `13-remotion-implementation.md` | Project structure, tokens file and component contracts |
| `14-qa-checklist.md` | Measurable pass/fail checks before export |
| `MOVES.md` | **Built and approved moves** with code locations — reuse before inventing |
| `ASSETS.md` | The reusable asset bank: props, icons, media, scene templates |
| `FLOWSTATE.md` | Where everything lives in SOUND MONEY HQ (Drive) and how Flowstate and the skill use it |
| `projects/` | Shot cards per video (e.g. `video01-s8-shotcards.md`) |
| `SKILL.md` | The workflow Claude follows (also saved as a Claude skill) |
| `reference/` | Raw frame-by-frame analyses (v56–v59) and key frames |

## Global constants

- Canvas **1920x1080 @ 30 fps** (render 3840x2160 with `--scale=2` for 4K). Shorts are 1080x1920; see `04` §6.
- All sizes are in px @1080p. All durations are in frames @30 fps (**f**). 1 f = 33.3 ms.
- Origin is top-left. Positions are also given as %W / %H.

## How to brief a scene

Write a **Shot Card** (`08` §3) for each beat. Pick a mode, then use only that mode's tokens. If a value isn't in the system, add it to the system before using it, so it stays consistent across videos.
