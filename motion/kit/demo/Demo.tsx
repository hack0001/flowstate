import React from 'react';
import {AbsoluteFill, Sequence, interpolate, interpolateColors, useCurrentFrame} from 'remotion';
import {SIG, DOC, LED, setAccent} from '../system/tokens';
import {F} from '../system/fonts';
import {MOVE, ENTER, ENTER_OFF, EXIT_OFF, ZOOM, STORY, EASE_OUT_CUBIC, prog, clampI} from '../system/easing';
import {BlurText, NameTag, LedgerRule, Banknote, VaultDoor, Connector, Camera, enterStyle} from '../sig';
import {Paper, TornWipe, GlyphSlam, Headline, MarkerLine, Kicker, SourceLine, Stamp} from '../ledger';
import {CamKey, camAt, Wall, DocGround, DocFinish, MapLayer, TornDoc, PenCircle, Pin, RedString, HudTimeline, materialise, typed} from '../doc';

// Global timeline (frames @30fps)
const S = {A: 0, B: 114, C: 290, D: 450, E: 630, F: 930};
export const DEMO_LEN = 1005;

// ---------------- A: chapter open (T13) ----------------
const ChapterOpen: React.FC = () => {
  const f = useCurrentFrame();
  const fade = interpolate(f, [96, 106], [1, 0], clampI);
  return (
    <AbsoluteFill style={{background: SIG.bg}}>
      <div style={{opacity: fade}}><LedgerRule start={6} y={600} code="CH.01" /></div>
      <BlurText text="THE GOLD PROMISE" start={30} out={92} x={960} y={420} size={150} weight={900} family={F.inter} track />
    </AbsoluteFill>
  );
};

// ---------------- B: note ↔ vault (SIGNATURE) ----------------
const NoteVault: React.FC = () => {
  const f = useCurrentFrame();
  const link = prog(f, 30, 15, MOVE);
  const gold = prog(f, 52, 10, MOVE);
  const push = prog(f, 118, 10, ZOOM);
  const exit = interpolate(f, [156, 174], [0, -1100], {...clampI, easing: EXIT_OFF}); // T4 out
  return (
    <AbsoluteFill style={{background: SIG.bg}}>
      <div style={{position: 'absolute', inset: 0, transform: `translateY(${exit}px)`}}>
        <Camera s={1 + 0.12 * push} ox={1270} oy={540} tx={-120 * push} ty={30 * push}>
          <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 0), opacity: (enterStyle(f, 0).opacity as number) * (1 - 0.55 * push)}}>
            <Banknote x={640} y={540} w={457} denom="$35" hl={gold} />
          </div>
          <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 10)}}>
            <VaultDoor x={1270} y={540} d={380} glow={gold} />
          </div>
          <div style={{opacity: 1 - 0.55 * push}}>
            <Connector a={[870, 540]} b={[1078, 540]} p={link} color={interpolateColors(gold, [0, 1], [SIG.connector, SIG.accent])} />
          </div>
          <BlurText text="= 1 oz" start={64} x={974} y={455} size={33} weight={600} color={SIG.textSecondary} />
        </Camera>
        <NameTag text="US GOLD RESERVE" sub="1934–1971" anchor={[1300, 470]} start={80} hold={40} dx={110} dy={-90} />
      </div>
    </AbsoluteFill>
  );
};

// ---------------- C: overload (clone explosion + OPEN-ZOOM) ----------------
const Overload: React.FC = () => {
  const f = useCurrentFrame();
  const enterY = interpolate(f, [0, 17], [774, 0], {...clampI, easing: ENTER_OFF}); // T4 in
  const enterO = interpolate(f, [0, 3], [0, 1], clampI);
  const zoom = interpolate(f, [8, 47], [1.43, 1], {...clampI, easing: ZOOM});
  const dim = prog(f, 92, 10, MOVE);
  const cols = 7; const rows = 5; const w = 230; const px = 262; const py = 140;
  return (
    <AbsoluteFill style={{background: SIG.bg, transform: `translateY(${enterY}px)`, opacity: enterO}}>
      <Camera s={zoom}>
        {[...Array(rows * cols)].map((_, i) => {
          const c = i % cols; const r = Math.floor(i / cols);
          const ring = Math.abs(c - 3) + Math.abs(r - 2);
          const o = ring === 0 ? 1 : interpolate(f, [8 + ring * 2, 11 + ring * 2], [0, 1], clampI);
          const hero = ring === 0;
          return (
            <div key={i} style={{position: 'absolute', inset: 0, opacity: o * (hero ? 1 : 1 - 0.55 * dim)}}>
              <Banknote x={960 + (c - 3) * px} y={540 + (r - 2) * py} w={w} denom="$1" hl={hero ? prog(f, 70, 3, MOVE) : 0} />
            </div>
          );
        })}
      </Camera>
      <BlurText text="1971" start={100} x={960} y={150} size={150} weight={900} family={F.inter} track />
      <BlurText text="nothing behind it" start={116} x={960} y={850} size={47} weight={600} color={SIG.textSecondary} />
    </AbsoluteFill>
  );
};

// ---------------- D: LEDGER page (step chart) ----------------
const X = (yr: number) => 243 + ((yr - 1900) / 75) * (1745 - 243);
const Y = (v: number) => 879 - (v / 40) * 419;
const PATH: [number, number][] = [[1900, 20.67], [1934, 20.67], [1934, 35], [1971, 35]];
const LedgerPage: React.FC = () => {
  const f = useCurrentFrame();
  const pts = PATH.map(([yr, v]) => [X(yr), Y(v)] as [number, number]);
  const segs = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  const total = segs.reduce((a, b) => a + b, 0);
  const drawStart = 48; const p = prog(f, drawStart, 52, STORY);
  let rem = p * total; let head = pts[0];
  for (let i = 0; i < segs.length; i++) {
    if (rem <= segs[i]) { const t = rem / segs[i]; head = [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]; break; }
    rem -= segs[i]; head = pts[i + 1];
  }
  const yr = Math.round(1900 + ((head[0] - 243) / (1745 - 243)) * 75);
  const axY = prog(f, 30, 6, EASE_OUT_CUBIC); const axX = prog(f, 34, 8, EASE_OUT_CUBIC);
  const stems = [{yr: 1934, label: 'GOLD RESERVE ACT'}, {yr: 1944, label: 'BRETTON WOODS'}, {yr: 1971, label: 'LINK CUT'}];
  return (
    <Paper>
      <Kicker text="THE OFFICIAL PRICE OF GOLD" start={10} />
      <GlyphSlam text="$35 AN OUNCE" start={16} x={960} y={92} size={200} color={LED.ink} colorFn={(i) => (i < 3 ? LED.red : undefined)} />
      <MarkerLine x0={640} x1={1280} y={322} start={40} />
      <Headline y={338} size={58} highlightAt={120}
        words={[{w: 'fixed', f: 26}, {w: 'by', f: 31}, {w: '*law*', f: 36}, {w: 'for', f: 44}, {w: '37', f: 48}, {w: 'years.', f: 53}]} />
      <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
        <line x1={243} y1={879} x2={243} y2={879 - (879 - 440) * axY} stroke={LED.ink} strokeWidth={2} />
        <line x1={243} y1={879} x2={243 + (1745 - 243) * axX} y2={879} stroke={LED.ink} strokeWidth={2} />
        {[1900, 1925, 1950, 1975].map((y) => <text key={y} x={X(y)} y={915} textAnchor="middle" fontFamily={F.courier} fontWeight={700} fontSize={26} fill={LED.ink} opacity={axX}>{y}</text>)}
        <polyline points={pts.map((q) => q.join(',')).join(' ')} fill="none" stroke={LED.red} strokeWidth={6} strokeLinejoin="round" strokeLinecap="round"
          strokeDasharray={`${total} ${total}`} strokeDashoffset={total * (1 - p)} />
        {stems.map((s, si) => {
          const L = si === 1 ? 118 : 74;
          const o = interpolate(head[0], [X(s.yr) - 30, X(s.yr)], [0, 1], clampI) * (p > 0 ? 1 : 0);
          return (<g key={s.yr} opacity={o}>
            <line x1={X(s.yr)} y1={Y(35) + 14} x2={X(s.yr)} y2={Y(35) + L} stroke={LED.ink} strokeWidth={1} />
            <text x={X(s.yr) + (si === 0 ? -10 : 10)} y={Y(35) + L - 2} textAnchor={si === 0 ? "end" : "start"} fontFamily={F.courier} fontWeight={700} fontSize={22} fill={LED.ink}>{s.label}</text>
          </g>);
        })}
        <text x={X(1900) + 14} y={Y(20.67) - 16} fontFamily={F.anton} fontSize={32} fill={LED.ink} opacity={prog(f, drawStart + 4, 6)}>$20.67</text>
      </svg>
      {p > 0 && p < 1.0 && (
        <div style={{position: 'absolute', left: head[0] - 46, top: head[1] - 64, width: 92, height: 40, borderRadius: 20, background: LED.ink, color: LED.card,
          fontFamily: F.anton, fontSize: 26, lineHeight: '40px', textAlign: 'center'}}>{yr}</div>
      )}
      <Stamp text="FIXED" x={1480} y={720} start={108} />
      <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
        <ellipse cx={X(1934)} cy={(Y(20.67) + Y(35)) / 2} rx={58} ry={110} fill="none" stroke={LED.red} strokeWidth={6}
          strokeDasharray="560 560" strokeDashoffset={560 * (1 - prog(f, 134, 8, EASE_OUT_CUBIC))} opacity={f >= 134 ? 0.9 : 0} />
      </svg>
      <GlyphSlam text="+69%" start={144} x={X(1934) - 160} y={(Y(20.67) + Y(35)) / 2 - 40} size={64} color={LED.red} align="left" />
      <SourceLine text="Source: Gold Reserve Act of 1934 · Bretton Woods Agreement (1944) · US Treasury" start={112} />
    </Paper>
  );
};

// ---------------- E: DOCUMENT segment ----------------
const KEYS: CamKey[] = [
  {f: 0, cx: 1300, cy: 1120, zoom: 0.5},
  {f: 18, cx: 1300, cy: 1300, zoom: 1.15, dur: 50},
  {f: 112, cx: 2150, cy: 1320, zoom: 0.42, dur: 34},
  {f: 150, cx: 2900, cy: 1500, zoom: 1.0, dur: 42},
];
const toScreen = (cam: ReturnType<typeof camAt>, x: number, y: number): [number, number] => [960 + (x - cam.cx) * cam.zoom, 540 + (y - cam.cy) * cam.zoom];
const DocSegment: React.FC = () => {
  const f = useCurrentFrame();
  const cam = camAt(f, KEYS);
  const fadeIn = interpolate(f, [0, 10], [0, 1], clampI);
  const dimBg = prog(f, 200, 6, MOVE);
  const out = interpolate(f, [286, 295], [1, 0], clampI);
  const strike = prog(f, 236, 8, MOVE);
  const stmt = typed(f, 210, 'GOLD AT $35.');
  const serif = 'UNTIL 1971.';
  const zoomBlurO = interpolate(cam.speed, [0.006, 0.026], [0, 0.35], clampI);
  const wall = (
    <>
      <MapLayer w={4200} h={2600} />
      <TornDoc x={1300} y={1150} w={720} h={940} rot={-1.2} fill={DOC.paperBright} seed="bw">
        <div style={{padding: '70px 64px', fontFamily: F.elite, color: DOC.inkType}}>
          <div style={{fontSize: 22, letterSpacing: '0.12em', textAlign: 'center'}}>UNITED NATIONS MONETARY AND FINANCIAL CONFERENCE</div>
          <div style={{fontSize: 20, letterSpacing: '0.1em', textAlign: 'center', marginTop: 10}}>BRETTON WOODS, N.H. · JULY 1944</div>
          <div style={{height: 2, background: DOC.inkType, opacity: 0.5, margin: '34px 40px'}} />
          <div style={{fontSize: 22, lineHeight: 1.75}}>ARTICLE IV. PAR VALUES OF CURRENCIES.<br />Section 1. (a) The par value of the currency of each member shall be expressed in terms of gold as a common denominator or in terms of the United States dollar of the weight and fineness in effect on July 1, 1944.</div>
          <div style={{fontSize: 21, marginTop: 70, letterSpacing: '0.01em', whiteSpace: 'nowrap'}}>U.S. TREASURY PRICE: $35.00 PER FINE OUNCE</div>
        </div>
      </TornDoc>
      <PenCircle cx={1300} cy={1224} rx={318} ry={40} start={70} />
      <Pin x={1300} y={700} active={interpolate(f, [0, 20, 110, 130], [0, 1, 1, 0], clampI)} />
      <div style={{position: 'absolute', inset: 0, ...materialise(f, 124, -6, [380, -60])}}>
        <TornDoc x={2900} y={1500} w={660} h={560} rot={2} seed="news">
          <div style={{padding: '40px 46px', color: DOC.inkNews, textAlign: 'center'}}>
            <div style={{fontFamily: F.cormorant, fontWeight: 600, fontSize: 58, letterSpacing: '0.04em'}}>THE DAILY LEDGER</div>
            <div style={{fontFamily: F.elite, fontSize: 17, borderTop: `2px solid ${DOC.inkNews}`, borderBottom: `1px solid ${DOC.inkNews}`, padding: '6px 0', margin: '8px 0 22px'}}>MONDAY, AUGUST 16, 1971</div>
            <div style={{fontFamily: F.anton, fontSize: 64, lineHeight: 1.02}}>DOLLAR CUT LOOSE FROM GOLD</div>
            {[0, 1, 2, 3].map((i) => <div key={i} style={{height: 9, background: DOC.inkNews, opacity: 0.25, margin: '18px 0 0', width: `${92 - i * 9}%`}} />)}
          </div>
        </TornDoc>
      </div>
      <Pin x={2900} y={1240} active={interpolate(f, [150, 170], [0, 1], clampI)} />
      <RedString a={[1300, 700]} b={[2900, 1240]} p={prog(f, 136, 16, MOVE)} />
    </>
  );
  const tagA = toScreen(cam, 1610, 1224);
  return (
    <AbsoluteFill style={{opacity: fadeIn * out}}>
      <DocGround />
      <div style={{position: 'absolute', inset: 0, filter: dimBg > 0 ? `blur(${6 * dimBg}px) brightness(${1 - 0.35 * dimBg})` : undefined}}>
        <Wall cam={cam}>{wall}</Wall>
        {zoomBlurO > 0.005 && (
          <div style={{position: 'absolute', inset: 0, opacity: zoomBlurO, transform: 'scale(1.03)', filter: 'blur(4px)', WebkitMaskImage: 'radial-gradient(transparent 25%, black 70%)'}}>
            <Wall cam={cam}>{wall}</Wall>
          </div>
        )}
        <NameTag mode="doc" text="BRETTON WOODS" sub="44 NATIONS · 1944" anchor={tagA} start={82} hold={20} dx={150} dy={-190} />
        <NameTag mode="doc" text="NIXON SHOCK" sub="15 AUG 1971" anchor={toScreen(cam, 2900, 1380)} start={184} hold={10} dx={260} dy={-200} />
      </div>
      <HudTimeline start={4} years={[{f: 0, label: '1944', x: 0.2}, {f: 160, label: '1971', x: 0.62}]} />
      <DocFinish />
      {f >= 206 && (
        <div style={{position: 'absolute', left: 0, right: 0, top: 380, textAlign: 'center', transform: `scale(${1 + 0.012 * (f - 206) / 30})`}}>
          <div style={{display: 'inline-block', position: 'relative', fontFamily: F.plex, fontWeight: 700, fontSize: 66, letterSpacing: '0.15em', color: interpolateColors(strike, [0, 1], [DOC.white, DOC.grey])}}>
            <span>{stmt.slice(0, 8)}</span>
            <span style={{position: 'relative', display: 'inline-block'}}>{stmt.slice(8)}
              <span style={{position: 'absolute', left: -6, right: -2, top: '50%', height: 6, background: DOC.redString, transformOrigin: 'left', transform: `scaleX(${strike})`}} />
            </span>
          </div>
          <div style={{marginTop: 30, fontFamily: F.cormorant, fontWeight: 600, fontSize: 148, letterSpacing: '0.12em', color: DOC.white}}>
            {[...serif].map((ch, i) => {
              const li = f - 248 - i * 1.5;
              const o = interpolate(li, [0, 6], [0, 1], clampI); const b = interpolate(li, [0, 6], [8, 0], clampI);
              return <span key={i} style={{display: 'inline-block', opacity: o, filter: b > 0.1 ? `blur(${b}px)` : undefined, color: i === serif.length - 1 ? DOC.redString : undefined}}>{ch === ' ' ? ' ' : ch}</span>;
            })}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------------- F: sting ----------------
const Sting: React.FC = () => (
  <AbsoluteFill style={{background: SIG.bg}}>
    <LedgerRule start={4} y={600} x0={660} x1={1260} />
    <BlurText text="CHANNEL NAME" start={14} x={960} y={500} size={64} weight={900} family={F.inter} letterSpacing={0.02} />
  </AbsoluteFill>
);

export const Demo: React.FC = () => {
  setAccent('gold'); // gold-standard topic → gold (brand kit)
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{background: SIG.bg}}>
      <Sequence from={S.A} durationInFrames={S.B - S.A}><ChapterOpen /></Sequence>
      <Sequence from={S.B} durationInFrames={S.C - S.B}><NoteVault /></Sequence>
      {f < S.D - 2 && <Sequence from={S.C} durationInFrames={S.D - S.C}><Overload /></Sequence>}
      {f >= S.D - 2 && f < S.D + 12 && (
        <TornWipe start={S.D} dir="left" seed="t1"
          outgoing={<Sequence from={S.C}><Overload /></Sequence>}>
          <Sequence from={S.D}><LedgerPage /></Sequence>
        </TornWipe>
      )}
      {f >= S.D + 12 && f < S.E - 2 && <Sequence from={S.D}><LedgerPage /></Sequence>}
      {f >= S.E - 2 && f < S.E + 12 && (
        <TornWipe start={S.E} dir="up" seed="t2" outgoing={<Sequence from={S.D}><LedgerPage /></Sequence>}>
          <AbsoluteFill style={{background: DOC.bgFar}}><Sequence from={S.E}><DocSegment /></Sequence></AbsoluteFill>
        </TornWipe>
      )}
      {f >= S.E + 12 && f < S.F && <Sequence from={S.E}><DocSegment /></Sequence>}
      <Sequence from={S.F}><Sting /></Sequence>
    </AbsoluteFill>
  );
};
