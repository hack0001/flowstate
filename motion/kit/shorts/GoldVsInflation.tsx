// Short: "What 1 oz of gold cost every year, since the Fed began (1913–2026)" vs inflation.
// Format follows the "price every year" reference Short (counter + year + chart that keeps rescaling,
// event tags, multiplier end card), restyled in the SoundMoney brand. 1080x1920, 30 fps, 1800 f (60 s).
// Figures: ./goldVsInflation.data.json (sources inside). Nothing on screen is estimated.
import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, Easing} from 'remotion';
import {BRAND} from '../../system/brand';
import {ensureFonts, F} from '../../system/fonts';
import data from './goldVsInflation.data.json';

export const GOLD_SHORT_LEN = 1800;
type Row = {y: number; gold: number; infl: number};
const ROWS = data.rows as Row[];
const Y0 = ROWS[0].y, Y1 = ROWS[ROWS.length - 1].y;

// Year timeline: the original 30 s timeline stretched evenly to 60 s (both eras slowed by the same factor):
// 1913–1971 ≈ 9.6 f/yr, 1971–2026 ≈ 19.8 f/yr, end card held ~3.8 s.
const T_START = 36, T_1971 = 592, T_END = 1680, T_CARD = 1686;
const yearAt = (f: number) =>
  f <= T_1971
    ? interpolate(f, [T_START, T_1971], [Y0, 1971], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
    : interpolate(f, [T_1971, T_END], [1971, Y1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
const frameAt = (y: number) => y <= 1971 ? T_START + ((y - Y0) / (1971 - Y0)) * (T_1971 - T_START) : T_1971 + ((y - 1971) / (Y1 - 1971)) * (T_END - T_1971);

const valAt = (yr: number, k: 'gold' | 'infl') => {
  const i = Math.min(ROWS.length - 1, Math.max(0, Math.floor(yr - Y0)));
  const a = ROWS[i], b = ROWS[Math.min(ROWS.length - 1, i + 1)];
  return a[k] + (b[k] - a[k]) * (yr - Y0 - i);
};
const money = (v: number) =>
  v < 100 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString('en-US')}`;

// Event tags (≤ 6 words), shown when the run reaches the year.
// d = how many years the tag stays up; red = a policy moment, gold = a market moment.
const EVENTS: {y: number; text: string; d: number; red?: boolean}[] = [
  {y: 1934, text: 'PRICE FIXED AT $35 BY LAW', d: 9, red: true},
  {y: 1971, text: 'GOLD WINDOW CLOSED', d: 2.5, red: true},
  {y: 1974, text: 'AMERICANS CAN OWN GOLD AGAIN', d: 3, red: true},
  {y: 1980, text: 'NEW RECORD', d: 3},
  {y: 1999, text: 'LOWEST SINCE 1978', d: 3},
  {y: 2008, text: 'FINANCIAL CRISIS', d: 2.5},
  {y: 2011, text: 'NEW RECORD', d: 2.5},
  {y: 2020, text: 'PANDEMIC · NEW RECORD', d: 3},
  {y: 2025, text: '+44% IN ONE YEAR', d: 1},
  {y: 2026, text: 'RECORD YEAR', d: 99},
];

const W = 1080;
const CH = {x: 70, y: 1070, w: 880, h: 450}; // chart box (kept clear of the Shorts UI on the right/bottom)

const settle = (f: number, at: number) => ({
  opacity: interpolate(f, [at, at + 4], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
  filter: `blur(${interpolate(f, [at, at + 6], [5, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}px)`,
});

export const GoldVsInflation: React.FC = () => {
  ensureFonts();
  const f = useCurrentFrame();
  const yr = yearAt(f);
  const yi = Math.floor(yr + 1e-6);
  const row = ROWS[Math.min(ROWS.length - 1, yi - Y0)];
  // Counters roll continuously between yearly figures (they hit each real figure exactly as its year arrives).
  const live = {gold: valAt(yr, 'gold'), infl: valAt(yr, 'infl')};

  // Chart: x spans start → current year, y rescales to the visible max (smoothed by using the running max).
  const pts = ROWS.filter(r => r.y <= yr);
  const tail: Row = {y: yr, gold: valAt(yr, 'gold'), infl: valAt(yr, 'infl')};
  const series = [...pts, tail];
  const ymax = Math.max(...series.map(r => Math.max(r.gold, r.infl))) * 1.12;
  const span = Math.max(1, yr - Y0);
  const X = (y: number) => CH.x + ((y - Y0) / span) * CH.w;
  const Y = (v: number) => CH.y + CH.h - (v / ymax) * CH.h;
  const path = (k: 'gold' | 'infl') => series.map((r, i) => `${i ? 'L' : 'M'}${X(r.y).toFixed(1)},${Y(r[k]).toFixed(1)}`).join(' ');
  const area = `${path('gold')} L${X(yr).toFixed(1)},${CH.y + CH.h} L${CH.x},${CH.y + CH.h} Z`;

  const ev = [...EVENTS].reverse().find(e => yr >= e.y && yr < e.y + e.d);
  const evStart = ev ? frameAt(ev.y) : 0;

  const end = interpolate(f, [T_CARD, T_CARD + 14], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.16, 1, 0.3, 1)});
  const goldX = ROWS[ROWS.length - 1].gold / ROWS[0].gold, priceX = ROWS[ROWS.length - 1].infl / ROWS[0].infl;
  const hot = live.gold >= live.infl; // gold ahead of inflation?

  return (
    <AbsoluteFill style={{background: BRAND.base, fontFamily: F.inter, color: BRAND.text}}>
      {/* Brand + title */}
      <div style={{position: 'absolute', top: 150, width: W, textAlign: 'center', ...settle(f, 0)}}>
        <div style={{fontSize: 30, fontWeight: 700, letterSpacing: '0.24em', color: BRAND.gold, opacity: 0.85}}>SOUND MONEY</div>
        <div style={{fontSize: 86, fontWeight: 900, lineHeight: 1.0, marginTop: 22, letterSpacing: '-0.01em'}}>
          WHAT 1 OZ OF <span style={{color: BRAND.gold}}>GOLD</span><br />COST EVERY YEAR
        </div>
        <div style={{fontSize: 34, fontWeight: 600, marginTop: 18, opacity: 0.6}}>since the Fed began · 1913–2026</div>
      </div>

      {/* Counter */}
      <div style={{position: 'absolute', top: 520, width: W, textAlign: 'center', ...settle(f, 8)}}>
        <div style={{fontSize: 210, fontWeight: 900, color: BRAND.gold, lineHeight: 1, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em'}}>{money(live.gold)}</div>
        <div style={{fontSize: 64, fontWeight: 800, marginTop: 6, fontVariantNumeric: 'tabular-nums'}}>{yi}</div>
      </div>

      {/* Inflation comparison */}
      <div style={{position: 'absolute', top: 868, width: W, display: 'flex', justifyContent: 'center', gap: 18, alignItems: 'baseline', ...settle(f, 14)}}>
        <span style={{fontSize: 34, fontWeight: 600, opacity: 0.6}}>same $18.92 with inflation:</span>
        <span style={{fontSize: 54, fontWeight: 800, fontVariantNumeric: 'tabular-nums'}}>{money(live.infl)}</span>
      </div>

      {/* Live multipliers since 1913 */}
      <div style={{position: 'absolute', top: 936, width: W, textAlign: 'center', fontSize: 30, fontWeight: 700, fontVariantNumeric: 'tabular-nums', opacity: interpolate(f, [40, 52], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * (1 - end)}}>
        <span style={{color: BRAND.gold}}>gold ×{(live.gold / ROWS[0].gold).toFixed(live.gold / ROWS[0].gold < 10 ? 1 : 0)}</span>
        <span style={{opacity: 0.4}}>{'  ·  '}</span>
        <span style={{opacity: 0.8}}>prices ×{(live.infl / ROWS[0].infl).toFixed(live.infl / ROWS[0].infl < 10 ? 1 : 0)}</span>
      </div>

      {/* Chart */}
      <svg width={W} height={1920} style={{position: 'absolute', inset: 0, opacity: interpolate(f, [18, 30], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * (1 - end * 0.65)}}>
        <line x1={CH.x} x2={CH.x + CH.w} y1={CH.y + CH.h} y2={CH.y + CH.h} stroke={BRAND.text} strokeOpacity={0.18} strokeWidth={2} />
        <path d={area} fill={BRAND.gold} fillOpacity={0.14} />
        <path d={path('infl')} fill="none" stroke={BRAND.text} strokeOpacity={0.75} strokeWidth={5} strokeDasharray="14 10" strokeLinejoin="round" />
        <path d={path('gold')} fill="none" stroke={BRAND.gold} strokeWidth={7} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={X(yr)} cy={Y(tail.infl)} r={9} fill={BRAND.base} stroke={BRAND.text} strokeWidth={4} />
        <circle cx={X(yr)} cy={Y(tail.gold)} r={12} fill={BRAND.base} stroke={BRAND.gold} strokeWidth={5} />
      </svg>
      {/* Legend */}
      <div style={{position: 'absolute', top: CH.y - 66, left: CH.x, display: 'flex', gap: 30, fontSize: 28, fontWeight: 700, opacity: interpolate(f, [18, 30], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * (1 - end)}}>
        <span style={{color: BRAND.gold}}>━ GOLD</span>
        <span style={{opacity: 0.75}}>┅ PRICES (CPI)</span>
        <span style={{marginLeft: 'auto', color: hot ? BRAND.gold : BRAND.red, fontWeight: 800}}>{hot ? 'GOLD AHEAD' : 'GOLD BEHIND'}</span>
      </div>

      {/* Event tag */}
      {ev && end < 1 && (
        <div style={{position: 'absolute', top: CH.y + 10, left: 0, width: W, display: 'flex', justifyContent: 'center', opacity: 1 - end}}>
          <div style={{
            background: ev.red ? BRAND.red : BRAND.gold, color: BRAND.base, fontWeight: 900, fontSize: 36,
            padding: '10px 22px', borderRadius: 10, transform: `rotate(-3deg) scale(${interpolate(f - evStart, [0, 5], [1.25, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})})`,
          }}>{ev.y} · {ev.text}</div>
        </div>
      )}

      {/* End card */}
      <div style={{position: 'absolute', top: CH.y + 40, width: W, textAlign: 'center', opacity: end, transform: `translateY(${(1 - end) * 40}px)`}}>
        <div style={{fontSize: 40, fontWeight: 700, opacity: 0.7}}>since 1913</div>
        <div style={{fontSize: 120, fontWeight: 900, color: BRAND.gold, lineHeight: 1.05}}>GOLD {Math.round(goldX)}×</div>
        <div style={{fontSize: 120, fontWeight: 900, lineHeight: 1.05}}>PRICES {Math.round(priceX)}×</div>
      </div>

      {/* Source */}
      <div style={{position: 'absolute', top: 1560, left: CH.x, width: CH.w, fontFamily: F.plex, fontSize: 21, lineHeight: 1.45, opacity: 0.45}}>
        Gold: London price, yearly average, USD/oz. Prices: US CPI-U (BLS). 2026 = Jan–Nov.
      </div>
    </AbsoluteFill>
  );
};
