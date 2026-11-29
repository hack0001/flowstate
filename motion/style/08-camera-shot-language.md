# 08 Camera and shot language

The 2D camera is **one transform on a parent layer**: `translate(tx, ty) scale(s) rotate(r)` around an anchor. Every camera instruction is a code from the table below, with numbers. When 3D (Three.js) arrives, the same codes map to a PerspectiveCamera; `fov` is given for that future use.

## 1. Camera vocabulary

| Code | Meaning | Numbers | Mode |
|---|---|---|---|
| `LOCK` | Locked-off frame | s = 1.00, no drift, no shake | SIGNATURE, LEDGER (default) |
| `OPEN-ZOOM` | Opening zoom-out reveal | s 1.43 → 1.00 over 39 f `ZOOM`, anchor = origin object | SIGNATURE |
| `PUSH-S` | Small focus push-in | s 1.00 → 1.12 over 10 f `ZOOM`, target to (45%W, 55%H), others dim to 0.45 | SIGNATURE |
| `PULL-S` | Reverse of PUSH-S | 9 f | SIGNATURE |
| `PUSH-M` | Medium push-in | s 1.00 → 1.61 over 20 f `MOVE` | SIGNATURE |
| `DOLLY-BACK` | Subject recedes to make room | s 1.00 → 0.52 + drift to the upper-left over 23 f `MOVE` | SIGNATURE |
| `HERO-ZOOM` | Zoom on one data item | s 1.00 ↔ 1.68 anchored on the item, 13 f | LEDGER |
| `TRAVEL` | Pull-back, travel, push-in across the wall | pull x0.20–0.40 / 30–54 f, push x1.40–2.20 / 36–58 f, `CAM_DOC`, log-space | DOCUMENT |
| `CREEP` | Never-still hold | +0.7…+3.6%/s zoom, 2–14 px/s drift, rot 0.15°·sin(f/120) | DOCUMENT |
| `BANK` | Slight roll during travel | 0.2–1.8° cumulative per move | DOCUMENT |
| `WHIP` | Fast vertical whip | ~12 f, peak 1,500–1,800 px/s, 16-sample motion blur | SIGNATURE (max 1 per video) |
| `HANDHELD` | Unstable/chaos (**channel addition: not in refs**) | Seeded 2D noise: amplitude 4 px x / 3 px y, rotation ±0.3°, frequency 0.8 Hz, plus 1 px 12 Hz micro-jitter | DOCUMENT only, "disaster/crisis" beats, ≤ 90 f |
| `PARALLAX` | 2.5D depth | Layer zoom = camera zoom^z; z: map 1.0, props 1.08–1.25, dust 1.5, HUD 0 (screen-fixed) | DOCUMENT |

**Angle language for 2D.** These refer to how the artwork is drawn, since a 2D camera doesn't rotate:
- `FRONT`: flat, 0°.
- `3/4-HIGH`: props drawn as if viewed from 30° above, rotated 30° in plan. In CSS, `perspective: 1400px; rotateX(35deg) rotateZ(-30deg)` on a layer.
- `TOP`: map/table view, 90°.

**Future 3D only:** lens is stated as a vertical fov in degrees: wide 60°, normal 40°, long 24°.

## 2. Depth of field (DOCUMENT)

`blur = min(12, |z_layer − z_focus| x 40)` px. Rack = animate `z_focus` over 4–13 f with `ARRIVE`.

## 3. Shot Card (how every scene is written)

Every beat of every video is specified like this. It is the contract between the script and the code. No adjectives; every field is a value or a token.

```yaml
shot: 03                      # id
mode: SIGNATURE               # SIGNATURE | DOCUMENT | LEDGER
vo: "In 1971 the US cut the dollar's last link to gold."
vo_in: 18.40                  # s, from VO timestamps (whisper / manual)
duration_f: 135               # 4.5 s
camera:
  - {code: LOCK, from: 0}
  - {code: PUSH-S, from: 72, target: [1210, 620]}
angle: FRONT
layout: centre                # centre | 3-zone | split | flank-left
objects:
  - {id: note, preset: BanknoteSkeleton, at: [960, 560], enter: {fx: ENTER, f: 6}}
  - {id: vault, preset: VaultDoor, at: [1210, 620], enter: {fx: ENTER, f: 18}}
  - {id: link, preset: Connector, from: note, to: vault, draw: {f: 30, dur: 15}}
beats:                        # every 15-30 f
  - {f: 45, do: "vault rim → accent (3 f)"}
  - {f: 72, do: "PUSH-S on vault"}
  - {f: 84, do: "connector snaps: dash breaks, 2 halves fall 40 px + fade 10 f EXIT_FADE"}
  - {f: 96, do: "note tint → accentTint; label '1971' TX-FADE-RISE at [960, 380]"}
tags:
  - {text: "NIXON SHOCK", anchor: [1210, 620], f: 100, hold: 60}
text_on_screen: ["1971"]      # ≤ 6 words
sfx:
  - {f: 84, cue: snap, offset_f: 0}
  - {f: 72, cue: low-whoosh, offset_f: -3}
exit: {transition: T4, dir: up}
qa: {accent_max_pct: 2.0, max_static_f: 45}
```

The skill's job is to turn a script into a list of Shot Cards, then turn Shot Cards into Remotion code using the components in `13`.
