// "Ranking every year" Short template — a bar chart race: the year ticks on, bars grow/shrink and swap places,
// each with its name and a rolling value; event tags pop at key years; an end card states the takeaway.
// Everything on screen comes from RaceContent (data in steps, one per year).
import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, Easing} from 'remotion';
import {BRAND} from '../../system/brand';
import {ensureFonts, F} from '../../system/fonts';

export type RaceStep = {label: string; values: Record<string, number>; weight?: number};
export type RaceEvent = {at: string; text: string; steps: number; red?: boolean}; // at = step label (e.g. "1971")
export type RaceTicker = {label: string; prefix?: string; suffix?: string; values: Record<string, number>}; // values by step label
export type RaceContent = {
  brand: string; title1: string; title2: string; highlight: string; subtitle: string;
  unit: string;                       // after values, e.g. " t"
  prefix?: string;                    // before values, e.g. "$"
  names: Record<string, string>;      // key → display name
  colors?: Record<string, string>;    // optional fixed colours per key
  steps: RaceStep[];
  topN: number;                       // bars shown
  events: RaceEvent[];
  seconds: number;
  accent: 'gold' | 'teal' | 'red';
  endKicker: string;                  // e.g. SINCE 2000
  endLines: {text: string; tone?: 'accent' | 'text' | 'muted'}[];
  source: string;
  tickers?: RaceTicker[];             // always-rolling counters beside the year (e.g. gold price), so something moves every frame
  autoPace?: boolean;
  prelude?: {                         // optional opening before country data exists: a big rolling % and a line, year by year
    seconds: number; title: string; caption: string; note: string;
    values: Record<string, number>;    // label (year) → value, e.g. share of debt owned abroad (%)
    suffix?: string; decimals?: number;
  };
  theme?: 'dark' | 'light';           // light = off-white background, dark text, saturated bars (colorsLight used if given)
  colorsLight?: Record<string, string>;                 // quiet steps (little change in the top N) go by faster, busy ones slower
};

export const FPS = 30;
export const raceLen = (c: RaceContent) => Math.round(Math.max(15, Math.min(180, c.seconds || 60)) * FPS);

const PALETTE = ['#5B8DEF', '#E07A5F', '#81B29A', '#F2CC8F', '#9C89B8', '#56CFE1', '#EF8354', '#C9ADA7', '#6A994E', '#F4A261', '#7FB7BE', '#D88C9A', '#A3B18A', '#B5838D', '#8AB17D'];
const W = 1080;
const ROW = {top: 640, h: 70, gap: 12, nameW: 300, x: 60};
const BAR_MAX = 470;

function timeline(c: RaceContent) {
  const total = raceLen(c);
  const preYears = c.prelude ? Object.keys(c.prelude.values).sort() : [];
  const preStart = 36, preF = preYears.length ? preStart + Math.round(c.prelude!.seconds * FPS) : preStart;
  const start = preF, hold = Math.max(90, Math.round(total * 0.07)), endF = total - hold - 6;
  const change = (i: number) => {
    const a = c.steps[i - 1].values, b = c.steps[i].values;
    const top = Object.entries(b).sort((x, y) => y[1] - x[1]).slice(0, c.topN).map(([k]) => k);
    return top.reduce((t, k) => t + Math.abs((b[k] ?? 0) - (a[k] ?? 0)), 0);
  };
  const changes = c.steps.map((_, i) => (i === 0 ? 0 : change(i)));
  const med = [...changes.slice(1)].sort((x, y) => x - y)[Math.floor(changes.length / 2)] || 1;
  const weights = c.steps.map((s, i) => (i === 0 ? 0 : (s.weight ?? 1) * (c.autoPace ? Math.min(1.6, Math.max(0.45, 0.45 + changes[i] / med * 0.55)) : 1)));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const at: number[] = []; let acc = 0;
  weights.forEach(w => { acc += w; at.push(start + (acc / sum) * (endF - start)); });
  at[0] = start;
  // position along the steps (fractional index) for a frame
  const pos = (f: number) => {
    if (f <= at[0]) return 0;
    for (let i = 1; i < at.length; i++) if (f <= at[i]) return i - 1 + (f - at[i - 1]) / (at[i] - at[i - 1]);
    return at.length - 1;
  };
  const prePos = (f: number) => preYears.length ? Math.min(preYears.length - 1, Math.max(0, (f - preStart) / Math.max(1, preF - preStart - 10) * (preYears.length - 1))) : 0;
  return {total, at, endF, cardF: endF + 6, pos, preYears, preStart, preF, prePos};
}

const fmt = (v: number, unit: string, prefix = '') => `${prefix}${Math.round(v).toLocaleString('en-US')}${unit}`;

export const RankingRace: React.FC<{content: RaceContent}> = ({content: c}) => {
  ensureFonts();
  const f = useCurrentFrame();
  const light = c.theme === 'light';
  const TH = light
    ? {bg: '#FAFAF7', text: '#16181C', muted: 'rgba(22,24,28,0.4)', gold: '#B07A1F', onTag: '#FFFFFF'}
    : {bg: BRAND.base, text: BRAND.text, muted: 'rgba(240,236,226,0.55)', gold: BRAND.gold, onTag: BRAND.base};
  const accent = c.accent === 'gold' ? TH.gold : (BRAND[c.accent] ?? TH.gold);
  const T = timeline(c);
  const p = T.pos(f);
  const i0 = Math.floor(p), i1 = Math.min(c.steps.length - 1, i0 + 1);
  const k = p - i0;
  const ease = Easing.inOut(Easing.cubic)(Math.min(1, Math.max(0, k)));
  const s0 = c.steps[i0], s1 = c.steps[i1];
  const keys = Object.keys(c.names);
  const colorOf = (key: string) => (light ? c.colorsLight?.[key] : undefined) ?? c.colors?.[key] ?? PALETTE[keys.indexOf(key) % PALETTE.length];

  // value at this moment (rolls between steps); missing = 0 (absent)
  // Values at any frame: roll between steps when a country is listed in both; if it's only listed in one
  // (outside the published list in the other year), show that real figure as it slides in or out. Never interpolate from 0.
  const valuesAt = (fr: number) => {
    const q = T.pos(fr), j0 = Math.floor(q), j1 = Math.min(c.steps.length - 1, j0 + 1), kk = q - j0;
    const a = c.steps[j0].values, b = c.steps[j1].values, out: Record<string, number> = {};
    for (const key of keys) {
      const va = a[key], vb = b[key];
      if (va != null && vb != null) out[key] = va + (vb - va) * kk;
      else if (vb != null && kk >= 0.5) out[key] = vb;
      else if (va != null && kk < 0.5) out[key] = va;
    }
    return out;
  };
  const rankAt = (fr: number) => Object.entries(valuesAt(fr)).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).map(([key]) => key);
  // Position = rank by live value, smoothed over the last 8 frames so swaps glide instead of jumping.
  const SMOOTH = 8, hidden = c.topN + 0.6;
  const ranks = Array.from({length: SMOOTH}, (_, j) => rankAt(f - j));
  const cur = valuesAt(f);
  const rows = keys
    .map(key => ({key, v: cur[key] ?? 0, y: ranks.reduce((t, r) => { const i = r.indexOf(key); return t + (i < 0 ? hidden : Math.min(i, hidden)); }, 0) / SMOOTH}))
    .filter(r => r.v > 0 && r.y < c.topN + 0.5)
    .sort((a, b) => a.y - b.y);
  const vmax = Math.max(...rows.map(r => r.v), 1);
  const inPre = T.preYears.length > 0 && f < T.preF;
  const pp = T.prePos(f), pi0 = Math.floor(pp), pi1 = Math.min(T.preYears.length - 1, pi0 + 1), pk = pp - pi0;
  const L0 = inPre ? T.preYears[pi0] : s0.label, L1 = inPre ? T.preYears[pi1] : s1.label, LK = inPre ? pk : k;
  const yearLabel = LK < 0.5 ? L0 : L1;
  const barsIn = T.preYears.length ? interpolate(f, [T.preF - 4, T.preF + 12], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) : 1;

  const ev = inPre ? undefined : [...c.events].reverse().find(e => { const i = c.steps.findIndex(s => s.label === e.at); return i >= 0 && p >= i && p < i + e.steps; });
  const evStart = ev ? T.at[Math.max(0, c.steps.findIndex(s => s.label === ev.at))] : 0;
  const end = interpolate(f, [T.cardF, T.cardF + 14], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.16, 1, 0.3, 1)});
  const intro = (at: number) => ({
    opacity: interpolate(f, [at, at + 4], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
    filter: `blur(${interpolate(f, [at, at + 6], [5, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}px)`,
  });
  const title = (line: string) => {
    const h = c.highlight?.trim();
    if (!h || !line.includes(h)) return line;
    const [pre, ...rest] = line.split(h);
    return <>{pre}<span style={{color: accent}}>{h}</span>{rest.join(h)}</>;
  };

  return (
    <AbsoluteFill style={{background: TH.bg, fontFamily: F.inter, color: TH.text}}>
      <div style={{position: 'absolute', top: 150, width: W, textAlign: 'center', ...intro(0)}}>
        <div style={{fontSize: 30, fontWeight: 700, letterSpacing: '0.24em', color: accent, opacity: 0.85}}>{c.brand}</div>
        <div style={{fontSize: 86, fontWeight: 900, lineHeight: 1.0, marginTop: 22}}>{title(c.title1)}<br />{title(c.title2)}</div>
        <div style={{fontSize: 34, fontWeight: 600, marginTop: 18, opacity: 0.6}}>{c.subtitle}</div>
      </div>
      {c.tickers?.length ? (
        <div style={{position: 'absolute', top: 470, left: 70, width: W - 140, height: 150, display: 'flex', alignItems: 'center', justifyContent: 'space-between', ...intro(8)}}>
          <div style={{fontSize: 120, fontWeight: 900, fontVariantNumeric: 'tabular-nums'}}>{yearLabel}</div>
          <div style={{textAlign: 'right'}}>
            {c.tickers.map((t, i) => {
              const a = t.values[L0], b = t.values[L1] ?? a;
              if (a == null) return null;
              return (
                <div key={i} style={{marginTop: i ? 10 : 0}}>
                  <div style={{fontSize: 22, fontWeight: 700, letterSpacing: '0.14em', opacity: 0.55}}>{t.label}</div>
                  <div style={{fontSize: i ? 44 : 52, fontWeight: 900, fontVariantNumeric: 'tabular-nums', color: i ? TH.text : accent, lineHeight: 1.05}}>{t.prefix ?? ''}{Math.round(a + (b - a) * LK).toLocaleString('en-US')}{t.suffix ?? ''}</div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{position: 'absolute', top: 500, width: W, textAlign: 'center', fontSize: 120, fontWeight: 900, fontVariantNumeric: 'tabular-nums', ...intro(8)}}>{yearLabel}</div>
      )}

      {/* Bars */}
      {c.prelude && T.preYears.length > 0 && barsIn < 1 && (() => {
        const P = c.prelude!, vals = T.preYears.map(y => P.values[y]);
        const v = vals[pi0] + (vals[pi1] - vals[pi0]) * pk;
        const vmax = Math.max(...vals) * 1.1;
        const box = {x: 110, y: 1010, w: 860, h: 400};
        const pts = vals.slice(0, pi0 + 1).map((x, i) => [i, x]).concat([[pp, v]]);
        const X = (i: number) => box.x + (i / Math.max(1, T.preYears.length - 1)) * box.w, Y = (x: number) => box.y + box.h - (x / vmax) * box.h;
        const d = pts.map(([i, x], j) => `${j ? 'L' : 'M'}${X(i).toFixed(1)},${Y(x).toFixed(1)}`).join(' ');
        const op = interpolate(f, [T.preStart + 10, T.preStart + 22], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * (1 - barsIn);
        return (
          <div style={{position: 'absolute', inset: 0, opacity: op}}>
            <div style={{position: 'absolute', top: 690, width: W, textAlign: 'center', fontSize: 40, fontWeight: 800, letterSpacing: '0.06em'}}>{P.title}</div>
            <div style={{position: 'absolute', top: 745, width: W, textAlign: 'center', fontSize: 190, fontWeight: 900, color: accent, fontVariantNumeric: 'tabular-nums', lineHeight: 1}}>{v.toFixed(P.decimals ?? 1)}{P.suffix ?? '%'}</div>
            <div style={{position: 'absolute', top: 940, width: W, textAlign: 'center', fontSize: 34, fontWeight: 600, opacity: 0.6}}>{P.caption}</div>
            <svg width={W} height={1920} style={{position: 'absolute', inset: 0}}>
              <line x1={box.x} x2={box.x + box.w} y1={box.y + box.h} y2={box.y + box.h} stroke={TH.text} strokeOpacity={0.2} strokeWidth={2} />
              <path d={`${d} L${X(pp).toFixed(1)},${box.y + box.h} L${box.x},${box.y + box.h} Z`} fill={accent} fillOpacity={0.14} />
              <path d={d} fill="none" stroke={accent} strokeWidth={7} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={X(pp)} cy={Y(v)} r={12} fill={TH.bg} stroke={accent} strokeWidth={5} />
            </svg>
            <div style={{position: 'absolute', top: box.y + box.h + 24, width: W, textAlign: 'center', fontSize: 28, fontWeight: 700, opacity: 0.5}}>{P.note}</div>
          </div>
        );
      })()}
      <div style={{opacity: interpolate(f, [16, 28], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * barsIn * (1 - end * 0.92)}}>
        {rows.map(r => {
          const y = ROW.top + r.y * (ROW.h + ROW.gap);
          const w = Math.max(6, (r.v / vmax) * BAR_MAX);
          const fade = interpolate(r.y, [c.topN - 0.5, c.topN + 0.4], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
          const col = colorOf(r.key);
          return (
            <div key={r.key} style={{position: 'absolute', top: y, left: 0, width: W, height: ROW.h, opacity: fade}}>
              <div style={{position: 'absolute', left: ROW.x, width: ROW.nameW - 20, top: 0, height: ROW.h, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', fontSize: 30, fontWeight: 800, color: light ? TH.text : col, letterSpacing: '0.01em'}}>{c.names[r.key]}</div>
              <div style={{position: 'absolute', left: ROW.x + ROW.nameW, top: 8, height: ROW.h - 16, width: w, background: col, borderRadius: 8}} />
              <div style={{position: 'absolute', left: ROW.x + ROW.nameW + w + 14, top: 0, height: ROW.h, display: 'flex', alignItems: 'center', fontSize: 30, fontWeight: 700, fontVariantNumeric: 'tabular-nums'}}>{fmt(r.v, c.unit, c.prefix)}</div>
            </div>
          );
        })}
      </div>

      {ev && end < 1 && (
        <div style={{position: 'absolute', top: 1545, width: W, display: 'flex', justifyContent: 'center', opacity: 1 - end}}>
          <div style={{background: ev.red ? BRAND.red : accent, color: TH.onTag, fontWeight: 900, fontSize: 36, padding: '10px 22px', borderRadius: 10,
            transform: `rotate(-3deg) scale(${interpolate(f - evStart, [0, 5], [1.25, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})})`}}>{ev.at} · {ev.text}</div>
        </div>
      )}

      <div style={{position: 'absolute', top: 760, width: W, textAlign: 'center', opacity: end, transform: `translateY(${(1 - end) * 40}px)`}}>
        <div style={{fontSize: 44, fontWeight: 700, opacity: 0.7, marginBottom: 10}}>{c.endKicker}</div>
        {c.endLines.map((l, i) => (
          <div key={i} style={{fontSize: 112, fontWeight: 900, lineHeight: 1.08, color: l.tone === 'accent' ? accent : l.tone === 'muted' ? TH.muted : TH.text}}>{l.text}</div>
        ))}
      </div>

      <div style={{position: 'absolute', top: 1640, left: 70, width: 880, fontFamily: F.plex, fontSize: 21, lineHeight: 1.45, opacity: 0.45}}>{c.source}</div>
    </AbsoluteFill>
  );
};
