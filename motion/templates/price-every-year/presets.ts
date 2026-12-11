// Presets for the "Price every year" template.
import type {PriceContent} from './PriceEveryYear';
import gold from '../../kit/shorts/goldVsInflation.data.json';

export const GOLD_VS_INFLATION: PriceContent = {
  brand: 'SOUND MONEY',
  title1: 'WHAT 1 OZ OF GOLD',
  title2: 'COST EVERY YEAR',
  highlight: 'GOLD',
  subtitle: 'since the Fed began · 1913–2026',
  prefix: '$', suffix: '',
  labelA: 'GOLD',
  useB: true,
  labelB: 'PRICES (CPI)',
  compareText: 'same $18.92 with inflation:',
  aheadText: 'GOLD AHEAD', behindText: 'GOLD BEHIND',
  rows: (gold.rows as {y: number; gold: number; infl: number}[]).map(r => ({y: r.y, a: r.gold, b: r.infl})),
  events: [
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
  ],
  seconds: 60,
  splitYear: 1971, splitShare: 264 / 780, // the original reference pacing, stretched evenly
  accent: 'gold',
  endKicker: 'since {y0}', endA: 'GOLD {ax}×', endB: 'PRICES {bx}×',
  source: 'Gold: London price, yearly average, USD/oz. Prices: US CPI-U (BLS). 2026 = Jan–Nov.',
  music: {title: 'misery.', artist: 'pupsies', where: 'YouTube app → Use this sound (Shorts library)', bpm: null, startAt: '0:00', notes: 'Add in the YouTube app, never in the file.'},
};

export const BLANK_PRICE: PriceContent = {
  ...GOLD_VS_INFLATION,
  title1: 'WHAT A ___', title2: 'COST EVERY YEAR', highlight: '', subtitle: '____–____',
  labelA: 'PRICE', useB: false, labelB: 'PRICES (CPI)', compareText: 'with inflation:', aheadText: 'AHEAD', behindText: 'BEHIND',
  rows: [{y: 2020, a: 100}, {y: 2021, a: 110}, {y: 2022, a: 125}, {y: 2023, a: 130}, {y: 2024, a: 128}, {y: 2025, a: 140}],
  events: [], splitYear: null, splitShare: null, accent: 'teal',
  endA: '{ax}× MORE', endB: '', source: 'Source: ________',
  music: {title: '', artist: '', where: 'YouTube app → Add sound', bpm: null, startAt: '0:00', notes: ''},
};

export const PRICE_PRESETS = [
  {id: 'gold-vs-inflation', name: 'Gold vs inflation (1913–2026)', content: GOLD_VS_INFLATION},
  {id: 'blank', name: 'Blank — paste your own data', content: BLANK_PRICE},
];

// ── US national debt every year (Treasury via FRED GFDEBTN, $ millions) ──
import debt from '../../kit/shorts/usDebt.data.json';
export const US_DEBT: PriceContent = {
  brand: 'SOUND MONEY', title1: 'THE US NATIONAL', title2: 'DEBT EVERY YEAR', highlight: 'DEBT',
  subtitle: 'total public debt · 1966–2026',
  prefix: '$', suffix: '', format: 'big', unitScale: 1e6, accentHex: '#FF3B4E',
  labelA: 'US DEBT', useB: false, labelB: '', compareText: '', aheadText: '', behindText: '',
  rows: debt.rows,
  events: [
    {y: 1971, text: 'GOLD WINDOW CLOSED', d: 3, red: true},
    {y: 1981, text: 'PASSES $1 TRILLION', d: 3},
    {y: 2008, text: 'BANK BAILOUTS', d: 3, red: true},
    {y: 2017, text: 'PASSES $20 TRILLION', d: 2},
    {y: 2020, text: 'COVID: +$4.5T IN ONE YEAR', d: 3, red: true},
  ],
  seconds: 60, accent: 'red',
  endKicker: '{a0} → {a1} SINCE {y0}', endA: '×{ax}', endB: '',
  eraKicker: 'FED CHAIR',
  // Chair start dates as fractions of a year (yearly data points = end of year). Warsh: sworn in 22 May 2026,
  // between the Dec 2025 and Jun 2026 data points, so ~0.8 of the way through the last segment.
  eras: [
    {from: 1951.2, label: 'WILLIAM McC. MARTIN', sub: '1951–1970'},
    {from: 1970.08, label: 'ARTHUR BURNS', sub: '1970–1978'},
    {from: 1978.2, label: 'G. WILLIAM MILLER', sub: '1978–1979'},
    {from: 1979.6, label: 'PAUL VOLCKER', sub: '1979–1987'},
    {from: 1987.6, label: 'ALAN GREENSPAN', sub: '1987–2006'},
    {from: 2006.1, label: 'BEN BERNANKE', sub: '2006–2014'},
    {from: 2014.1, label: 'JANET YELLEN', sub: '2014–2018'},
    {from: 2018.1, label: 'JEROME POWELL', sub: '2018–2026'},
    {from: 2025.8, label: 'KEVIN WARSH', sub: '2026–'},
  ],
  source: 'Total public debt outstanding at year end (US Treasury Fiscal Service, via FRED GFDEBTN). 2026 = end of June, latest published.',
};

// ── A new US house priced in gold (FRED MSPUS ÷ yearly gold price) ──
import house from '../../kit/shorts/houseInGold.data.json';
export const HOUSE_IN_GOLD: PriceContent = {
  brand: 'SOUND MONEY', title1: 'A NEW US HOUSE', title2: 'PRICED IN GOLD', highlight: 'GOLD',
  subtitle: 'median new home · ounces of gold · 1963–2026',
  prefix: '', suffix: ' oz', decimals: 0, accentHex: '#FFC21A',
  labelA: 'IN GOLD (oz)', useB: true, bMode: 'separate', bColor: '#22E07A', prefixB: '$', decimalsB: 0,
  labelB: 'IN DOLLARS', compareText: 'in dollars:', aheadText: '', behindText: '',
  rows: house.rows.map(r => ({y: r.y, a: r.b, b: r.a})),
  events: [
    {y: 1970, text: 'PEAK: 652 OZ', d: 1},
    {y: 1971, text: 'GOLD WINDOW CLOSED', d: 3, red: true},
    {y: 2001, text: 'GOLD AT $271: 639 OZ', d: 3},
    {y: 2008, text: 'HOUSING CRASH', d: 3, red: true},
    {y: 2025, text: 'LOWEST ON RECORD', d: 2},
  ],
  seconds: 60, accent: 'gold',
  endKicker: 'SINCE {y0}', endA: 'GOLD: {a0} → {a1}', endB: 'DOLLARS: {b0} → {b1}',
  source: 'Median sales price of new houses sold, yearly average (Census/HUD via FRED MSPUS; 2026 = Q1–Q3) ÷ yearly average gold price (WGC/World Bank; 2026 = Jan–Nov).',
};
