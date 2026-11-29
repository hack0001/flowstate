import React from 'react';
import {interpolate, interpolateColors, random, useCurrentFrame} from 'remotion';
import {LED} from '../system/tokens';
import {F} from '../system/fonts';
import {EASE_OUT_CUBIC, EASE_OUT_QUAD, STORY, SPRING, prog, spr, clampI} from '../system/easing';

/** seeded deckled edge along a straight line (vertical if `vertical`), amplitude ±amp px, step 6–14 px */
export const deckle = (seed: string, length: number, amp = 6, vertical = true) => {
  const pts: [number, number][] = [];
  let t = 0; let i = 0;
  while (t < length) { pts.push(vertical ? [(random(`${seed}-${i}`) * 2 - 1) * amp, t] : [t, (random(`${seed}-${i}`) * 2 - 1) * amp]); t += 6 + random(`${seed}-s${i}`) * 8; i++; }
  pts.push(vertical ? [0, length] : [length, 0]);
  return pts;
};

export const Paper: React.FC<{children?: React.ReactNode}> = ({children}) => (
  <div style={{position: 'absolute', inset: 0, background: LED.paper, overflow: 'hidden'}}>
    <div style={{position: 'absolute', inset: 0, backgroundImage: `linear-gradient(${LED.grid} 2px, transparent 2px), linear-gradient(90deg, ${LED.grid} 2px, transparent 2px)`, backgroundSize: '46px 46px', backgroundPosition: '-1px -1px'}} />
    <svg width="1920" height="1080" style={{position: 'absolute', inset: 0, opacity: 0.04}}>
      <filter id="fleck"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={7} /></filter>
      <rect width="100%" height="100%" filter="url(#fleck)" />
    </svg>
    {children}
    <div style={{position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at 50% 45%, transparent 45%, rgba(60,45,30,0.28) 100%)', pointerEvents: 'none'}} />
  </div>
);

/** L1 / M3 torn-paper wipe. `children` = incoming page. Progress over 9 f with STORY. dir: 'left' (R→L) | 'up' (B→T) */
export const TornWipe: React.FC<{start: number; dir?: 'left' | 'up'; outgoing: React.ReactNode; children: React.ReactNode; seed?: string}> = ({start, dir = 'left', outgoing, children, seed = 'tear'}) => {
  const f = useCurrentFrame();
  const p = prog(f, start, 9, STORY);
  const blur = interpolate(f, [start - 2, start + 4], [0, 10], clampI);
  const bright = interpolate(f, [start - 2, start + 4], [1, 0.85], clampI);
  const L = dir === 'left' ? 1080 : 1920;
  const edge = deckle(seed, L, 7, dir === 'left');
  const off = dir === 'left' ? 1920 * (1 - p) : 1080 * (1 - p);
  // polygon covering the incoming area, leading edge deckled
  const poly = dir === 'left'
    ? [...edge.map(([x, y]) => `${off + x}px ${y}px`), `1920px 1080px`, `1920px 0px`].join(',')
    : [...edge.map(([x, y]) => `${x}px ${off + y}px`), `1920px 1080px`, `0px 1080px`].join(',');
  const rim = dir === 'left'
    ? [...edge.map(([x, y]) => `${off + x - 12}px ${y}px`), `1920px 1080px`, `1920px 0px`].join(',')
    : [...edge.map(([x, y]) => `${x}px ${off + y - 12}px`), `1920px 1080px`, `0px 1080px`].join(',');
  if (f < start - 2) return <>{outgoing}</>;
  if (p >= 1) return <>{children}</>;
  return (
    <>
      <div style={{position: 'absolute', inset: 0, filter: `blur(${blur}px) brightness(${bright})`}}>{outgoing}</div>
      <div style={{position: 'absolute', inset: 0, filter: 'drop-shadow(0 0 8px rgba(0,0,0,.25))'}}>
        <div style={{position: 'absolute', inset: 0, background: '#FBF8F2', clipPath: `polygon(${rim})`}} />
      </div>
      <div style={{position: 'absolute', inset: 0, clipPath: `polygon(${poly})`}}>{children}</div>
    </>
  );
};

/** TX-GLYPH: per glyph rises out of a baseline mask, 1 f stagger, 5 f, ±1.5° jitter */
export const GlyphSlam: React.FC<{text: string; start: number; x: number; y: number; size: number; color?: string; align?: 'center' | 'left'; colorFn?: (i: number) => string | undefined}> = ({
  text, start, x, y, size, color = LED.ink, align = 'center', colorFn,
}) => {
  const f = useCurrentFrame();
  return (
    <div style={{position: 'absolute', left: align === 'center' ? x - 1200 : x, top: y, width: align === 'center' ? 2400 : undefined, textAlign: align,
      fontFamily: F.anton, fontSize: size, lineHeight: 1.05, color, whiteSpace: 'pre'}}>
      {[...text].map((ch, i) => {
        const t = prog(f, start + i, 5, EASE_OUT_CUBIC);
        const rot = (random(`g${text}${i}`) * 2 - 1) * 1.5; const jy = (random(`j${text}${i}`) * 2 - 1) * 3;
        return (
          <span key={i} style={{display: 'inline-block', overflow: 'hidden', verticalAlign: 'top', paddingTop: size * 0.04}}>
            <span style={{display: 'inline-block', transform: `translateY(${(1 - t) * 110}%) rotate(${rot * t}deg) translateY(${jy}px)`, color: colorFn?.(i) ?? color}}>{ch === ' ' ? ' ' : ch}</span>
          </span>
        );
      })}
    </div>
  );
};

/** TX-WORD: words appear on given frames; `*word*` = stressed (800 italic). Optional highlighter on stressed words. */
export const Headline: React.FC<{words: {w: string; f: number}[]; y: number; size?: number; highlightAt?: number; color?: string; dimAt?: number}> = ({words, y, size = 88, highlightAt, color = LED.ink, dimAt}) => {
  const f = useCurrentFrame();
  const hl = highlightAt !== undefined ? prog(f, highlightAt, 10, EASE_OUT_QUAD) : 0;
  const dim = dimAt !== undefined ? interpolate(f, [dimAt, dimAt + 4], [1, 0.35], clampI) : 1;
  return (
    <div style={{position: 'absolute', left: 0, right: 0, top: y, textAlign: 'center', fontFamily: F.playfair, fontStyle: 'italic', fontSize: size, lineHeight: 1.2, opacity: dim}}>
      {words.map(({w, f: wf}, i) => {
        const stress = w.startsWith('*');
        const word = w.replace(/\*/g, '');
        const t = prog(f, wf, 6, EASE_OUT_CUBIC);
        return (
          <span key={i} style={{display: 'inline-block', position: 'relative', marginRight: size * 0.25, opacity: t, transform: `translateY(${(1 - t) * 14}px)`,
            fontWeight: stress ? 800 : 400, color: interpolateColors(t, [0, 1], ['#9C958B', color])}}>
            {stress && hl > 0 && <span style={{position: 'absolute', left: -8, right: -8, top: '18%', height: '78%', background: LED.yellow, transformOrigin: 'left', transform: `scaleX(${hl}) skewX(-1deg)`, zIndex: -1}} />}
            <span style={{position: 'relative'}}>{word}</span>
          </span>
        );
      })}
    </div>
  );
};

/** Marker underline / strike: 16 px red, slight sag, 9 f draw */
export const MarkerLine: React.FC<{x0: number; x1: number; y: number; start: number; dur?: number; width?: number; color?: string; tilt?: number}> = ({x0, x1, y, start, dur = 9, width = 16, color = LED.red, tilt = 0}) => {
  const f = useCurrentFrame();
  const p = prog(f, start, dur, STORY);
  const len = (x1 - x0) * 1.01; const sag = 4; const dy = Math.tan((tilt * Math.PI) / 180) * (x1 - x0);
  return (
    <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
      <path d={`M ${x0} ${y} Q ${(x0 + x1) / 2} ${y + sag + dy / 2} ${x1} ${y + dy}`} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round"
        strokeDasharray={`${len} ${len}`} strokeDashoffset={len * (1 - p)} opacity={p > 0 ? 0.95 : 0} />
    </svg>
  );
};

export const Kicker: React.FC<{text: string; start: number; y?: number}> = ({text, start, y = 46}) => {
  const f = useCurrentFrame();
  return <div style={{position: 'absolute', left: 0, right: 0, top: y, textAlign: 'center', fontFamily: F.elite, fontSize: 33, letterSpacing: '0.15em', color: LED.kicker, opacity: prog(f, start, 6, EASE_OUT_CUBIC)}}>{text}</div>;
};
export const SourceLine: React.FC<{text: string; start: number}> = ({text, start}) => {
  const f = useCurrentFrame();
  return <div style={{position: 'absolute', left: 114, top: 1000, fontFamily: F.courier, fontSize: 22, color: LED.source, opacity: prog(f, start, 6, EASE_OUT_CUBIC)}}>{text}</div>;
};

/** Stamp: STAMP spring 1.5 → 1.0 (undershoot), rotation −10° */
export const Stamp: React.FC<{text: string; x: number; y: number; start: number; color?: string; rot?: number; size?: number}> = ({text, x, y, start, color = LED.red, rot = -10, size = 64}) => {
  const f = useCurrentFrame();
  if (f < start) return null;
  const s = spr(f, start, SPRING.STAMP);
  return (
    <div style={{position: 'absolute', left: x, top: y, transform: `translate(-50%,-50%) rotate(${rot}deg) scale(${1.5 - 0.5 * s})`, opacity: Math.min(1, (f - start + 1) / 2),
      border: `5px solid ${color}`, borderRadius: 6, padding: '2px 22px', fontFamily: F.anton, fontSize: size, letterSpacing: '0.04em', color, mixBlendMode: 'multiply'}}>{text}</div>
  );
};

/** Persistent live counter tag (top-right, torn label) */
export const LiveCounter: React.FC<{label: string; base: number; rate: number; prefix?: string; start?: number}> = ({label, base, rate, prefix = '$', start = 0}) => {
  const f = useCurrentFrame();
  const v = Math.floor(base + rate * Math.max(0, f - start) / 30);
  const top = deckle('ctag-t', 396, 3, false).map(([x, y]) => `${x}px ${y + 4}px`);
  const bot = deckle('ctag-b', 396, 3, false).reverse().map(([x, y]) => `${x}px ${110 + y}px`);
  return (
    <div style={{position: 'absolute', left: 1482, top: 8, width: 396, height: 116, filter: 'drop-shadow(0 4px 10px rgba(40,30,20,0.25))', opacity: prog(f, start, 6, EASE_OUT_CUBIC)}}>
      <div style={{position: 'absolute', inset: 0, background: LED.tag, clipPath: `polygon(${[...top, ...bot].join(',')})`}} />
      <div style={{position: 'absolute', left: 0, right: 0, top: 22, textAlign: 'center', fontFamily: F.courier, fontWeight: 700, fontSize: 15, letterSpacing: '0.12em', color: LED.kicker}}>{label}</div>
      <div style={{position: 'absolute', left: 0, right: 0, top: 44, textAlign: 'center', fontFamily: F.anton, fontSize: 48, color: LED.ink, fontVariantNumeric: 'tabular-nums'}}>
        <span style={{color: LED.gold}}>{prefix}</span>{v.toLocaleString('en-GB')}</div>
    </div>
  );
};
