// Reusable finance props: the channel's asset bank. Every prop is drawn from tokens (style-system/04 §5).
// Props are static and draw a given state; animate them from the scene using prog()/spr() on their numeric props.
import React from 'react';
import {interpolateColors} from 'remotion';
import {SIG, R, SHADOW_CARD} from '../../system/tokens';
import {F} from '../../system/fonts';
import {Card, Pill} from '../../sig';
import {Icon, IconName} from '../icons';

type Pos = {x: number; y: number};

/** Value bar: pill track + fill (0–1). Use for "real value", balances, progress. */
export const ValueBar: React.FC<Pos & {w: number; h?: number; value: number; color?: string; ghost?: number; ghostColor?: string}> = ({x, y, w, h = 12, value, color = SIG.accent, ghost, ghostColor = SIG.skeleton2}) => (
  <div style={{position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: R.pill, background: SIG.skeleton1, overflow: 'hidden'}}>
    {ghost !== undefined && <div style={{position: 'absolute', left: 0, top: 0, bottom: 0, width: w * ghost, background: ghostColor, borderRadius: R.pill}} />}
    <div style={{position: 'absolute', left: 0, top: 0, bottom: 0, width: w * Math.max(0, Math.min(1, value)), background: color, borderRadius: R.pill}} />
  </div>
);

/** Price tag: tag shape with hole, value in Inter 700 tabular. `hl` 0–1 turns the value gold. */
export const PriceTag: React.FC<Pos & {value: string; w?: number; hl?: number; rot?: number; up?: number}> = ({x, y, value, w = 190, hl = 0, rot = -6, up = 0}) => {
  const h = 76; const n = 26;
  return (
    <div style={{position: 'absolute', left: x - w / 2, top: y - h / 2, width: w, height: h, transform: `rotate(${rot}deg)`, filter: 'drop-shadow(0 10px 24px rgba(0,0,0,.5))'}}>
      <svg width={w} height={h} style={{position: 'absolute', inset: 0}}>
        <path d={`M ${n} 1 H ${w - 12} Q ${w - 1} 1 ${w - 1} 12 V ${h - 12} Q ${w - 1} ${h - 1} ${w - 12} ${h - 1} H ${n} L 1 ${h / 2} Z`} fill={SIG.card} stroke="rgba(255,255,255,0.10)" />
        <circle cx={n + 2} cy={h / 2} r={6} fill={SIG.bg} stroke="rgba(255,255,255,0.10)" />
      </svg>
      <div style={{position: 'absolute', left: n + 18, right: 12, top: 0, bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        fontFamily: F.inter, fontWeight: 700, fontSize: 36, fontVariantNumeric: 'tabular-nums', color: interpolateColors(hl, [0, 1], [SIG.textPrimary, SIG.accent])}}>
        {value}
        {up > 0 && <span style={{opacity: up, display: 'inline-flex'}}><Icon name="ArrowUp" size={30} stroke={4} color={SIG.loss} /></span>}
      </div>
    </div>
  );
};

/** Gauge: 240° dial, track + gold arc to `value` (0–1), needle, centre readout. */
export const Gauge: React.FC<Pos & {d?: number; value: number; readout: string; arc?: number}> = ({x, y, d = 260, value, readout, arc = 1}) => {
  const r = d / 2 - 18; const cx = d / 2; const cy = d / 2;
  const a0 = 150; const span = 240;
  const pt = (deg: number, rr = r) => [cx + rr * Math.cos((deg * Math.PI) / 180), cy + rr * Math.sin((deg * Math.PI) / 180)];
  const arcPath = (from: number, to: number) => { const [x1, y1] = pt(from); const [x2, y2] = pt(to); return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
  const vDeg = a0 + span * value;
  const [nx, ny] = pt(vDeg, r - 34);
  return (
    <div style={{position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d}}>
      <svg width={d} height={d}>
        <path d={arcPath(a0, a0 + span * arc)} fill="none" stroke={SIG.skeleton1} strokeWidth={14} strokeLinecap="round" />
        {value > 0.002 && <path d={arcPath(a0, vDeg)} fill="none" stroke={SIG.accent} strokeWidth={14} strokeLinecap="round" />}
        {[...Array(11)].map((_, i) => { const deg = a0 + (span * i) / 10; const [x1, y1] = pt(deg, r - 22); const [x2, y2] = pt(deg, r - (i % 5 === 0 ? 40 : 30));
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={SIG.skeleton2} strokeWidth={2} strokeLinecap="round" />; })}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={SIG.textPrimary} strokeWidth={4} strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={9} fill={SIG.textPrimary} />
      </svg>
      <div style={{position: 'absolute', left: 0, right: 0, top: d * 0.62, textAlign: 'center', fontFamily: F.inter, fontWeight: 700, fontSize: 46, color: SIG.textPrimary, fontVariantNumeric: 'tabular-nums'}}>{readout}</div>
    </div>
  );
};

/** Ruler: the channel's "measuring stick". `scale` < 1 shrinks it from the left edge (ticks compress). */
export const Ruler: React.FC<{x: number; y: number; w: number; h?: number; scale?: number; hl?: number; label?: boolean}> = ({x, y, w, h = 70, scale = 1, hl = 0, label = true}) => {
  const W = w * scale; const units = 10; const sub = 5;
  return (
    <div style={{position: 'absolute', left: x, top: y - h / 2, width: W, height: h, background: SIG.surface1, borderRadius: 10, border: `1px solid ${interpolateColors(hl, [0, 1], ['rgba(255,255,255,0.10)', SIG.accent])}`, boxShadow: SHADOW_CARD, overflow: 'hidden'}}>
      <svg width={W} height={h} style={{position: 'absolute', inset: 0}}>
        {[...Array(units * sub + 1)].map((_, i) => {
          const tx = 14 + (i / (units * sub)) * (W - 28); const major = i % sub === 0;
          return <line key={i} x1={tx} y1={0} x2={tx} y2={major ? h * 0.42 : h * 0.22} stroke={major ? SIG.skeleton3 : SIG.skeleton2} strokeWidth={major ? 2 : 1.5} />;
        })}
      </svg>
      {label && [...Array(units + 1)].map((_, i) => (
        <div key={i} style={{position: 'absolute', left: 14 + (i / units) * (W - 28) - 20, width: 40, top: h * 0.52, textAlign: 'center', fontFamily: F.inter, fontSize: 18 * Math.min(1, scale + 0.2), color: SIG.textSecondary}}>{i}</div>
      ))}
    </div>
  );
};

/** IOU / bond card: what a government owes. `tint` warms the card, `ghost` draws a shrinking real-value outline. */
export const IOUCard: React.FC<Pos & {amount: string; title?: string; w?: number; tint?: number; sub?: string}> = ({x, y, amount, title = 'IOU', w = 457, tint = 0, sub}) => {
  const h = w * 279 / 457; const k = w / 457;
  return (
    <Card x={x} y={y} w={w} h={h} fill={interpolateColors(tint, [0, 1], [SIG.card, SIG.accentTint])}>
      <div style={{position: 'absolute', left: 42 * k, top: 34 * k, fontFamily: F.inter, fontWeight: 600, fontSize: 22 * k, letterSpacing: '0.15em', color: SIG.accent}}>{title}</div>
      <div style={{position: 'absolute', left: 42 * k, top: 76 * k, fontFamily: F.inter, fontWeight: 700, fontSize: 72 * k, color: SIG.textPrimary, fontVariantNumeric: 'tabular-nums'}}>{amount}</div>
      {sub && <div style={{position: 'absolute', left: 42 * k, top: 168 * k, fontFamily: F.inter, fontWeight: 600, fontSize: 26 * k, color: SIG.textSecondary}}>{sub}</div>}
      <Pill x={42 * k} y={h - 52 * k} w={150 * k} h={14 * k} color={SIG.skeleton1} />
      <Pill x={204 * k} y={h - 52 * k} w={80 * k} h={14 * k} color={SIG.skeleton1} />
      <div style={{position: 'absolute', right: 34 * k, bottom: 30 * k, width: 56 * k, height: 56 * k, borderRadius: '50%', border: `2px solid ${SIG.accent}`, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
        <Icon name="Landmark" size={30 * k} stroke={3} color={SIG.accent} />
      </div>
    </Card>
  );
};

/** Person / group card: icon + label + value bar. */
export const PersonCard: React.FC<Pos & {icon: IconName; label: string; value: number; w?: number; barColor?: string; hl?: number}> = ({x, y, icon, label, value, w = 300, barColor = SIG.textPrimary, hl = 0}) => {
  const h = 190;
  return (
    <Card x={x} y={y} w={w} h={h} fill={interpolateColors(hl, [0, 1], [SIG.card, SIG.cardHover])}>
      <div style={{position: 'absolute', left: 34, top: 30}}><Icon name={icon} size={56} color={interpolateColors(hl, [0, 1], [SIG.textPrimary, SIG.accent])} /></div>
      <div style={{position: 'absolute', left: 34, top: 104, fontFamily: F.inter, fontWeight: 600, fontSize: 30, color: SIG.textPrimary}}>{label}</div>
      <ValueBar x={34} y={152} w={w - 68} value={value} color={barColor} />
    </Card>
  );
};

/** Item tile: icon card (e.g. house, wheat, car) with optional caption pill. */
export const ItemTile: React.FC<Pos & {icon: IconName; w?: number; h?: number; hl?: number; iconColor?: string}> = ({x, y, icon, w = 220, h = 200, hl = 0, iconColor}) => (
  <Card x={x} y={y} w={w} h={h} fill={interpolateColors(hl, [0, 1], [SIG.card, SIG.cardHover])}>
    <div style={{position: 'absolute', left: w / 2 - 40, top: h / 2 - 52}}><Icon name={icon} size={80} color={iconColor ?? interpolateColors(hl, [0, 1], [SIG.textPrimary, SIG.accent])} /></div>
    <Pill x={w / 2 - 50} y={h - 40} w={100} h={14} color={SIG.skeleton1} />
  </Card>
);

/** Check row: list row card with label and a state badge (0 none, 1 done). */
export const CheckRow: React.FC<Pos & {label: string; w?: number; done?: number; hl?: number; badge?: 'check' | 'question'}> = ({x, y, label, w = 640, done = 0, hl = 0, badge = 'check'}) => (
  <Card x={x} y={y} w={w} h={104} fill={interpolateColors(hl, [0, 1], [SIG.card, SIG.accentTint])}>
    <div style={{position: 'absolute', left: 40, top: 0, bottom: 0, display: 'flex', alignItems: 'center', fontFamily: F.inter, fontWeight: 600, fontSize: 40, color: interpolateColors(hl, [0, 1], [SIG.textPrimary, SIG.accent])}}>{label}</div>
    <div style={{position: 'absolute', right: 34, top: 34, width: 36, height: 36, borderRadius: '50%', background: badge === 'check' ? SIG.okBadge : 'transparent',
      border: badge === 'question' ? `2px solid ${SIG.accent}` : undefined, transform: `scale(${0.8 + 0.2 * done})`, opacity: done, display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: F.inter, fontWeight: 700, fontSize: 24, color: SIG.accent}}>
      {badge === 'check' ? <Icon name="Check" size={24} stroke={3.5} color={SIG.bg} /> : '?'}
    </div>
  </Card>
);

/** Point on a quadratic arc from a→b with lift (for particle flows). */
export const arcPoint = (a: [number, number], b: [number, number], t: number, lift = -160): [number, number] => {
  const mx = (a[0] + b[0]) / 2; const my = (a[1] + b[1]) / 2 + lift;
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * mx + t * t * b[0], u * u * a[1] + 2 * u * t * my + t * t * b[1]];
};

// ───────── Shrinkflation props (Video 01 · Section 7) ─────────

/** Chocolate bar: cols x rows squares; `missing` = how many squares (from the end) are gone, `gone` 0–1 fades them out. */
export const ChocolateBar: React.FC<Pos & {cols?: number; rows?: number; sq?: number; missing?: number; gone?: number}> = ({x, y, cols = 4, rows = 3, sq = 70, missing = 0, gone = 0}) => {
  const gap = 8; const pad = 16; const w = cols * sq + (cols - 1) * gap + pad * 2; const h = rows * sq + (rows - 1) * gap + pad * 2;
  return (
    <div style={{position: 'absolute', left: x - w / 2, top: y - h / 2, width: w, height: h, borderRadius: 14, background: SIG.surface1, border: `1px solid ${SIG.rim}`, boxShadow: SHADOW_CARD}}>
      {[...Array(cols * rows)].map((_, i) => {
        const c = i % cols; const r = Math.floor(i / cols);
        const lost = i >= cols * rows - missing;
        return (
          <div key={i} style={{position: 'absolute', left: pad + c * (sq + gap), top: pad + r * (sq + gap), width: sq, height: sq, borderRadius: 8,
            background: lost ? 'transparent' : SIG.skeleton2, border: lost ? `2px dashed ${interpolateColors(gone, [0, 1], [SIG.skeleton2, SIG.loss])}` : undefined,
            boxShadow: lost ? undefined : 'inset 0 -6px 0 rgba(0,0,0,0.18), inset 0 4px 0 rgba(255,255,255,0.06)', opacity: lost ? 0.35 + 0.65 * gone : 1,
            transform: lost ? `scale(${1 - 0.1 * gone})` : undefined}}>
            {lost && gone < 1 && <div style={{position: 'absolute', inset: 0, borderRadius: 8, background: SIG.skeleton2, opacity: 1 - gone}} />}
          </div>
        );
      })}
    </div>
  );
};

/** Snack bag: pillow-shaped bag; `fill` 0–1 = how full the contents are (rest is air, shown as dashed line). */
export const SnackBag: React.FC<Pos & {w?: number; h?: number; fill?: number; hl?: number}> = ({x, y, w = 260, h = 340, fill = 1, hl = 0}) => {
  const top = 34; const bodyH = h - top * 2; const fy = top + bodyH * (1 - fill);
  const path = `M 18 ${top} Q ${w / 2} ${top - 14} ${w - 18} ${top} Q ${w - 4} ${h / 2} ${w - 18} ${h - top} Q ${w / 2} ${h - top + 14} 18 ${h - top} Q 4 ${h / 2} 18 ${top} Z`;
  return (
    <div style={{position: 'absolute', left: x - w / 2, top: y - h / 2, width: w, height: h, filter: 'drop-shadow(0 30px 60px rgba(0,0,0,.5))'}}>
      <svg width={w} height={h}>
        <defs><clipPath id={`bag${x}${y}`}><path d={path} /></clipPath></defs>
        <path d={path} fill={SIG.card} stroke="rgba(255,255,255,0.10)" />
        <g clipPath={`url(#bag${x}${y})`}>
          <rect x={0} y={fy} width={w} height={h} fill={SIG.skeleton2} />
          {[...Array(9)].map((_, i) => <circle key={i} cx={30 + (i * 53) % (w - 50)} cy={fy + 18 + (i % 3) * 22} r={13} fill={SIG.skeleton3} opacity={0.6} />)}
        </g>
        <line x1={24} y1={fy} x2={w - 24} y2={fy} stroke={interpolateColors(hl, [0, 1], [SIG.skeleton3, SIG.loss])} strokeWidth={2} strokeDasharray="8 8" />
        {[...Array(12)].map((_, i) => <line key={i} x1={18 + i * ((w - 36) / 11)} y1={top - 22} x2={18 + i * ((w - 36) / 11)} y2={top - 6} stroke={SIG.skeleton2} strokeWidth={3} strokeLinecap="round" />)}
        {[...Array(12)].map((_, i) => <line key={`b${i}`} x1={18 + i * ((w - 36) / 11)} y1={h - top + 6} x2={18 + i * ((w - 36) / 11)} y2={h - top + 22} stroke={SIG.skeleton2} strokeWidth={3} strokeLinecap="round" />)}
      </svg>
    </div>
  );
};

/** Bottle: outline with liquid level `fill` 0–1 and a volume label. */
export const Bottle: React.FC<Pos & {h?: number; fill?: number; label?: string; hl?: number}> = ({x, y, h = 380, fill = 1, label, hl = 0}) => {
  const w = h * 0.42; const neck = w * 0.36; const shoulder = h * 0.28; const capH = h * 0.07;
  const body = `M ${(w - neck) / 2} ${capH} V ${shoulder * 0.55} Q ${(w - neck) / 2} ${shoulder} 8 ${shoulder + 18} V ${h - 16} Q 8 ${h} 24 ${h} H ${w - 24} Q ${w - 8} ${h} ${w - 8} ${h - 16} V ${shoulder + 18} Q ${(w + neck) / 2} ${shoulder} ${(w + neck) / 2} ${shoulder * 0.55} V ${capH} Z`;
  const ly = shoulder + 18 + (h - shoulder - 34) * (1 - fill);
  return (
    <div style={{position: 'absolute', left: x - w / 2, top: y - h / 2, width: w, height: h, filter: 'drop-shadow(0 30px 60px rgba(0,0,0,.5))'}}>
      <svg width={w} height={h} style={{overflow: 'visible'}}>
        <defs><clipPath id={`btl${x}${y}`}><path d={body} /></clipPath></defs>
        <path d={body} fill={SIG.surface1} stroke="rgba(255,255,255,0.14)" strokeWidth={1.5} />
        <rect x={0} y={ly} width={w} height={h} fill={interpolateColors(hl, [0, 1], [SIG.skeleton2, SIG.accent])} opacity={0.85} clipPath={`url(#btl${x}${y})`} />
        <rect x={(w - neck) / 2 - 4} y={0} width={neck + 8} height={capH} rx={4} fill={SIG.skeleton3} />
      </svg>
      {label && <div style={{position: 'absolute', left: -60, right: -60, top: h * 0.56, textAlign: 'center', fontFamily: F.inter, fontWeight: 700, fontSize: 36, color: SIG.textPrimary, fontVariantNumeric: 'tabular-nums'}}>{label}</div>}
    </div>
  );
};
