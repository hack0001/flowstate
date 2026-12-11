// "Price every year" Short template — a big rolling counter runs through every year, a chart keeps
// rescaling underneath, event tags pop at key years, and an end card shows how much it multiplied.
// Optional second series (e.g. inflation) is drawn as a dashed comparison line.
// Everything on screen comes from PriceContent; edit it in Flowstate → Motion Studio.
import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, Easing} from 'remotion';
import {BRAND} from '../../system/brand';
import {ensureFonts, F} from '../../system/fonts';

export type PriceRow = {y: number; a: number; b?: number | null};
export type PriceEvent = {y: number; text: string; d: number; red?: boolean};
export type PriceContent = {
  brand: string;                 // small line above the title, e.g. SOUND MONEY
  title1: string;                // e.g. WHAT 1 OZ OF GOLD
  title2: string;                // e.g. COST EVERY YEAR
  highlight: string;             // word in the title drawn in the accent colour
  subtitle: string;              // e.g. since the Fed began · 1913–2026
  prefix: string;                // currency before numbers, e.g. $ or £
  suffix: string;                // unit after numbers, e.g. "" or "/oz"
  labelA: string;                // main series name, e.g. GOLD
  useB: boolean;                 // show the comparison series
  labelB: string;                // e.g. PRICES (CPI)
  compareText: string;           // text before the comparison number, e.g. "same $18.92 with inflation:"
  aheadText: string;             // legend when A ≥ B, e.g. GOLD AHEAD
  behindText: string;            // legend when A < B, e.g. GOLD BEHIND
  rows: PriceRow[];              // one row per year, in order
  events: PriceEvent[];          // tags: year, text (≤ 6 words), how many years it stays up, red for policy moments
  seconds: number;               // total length (30 / 60 / 90)
  splitYear?: number | null;     // optional: run years before this faster…
  splitShare?: number | null;    // …taking this share (0–1) of the run time
  accent: 'gold' | 'teal' | 'red';
  endKicker: string;             // e.g. since 1913
  endA: string;                  // e.g. "GOLD {ax}×"  ({ax} / {bx} = multipliers, {y0} = first year)
  endB: string;                  // e.g. "PRICES {bx}×"
  source: string;                // small source line (always say where the numbers come from)
  // Optional styling / formats (all off by default, so older content renders the same)
  accentHex?: string;            // vivid accent colour, overrides `accent`
  bColor?: string;               // colour of the comparison line/counter (default: text colour, dashed)
  bMode?: 'same' | 'separate';   // separate = B has its own units and its own scale (e.g. house in ounces of gold)
  prefixB?: string; suffixB?: string; decimalsB?: number;
  decimals?: number;             // fixed decimals for A (default: 2 below 100, else 0)
  format?: 'plain' | 'big';      // big = $329.3B / $39.46T (values in dollars)
  unitScale?: number;            // multiply A by this before showing (e.g. 1e6 when data is in millions)
  eras?: {from: number; label: string; sub?: string}[]; // e.g. Fed chairs: label shown in the chart's empty top-left, dashed line at each change
  eraKicker?: string;            // small line above the era label, e.g. FED CHAIR
  music?: {title?: string; artist?: string; where?: string; bpm?: number | null; startAt?: string; notes?: string};
};

export const FPS = 30;
export const priceLen = (c: PriceContent) => Math.round(Math.max(15, Math.min(180, c.seconds || 60)) * FPS);

const W = 1080;
const CH = {x: 70, y: 1070, w: 880, h: 450}; // chart box, kept clear of the Shorts UI (right edge and bottom)

function timeline(c: PriceContent) {
  const total = priceLen(c);
  const rows = c.rows.length ? c.rows : [{y: 2000, a: 1}];
  const y0 = rows[0].y, y1 = rows[rows.length - 1].y;
  const start = 36;
  const hold = Math.max(84, Math.round(total * 0.0633)); // end card ~3.8 s at 60 s
  const endF = total - hold - 6;
  const split = c.splitYear && c.splitYear > y0 && c.splitYear < y1 ? c.splitYear : null;
  const share = split ? Math.min(0.9, Math.max(0.1, c.splitShare ?? (split - y0) / (y1 - y0))) : 0;
  const splitF = split ? start + (endF - start) * share : 0;
  const yearAt = (f: number) => {
    if (!split) return interpolate(f, [start, endF], [y0, y1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    return f <= splitF
      ? interpolate(f, [start, splitF], [y0, split], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : interpolate(f, [splitF, endF], [split, y1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  };
  const frameAt = (y: number) => {
    if (!split) return start + ((y - y0) / Math.max(1, y1 - y0)) * (endF - start);
    return y <= split ? start + ((y - y0) / (split - y0)) * (splitF - start) : splitF + ((y - split) / (y1 - split)) * (endF - splitF);
  };
  return {total, rows, y0, y1, endF, cardF: endF + 6, yearAt, frameAt};
}

const settle = (f: number, at: number) => ({
  opacity: interpolate(f, [at, at + 4], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
  filter: `blur(${interpolate(f, [at, at + 6], [5, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}px)`,
});

export const PriceEveryYear: React.FC<{content: PriceContent}> = ({content: c}) => {
  ensureFonts();
  const f = useCurrentFrame();
  const accent = c.accentHex || (BRAND[c.accent] ?? BRAND.gold);
  const sep = c.bMode === 'separate';
  const bCol = c.bColor || BRAND.text;
  const T = timeline(c);
  const {rows, y0, y1} = T;
  const useB = c.useB && rows.every(r => typeof r.b === 'number');
  const yr = T.yearAt(f);
  const yi = Math.floor(yr + 1e-6);

  const val = (y: number, k: 'a' | 'b') => {
    const i = Math.min(rows.length - 1, Math.max(0, Math.floor(y - y0)));
    const r0 = rows[i], r1 = rows[Math.min(rows.length - 1, i + 1)];
    const v0 = (r0[k] ?? 0) as number, v1 = (r1[k] ?? 0) as number;
    return v0 + (v1 - v0) * Math.min(1, Math.max(0, y - y0 - i));
  };
  const big = (v: number) => v >= 1e12 ? `${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.round(v).toLocaleString('en-US');
  const money = (v: number) => {
    const x = v * (c.unitScale || 1);
    return `${c.prefix}${c.format === 'big' ? big(x) : typeof c.decimals === 'number' ? x.toLocaleString('en-US', {minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals}) : x < 100 ? x.toFixed(2) : Math.round(x).toLocaleString('en-US')}${c.suffix}`;
  };
  const moneyB = (v: number) => sep
    ? `${c.prefixB ?? ''}${v.toLocaleString('en-US', {minimumFractionDigits: c.decimalsB ?? 0, maximumFractionDigits: c.decimalsB ?? 0})}${c.suffixB ?? ''}`
    : money(v);
  // Counters roll continuously between yearly figures and hit each real figure as its year arrives.
  const live = {a: val(yr, 'a'), b: useB ? val(yr, 'b') : 0};
  const ax = live.a / (rows[0].a || 1), bx = useB ? live.b / ((rows[0].b as number) || 1) : 0;
  const fx = (x: number) => x.toFixed(x < 10 ? 1 : 0);
  const mult = (x: number) => x >= 1 ? `×${fx(x)}` : `−${Math.round((1 - x) * 100)}%`;

  // Chart: x spans first year → now, y rescales to the visible maximum.
  const past = rows.filter(r => r.y <= yr);
  const series = [...past, {y: yr, a: live.a, b: live.b}];
  const ymax = Math.max(...series.map(r => Math.max(r.a, useB && !sep ? (r.b as number) : 0))) * 1.12 || 1;
  const ymaxB = sep && useB ? Math.max(...series.map(r => r.b as number)) * 1.12 || 1 : ymax;
  const span = Math.max(1, yr - y0);
  const X = (y: number) => CH.x + ((y - y0) / span) * CH.w;
  const PAD = c.eras?.length ? 130 : 0; // keep the chart's top strip clear for the era label
  const Y = (v: number) => CH.y + CH.h - (v / ymax) * (CH.h - PAD);
  const YB = (v: number) => CH.y + CH.h - (v / ymaxB) * (CH.h - PAD);
  const path = (k: 'a' | 'b') => series.map((r, i) => `${i ? 'L' : 'M'}${X(r.y).toFixed(1)},${(k === 'b' ? YB : Y)((r[k] ?? 0) as number).toFixed(1)}`).join(' ');
  const area = `${path('a')} L${X(yr).toFixed(1)},${CH.y + CH.h} L${CH.x},${CH.y + CH.h} Z`;

  const eras = (c.eras ?? []).slice().sort((p, q) => p.from - q.from);
  const eraI = eras.reduce((acc, e, i) => (yr >= e.from ? i : acc), -1);
  const era = eraI >= 0 ? eras[eraI] : null;
  const eraT = era ? f - T.frameAt(Math.max(y0, era.from)) : 0;
  const ev = [...c.events].sort((p, q) => p.y - q.y).reverse().find(e => yr >= e.y && yr < e.y + (e.d || 2));
  const evStart = ev ? T.frameAt(ev.y) : 0;
  const end = interpolate(f, [T.cardF, T.cardF + 14], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.16, 1, 0.3, 1)});
  const totalAx = rows[rows.length - 1].a / (rows[0].a || 1);
  const totalBx = useB ? (rows[rows.length - 1].b as number) / ((rows[0].b as number) || 1) : 0;
  const last = rows[rows.length - 1];
  const fill = (s: string) => s.replace('{ax}', String(Math.round(totalAx))).replace('{bx}', String(Math.round(totalBx))).replace('{y0}', String(y0))
    .replace('{a0}', money(rows[0].a)).replace('{a1}', money(last.a))
    .replace('{b0}', useB ? moneyB(rows[0].b as number) : '').replace('{b1}', useB ? moneyB(last.b as number) : '');
  const ahead = live.a >= live.b;
  const endSize = (t: string) => Math.min(120, Math.floor(1500 / Math.max(1, t.length))); // long lines shrink to fit
  const chartIn = interpolate(f, [18, 30], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  const title = (line: string) => {
    const h = c.highlight?.trim();
    if (!h || !line.includes(h)) return line;
    const [pre, ...rest] = line.split(h);
    return <>{pre}<span style={{color: accent}}>{h}</span>{rest.join(h)}</>;
  };

  return (
    <AbsoluteFill style={{background: BRAND.base, fontFamily: F.inter, color: BRAND.text}}>
      <div style={{position: 'absolute', top: 150, width: W, textAlign: 'center', ...settle(f, 0)}}>
        <div style={{fontSize: 30, fontWeight: 700, letterSpacing: '0.24em', color: accent, opacity: 0.85}}>{c.brand}</div>
        <div style={{fontSize: 86, fontWeight: 900, lineHeight: 1.0, marginTop: 22, letterSpacing: '-0.01em'}}>
          {title(c.title1)}<br />{title(c.title2)}
        </div>
        <div style={{fontSize: 34, fontWeight: 600, marginTop: 18, opacity: 0.6}}>{c.subtitle}</div>
      </div>

      <div style={{position: 'absolute', top: 520, width: W, textAlign: 'center', ...settle(f, 8)}}>
        <div style={{fontSize: 210, fontWeight: 900, color: accent, lineHeight: 1, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em'}}>{money(live.a)}</div>
        <div style={{fontSize: 64, fontWeight: 800, marginTop: 6, fontVariantNumeric: 'tabular-nums'}}>{yi}</div>
      </div>

      {useB && (
        <>
          <div style={{position: 'absolute', top: 868, width: W, display: 'flex', justifyContent: 'center', gap: 18, alignItems: 'baseline', ...settle(f, 14)}}>
            <span style={{fontSize: 34, fontWeight: 600, opacity: 0.6}}>{c.compareText}</span>
            <span style={{fontSize: 54, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: c.bColor || undefined}}>{moneyB(live.b)}</span>
          </div>
          <div style={{position: 'absolute', top: 936, width: W, textAlign: 'center', fontSize: 30, fontWeight: 700, fontVariantNumeric: 'tabular-nums', opacity: interpolate(f, [40, 52], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * (1 - end)}}>
            <span style={{color: accent}}>{c.labelA.replace(/\s*\(.*\)$/, '').toLowerCase()} {mult(ax)}</span>
            <span style={{opacity: 0.4}}>{'  ·  '}</span>
            <span style={{opacity: 0.8, color: c.bColor || undefined}}>{c.labelB.replace(/\s*\(.*\)$/, '').toLowerCase()} {mult(bx)}</span>
          </div>
        </>
      )}
      {!useB && (
        <div style={{position: 'absolute', top: 880, width: W, textAlign: 'center', fontSize: 34, fontWeight: 700, fontVariantNumeric: 'tabular-nums', opacity: interpolate(f, [40, 52], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * (1 - end)}}>
          <span style={{color: accent}}>{mult(ax)}</span><span style={{opacity: 0.6}}> since {y0}</span>
        </div>
      )}

      <svg width={W} height={1920} style={{position: 'absolute', inset: 0, opacity: chartIn * (1 - end * 0.88)}}>
        <line x1={CH.x} x2={CH.x + CH.w} y1={CH.y + CH.h} y2={CH.y + CH.h} stroke={BRAND.text} strokeOpacity={0.18} strokeWidth={2} />
        {eras.filter(e => e.from > y0 && e.from <= yr).map(e => (
          <line key={e.from} x1={X(e.from)} x2={X(e.from)} y1={CH.y + PAD} y2={CH.y + CH.h} stroke={BRAND.text} strokeOpacity={0.22} strokeWidth={2} strokeDasharray="6 8" />
        ))}
        <path d={area} fill={accent} fillOpacity={0.14} />
        {useB && <path d={path('b')} fill="none" stroke={bCol} strokeOpacity={c.bColor ? 1 : 0.75} strokeWidth={c.bColor ? 7 : 5} strokeDasharray={c.bColor ? undefined : '14 10'} strokeLinejoin="round" strokeLinecap="round" />}
        <path d={path('a')} fill="none" stroke={accent} strokeWidth={7} strokeLinejoin="round" strokeLinecap="round" />
        {useB && <circle cx={X(yr)} cy={YB(live.b)} r={c.bColor ? 12 : 9} fill={BRAND.base} stroke={bCol} strokeWidth={c.bColor ? 5 : 4} />}
        <circle cx={X(yr)} cy={Y(live.a)} r={12} fill={BRAND.base} stroke={accent} strokeWidth={5} />
      </svg>
      <div style={{position: 'absolute', top: CH.y - 66, left: CH.x, width: CH.w, display: 'flex', gap: 30, fontSize: 28, fontWeight: 700, opacity: chartIn * (1 - end)}}>
        <span style={{color: accent}}>━ {c.labelA}</span>
        {useB && <span style={{opacity: c.bColor ? 1 : 0.75, color: c.bColor || undefined}}>{c.bColor ? '━' : '┅'} {c.labelB}</span>}
        {useB && !sep && <span style={{marginLeft: 'auto', color: ahead ? accent : BRAND.red, fontWeight: 800}}>{ahead ? c.aheadText : c.behindText}</span>}
      </div>

      {era && (
        <div style={{position: 'absolute', top: CH.y + 6, left: CH.x + 18, opacity: chartIn * (1 - end) * interpolate(eraT, [0, 8], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
          transform: `translateX(${interpolate(eraT, [0, 10], [-30, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)})}px)`}}>
          {c.eraKicker && <div style={{fontSize: 22, fontWeight: 700, letterSpacing: '0.16em', opacity: 0.5}}>{c.eraKicker}</div>}
          <div style={{fontSize: 46, fontWeight: 900, lineHeight: 1.05, marginTop: 4}}>{era.label}</div>
          {era.sub && <div style={{fontSize: 26, fontWeight: 600, opacity: 0.55, marginTop: 4}}>{era.sub}</div>}
        </div>
      )}

      {ev && end < 1 && (
        <div style={{position: 'absolute', top: PAD ? CH.y - 120 : CH.y + 10, left: 0, width: W, display: 'flex', justifyContent: 'center', opacity: 1 - end}}>
          <div style={{
            background: ev.red ? BRAND.red : accent, color: BRAND.base, fontWeight: 900, fontSize: 36, padding: '10px 22px', borderRadius: 10,
            transform: `rotate(-3deg) scale(${interpolate(f - evStart, [0, 5], [1.25, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})})`,
          }}>{ev.y} · {ev.text}</div>
        </div>
      )}

      <div style={{position: 'absolute', top: CH.y + 40, width: W, textAlign: 'center', opacity: end, transform: `translateY(${(1 - end) * 40}px)`}}>
        <div style={{fontSize: 40, fontWeight: 700, opacity: 0.7}}>{fill(c.endKicker)}</div>
        <div style={{fontSize: endSize(fill(c.endA)), fontWeight: 900, color: accent, lineHeight: 1.05}}>{fill(c.endA)}</div>
        {useB && <div style={{fontSize: endSize(fill(c.endB)), fontWeight: 900, lineHeight: 1.05, color: c.bColor || undefined}}>{fill(c.endB)}</div>}
      </div>

      <div style={{position: 'absolute', top: 1560, left: CH.x, width: CH.w, fontFamily: F.plex, fontSize: 21, lineHeight: 1.45, opacity: 0.45}}>{c.source}</div>
    </AbsoluteFill>
  );
};

/** Parse pasted data: one row per line, "year, value[, comparison]". Tabs, commas, semicolons or spaces;
 *  $/£/€ signs and thousands separators (6,500,000) are fine. Header lines are skipped. */
export function parseRows(text: string): {rows: PriceRow[]; errors: string[]} {
  const rows: PriceRow[] = [], errors: string[] = [];
  const NUM = /-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/g;
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim(); if (!t) return;
    const nums = (t.match(NUM) ?? []).map(n => Number(n.replace(/,/g, '')));
    if (nums.length < 2) { if (/\d/.test(t)) errors.push(`Line ${i + 1}: "${t}"`); return; }
    const [y, a, b] = nums;
    if (!Number.isInteger(y) || y < 1000 || y > 2200) { errors.push(`Line ${i + 1}: year "${y}"`); return; }
    rows.push({y, a, ...(nums.length > 2 ? {b} : {})});
  });
  rows.sort((p, q) => p.y - q.y);
  for (let k = 1; k < rows.length; k++) if (rows[k].y !== rows[k - 1].y + 1) { errors.push(`Missing or repeated year between ${rows[k - 1].y} and ${rows[k].y}`); break; }
  return {rows, errors};
}

export const rowsToText = (rows: PriceRow[]) => rows.map(r => [r.y, r.a, ...(typeof r.b === 'number' ? [r.b] : [])].join(', ')).join('\n');
