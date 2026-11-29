#!/usr/bin/env python3
"""QA checks for the Ledger Motion System (see style-system/14-qa-checklist.md).
usage: python3 tools/qa.py video.mp4 [--mode signature|document|ledger] [--fps 15]"""
import argparse, subprocess, sys, numpy as np

p = argparse.ArgumentParser(); p.add_argument('video'); p.add_argument('--mode', default='signature'); p.add_argument('--fps', type=float, default=15); p.add_argument('--accent', default='teal', choices=['teal','gold'])
a = p.parse_args()
W, H = 480, 270
cmd = ['ffmpeg', '-v', 'error', '-i', a.video, '-vf', f'fps={a.fps},scale={W}:{H}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
raw = subprocess.run(cmd, capture_output=True, check=True).stdout
fr = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3).astype(np.float32)
n = len(fr); step = 30 / a.fps
gold = np.array({'teal': [47, 184, 172], 'gold': [184, 147, 90]}[a.accent], np.float32)  # brand accents
limits = {'signature': (2.0, 3.0, 45), 'document': (100, 4.0, 15), 'ledger': (100, 15.0, 45)}[a.mode]
acc = np.linalg.norm(fr - gold, axis=-1) < 30
acc_pct = acc.mean(axis=(1, 2)) * 100
mx = fr.max(-1); mn = fr.min(-1); s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0)
sat_pct = ((s > 0.45) & (mx > 90)).mean(axis=(1, 2)) * 100
white = (fr.min(-1) >= 250).mean(axis=(1, 2)) * 100
dd = np.abs(np.diff(fr, axis=0))
d = dd.mean(axis=(1, 2, 3))
changed = (dd.max(-1) > 8).mean(axis=(1, 2))  # fraction of pixels visibly changed
run = best = 0; best_at = 0
for i, v in enumerate(changed):
    run = run + 1 if v < 0.0005 else 0
    if run > best: best, best_at = run, i
static_f = best * step
med = np.median(d) + 1e-6
cuts = [round((i + 1) / a.fps, 2) for i, v in enumerate(d) if v > max(18, 4 * med)]
dark = (fr.mean(-1) < 32).mean(axis=(1, 2)) > 0.4
bg = np.median(fr[dark].reshape(-1, 3)[::97], axis=0) if dark.any() else None
def row(name, val, ok): print(f"{'PASS' if ok else 'FAIL'}  {name}: {val}")
print(f"{a.video}  mode={a.mode}  frames={n} @ {a.fps}fps")
row(f'A1 accent ({a.accent}) max %', f"{acc_pct.max():.2f} (limit {limits[0]})", acc_pct.max() <= limits[0])
row('A2 saturated max %', f"{sat_pct.max():.2f} (limit {limits[1]})", sat_pct.max() <= limits[1])
row('A3 longest static (f@30)', f"{static_f:.0f} ending {best_at / a.fps:.1f}s (limit {limits[2]})", static_f <= limits[2])
if bg is not None: row('A4 dark bg median', '#%02X%02X%02X' % tuple(int(x) for x in bg), a.mode != 'signature' or np.abs(bg - np.array([22, 24, 28])).max() <= 3)
row('A5 pure white max %', f"{white.max():.2f}", white.max() <= 0.2)
print(f"INFO  A6 hard cuts at (s): {cuts}  -> each must sit on a VO breath")
