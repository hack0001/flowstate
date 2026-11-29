import React from 'react';
import {interpolate, random, useCurrentFrame} from 'remotion';
import {DOC} from '../system/tokens';
import {F} from '../system/fonts';
import {ARRIVE, EASE_OUT_QUAD, MOVE, prog, clampI, zoomLog} from '../system/easing';
import {deckle} from '../ledger';

/** Camera keyframes for the wall: travel between them in log-zoom with CAM_DOC, creep in holds */
export type CamKey = {f: number; cx: number; cy: number; zoom: number; rot?: number; dur?: number};
export const camAt = (f: number, keys: CamKey[], creep = 0.018) => {
  let cur = keys[0];
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i]; const prev = keys[i - 1]; const dur = k.dur ?? 45;
    if (f < k.f) break;
    if (f < k.f + dur) {
      const z = zoomLog(f, k.f, k.f + dur, prev.zoom * (1 + creep * (k.f - prev.f - (prev.dur ?? 0)) / 30), k.zoom);
      const t = interpolate(f, [k.f, k.f + dur], [0, 1], {...clampI, easing: MOVE});
      return {cx: prev.cx + (k.cx - prev.cx) * t, cy: prev.cy + (k.cy - prev.cy) * t, zoom: z, rot: (prev.rot ?? 0) + ((k.rot ?? 0) - (prev.rot ?? 0)) * t, speed: Math.abs(Math.log(k.zoom / prev.zoom)) / dur * Math.sin(Math.PI * (f - k.f) / dur)};
    }
    cur = k;
  }
  const hold = Math.max(0, f - (cur.f + (cur.dur ?? 0)));
  return {cx: cur.cx + 6 * Math.sin(f / 90), cy: cur.cy + 4 * Math.cos(f / 110), zoom: cur.zoom * (1 + creep * hold / 30), rot: (cur.rot ?? 0) + 0.15 * Math.sin(f / 120), speed: 0};
};

/** Wall: children positioned in wall px; a layer depth z gives parallax (zoom^z) and depth-of-field blur */
export const Wall: React.FC<{cam: ReturnType<typeof camAt>; z?: number; focusZ?: number; children: React.ReactNode}> = ({cam, z = 1, focusZ = 1, children}) => {
  const zz = Math.pow(cam.zoom, z);
  const blur = Math.min(12, Math.abs(z - focusZ) * 40);
  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, filter: blur > 0.3 ? `blur(${blur}px)` : undefined}}>
      <div style={{position: 'absolute', left: 0, top: 0, transformOrigin: '0 0',
        transform: `translate(960px, 540px) rotate(${cam.rot}deg) scale(${zz}) translate(${-cam.cx}px, ${-cam.cy}px)`}}>{children}</div>
    </div>
  );
};

export const DocGround: React.FC<{children?: React.ReactNode}> = ({children}) => (
  <div style={{position: 'absolute', inset: 0, background: `radial-gradient(ellipse 70% 80% at 50% 50%, ${DOC.bgNear} 0%, ${DOC.bgFar} 100%)`, overflow: 'hidden'}}>{children}</div>
);
export const DocFinish: React.FC = () => (
  <div style={{position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 70% 80% at 50% 50%, transparent 35%, rgba(0,0,0,.6) 100%)', pointerEvents: 'none'}} />
);

/** map: land mass with hatch + dark water silhouettes with torn rims */
export const MapLayer: React.FC<{w: number; h: number}> = ({w, h}) => {
  const blob = (seed: string, cx: number, cy: number, r: number) => {
    const n = 90; const pts: string[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * (0.75 + 0.35 * random(`${seed}a${Math.floor(i / 6)}`) + 0.06 * random(`${seed}${i}`));
      pts.push(`${cx + Math.cos(a) * rr * 1.5},${cy + Math.sin(a) * rr}`);
    }
    return pts.join(' ');
  };
  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: w, height: h, background: DOC.mapLand}}>
      <div style={{position: 'absolute', inset: 0, background: 'repeating-linear-gradient(45deg, rgba(255,255,255,.025) 0 1px, transparent 1px 9px)'}} />
      <svg width={w} height={h} style={{position: 'absolute', inset: 0}}>
        {[['a', 0.22, 0.3, 380], ['b', 0.7, 0.24, 300], ['c', 0.5, 0.78, 460], ['d', 0.88, 0.7, 260], ['e', 0.1, 0.8, 200]].map(([s, x, y, r]) => (
          <polygon key={s as string} points={blob(s as string, (x as number) * w, (y as number) * h, r as number)} fill={DOC.mapWater} stroke="rgba(120,140,140,0.35)" strokeWidth={1.5} />
        ))}
      </svg>
    </div>
  );
};

/** Torn paper document, deckled on all edges, inner burn, drop shadow */
export const TornDoc: React.FC<{x: number; y: number; w: number; h: number; rot?: number; fill?: string; seed: string; children?: React.ReactNode; style?: React.CSSProperties}> = ({x, y, w, h, rot = 0, fill = DOC.paper, seed, children, style}) => {
  const t = deckle(`${seed}t`, w, 5, false).map(([a, b]) => `${a}px ${b + 6}px`);
  const r = deckle(`${seed}r`, h, 5, true).map(([a, b]) => `${w - 6 + a}px ${b}px`);
  const b = deckle(`${seed}b`, w, 5, false).reverse().map(([a, c]) => `${a}px ${h - 6 + c}px`);
  const l = deckle(`${seed}l`, h, 5, true).reverse().map(([a, c]) => `${6 + a}px ${c}px`);
  return (
    <div style={{position: 'absolute', left: x - w / 2, top: y - h / 2, width: w, height: h, transform: `rotate(${rot}deg)`, filter: 'drop-shadow(0 8px 24px rgba(0,0,0,.6))', ...style}}>
      <div style={{position: 'absolute', inset: 0, background: fill, clipPath: `polygon(${[...t, ...r, ...b, ...l].join(',')})`, boxShadow: 'inset 0 0 20px rgba(80,70,40,.35)'}}>
        <div style={{position: 'absolute', inset: 0, boxShadow: 'inset 0 0 40px rgba(80,70,40,.45)'}} />
        {children}
      </div>
    </div>
  );
};

/** Hand-drawn pen ellipse (4 px #D67366) */
export const PenCircle: React.FC<{cx: number; cy: number; rx: number; ry: number; start: number; dur?: number; color?: string; width?: number}> = ({cx, cy, rx, ry, start, dur = 8, color = DOC.redInk, width = 4}) => {
  const f = useCurrentFrame();
  const p = prog(f, start, dur, EASE_OUT_QUAD);
  const pts: string[] = [];
  for (let i = 0; i <= 44; i++) {
    const a = -2.6 + (i / 40) * Math.PI * 2;
    const k = 1 + 0.04 * Math.sin(i * 1.7);
    pts.push(`${cx + Math.cos(a) * rx * k},${cy + Math.sin(a) * ry * k - i * 0.15}`);
  }
  const len = Math.PI * (rx + ry) * 1.15;
  return (
    <svg style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}} width={1} height={1}>
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round"
        strokeDasharray={`${len} ${len}`} strokeDashoffset={len * (1 - p)} opacity={p > 0 ? 0.9 : 0} />
    </svg>
  );
};

export const Pin: React.FC<{x: number; y: number; active?: number}> = ({x, y, active = 0}) => (
  <>
    {active > 0 && <div style={{position: 'absolute', left: x - 60, top: y - 60, width: 120, height: 120, borderRadius: '50%', background: `radial-gradient(circle, rgba(250,242,204,${0.55 * active}) 0%, rgba(198,87,64,${0.18 * active}) 35%, transparent 70%)`}} />}
    <div style={{position: 'absolute', left: x - 5, top: y - 5, width: 10, height: 10, borderRadius: '50%', background: active > 0.5 ? DOC.glowCore : DOC.redString, boxShadow: '0 1px 3px rgba(0,0,0,.6)'}} />
  </>
);

export const RedString: React.FC<{a: [number, number]; b: [number, number]; p: number; dashed?: boolean}> = ({a, b, p, dashed}) => {
  const mx = (a[0] + b[0]) / 2; const my = (a[1] + b[1]) / 2 + Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.08;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.05;
  return (
    <svg style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}} width={1} height={1}>
      <path d={`M ${a[0]} ${a[1]} Q ${mx} ${my} ${b[0]} ${b[1]}`} fill="none" stroke={DOC.redString} strokeWidth={dashed ? 3 : 2.2}
        strokeDasharray={dashed ? '10 10' : `${len} ${len}`} strokeDashoffset={dashed ? 0 : len * (1 - p)} opacity={dashed ? p : 1} />
    </svg>
  );
};

/** Persistent HUD timeline: ruler at 97%H, gold caret + year slides between eras */
export const HudTimeline: React.FC<{start: number; years: {f: number; label: string; x: number}[]}> = ({start, years}) => {
  const f = useCurrentFrame();
  const draw = prog(f, start, 12, MOVE);
  let x = years[0].x; let label = years[0].label;
  for (let i = 1; i < years.length; i++) {
    if (f >= years[i].f) { const t = prog(f, years[i].f, 12, MOVE); x = years[i - 1].x + (years[i].x - years[i - 1].x) * t; if (t > 0.5) label = years[i].label; }
  }
  const x0 = 1920 * 0.08; const x1 = 1920 * 0.89; const y = 1047;
  return (
    <div style={{position: 'absolute', inset: 0, opacity: draw}}>
      <div style={{position: 'absolute', left: x0, top: y, width: (x1 - x0) * draw, height: 1, background: 'rgba(198,87,64,0.55)'}} />
      {[...Array(23)].map((_, i) => <div key={i} style={{position: 'absolute', left: x0 + (i / 22) * (x1 - x0), top: y - 4, width: 1, height: 8, background: 'rgba(198,87,64,0.4)', opacity: draw}} />)}
      <div style={{position: 'absolute', left: x0 + (x1 - x0) * x - 1, top: y - 14, width: 2, height: 28, background: DOC.gold}} />
      <div style={{position: 'absolute', left: x0 + (x1 - x0) * x - 40, top: y - 42, width: 80, textAlign: 'center', fontFamily: F.plex, fontSize: 19, letterSpacing: '0.15em', color: DOC.gold}}>{label}</div>
    </div>
  );
};

/** Materialise-in (D2): opacity 4 f, blur 12→0 over 10 f, rotation and slide, ARRIVE */
export const materialise = (f: number, start: number, fromRot = -5, slide: [number, number] = [-260, 40]): React.CSSProperties => {
  const t = prog(f, start, 12, ARRIVE);
  const o = interpolate(f, [start, start + 4], [0, 1], clampI);
  const b = interpolate(f, [start, start + 10], [12, 0], {...clampI, easing: ARRIVE});
  return {opacity: o, filter: b > 0.2 ? `blur(${b}px)` : undefined, transform: `translate(${slide[0] * (1 - t)}px, ${slide[1] * (1 - t)}px) rotate(${fromRot * (1 - t)}deg)`};
};

/** TX-TYPE statement */
export const typed = (f: number, start: number, text: string, cps = 18) => text.slice(0, Math.max(0, Math.floor((f - start) * cps / 30)));
