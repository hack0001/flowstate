import {Easing, interpolate, spring} from 'remotion';
// Fitted on reference frames — see style-system/06-motion.md
export const MOVE = Easing.bezier(0.58, 0.05, 0.38, 1);
export const ENTER = Easing.bezier(0.16, 1, 0.3, 1);
export const ENTER_OFF = Easing.bezier(0.2, 1, 0.5, 1);
export const EXIT_FADE = Easing.in(Easing.quad);
export const EXIT_OFF = Easing.bezier(0.85, 0, 0.75, 0.1);
export const ZOOM = Easing.bezier(0.37, 0, 0.63, 1);
export const EASE_OUT_CUBIC = Easing.bezier(0.33, 1, 0.68, 1);
export const EASE_OUT_QUAD = Easing.bezier(0.5, 1, 0.89, 1);
export const CAM_DOC = Easing.bezier(0.55, 0, 0.6, 1);
export const ARRIVE = Easing.bezier(0.25, 0.9, 0.4, 1);
export const STORY = Easing.bezier(0.65, 0, 0.35, 1);
export const RERANK = Easing.bezier(0.76, 0, 0.24, 1);
export const SPRING = {
  SETTLE: {damping: 200, stiffness: 120, mass: 1},
  POP: {stiffness: 390, damping: 24, mass: 1},
  PAPER: {stiffness: 170, damping: 22, mass: 1},
  STAMP: {stiffness: 400, damping: 14, mass: 1},
} as const;
const C = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
/** 0→1 progress starting at `start` over `dur` frames */
export const prog = (f: number, start: number, dur: number, ease = MOVE) =>
  interpolate(f, [start, start + dur], [0, 1], {...C, easing: ease});
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const spr = (f: number, start: number, config: (typeof SPRING)[keyof typeof SPRING]) =>
  spring({frame: f - start, fps: 30, config});
/** log-space zoom for DOCUMENT camera travel */
export const zoomLog = (f: number, f0: number, f1: number, z0: number, z1: number, ease = CAM_DOC) =>
  Math.exp(interpolate(f, [f0, f1], [Math.log(z0), Math.log(z1)], {...C, easing: ease}));
export const clampI = C;
