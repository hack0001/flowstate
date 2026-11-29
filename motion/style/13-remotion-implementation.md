# 13 Remotion implementation

The code kit lives in `motion/kit/`. Every token in these docs exists as code there, and the demo (`motion/kit/demo/Demo.tsx`) uses all three modes.

## 1. Project structure (Flowstate repo)

```
motion/
  style/                      # this style system (read before building)
  system/                     # brand.ts, fonts.ts (shared font loader), icons.tsx — used by templates
  kit/                        # 16:9 kit
    system/tokens.ts          # SIG / DOC / LED colours, radii, shadows, size presets, setAccent()
    system/easing.ts          # MOVE, ENTER, ENTER_OFF, EXIT_FADE, EXIT_OFF, ZOOM, CAM_DOC, ARRIVE, STORY, RERANK, SPRING.*
                              # helpers: prog(f,start,dur,ease), spr(f,start,cfg), zoomLog(...)
    system/fonts.ts           # loads all faces from public/motion/fonts
    sig/index.tsx             # SIGNATURE: Card, Pill, enterStyle, BlurText (TX-BLUR/OUT/TRACK), NameTag, LedgerRule,
                              #            Banknote, VaultDoor, Connector, Camera
    ledger/index.tsx          # LEDGER: Paper, TornWipe, GlyphSlam, Headline, MarkerLine, Kicker, SourceLine, Stamp, LiveCounter
    doc/index.tsx             # DOCUMENT: camAt, Wall, DocGround, DocFinish, MapLayer, TornDoc, PenCircle, Pin, RedString,
                              #           HudTimeline, materialise(), typed()
    assets/                   # props (registry.ts lists them), icons, Catalogue
    s7/, s8/                  # Video 01 sections — worked examples of finished scenes
    demo/Demo.tsx             # 33.5 s showcase across all three modes
  templates/kinetic-short/    # 60 s vertical template (edited in Flowstate → Motion Studio)
  remotion/                   # Remotion entry: Root.tsx registers every composition
  tools/qa.py                 # automated checks from 14-qa-checklist.md
public/motion/fonts, public/motion/assets   # fonts and media (staticFile('motion/...'))
```

New video sections go in `motion/kit/<video>-s<N>/` and get registered in `motion/remotion/Root.tsx`.

## 2. Commands (from the repo root)

```bash
npm install
npm run motion:studio                                              # Remotion Studio: preview every composition
npm run motion:render -- S7-03-Shrinkflation out/s7-03.mp4 --crf=18
npx remotion still motion/remotion/index.ts S7-03-Shrinkflation out/s7-03.png --frame=230
npm run motion:render -- StyleDemo out/demo-4k.mp4 --scale=2       # 4K
python3 motion/tools/qa.py out/s7-03.mp4 --mode signature --accent teal   # pass/fail report
```

## 3. Component contracts (the key ones)

| Component | Props | Implements |
|---|---|---|
| `BlurText` | `text, start, out?, x, y, size, weight, family, color, track?` | TX-BLUR (1 f/char, blur 14→0 over 8 f), TX-BLUR-OUT (blur 0→20 over 6 f), TX-TRACK (+0.30em → −0.02em over 11 f) |
| `NameTag` | `text, sub?, anchor:[x,y], start, hold, dx, dy, mode:'sig'|'doc'` | `01` §2: leader over 6 f, 50 chars/s typing in and out |
| `Camera` | `s, tx, ty, ox, oy` | One transform per scene layer (`08`) |
| `enterStyle(f, start, rise=13, dur=10)` | — | ENTER rise + 3 f opacity |
| `LedgerRule` | `start, y, code?, x0, x1` | T13 chapter marker + gold sweep |
| `TornWipe` | `start, dir:'left'|'up', outgoing, children, seed` | M3 / L1: 9 f STORY, deckled edge, 12 px rim, outgoing blur 10 px |
| `GlyphSlam` | `text, start, x, y, size, color, colorFn?` | TX-GLYPH |
| `Headline` | `words:[{w, f}], y, size, highlightAt?` | TX-WORD on VO frames; `*word*` = stressed + highlighter |
| `MarkerLine` | `x0, x1, y, start, dur=9, width=16, tilt` | Underline / strike |
| `Stamp` | `text, x, y, start, rot=-10` | STAMP spring |
| `LiveCounter` | `label, base, rate, prefix` | Persistent counter tag (rate must be sourced) |
| `camAt(f, keys)` + `Wall` | keys `{f, cx, cy, zoom, rot?, dur}`; Wall `z, focusZ` | DOCUMENT TRAVEL / CREEP / PARALLAX / DOF |
| `materialise(f, start, rot, slide)` | — | D2 prop arrival |

## 4. Turning a Shot Card into code

1. Use `vo_in` and the word timestamps to get the frame numbers (`frame = round(seconds x 30)`).
2. Make one React component per composition. Wrap it in `<Sequence from={...}>`.
3. Camera codes go to `<Camera>` values (SIGNATURE) or `camAt` keys (DOCUMENT).
4. Objects map to components; `enter.fx` maps to `enterStyle` / `ENTER_OFF` / `materialise`.
5. Beats become frame-gated `prog(f, start, dur, TOKEN)` calls. **No literal cubic-beziers in scene code.**
6. Exit transitions: T4 = an outgoing `translateY` with `EXIT_OFF` plus the next composition's `ENTER_OFF`; M3/L1 = `<TornWipe>`.
7. Render stills at the 3–4 busiest frames, run `motion/tools/qa.py`, then do the full render.

## 5. 3D (future)

When a scene needs real 3D, use `@remotion/three` with a PerspectiveCamera. Map `fov` from `08` §1 (24/40/60°). Keep the same palette, the `MOVE`/`ZOOM` curves and the cadence. Lighting: one key light (#FFF1D6, intensity 2.2) at 45° above, one cool rim light (#8FB4FF, 1.1), plus a RoomEnvironment at 0.04 blur. 2D overlays (tags, text) always stay DOM, never in-scene.

## 6. Archive photos (DOCUMENT)

Drop the image files into `public/motion/assets/archive/`. `ArchivePhoto` applies the `05` grade: grayscale + contrast 1.35 + teal tint + 3.2 px halftone + print border. Use public-domain or licensed sources only, and keep the source in the Shot Card.
