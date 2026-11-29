// Video 01 · "If You Don't Understand Inflation You Don't Understand Money" · Section 7 animation clips (teal accent).
// Each clip: 1920x1080 @30fps, 6 f clean hold at start and end. Shot cards: style-system/projects/video01-s7-shotcards.md
import React from 'react';
import {AbsoluteFill, interpolate, interpolateColors, useCurrentFrame} from 'remotion';
import {SIG} from '../system/tokens';
import {F} from '../system/fonts';
import {MOVE, ENTER, EXIT_FADE, ZOOM, EASE_OUT_QUAD, prog, clampI} from '../system/easing';
import {BlurText, Connector, Camera, enterStyle} from '../sig';
import {ValueBar, PriceTag, Gauge, ItemTile, ChocolateBar, SnackBag, Bottle} from '../assets/props';
import {Icon, IconName} from '../assets/icons';

const Stage: React.FC<{children: React.ReactNode}> = ({children}) => <AbsoluteFill style={{background: SIG.bg, overflow: 'hidden'}}>{children}</AbsoluteFill>;
const holdPush = (f: number, from: number, to: number, amt = 0.04) => 1 + amt * prog(f, from, to - from, MOVE);
const fadeSink = (f: number, start: number): React.CSSProperties => { const t = prog(f, start, 10, EXIT_FADE); return {opacity: 1 - t, transform: `translateY(${40 * t}px) scale(${1 - 0.08 * t})`}; };
const Badge: React.FC<{x: number; y: number; kind: 'check' | 'x' | 'q'; p: number; size?: number}> = ({x, y, kind, p, size = 40}) => (
  <div style={{position: 'absolute', left: x - size / 2, top: y - size / 2, width: size, height: size, borderRadius: '50%', opacity: p, transform: `scale(${0.8 + 0.2 * p})`,
    background: kind === 'check' ? SIG.accent : kind === 'x' ? SIG.loss : 'transparent', border: kind === 'q' ? `2px solid ${SIG.accent}` : undefined,
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: F.inter, fontWeight: 700, fontSize: size * 0.6, color: SIG.accent}}>
    {kind === 'check' ? <Icon name="Check" size={size * 0.6} stroke={3.5} color={SIG.bg} /> : kind === 'x' ? <Icon name="X" size={size * 0.6} stroke={3.5} color={SIG.bg} /> : '?'}
  </div>
);
const Label: React.FC<{text: string; x: number; y: number; start: number; size?: number; color?: string; weight?: number}> = ({text, x, y, start, size = 33, color = SIG.textSecondary, weight = 600}) =>
  <BlurText text={text} start={start} x={x} y={y} size={size} weight={weight} color={color} />;

// ───────────── 01 · THE PRICE TAG DOESN'T TELL THE WHOLE STORY (270 f) ─────────────
export const S7_01_PriceTag: React.FC = () => {
  const f = useCurrentFrame();
  const shrink = prog(f, 50, 40, MOVE); const s = 1 - 0.3 * shrink;
  const ghost = prog(f, 44, 6);
  const push = prog(f, 130, 10, ZOOM);
  return (
    <Stage>
      <Camera s={(1 + 0.12 * push) * holdPush(f, 150, 258, 0.05)} ox={960} oy={560}>
        {/* ghost outline of the original pack */}
        <div style={{position: 'absolute', left: 960 - 180, top: 600 - 230, width: 360, height: 460, borderRadius: 20, border: `2px dashed ${SIG.skeleton2}`, opacity: ghost}} />
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 6)}}>
          <div style={{position: 'absolute', left: 960 - 180, top: 600 - 230, width: 360, height: 460, transformOrigin: '180px 460px', transform: `scale(${s})`}}>
            <div style={{position: 'absolute', inset: 0, borderRadius: 20, background: SIG.card, border: `1px solid ${SIG.rim}`, boxShadow: '0 40px 120px rgba(0,0,0,.5)'}}>
              <div style={{position: 'absolute', left: 120, top: 120}}><Icon name="Package" size={120} color={SIG.textPrimary} /></div>
              <div style={{position: 'absolute', left: 60, top: 300, width: 240, height: 18, borderRadius: 9, background: SIG.skeleton1}} />
              <div style={{position: 'absolute', left: 100, top: 336, width: 160, height: 14, borderRadius: 7, background: SIG.skeleton1}} />
            </div>
          </div>
        </div>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 18)}}><PriceTag x={1270} y={330} value="$4.99" w={230} hl={prog(f, 100, 3)} /></div>
        <Badge x={1408} y={300} kind="check" p={prog(f, 106, 3)} />
        <Label text="Same price" start={110} x={1270} y={430} />
        <Label text="Less product" start={140} x={960} y={880} color={SIG.loss} />
      </Camera>
    </Stage>
  );
};

// ───────────── 02 · THREE CHOICES (390 f) ─────────────
export const S7_02_ThreeChoices: React.FC = () => {
  const f = useCurrentFrame();
  const src: [number, number] = [960, 260];
  const opts = [{x: 420, label: 'Price', t: 90}, {x: 960, label: 'Size', t: 150}, {x: 1500, label: 'Quality', t: 210}];
  return (
    <Stage>
      <Camera s={holdPush(f, 240, 378, 0.06)}>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 6)}}><ItemTile x={src[0]} y={src[1]} w={240} h={200} icon="Factory" /></div>
        <div style={{position: 'absolute', left: src[0] + 98, top: src[1] - 122, width: 48, height: 48, borderRadius: '50%', background: SIG.loss, opacity: prog(f, 20, 3),
          transform: `scale(${0.8 + 0.2 * prog(f, 20, 3)})`, display: 'flex', alignItems: 'center', justifyContent: 'center'}}><Icon name="ArrowUp" size={30} stroke={4} color={SIG.bg} /></div>
        {opts.map((o, i) => (
          <React.Fragment key={o.label}>
            <Connector a={[src[0], src[1] + 100]} b={[o.x, 520]} p={prog(f, 34 + i * 3, 15, MOVE)} />
            <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 46 + i * 3)}}>
              <div style={{position: 'absolute', left: o.x - 200, top: 540, width: 400, height: 330, borderRadius: 20, background: interpolateColors(prog(f, o.t, 3), [0, 1], [SIG.card, SIG.accentTint]),
                border: `1px solid ${SIG.rim}`, boxShadow: '0 40px 120px rgba(0,0,0,.5)'}} />
            </div>
            <Label text={o.label} start={52 + i * 3} x={o.x} y={815} size={40} color={SIG.textPrimary} />
          </React.Fragment>
        ))}
        {/* 1: price rises */}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 52)}}><PriceTag x={420} y={680} value={`$${(4.99 + 1.0 * prog(f, 90, 26, EASE_OUT_QUAD)).toFixed(2)}`} w={230} up={prog(f, 96, 6)} hl={prog(f, 90, 3)} /></div>
        {/* 2: size shrinks */}
        <div style={{position: 'absolute', left: 960 - 75, top: 610, width: 150, height: 170, borderRadius: 14, border: `2px dashed ${SIG.skeleton2}`, opacity: prog(f, 146, 6)}} />
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 55)}}>
          <div style={{position: 'absolute', left: 960 - 75, top: 610, width: 150, height: 170, borderRadius: 14, background: SIG.skeleton2, transformOrigin: '75px 170px',
            transform: `scale(${1 - 0.3 * prog(f, 150, 30, MOVE)})`, display: 'flex', alignItems: 'center', justifyContent: 'center'}}><Icon name="Package" size={70} color={SIG.textPrimary} /></div>
        </div>
        {/* 3: quality drops */}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 58)}}>
          <div style={{position: 'absolute', left: 1500 - 70, top: 600}}><Icon name="FlaskConical" size={80} color={interpolateColors(prog(f, 210, 20), [0, 1], [SIG.textPrimary, SIG.textSecondary])} /></div>
          <ValueBar x={1500 - 150} y={720} w={300} h={16} value={1 - 0.55 * prog(f, 210, 30, MOVE)} ghost={1} color={interpolateColors(prog(f, 210, 30), [0, 1], [SIG.textPrimary, SIG.loss])} />
        </div>
      </Camera>
    </Stage>
  );
};

// ───────────── 03 · SHRINKFLATION EXAMPLES (480 f) ─────────────
export const S7_03_Shrinkflation: React.FC = () => {
  const f = useCurrentFrame();
  const bagFill = 1 - 0.5 * prog(f, 130, 40, MOVE);
  const oz = 32 - 4 * prog(f, 205, 36, MOVE);
  const btlFill = 0.95 * (oz / 32);
  const focus = (i: number) => { const a = [60, 150, 260][i]; const b = [140, 250, 360][i]; return f < a ? 1 : f < b ? 1 : 1; };
  const dim = (i: number) => { const on = [[40, 125], [125, 200], [200, 300]][i]; return f >= on[0] && f < on[1] ? 1 : f >= 300 ? 1 : 0.45; };
  return (
    <Stage>
      <Camera s={holdPush(f, 320, 468, 0.06)}>
        {/* chocolate */}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 6), opacity: (enterStyle(f, 6).opacity as number) * (f < 40 ? 1 : dim(0)) * focus(0)}}>
          <ChocolateBar x={420} y={560} missing={2} gone={prog(f, 58, 20, MOVE)} sq={66} />
          <PriceTag x={420} y={330} value="$1.99" w={200} />
          <Badge x={520} y={300} kind="check" p={prog(f, 96, 3)} size={36} />
          <BlurText text="−2 squares" start={80} x={420} y={760} size={36} weight={700} color={SIG.loss} />
        </div>
        {/* chips */}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 9), opacity: (enterStyle(f, 9).opacity as number) * (f < 40 ? 1 : dim(1))}}>
          <SnackBag x={960} y={560} fill={bagFill} hl={prog(f, 130, 6)} />
          <PriceTag x={960} y={330} value="$3.49" w={200} />
          <Badge x={1060} y={300} kind="check" p={prog(f, 180, 3)} size={36} />
          <BlurText text="half air" start={174} x={960} y={760} size={36} weight={700} color={SIG.loss} />
        </div>
        {/* bottle */}
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 12), opacity: (enterStyle(f, 12).opacity as number) * (f < 40 ? 1 : dim(2))}}>
          <Bottle x={1500} y={575} h={360} fill={btlFill} label={`${Math.round(oz)} oz`} hl={prog(f, 205, 6)} />
          <PriceTag x={1500} y={330} value="$2.29" w={200} />
          <Badge x={1600} y={300} kind="check" p={prog(f, 256, 3)} size={36} />
          <BlurText text="−4 oz" start={246} x={1500} y={790} size={36} weight={700} color={SIG.loss} />
        </div>
        <BlurText text="Same price" start={308} x={960} y={900} size={47} weight={700} color={SIG.textPrimary} />
      </Camera>
    </Stage>
  );
};

// ───────────── 04 · PRICES DON'T SEE IT (300 f) ─────────────
export const S7_04_NotCounted: React.FC = () => {
  const f = useCurrentFrame();
  const get = prog(f, 70, 60, MOVE);
  const flat = prog(f, 30, 30, MOVE);
  return (
    <Stage>
      <Camera s={holdPush(f, 165, 288, 0.06)}>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 6)}}>
          <div style={{position: 'absolute', left: 260, top: 300, width: 620, height: 420, borderRadius: 20, background: SIG.card, border: `1px solid ${SIG.rim}`, boxShadow: '0 40px 120px rgba(0,0,0,.5)'}} />
          <div style={{position: 'absolute', left: 304, top: 340}}><Icon name="Tag" size={56} color={SIG.textPrimary} /></div>
        </div>
        <Label text="Price" start={12} x={570} y={348} size={40} color={SIG.textPrimary} />
        <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
          <line x1={320} y1={560} x2={320 + 500 * flat} y2={560} stroke={SIG.accent} strokeWidth={6} strokeLinecap="round" />
          <line x1={320} y1={560} x2={820} y2={560} stroke={SIG.skeleton1} strokeWidth={2} strokeDasharray="6 8" opacity={prog(f, 40, 10)} />
        </svg>
        <div style={{position: 'absolute', left: 320, top: 610, fontFamily: F.inter, fontWeight: 700, fontSize: 56, color: SIG.textPrimary, opacity: prog(f, 62, 6)}}>+0%</div>

        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 9)}}>
          <div style={{position: 'absolute', left: 1040, top: 300, width: 620, height: 420, borderRadius: 20, background: SIG.card, border: `1px solid ${SIG.rim}`, boxShadow: '0 40px 120px rgba(0,0,0,.5)'}} />
          <div style={{position: 'absolute', left: 1084, top: 340}}><Icon name="ShoppingBasket" size={56} color={SIG.textPrimary} /></div>
        </div>
        <Label text="What you get" start={15} x={1350} y={348} size={40} color={SIG.textPrimary} />
        <ValueBar x={1100} y={552} w={500} h={18} value={1 - 0.3 * get} ghost={1} color={interpolateColors(get, [0, 1], [SIG.textPrimary, SIG.loss])} />
        <div style={{position: 'absolute', left: 1100, top: 610, fontFamily: F.inter, fontWeight: 700, fontSize: 56, color: SIG.loss, opacity: prog(f, 130, 6), fontVariantNumeric: 'tabular-nums'}}>Less</div>
        <Badge x={830} y={330} kind="q" p={prog(f, 150, 3)} size={44} />
      </Camera>
    </Stage>
  );
};

// ───────────── 05 · THE BASKET OF GOODS (390 f) ─────────────
export const S7_05_Basket: React.FC = () => {
  const f = useCurrentFrame();
  const items: {icon: IconName; at: number; res: 'check' | 'q'}[] = [
    {icon: 'House', at: 30, res: 'check'}, {icon: 'Car', at: 45, res: 'check'}, {icon: 'Wheat', at: 55, res: 'check'}, {icon: 'Fuel', at: 63, res: 'check'},
    {icon: 'Package', at: 68, res: 'check'}, {icon: 'FlaskConical', at: 72, res: 'q'},
  ];
  const pos = (i: number): [number, number] => [480 + (i % 3) * 300, 300 + Math.floor(i / 3) * 280];
  const scanI = Math.floor(interpolate(f, [120, 240], [0, 6], clampI));
  const lens = prog(f, 110, 6);
  const scanP = interpolate(f, [120, 240], [0, 6], clampI);
  const li = Math.min(5, Math.floor(scanP)); const lt = scanP - li;
  const [lx0, ly0] = pos(li); const [lx1, ly1] = pos(Math.min(5, li + 1));
  const lx = lx0 + (lx1 - lx0) * (li < 5 ? MOVE(Math.min(1, lt * 1.6)) : 0); const ly = ly0 + (ly1 - ly0) * (li < 5 ? MOVE(Math.min(1, lt * 1.6)) : 0);
  const fail = prog(f, 268, 3);
  const push = prog(f, 280, 10, ZOOM);
  return (
    <Stage>
      <Camera s={(1 + 0.12 * push) * holdPush(f, 300, 378, 0.02)} ox={1080} oy={580} tx={-60 * push}>
        <div style={{position: 'absolute', inset: 0, ...enterStyle(f, 6)}}>
          <div style={{position: 'absolute', left: 300, top: 150, width: 960, height: 700, borderRadius: 24, background: SIG.surface0, border: `1px solid ${SIG.rim}`}} />
          <div style={{position: 'absolute', left: 336, top: 182}}><Icon name="ShoppingBasket" size={44} color={SIG.textSecondary} /></div>
        </div>
        <Label text="Basket of goods" start={10} x={780} y={186} size={33} />
        {items.map((it, i) => {
          const [x, y] = pos(i);
          const done = scanI > i || (i === 5 && f >= 250);
          return (
            <div key={i} style={{position: 'absolute', inset: 0, ...enterStyle(f, it.at, -40, 10), opacity: (enterStyle(f, it.at, -40, 10).opacity as number) * (i < 5 ? 1 - 0.55 * push : 1)}}>
              <ItemTile x={x} y={y + 40} w={220} h={200} icon={it.icon} hl={i === 5 ? prog(f, 250, 3) : 0} />
              {it.res === 'check' && <Badge x={x + 96} y={y - 48} kind="check" p={done ? 1 : 0} size={36} />}
              {it.res === 'q' && <Badge x={x + 96} y={y - 48} kind={fail > 0.5 ? 'x' : 'q'} p={f >= 250 ? 1 : 0} size={36} />}
            </div>
          );
        })}
        <div style={{position: 'absolute', left: lx - 20, top: ly - 10, opacity: lens * (1 - prog(f, 252, 6))}}><Icon name="ScanSearch" size={96} stroke={4} color={SIG.accent} /></div>
        <Label text="Cheaper ingredients?" start={256} x={1080} y={900} size={40} color={SIG.textPrimary} />
      </Camera>
      <div style={{position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0}}>{scanI}</div>
    </Stage>
  );
};

// ───────────── 06 · YOUR OWN INFLATION RATE (390 f) ─────────────
export const S7_06_Neighbours: React.FC = () => {
  const f = useCurrentFrame();
  const sides = [{x: 560, label: 'Renter', icon: 'Key' as IconName, v: 0.78, read: 'High', at: 70}, {x: 1360, label: 'Fixed mortgage', icon: 'House' as IconName, v: 0.18, read: 'Low', at: 100}];
  return (
    <Stage>
      <Camera s={holdPush(f, 175, 378, 0.06)}>
        <div style={{position: 'absolute', left: 960 - 1, top: 200, width: 2, height: 620 * prog(f, 6, 15, MOVE), background: SIG.divider}} />
        {sides.map((sd, i) => (
          <div key={sd.label} style={{position: 'absolute', inset: 0, ...enterStyle(f, 12 + i * 3)}}>
            <div style={{position: 'absolute', left: sd.x - 260, top: 180, width: 520, height: 640, borderRadius: 20, background: SIG.card, border: `1px solid ${SIG.rim}`, boxShadow: '0 40px 120px rgba(0,0,0,.5)'}} />
            <div style={{position: 'absolute', left: sd.x - 34, top: 222}}><Icon name={sd.icon} size={68} color={SIG.textPrimary} /></div>
            <Gauge x={sd.x} y={520} d={300} value={sd.v * prog(f, sd.at, 24, MOVE)} readout={f >= sd.at + 18 ? sd.read : ''} />
            <BlurText text={sd.label} start={18 + i * 3} x={sd.x} y={710} size={40} weight={700} />
          </div>
        ))}
        <div style={{position: 'absolute', left: 960 - 48, top: 466, width: 96, height: 96, borderRadius: '50%', background: SIG.bg, border: `1px solid ${SIG.rim}`, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: prog(f, 128, 6)}}>
          <Icon name="Equal" size={52} color={SIG.textSecondary} />
        </div>
        <div style={{position: 'absolute', left: 960 - 32, top: 512, width: 64, height: 5, background: SIG.loss, transform: `rotate(-45deg) scaleX(${prog(f, 140, 8, MOVE)})`, borderRadius: 2}} />
        <BlurText text="Same street" start={154} x={960} y={880} size={40} weight={600} color={SIG.textSecondary} />
      </Camera>
    </Stage>
  );
};

// ───────────── 07 · BOTH ARE INFLATION (330 f) ─────────────
export const S7_07_Both: React.FC = () => {
  const f = useCurrentFrame();
  const up = prog(f, 120, 15, MOVE);
  const dimL = prog(f, 120, 10, MOVE);
  return (
    <Stage>
      <Camera s={holdPush(f, 185, 318, 0.06)}>
        <div style={{position: 'absolute', inset: 0, transform: `translateY(${-110 * up}px)`, opacity: 1 - 0.55 * dimL}}>
          <BlurText text="Paying the same, getting less" start={6} x={960} y={300} size={64} weight={700} />
          <div style={{position: 'absolute', left: 960 - 30, top: 430, opacity: prog(f, 60, 6)}}><Icon name="Equal" size={60} color={SIG.accent} /></div>
          <BlurText text="More money, fewer resources" start={72} x={960} y={540} size={64} weight={700} />
        </div>
        <BlurText text="BOTH ARE INFLATION." start={130} x={960} y={640} size={110} weight={900} track />
        <div style={{position: 'absolute', left: 560, top: 790, width: 800 * prog(f, 150, 18, MOVE), height: 2, background: SIG.accent}} />
      </Camera>
    </Stage>
  );
};

export const S7_CLIPS = [
  {id: 'S7-01-PriceTag', C: S7_01_PriceTag, d: 270}, {id: 'S7-02-ThreeChoices', C: S7_02_ThreeChoices, d: 390},
  {id: 'S7-03-Shrinkflation', C: S7_03_Shrinkflation, d: 420}, {id: 'S7-04-NotCounted', C: S7_04_NotCounted, d: 300},
  {id: 'S7-05-Basket', C: S7_05_Basket, d: 390}, {id: 'S7-06-Neighbours', C: S7_06_Neighbours, d: 390}, {id: 'S7-07-Both', C: S7_07_Both, d: 330},
] as const;
