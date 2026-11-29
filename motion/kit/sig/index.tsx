import React from 'react';
import {interpolate, interpolateColors, useCurrentFrame} from 'remotion';
import {SIG, R, SHADOW_CARD} from '../system/tokens';
import {F} from '../system/fonts';
import {MOVE, ENTER, EASE_OUT_CUBIC, prog, clampI, lerp} from '../system/easing';

type XY = [number, number];

// ---------- Card / pills ----------
export const Card: React.FC<{x: number; y: number; w: number; h: number; fill?: string; radius?: number; style?: React.CSSProperties; children?: React.ReactNode}> = ({
  x, y, w, h, fill = SIG.card, radius = R.card, style, children,
}) => (
  <div style={{position: 'absolute', left: x - w / 2, top: y - h / 2, width: w, height: h, background: fill, borderRadius: radius,
    border: `1px solid ${SIG.rim}`, boxShadow: SHADOW_CARD, boxSizing: 'border-box', overflow: 'hidden', ...style}}>{children}</div>
);
export const Pill: React.FC<{x: number; y: number; w: number; h?: number; color?: string}> = ({x, y, w, h = 15, color = SIG.skeleton1}) => (
  <div style={{position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: R.pill, background: color}} />
);

/** ENTER: rise + fade (TX-FADE-RISE / card entry). Returns style */
export const enterStyle = (f: number, start: number, rise = 13, dur = 10): React.CSSProperties => {
  const p = prog(f, start, dur, ENTER);
  const o = interpolate(f, [start, start + 3], [0, 1], clampI);
  return {opacity: o, transform: `translateY(${(1 - p) * rise}px)`};
};

// ---------- TX-BLUR / TX-BLUR-OUT / TX-TRACK ----------
export const BlurText: React.FC<{
  text: string; start: number; out?: number; x: number; y: number; size: number; weight?: number; family?: string; color?: string;
  track?: boolean; trackTo?: number; align?: 'center' | 'left'; letterSpacing?: number; style?: React.CSSProperties;
}> = ({text, start, out, x, y, size, weight = 600, family, color = SIG.textPrimary, track, trackTo = -0.02, align = 'center', letterSpacing = 0, style}) => {
  const f = useCurrentFrame();
  const ls = track ? interpolate(f, [start, start + 11], [0.3, trackTo], {...clampI, easing: ENTER}) : letterSpacing;
  return (
    <div style={{position: 'absolute', left: align === 'center' ? x - 1200 : x, top: y, width: align === 'center' ? 2400 : undefined,
      textAlign: align, fontFamily: family ?? F.inter, fontWeight: weight, fontSize: size, color, letterSpacing: `${ls}em`, lineHeight: 1.1, whiteSpace: 'pre', ...style}}>
      {[...text].map((ch, i) => {
        const li = f - start - i;
        let o = interpolate(li, [0, 8], [0, 1], {...clampI, easing: EASE_OUT_CUBIC});
        let b = interpolate(li, [0, 8], [14, 0], {...clampI, easing: EASE_OUT_CUBIC});
        if (out !== undefined && f >= out) {
          const lo = f - out - i;
          o *= interpolate(lo, [0, 6], [1, 0], clampI);
          b = Math.max(b, interpolate(lo, [0, 6], [0, 20], clampI));
        }
        return <span key={i} style={{opacity: o, filter: b > 0.05 ? `blur(${b}px)` : undefined, display: 'inline-block'}}>{ch === ' ' ? ' ' : ch}</span>;
      })}
    </div>
  );
};

// ---------- Name tag (pixel-pinned, TX-TYPE 50 chars/s) ----------
export const NameTag: React.FC<{text: string; sub?: string; anchor: XY; start: number; hold: number; dx?: number; dy?: number; mode?: 'sig' | 'doc'}> = ({
  text, sub, anchor, start, hold, dx = 90, dy = -70, mode = 'sig',
}) => {
  const f = useCurrentFrame();
  if (f < start) return null;
  const end = start + 6 + Math.ceil(text.length * 30 / 50) + hold;
  const lead = prog(f, start, 6, MOVE) * (1 - prog(f, end + Math.ceil(text.length * 30 / 50), 6, MOVE));
  const typedIn = Math.floor(Math.max(0, f - start - 6) * 50 / 30);
  const typedOut = Math.floor(Math.max(0, f - end) * 50 / 30);
  const n = Math.max(0, Math.min(text.length, typedIn) - typedOut);
  if (lead <= 0.001 && f > end) return null;
  const [ax, ay] = anchor; const bx = ax + dx * lead; const by = ay + dy * lead;
  const doc = mode === 'doc';
  return (
    <>
      <svg width={1920} height={1080} style={{position: 'absolute', inset: 0, overflow: 'visible'}}>
        <circle cx={ax} cy={ay} r={4} fill={doc ? DOCRED : SIG.accent} opacity={lead} />
        <line x1={ax} y1={ay} x2={bx} y2={by} stroke="rgba(255,255,255,0.6)" strokeWidth={1} />
      </svg>
      {lead > 0.95 && (
        <div style={{position: 'absolute', left: bx, top: by - 58, minWidth: 18, height: sub ? 92 : 58, padding: '0 18px 0 21px', boxSizing: 'border-box',
          background: doc ? 'rgba(37,47,45,0.85)' : SIG.card, borderRadius: doc ? 0 : R.tag, border: doc ? undefined : `1px solid ${SIG.rim}`,
          display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden'}}>
          <div style={{position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: doc ? DOCRED : SIG.accent}} />
          <div style={{fontFamily: doc ? F.plex : F.inter, fontWeight: doc ? 600 : 700, fontSize: doc ? 32 : 30, letterSpacing: doc ? '0.08em' : '0.06em', color: doc ? '#EEFDF7' : SIG.textPrimary, whiteSpace: 'pre'}}>{text.slice(0, n)}</div>
          {sub && <div style={{fontFamily: doc ? F.plex : F.inter, fontWeight: doc ? 400 : 600, fontSize: 22, color: SIG.textSecondary, whiteSpace: 'pre'}}>{sub.slice(0, Math.max(0, n - 4))}</div>}
        </div>
      )}
    </>
  );
};
const DOCRED = '#C46355';

// ---------- Ledger rule (T13 / chapter marker) ----------
export const LedgerRule: React.FC<{start: number; y?: number; code?: string; x0?: number; x1?: number}> = ({start, y = 540, code, x0 = 96, x1 = 1824}) => {
  const f = useCurrentFrame();
  const p = prog(f, start, 18, MOVE);
  const sweep = prog(f, start + 20, 12, MOVE);
  const n = code ? Math.floor(Math.max(0, f - start - 6) * 50 / 30) : 0;
  return (
    <>
      <div style={{position: 'absolute', left: x0, top: y, width: (x1 - x0) * p, height: 1, background: SIG.accent}} />
      {sweep > 0 && sweep < 1 && <div style={{position: 'absolute', left: x0 + (x1 - x0) * sweep - 60, top: y - 6, width: 120, height: 13,
        background: 'linear-gradient(90deg, transparent, rgba(216,166,87,0.25), transparent)'}} />}
      {code && <div style={{position: 'absolute', left: x0, top: y - 40, fontFamily: F.inter, fontSize: 22, letterSpacing: '0.15em', color: SIG.accent}}>{code.slice(0, n)}</div>}
    </>
  );
};

// ---------- Finance props ----------
export const Banknote: React.FC<{x: number; y: number; w?: number; denom?: string; tint?: number; hl?: number; style?: React.CSSProperties}> = ({x, y, w = 316, denom = '$1', tint = 0, hl = 0, style}) => {
  const h = w * 150 / 316; const k = w / 316;
  return (
    <Card x={x} y={y} w={w} h={h} radius={12 * k} fill={interpolateColors(tint, [0, 1], [SIG.card, SIG.accentTint])} style={style}>
      <div style={{position: 'absolute', inset: 10 * k, borderRadius: 7 * k, border: `1px solid ${interpolateColors(hl, [0, 1], ['rgba(255,255,255,0.10)', SIG.accent])}`}} />
      <div style={{position: 'absolute', left: w / 2 - 35 * k, top: h / 2 - 35 * k, width: 70 * k, height: 70 * k, borderRadius: '50%',
        background: interpolateColors(hl, [0, 1], [SIG.skeleton2, SIG.accent])}} />
      <div style={{position: 'absolute', left: 24 * k, top: 18 * k, fontFamily: F.inter, fontWeight: 700, fontSize: 33 * k, color: SIG.textPrimary}}>{denom}</div>
      <Pill x={w - 24 * k - 70 * k} y={h - 32 * k} w={70 * k} h={10 * k} color={SIG.skeleton1} />
      <Pill x={24 * k} y={h - 32 * k} w={100 * k} h={10 * k} color={SIG.skeleton1} />
    </Card>
  );
};

export const VaultDoor: React.FC<{x: number; y: number; d?: number; open?: number; glow?: number}> = ({x, y, d = 420, open = 0, glow = 0}) => {
  const rot = open * 90;
  return (
    <div style={{position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d}}>
      <div style={{position: 'absolute', inset: 0, borderRadius: '50%', background: SIG.surface1, border: `1px solid ${SIG.rim}`, boxShadow: SHADOW_CARD + (glow ? `, 0 0 32px rgba(216,166,87,${0.25 * glow})` : '')}} />
      {[0.86, 0.7, 0.36].map((s, i) => (
        <div key={i} style={{position: 'absolute', left: d * (1 - s) / 2, top: d * (1 - s) / 2, width: d * s, height: d * s, borderRadius: '50%',
          border: `1px solid ${i === 2 ? interpolateColors(glow, [0, 1], ['rgba(255,255,255,0.10)', SIG.accent]) : 'rgba(255,255,255,0.10)'}`, background: i === 1 ? SIG.card : undefined}} />
      ))}
      <div style={{position: 'absolute', inset: 0, transform: `rotate(${rot}deg)`}}>
        {[...Array(8)].map((_, i) => {
          const a = (i / 8) * Math.PI * 2; const r = d * 0.39;
          return <div key={i} style={{position: 'absolute', left: d / 2 + Math.cos(a) * r - 8, top: d / 2 + Math.sin(a) * r - 8, width: 16, height: 16, borderRadius: '50%', background: SIG.skeleton2}} />;
        })}
        {[0, 90].map((r) => <div key={r} style={{position: 'absolute', left: d / 2 - 60, top: d / 2 - 4, width: 120, height: 8, borderRadius: 4, background: SIG.skeleton3, transform: `rotate(${r}deg)`}} />)}
      </div>
    </div>
  );
};

export const Connector: React.FC<{a: XY; b: XY; p: number; color?: string; width?: number; dot?: boolean; dash?: string}> = ({a, b, p, color = SIG.connector, width = 2, dot = true, dash}) => {
  const dx = b[0] - a[0];
  const d = `M ${a[0]} ${a[1]} C ${a[0] + dx / 2} ${a[1]}, ${b[0] - dx / 2} ${b[1]}, ${b[0]} ${b[1]}`;
  const len = Math.hypot(dx, b[1] - a[1]) * 1.15;
  return (
    <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
      <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round"
        strokeDasharray={dash ?? `${len} ${len}`} strokeDashoffset={dash ? -p * 40 : len * (1 - p)} opacity={dash ? Math.min(1, p * 4) : 1} />
      {dot && p >= 1 && <circle cx={b[0]} cy={b[1]} r={5} fill={SIG.iconMuted} />}
    </svg>
  );
};

/** Camera: one transform on a parent layer around an anchor */
export const Camera: React.FC<{s: number; tx?: number; ty?: number; ox?: number; oy?: number; children: React.ReactNode}> = ({s, tx = 0, ty = 0, ox = 960, oy = 540, children}) => (
  <div style={{position: 'absolute', inset: 0, transformOrigin: `${ox}px ${oy}px`, transform: `translate(${tx}px, ${ty}px) scale(${s})`}}>{children}</div>
);

export {lerp};
