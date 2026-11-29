# Flowstate and SOUND MONEY HQ integration

Flowstate (`github.com/hack0001/flowstate`) is the channel's workflow app. Its central asset hub is the **SOUND MONEY HQ** Google Drive folder, which Flowstate's *Brand Assets* panel shows live inside the Scripting and Storyboard stages. The motion system therefore lives **in that Drive**, not in a separate tool, so it appears in Flowstate with no code changes.

## Where everything lives

| What | Drive location (SOUND MONEY HQ/…) | Folder ID |
|---|---|---|
| Brand kit (source of truth for colours and fonts) | `01_BRAND/` (+ repo `SoundMoney-Visual-Brand-Kit.md`) | `1fh_RT7dSDCDRKfD5MYj73RXTH0k1_CFA` |
| **Motion system docs** (this folder, SKILL.md, catalogue previews) | `01_BRAND/Brand Guidelines/Motion System/` | `14-vedbFq30namFnXdw87jpKpArmNYHo8` |
| **Code kit** (Remotion project zip) | `03_AFTER_EFFECTS/Remotion_Kit/` (next to Scenes, Transitions, Charts, mogrts) | `1iW4EM6PzbN9zbFaK2YwNbiFLazB8KGI7` |
| Reusable media (images, maps, icons, memes) | `02_ASSET_LIBRARY/` (Money, Gold, Banking, Government, Markets, Economy, Commodities, Maps, Arrow_Symbols, Sound Money Memes) | `1Ztro3pSoFuiDm_gFPSYBwraPxKVtjnSe` |
| Audio / SFX | `05_AUDIO/` | `1nWl3_ImjKqjyYOCYZlCNaVlV5y0V-o4c` |
| Premiere templates and mogrts | `04_PREMIERE/` | `1Yi8nK78BGZR4FJZI4KUaWbaUr9OvsEk2` |
| **Per-video animation clips** | `07_PROJECTS/LONGFORM/<video>/05_GRAPHICS/Animations/` | per video |
| Per-video voiceover (for retiming) | `07_PROJECTS/LONGFORM/<video>/03_VOICEOVER/` | per video |

Video 01 folder: `07_PROJECTS/LONGFORM/If you dont understand inflation you dont unerstand money` (`1pp9iEdMZWIruO51bGZYn6YlU_v-X6mm7`), graphics `05_GRAPHICS` (`1g6Fc7_xZAF29W8-kiKrceURcZRgdwPIl`), clips in `05_GRAPHICS/Animations` (`1qOCfsiISsqBrYuUdIbyjL1qZtQtKrXjW`).

## How the skill uses it

1. **Brand:** read `SoundMoney-Visual-Brand-Kit.md` from the Flowstate repo (or `01_BRAND`). Pick the accent from the video's content type (teal = inflation/explainer, gold = wealth/gold/history).
2. **Script and storyboard:** take the script from the video's `01_SCRIPT` folder (or the Flowstate Script Editor). Lines tagged **ANIMATION** or **TEXT ON SCREEN** in Flowstate's storyboard are the beats to animate; MEME / B-ROLL / IMAGE lines are left for Premiere.
3. **Assets:** before drawing anything, check `02_ASSET_LIBRARY` and the code bank (`ASSETS.md`). Download media into `public/motion/assets/` and register it in `media.json` with its Drive file ID.
4. **Voiceover sync:** if `03_VOICEOVER` has the VO plus a Premiere-exported SRT, retime every clip to the word timestamps before rendering.
5. **Delivery:** upload each clip to `05_GRAPHICS/Animations/`, named `S<section>-<nn>-<Name>.mp4`, plus the section preview and shot cards.

## Motion tools inside Flowstate (built)

| Page | What it does | Data |
|---|---|---|
| **Animation Plans** (`/motion/plans`) | Per video: import the script from its Google Doc, split into sections, draft shot ideas with Claude (this style system as the brief), attach Reference Bank clips, approve shots, copy a build brief | `motion_plans`, `motion_shots` (migration 061) |
| **Motion Studio** (`/motion`) | Edit the Kinetic Short template live, autosaves, attach reference clips per scene, copy recreation brief, export render props | `motion_projects` (052, 060) |
| **Reference Bank** (`/references`) | Store Shorts / long-form references (upload or YouTube), mark clips with in/out, tags and notes | `motion_references`, `motion_reference_clips` (060) |

The build brief copied from Animation Plans is the hand-off to Claude: paste it into a Claude session on this repo. Claude reads `CLAUDE.md` → `motion/style/SKILL.md`, builds the approved shots in `motion/kit/`, renders and QA-checks them, and adds any new reusable move to `MOVES.md`.
