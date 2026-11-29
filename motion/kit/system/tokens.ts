// Ledger Motion System — tokens (see style-system/02,04)
// SoundMoney brand kit (flowstate/SoundMoney-Visual-Brand-Kit.md): base #16181C, text #F0ECE2,
// accents gold #B8935A (wealth/gold/history), teal #2FB8AC (inflation data / explainers), red #C15049 (urgency, sparingly).
// One accent per video, chosen by content type. Set it once per composition with setAccent('teal' | 'gold').
export const BRAND = {base: '#16181C', text: '#F0ECE2', gold: '#B8935A', teal: '#2FB8AC', red: '#C15049'} as const;
export type AccentName = 'gold' | 'teal';
let ACCENT: AccentName = 'teal';
export const setAccent = (a: AccentName) => { ACCENT = a; };
export const getAccentName = () => ACCENT;
const mix = (hex: string, over: string, k: number) => {
  const h = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const a = h(hex); const b = h(over);
  return '#' + a.map((v, i) => Math.round(v * k + b[i] * (1 - k)).toString(16).padStart(2, '0')).join('').toUpperCase();
};
export const SIG = {
  bg: BRAND.base, vignetteEdge: '#0F1114', surface0: '#1B1E23', surface1: '#1F2228', card: '#25282F', cardHover: '#2A2E36',
  rim: 'rgba(255,255,255,0.10)', divider: '#2E3138', halo: '#0E0F12',
  skeleton1: '#363A43', skeleton2: '#4A4F59', skeleton3: '#626873', iconMuted: '#7A808B', connector: '#50545C',
  textPrimary: BRAND.text, textSecondary: '#8A8D94',
  get accent() { return BRAND[ACCENT]; },
  get accentTint() { return mix(BRAND[ACCENT], '#1F2228', 0.12); },
  get ok() { return BRAND[ACCENT]; },        // "done / up" uses the video's accent (brand: max 2 accents)
  get okBadge() { return BRAND[ACCENT]; },
  loss: BRAND.red,                           // problem / down — sparingly
  traffic: ['#E15D4D', '#F3BC4D', '#5FC350'],
};
export const DOC = {
  bgFar: '#040B0A', bgNear: '#12181A', mapLand: '#252E2F', mapWater: '#0B100F',
  photoHi: '#D2E8E1', photoLo: '#030505', photoBorder: '#D0D4CC', paper: '#E2E2C5', paperBurn: '#B5B79F', paperBright: '#FBFAF1',
  inkNews: '#2F2E1F', inkType: '#4C5048', redInk: '#D67366', redString: '#C15049', redTag: '#C15049', redHud: '#B0503F',
  tagBox: 'rgba(37,47,45,0.85)', white: '#EEFDF7', grey: '#616668', glowCore: '#FAF2CC', redWash: '#7A3A2C', get gold() { return BRAND[ACCENT]; },
} as const;
export const LED = {
  paper: '#ECE5DE', grid: '#D7D2C8', card: '#F7F2ED', tag: '#E6E1DC', red: '#C15049', ink: '#181511', kicker: '#27221B',
  source: '#8A8378', get yellow() { return BRAND[ACCENT]; }, moneyDark: '#537658', moneyLight: '#8AAE8E',
  night: BRAND.base, nightText: BRAND.text, nightDim: '#565452', get gold() { return BRAND[ACCENT]; },
};
export const R = {card: 20, panel: 24, button: 16, inset: 11, tag: 10, pill: 999} as const;
export const SHADOW_CARD = '0 0 0 1px rgba(0,0,0,.55), 0 2px 4px rgba(0,0,0,.40), 0 40px 120px rgba(0,0,0,.50)';
export const SIZE = {
  heroCard: [457, 279], gridCard: [316, 193], iconCard: [356, 213], statusCard: [284, 180], slot: [163, 98],
  window: [844, 585], player: [712, 400], panel: [969, 787], button: [323, 73],
} as const;
export const GUTTER = {dense: 33, hero: 46} as const;
export const FPS = 30;
