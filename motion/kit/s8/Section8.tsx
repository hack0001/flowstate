// Video 1 · "If You Don't Understand Inflation You Don't Understand Money" · Section 8 animation clips.
// Each clip: 1920x1080 @30fps, 6 f clean hold at start and end (for cutting in Premiere). Shot cards: style-system/projects/video01-s8-shotcards.md
import React from 'react';
import {AbsoluteFill, interpolate, interpolateColors, useCurrentFrame} from 'remotion';
import {SIG, LED, setAccent} from '../system/tokens';
setAccent('teal'); // Video 01 = inflation explainer → teal (brand kit)
import {F} from '../system/fonts';
import {MOVE, ENTER, EXIT_FADE, ZOOM, STORY, EASE_OUT_QUAD, EASE_OUT_CUBIC, SPRING, prog, spr, clampI} from '../system/easing';
import {BlurText, NameTag, LedgerRule, Banknote, Camera, enterStyle} from '../sig';
import {Paper, GlyphSlam, Headline, MarkerLine, Kicker, SourceLine, Stamp} from '../ledger';
import {ValueBar, PriceTag, Gauge, Ruler, IOUCard, PersonCard, ItemTile, CheckRow, arcPoint} from '../assets/props';
import {Icon} from '../assets/icons';

const Stage: React.FC<{children: React.ReactNode}> = ({children}) => { setAccent('teal'); return <AbsoluteFill style={{background: SIG.bg, overflow: 'hidden'}}>{children}</AbsoluteFill>; };
/** slow hold push so no hold is dead-still; ends `end` frames before the clip end (clean hold) */
const holdPush = (f: number, from: number, to: number, amt = 0.03) => 1 + amt * prog(f, from, to - from, MOVE);
const exitFade = (f: number, start: number): React.CSSProperties => {
  const t = prog(f, start, 10, EXIT_FADE);
  return {opacity: 1 - t, transform: `translateY(${40 * t}px) scale(${1 - 0.08 * t})`};
};
const count = (f: number, start: number, dur: number, a: number, b: number, ease = EASE_OUT_QUAD) => a + (b - a) * prog(f, start, dur, ease);
const usd = (v: number, dp = 0) => '$' + v.toLocaleString('en-US', {minimumFractionDigits: dp, maximumFractionDigits: dp});

// ───────────── 01 · WHY (240 f) ─────────────
export const S8_01_Why: React.FC = () => {
  const f = useCurrentFrame();
  const dim = prog(f, 60, 10, MOVE);
  const flip = prog(f, 88, 15, MOVE);
  const rowOut = prog(f, 112, 10, EXIT_FADE);
  return (
    <Stage>
      <Camera s={holdPush(f, 150, 228)}>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 6), ...(f >= 88 ? exitFade(f, 88) : {opacity: (enterStyle(f, 6).opacity as number) * (1 - 0.55 * dim)})}}>
          <CheckRow x={960} y={400} label="How" w={720} done={prog(f, 24, 3)} />
        </div>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 9), ...(f >= 90 ? exitFade(f, 90) : {opacity: (enterStyle(f, 9).opacity as number) * (1 - 0.55 * dim)})}}>
          <CheckRow x={960} y={520} label="Effect" w={720} done={prog(f, 30, 3)} />
        </div>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 48), opacity: (enterStyle(f, 48).opacity as number) * (1 - rowOut)}}>
          <CheckRow x={960} y={640 - 100 * flip} label="Why?" w={720} hl={prog(f, 54, 3)} done={prog(f, 56, 3)} badge="question" />
        </div>
        <LedgerRule start={118} y={610} x0={560} x1={1360} code="SECTION 08" />
        <BlurText text="WHY?" start={124} x={960} y={420} size={150} weight={900} family={F.inter} track />
      </Camera>
    </Stage>
  );
};

// ───────────── 02 · 2% TARGET (330 f) ─────────────
export const S8_02_Target: React.FC = () => {
  const f = useCurrentFrame();
  const banks = [{x: 480, label: 'Federal Reserve'}, {x: 960, label: 'Bank of England'}, {x: 1440, label: 'ECB'}];
  const out = (i: number) => prog(f, 150 + i * 3, 10, EXIT_FADE);
  return (
    <Stage>
      <Camera s={holdPush(f, 200, 318)}>
        {banks.map((b, i) => {
          const sweep = prog(f, 24 + i * 12, 20, MOVE);
          const o = out(i);
          return (
            <div key={i} style={{position: 'absolute', inset: 0, ...enterStyle(f, 6 + i * 3), opacity: (enterStyle(f, 6 + i * 3).opacity as number) * (1 - o),
              transform: `translateY(${(1 - prog(f, 6 + i * 3, 10, ENTER)) * 13 + 40 * o}px) scale(${1 - 0.08 * o})`, transformOrigin: `${b.x}px 500px`}}>
              <Gauge x={b.x} y={480} d={300} value={0.2 * sweep} readout={`${count(f, 24 + i * 12, 26, 0, 2).toFixed(1)}%`} />
              <div style={{position: 'absolute', left: b.x + 112, top: 350, width: 40, height: 40, borderRadius: '50%', border: `2px solid ${SIG.accent}`, opacity: prog(f, 96 + i * 3, 3),
                transform: `scale(${0.8 + 0.2 * prog(f, 96 + i * 3, 3)})`, display: 'flex', alignItems: 'center', justifyContent: 'center'}}><Icon name="Check" size={24} stroke={3.5} color={SIG.accent} /></div>
              <div style={{position: 'absolute', left: b.x - 100, width: 200, top: 480 + 300 * 0.12 - 4, height: 60, borderBottom: `3px solid ${SIG.accent}`, transformOrigin: 'center', transform: `scaleX(${prog(f, 124 + i * 3, 10, MOVE)})`, opacity: 0.9}} />
              <BlurText text={b.label} start={20 + i * 3} x={b.x} y={660} size={33} weight={600} color={SIG.textSecondary} />
            </div>
          );
        })}
        {f >= 160 && (
          <>
            <div style={{position: 'absolute', left: 0, right: 0, top: 300, textAlign: 'center', fontFamily: F.inter, fontWeight: 900, fontSize: 340, lineHeight: 1, color: SIG.textPrimary,
              letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', ...enterStyle(f, 160, 20, 12)}}>{Math.round(count(f, 160, 26, 0, 2))}<span style={{color: SIG.accent}}>%</span></div>
            <BlurText text="every year" start={180} x={960} y={660} size={75} weight={600} color="#C7C6C3" />
          </>
        )}
      </Camera>
    </Stage>
  );
};

// ───────────── 03 · TWO LEVERS (420 f) ─────────────
export const S8_03_Levers: React.FC = () => {
  const f = useCurrentFrame();
  const div = prog(f, 6, 15, MOVE);
  const gaps = [15, 10, 8, 5, 5, 4, 3, 3];
  const noteAt = gaps.reduce<number[]>((acc, g, i) => [...acc, (acc[i - 1] ?? 60) + (i === 0 ? 0 : g)], []);
  const notesIn = noteAt.filter((t) => f >= t).length;
  const leftVal = count(f, 60, 60, 100, 130, MOVE);
  const goodsOutAt = [128, 134, 140, 146];
  const rightVal = count(f, 128, 40, 100, 130, MOVE);
  const res = prog(f, 206, 10, ENTER);
  return (
    <Stage>
      <Camera s={holdPush(f, 222, 408, 0.05)}>
        <div style={{position: 'absolute', left: 959, top: 120, width: 2, height: 760 * div, background: SIG.divider}} />
        <BlurText text="More money" start={12} x={480} y={140} size={47} weight={600} />
        <BlurText text="Fewer goods" start={15} x={1440} y={140} size={47} weight={600} />
        {/* left: notes pile up next to one basket */}
        {noteAt.map((t, i) => (
          <div key={i} style={{position: 'absolute', inset: 0, ...enterStyle(f, t, -40, 10)}}>
            <Banknote x={330 + (i % 2 ? 14 : -10)} y={780 - i * 40} w={240} denom="$" style={{transform: `rotate(${(i % 3 - 1) * 3}deg)`}} />
          </div>
        ))}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 20)}}><ItemTile x={650} y={700} icon="ShoppingCart" /></div>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 24)}}><PriceTag x={650} y={500} value={usd(leftVal)} up={prog(f, 70, 6)} hl={prog(f, 200, 3)} /></div>
        {/* right: one note, goods disappear */}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 26)}}><Banknote x={1210} y={760} w={240} denom="$" /></div>
        {(['ShoppingCart', 'Package', 'Wheat', 'Car', 'House', 'Fuel'] as const).map((ic, i) => {
          const col = i % 2; const row = Math.floor(i / 2);
          const leave = i < 4 ? goodsOutAt[i] : 9999;
          return (
            <div key={ic} style={{position: 'absolute', inset: 0, ...enterStyle(f, 26 + i * 3), ...(f >= leave ? exitFade(f, leave) : {})}}>
              <ItemTile x={1530 + col * 170} y={440 + row * 150} w={150} h={130} icon={ic} />
            </div>
          );
        })}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 30)}}><PriceTag x={1615} y={600} value={usd(rightVal)} up={prog(f, 138, 6)} hl={prog(f, 200, 3)} /></div>
        {/* result */}
        <div style={{position: 'absolute', left: 960 - 230, top: 930, width: 460, height: 92, borderRadius: 46, background: SIG.card, border: `1px solid ${SIG.rim}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18, opacity: res, transform: `translateY(${(1 - res) * 13}px)`,
          fontFamily: F.inter, fontWeight: 600, fontSize: 40, color: SIG.textPrimary}}>
          <Icon name="ArrowUp" size={40} color={SIG.accent} /> Higher prices
        </div>
        <div style={{opacity: 0}}>{notesIn}</div>
      </Camera>
    </Stage>
  );
};

// ───────────── 04 · LEDGER: 2% compounding (450 f) ─────────────
const CX = (yr: number) => 243 + (yr / 35) * (1745 - 243);
const CY = (v: number) => 879 - (v / 100) * 400;
export const S8_04_Compound: React.FC = () => {
  const f = useCurrentFrame();
  const p = prog(f, 56, 52, STORY);
  const N = 70; const pts = [...Array(N + 1)].map((_, i) => { const yr = (i / N) * 35; return [CX(yr), CY(100 / Math.pow(1.02, yr))] as [number, number]; });
  const len = pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
  const headYr = 35 * p; const head = [CX(headYr), CY(100 / Math.pow(1.02, headYr))];
  const axY = prog(f, 36, 6, EASE_OUT_CUBIC); const axX = prog(f, 40, 8, EASE_OUT_CUBIC);
  const area = prog(f, 210, 20, MOVE);
  const marks = [{yr: 10, v: 82, c: LED.ink}, {yr: 35, v: 50, c: LED.red}];
  const receipt = spr(f, 270, SPRING.PAPER);
  const rLines = ['SAVED TODAY ........ $100', 'IN 35 YEARS ......... $50', 'LOST ................ $50'];
  const typedChars = Math.max(0, Math.floor((f - 286) * 23 / 30));
  let budget = typedChars;
  return (
    <Paper>
      <Kicker text="THE 2% TARGET" start={12} />
      <GlyphSlam text="$100 → $50" start={18} x={960} y={92} size={200} colorFn={(i) => (i >= 7 ? LED.red : undefined)} />
      <MarkerLine x0={1170} x1={1440} y={322} start={44} />
      <Headline y={338} size={58} highlightAt={140}
        words={[{w: 'at', f: 26}, {w: '2%', f: 31}, {w: 'a', f: 36}, {w: 'year,', f: 40}, {w: '*halved*', f: 48}, {w: 'in', f: 54}, {w: '35', f: 58}, {w: 'years.', f: 62}]} />
      <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
        <line x1={243} y1={879} x2={243} y2={879 - 420 * axY} stroke={LED.ink} strokeWidth={2} />
        <line x1={243} y1={879} x2={243 + (1745 - 243) * axX} y2={879} stroke={LED.ink} strokeWidth={2} />
        {[0, 10, 20, 30, 35].map((y) => <text key={y} x={CX(y)} y={915} textAnchor="middle" fontFamily={F.courier} fontWeight={700} fontSize={26} fill={LED.ink} opacity={axX}>{y}</text>)}
        <text x={1745} y={950} textAnchor="end" fontFamily={F.courier} fontWeight={700} fontSize={22} fill={LED.source} opacity={axX}>YEARS</text>
        {[100, 50].map((v) => <text key={v} x={228} y={CY(v) + 8} textAnchor="end" fontFamily={F.courier} fontWeight={700} fontSize={24} fill={LED.ink} opacity={axY}>${v}</text>)}
        <line x1={243} y1={CY(100)} x2={243 + (1745 - 243) * axX} y2={CY(100)} stroke={LED.ink} strokeOpacity={0.7} strokeWidth={1.5} strokeDasharray="6 6" />
        <polygon points={[...pts.map((q) => q.join(',')), `${CX(35)},${CY(100)}`, `${CX(0)},${CY(100)}`].join(' ')} fill={LED.red} opacity={0.12 * area} />
        <polyline points={pts.map((q) => q.join(',')).join(' ')} fill="none" stroke={LED.red} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round"
          strokeDasharray={`${len} ${len}`} strokeDashoffset={len * (1 - p)} />
        {marks.map((m) => { const o = interpolate(headYr, [m.yr - 0.6, m.yr], [0, 1], clampI) * (p > 0 ? 1 : 0);
          return (<g key={m.yr} opacity={o}>
            <circle cx={CX(m.yr)} cy={CY(100 / Math.pow(1.02, m.yr))} r={10} fill={m.c} />
            <text x={CX(m.yr) + (m.yr === 35 ? -16 : 0)} y={CY(100 / Math.pow(1.02, m.yr)) + 62} textAnchor={m.yr === 35 ? 'end' : 'middle'} fontFamily={F.anton} fontSize={46} fill={m.c}>${m.v}</text>
          </g>); })}
      </svg>
      {p > 0 && p < 1 && (
        <div style={{position: 'absolute', left: head[0] - 50, top: head[1] - 66, width: 100, height: 40, borderRadius: 20, background: LED.ink, color: LED.card,
          fontFamily: F.anton, fontSize: 26, lineHeight: '40px', textAlign: 'center'}}>${(100 / Math.pow(1.02, headYr)).toFixed(0)}</div>
      )}
      <GlyphSlam text="−$50" start={226} x={CX(22)} y={CY(85)} size={64} color={LED.red} align="left" />
      {f >= 270 && (
        <div style={{position: 'absolute', left: 330, top: 690 + (1 - receipt) * 380, width: 470, padding: '26px 30px', background: LED.card, boxShadow: '0 4px 12px rgba(40,30,20,0.25)',
          fontFamily: F.elite, fontSize: 25, lineHeight: 1.7, color: LED.ink, transform: 'rotate(2deg)'}}>
          {rLines.map((l, i) => { const s = l.slice(0, Math.max(0, budget)); budget -= l.length; return <div key={i} style={{whiteSpace: 'pre', color: i === 2 ? LED.red : LED.ink, minHeight: '1.7em'}}>{s}</div>; })}
        </div>
      )}
      <Stamp text="HALVED" x={780} y={705} start={392} rot={-12} size={56} />
      <SourceLine text="Calculation: $100 ÷ 1.02ⁿ — 2% annual inflation, compounded yearly" start={150} />
    </Paper>
  );
};

// ───────────── 05 · DEBT (240 f) ─────────────
export const S8_05_Debt: React.FC = () => {
  const f = useCurrentFrame();
  const gaps = [15, 10, 8, 5, 5, 4, 3];
  const at = gaps.reduce<number[]>((acc, g, i) => [...acc, (acc[i - 1] ?? 6) + (i === 0 ? 0 : g)], []);
  const spots: [number, number][] = [[560, 360], [1360, 380], [760, 720], [1180, 700], [400, 600], [1520, 640], [960, 300]];
  const collapse = (i: number) => prog(f, 78 + i, 12, MOVE);
  return (
    <Stage>
      <Camera s={holdPush(f, 130, 228, 0.05)}>
        {spots.map(([x, y], i) => {
          const c = collapse(i);
          return (
            <div key={i} style={{position: 'absolute', inset: 0, ...enterStyle(f, at[i]), opacity: (enterStyle(f, at[i]).opacity as number) * (1 - c),
              transform: `translate(${(960 - x) * c}px, ${(540 - y) * c + (1 - prog(f, at[i], 10, ENTER)) * 13}px) scale(${1 - 0.6 * c})`, transformOrigin: `${x}px ${y}px`}}>
              <div style={{position: 'absolute', left: x - 110, top: y - 68, width: 220, height: 136, borderRadius: 20, background: SIG.card, border: `1px solid ${SIG.rim}`,
                boxShadow: '0 40px 120px rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: F.inter, fontWeight: 600, fontSize: 72, color: SIG.skeleton3}}>?</div>
            </div>
          );
        })}
        <BlurText text="DEBT" start={90} x={960} y={420} size={200} weight={900} family={F.inter} track />
        <LedgerRule start={98} y={668} x0={700} x1={1220} />
      </Camera>
    </Stage>
  );
};

// ───────────── 06 · SAVER vs DEBTOR (300 f) ─────────────
const realAt = (f: number, start: number, dur: number) => { const yr = 35 * prog(f, start, dur, MOVE); return {yr, v: 1 / Math.pow(1.02, yr)}; };
export const S8_06_SaverDebtor: React.FC = () => {
  const f = useCurrentFrame();
  const {yr, v} = realAt(f, 50, 120);
  const push = prog(f, 196, 10, ZOOM);
  const side = (x: number, icon: 'PiggyBank' | 'HandCoins', label: string, amount: string, good: boolean, delay: number) => {
    const badge = prog(f, good ? 178 : 174, 3);
    return (
      <div style={{position: 'absolute', inset: 0, ...enterStyle(f, delay), opacity: (enterStyle(f, delay).opacity as number) * (good ? 1 : 1 - 0.55 * push)}}>
        <div style={{position: 'absolute', left: x - 280, top: 300, width: 560, height: 330, borderRadius: 20, background: SIG.card, border: `1px solid ${SIG.rim}`, boxShadow: '0 40px 120px rgba(0,0,0,.5)'}}>
          <div style={{position: 'absolute', left: 44, top: 40}}><Icon name={icon} size={68} color={good && push > 0.5 ? SIG.accent : SIG.textPrimary} /></div>
          <div style={{position: 'absolute', left: 130, top: 52, fontFamily: F.inter, fontWeight: 600, fontSize: 40, color: SIG.textPrimary}}>{label}</div>
          <div style={{position: 'absolute', left: 44, top: 140, fontFamily: F.inter, fontWeight: 700, fontSize: 72, color: SIG.textPrimary, fontVariantNumeric: 'tabular-nums'}}>{amount}</div>
          <ValueBar x={44} y={262} w={472} h={16} value={prog(f, 30, 10, MOVE) * v} ghost={prog(f, 30, 10, MOVE)} color={interpolateColors(1 - v, [0, 0.5], [SIG.textPrimary, good ? SIG.ok : SIG.loss])} />
          <div style={{position: 'absolute', right: 40, top: 44, width: 44, height: 44, borderRadius: '50%', background: good ? SIG.okBadge : SIG.loss, opacity: badge, transform: `scale(${0.8 + 0.2 * badge})`,
            display: 'flex', alignItems: 'center', justifyContent: 'center'}}><Icon name={good ? 'Check' : 'X'} size={28} stroke={3.5} color={SIG.bg} /></div>
        </div>
      </div>
    );
  };
  return (
    <Stage>
      <Camera s={(1 + 0.12 * push) * holdPush(f, 210, 288, 0.02)} ox={1360} oy={465} tx={-140 * push}>
        {side(560, 'PiggyBank', 'Saver', '$10,000', false, 6)}
        {side(1360, 'HandCoins', 'Debtor', '−$10,000', true, 9)}
      </Camera>
      <div style={{position: 'absolute', left: 0, right: 0, top: 170, textAlign: 'center', fontFamily: F.inter, fontSize: 30, letterSpacing: '0.15em', color: SIG.accent, opacity: prog(f, 44, 6) * (1 - push)}}>
        YEAR {String(Math.round(yr)).padStart(2, '0')}
      </div>
      <BlurText text="real value" start={36} out={196} x={960} y={700} size={30} weight={600} color={SIG.textSecondary} />
    </Stage>
  );
};

// ───────────── 07 · GOVERNMENT DISCOUNT (450 f) ─────────────
export const S8_07_Discount: React.FC = () => {
  const f = useCurrentFrame();
  const t = prog(f, 70, 150, MOVE); const yr = 35 * t; const real = 1000 / Math.pow(1.02, yr);
  const pop = spr(f, 6, SPRING.POP);
  const push = prog(f, 268, 10, ZOOM);
  const x0 = 300; const x1 = 1620; const ty = 870;
  return (
    <Stage>
      <Camera s={(1 + 0.12 * push) * holdPush(f, 280, 438, 0.05)} ox={1400} oy={470} tx={-120 * push}>
        <div style={{position: 'absolute', inset: 0, opacity: Math.min(1, (f - 6) / 3) * (1 - 0.55 * push), transform: `scale(${pop})`, transformOrigin: '700px 470px'}}>
          <IOUCard x={700} y={470} w={560} amount="$1,000" title="GOVERNMENT IOU" />
        </div>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 40)}}>
          <div style={{position: 'absolute', left: 1180, top: 352, fontFamily: F.inter, fontWeight: 600, fontSize: 30, color: SIG.textSecondary}}>Real value</div>
          <div style={{position: 'absolute', left: 1180, top: 396, fontFamily: F.inter, fontWeight: 700, fontSize: 96, color: interpolateColors(t, [0, 1], [SIG.textPrimary, SIG.accent]), fontVariantNumeric: 'tabular-nums'}}>{usd(real)}</div>
          <ValueBar x={1184} y={530} w={420} h={14} value={real / 1000} ghost={1} color={SIG.accent} />
        </div>
        {f >= 236 && <div style={{position: 'absolute', inset: 0, transform: `scale(${1.5 - 0.5 * spr(f, 236, SPRING.STAMP)})`, transformOrigin: '1060px 300px', opacity: Math.min(1, (f - 236) / 2)}}>
          <PriceTag x={1060} y={300} value="−50%" hl={1} rot={-10} w={200} />
        </div>}
      </Camera>
      <div style={{position: 'absolute', inset: 0, opacity: prog(f, 56, 10, MOVE) * (1 - push)}}>
        <div style={{position: 'absolute', left: x0, top: ty, width: (x1 - x0) * prog(f, 56, 15, MOVE), height: 2, background: SIG.skeleton1}} />
        <div style={{position: 'absolute', left: x0, top: ty, width: (x1 - x0) * t, height: 2, background: SIG.accent}} />
        {[['Borrow', x0], ['Repay', x1]].map(([l, x]) => <div key={l as string} style={{position: 'absolute', left: (x as number) - 100, width: 200, top: ty + 24, textAlign: 'center', fontFamily: F.inter, fontWeight: 600, fontSize: 30, color: SIG.textSecondary}}>{l}</div>)}
        <div style={{position: 'absolute', left: x0 + (x1 - x0) * t - 7, top: ty - 6, width: 14, height: 14, borderRadius: '50%', background: SIG.accent}} />
        <div style={{position: 'absolute', left: x0 + (x1 - x0) * t - 80, width: 160, top: ty - 54, textAlign: 'center', fontFamily: F.inter, fontSize: 24, letterSpacing: '0.15em', color: SIG.accent}}>YEAR {String(Math.round(yr)).padStart(2, '0')}</div>
      </div>
      <NameTag text="GOVERNMENT" sub="LARGEST DEBTOR" anchor={[720, 320]} start={18} hold={20} dx={-180} dy={-130} />
    </Stage>
  );
};

// ───────────── 08 · WHERE THE VALUE GOES (330 f) ─────────────
export const S8_08_Absorbed: React.FC = () => {
  const f = useCurrentFrame();
  const groups = [{x: 330, icon: 'PiggyBank', label: 'Savers'}, {x: 750, icon: 'HardHat', label: 'Workers'}, {x: 1170, icon: 'Armchair', label: 'Pensioners'}, {x: 1590, icon: 'HandCoins', label: 'Creditors'}] as const;
  const target: [number, number] = [960, 300];
  const recv = prog(f, 70, 140, MOVE);
  return (
    <Stage>
      <Camera s={holdPush(f, 240, 318)}>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 6)}}><IOUCard x={960} y={300} w={420} amount="$1,000" title="GOVERNMENT IOU" tint={recv} /></div>
        {groups.map((g, i) => {
          const emit = 60 + i * 30;
          const drain = prog(f, emit, 30, MOVE);
          const x = prog(f, 210 + i * 4, 3);
          return (
            <div key={g.label} style={{position: 'absolute', inset: 0, ...enterStyle(f, 14 + i * 3)}}>
              <PersonCard x={g.x} y={800} icon={g.icon} label={g.label} value={1 - 0.4 * drain} barColor={interpolateColors(drain, [0, 1], [SIG.textPrimary, SIG.loss])} />
              <div style={{position: 'absolute', left: g.x + 150 - 58, top: 800 - 95 + 22, width: 36, height: 36, borderRadius: '50%', background: SIG.loss, opacity: x, transform: `scale(${0.8 + 0.2 * x})`,
                display: 'flex', alignItems: 'center', justifyContent: 'center'}}><Icon name="X" size={22} stroke={3.5} color={SIG.bg} /></div>
            </div>
          );
        })}
        <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
          {groups.flatMap((g, i) => [...Array(8)].map((_, j) => {
            const s = 60 + i * 30 + j * 3; const tt = prog(f, s, 18, MOVE);
            if (tt <= 0 || tt >= 1) return null;
            const [px, py] = arcPoint([g.x, 720], [target[0] + (i - 1.5) * 60, target[1] + 120], tt, -120);
            return <circle key={`${i}-${j}`} cx={px} cy={py} r={7} fill={SIG.accent} opacity={0.9} />;
          }))}
        </svg>
      </Camera>
    </Stage>
  );
};

// ───────────── 09 · RIGHT NOW (120 f) ─────────────
export const S8_09_RightNow: React.FC = () => {
  const f = useCurrentFrame();
  const dot = prog(f, 6, 3);
  const pulse = f < 108 ? 1 + 0.15 * Math.max(0, Math.sin((f - 6) / 30 * Math.PI * 2)) : 1;
  return (
    <Stage>
      <Camera s={holdPush(f, 40, 108)}>
        <div style={{position: 'absolute', left: 960 - 13, top: 360, width: 26, height: 26, borderRadius: '50%', background: SIG.loss, opacity: dot, transform: `scale(${pulse})`}} />
        <BlurText text="RIGHT NOW" start={10} x={960} y={440} size={150} weight={900} family={F.inter} track />
      </Camera>
    </Stage>
  );
};

// ───────────── 10 · SHORTAGE vs SHRINKING RULER (480 f) ─────────────
export const S8_10_Ruler: React.FC = () => {
  const f = useCurrentFrame();
  const items = [{x: 450, icon: 'Wheat'}, {x: 790, icon: 'House'}, {x: 1130, icon: 'Car'}, {x: 1470, icon: 'Fuel'}] as const;
  const shortage = prog(f, 64, 26, MOVE);
  const shrink = prog(f, 170, 30, MOVE); const rScale = 1 - 0.3 * shrink;
  const push = prog(f, 268, 10, ZOOM);
  return (
    <Stage>
      <BlurText text="Shortage" start={36} out={116} x={960} y={110} size={47} weight={600} />
      <BlurText text="Shrinking ruler" start={126} x={960} y={110} size={47} weight={600} />
      <Camera s={(1 + 0.12 * push) * holdPush(f, 280, 468, 0.05)} ox={768} oy={720} tx={192 * push}>
        {items.map((it, i) => {
          const base = 100 * (i === 0 ? 1 + 0.4 * shortage : 1);
          const price = base / rScale;
          const wheat = i === 0;
          return (
            <div key={it.icon} style={{position: 'absolute', inset: 0, ...enterStyle(f, 6 + i * 3), opacity: (enterStyle(f, 6 + i * 3).opacity as number) * (1 - 0.55 * push)}}>
              <ItemTile x={it.x} y={450} w={260} h={220} icon={it.icon} iconColor={wheat ? interpolateColors(shortage * (1 - shrink), [0, 1], [SIG.textPrimary, SIG.loss]) : undefined} />
              <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 20 + i * 3)}}>
                <PriceTag x={it.x} y={262} value={usd(price)} up={wheat ? Math.max(prog(f, 70, 6), prog(f, 176, 6)) : prog(f, 176 + i * 2, 6)} hl={prog(f, 236 + i * 3, 3)} />
              </div>
            </div>
          );
        })}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 30)}}>
          <Ruler x={320} y={720} w={1280} scale={rScale} hl={shrink} />
        </div>
      </Camera>
    </Stage>
  );
};

// ───────────── 11 · CLOSER + sting (255 f) ─────────────
export const S8_11_Closer: React.FC = () => {
  const f = useCurrentFrame();
  const strike = prog(f, 54, 8, MOVE);
  const out = prog(f, 164, 10, EXIT_FADE);
  return (
    <Stage>
      <div style={{position: 'absolute', inset: 0, opacity: 1 - out, transform: `translateY(${40 * out}px) scale(${1 - 0.08 * out})`}}>
        <BlurText text="Stop blaming the prices." start={6} out={84} x={960} y={470} size={72} weight={600} color={interpolateColors(strike, [0, 1], [SIG.textPrimary, SIG.textSecondary])} />
        {f < 92 && <div style={{position: 'absolute', left: 960 - 440, top: 512, width: 880 * strike, height: 6, background: SIG.loss, borderRadius: 3}} />}
        <BlurText text="Start watching the ruler." start={92} x={960} y={400} size={96} weight={900} family={F.inter} letterSpacing={-0.02} />
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 110)}}><Ruler x={560} y={620} w={800} hl={prog(f, 124, 10, MOVE)} /></div>
      </div>
      <LedgerRule start={180} y={600} x0={660} x1={1260} />
      <BlurText text="CHANNEL NAME" start={190} x={960} y={500} size={64} weight={900} family={F.inter} letterSpacing={0.02} />
    </Stage>
  );
};

export const S8_CLIPS = [
  {id: 'S8-01-Why', C: S8_01_Why, d: 240}, {id: 'S8-02-Target', C: S8_02_Target, d: 330}, {id: 'S8-03-Levers', C: S8_03_Levers, d: 420},
  {id: 'S8-04-Compound', C: S8_04_Compound, d: 430}, {id: 'S8-05-Debt', C: S8_05_Debt, d: 240}, {id: 'S8-06-SaverDebtor', C: S8_06_SaverDebtor, d: 300},
  {id: 'S8-07-Discount', C: S8_07_Discount, d: 450}, {id: 'S8-08-Absorbed', C: S8_08_Absorbed, d: 330}, {id: 'S8-09-RightNow', C: S8_09_RightNow, d: 120},
  {id: 'S8-10-Ruler', C: S8_10_Ruler, d: 480}, {id: 'S8-11-Closer', C: S8_11_Closer, d: 255},
] as const;
