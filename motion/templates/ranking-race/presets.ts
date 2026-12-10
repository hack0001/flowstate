// Presets for the "Ranking every year" (bar chart race) template.
import type {RaceContent} from './RankingRace';
import gold from './goldReserves.data.json';
import prices from '../../kit/shorts/goldVsInflation.data.json';

// Gold price (USD/oz, yearly average) per step, and what the USA's reserves were worth at that price (tonnes × 32,150.7 oz × price).
const OZ_PER_TONNE = 32150.7466;
const priceBy: Record<string, number> = {};
const usaWorth: Record<string, number> = {};
for (const st of gold.steps) {
  const row = prices.rows.find(r => String(r.y) === st.label);
  if (!row) continue;
  priceBy[st.label] = row.gold;
  usaWorth[st.label] = ((st.values as unknown as Record<string, number>).US ?? 0) * OZ_PER_TONNE * row.gold / 1e9;
}

export const GOLD_RESERVES_RACE: RaceContent = {
  brand: 'SOUND MONEY',
  title1: 'WHO HOLDS THE',
  title2: 'MOST GOLD?',
  highlight: 'GOLD',
  subtitle: 'official gold reserves · tonnes · 1950–2026',
  unit: ' t',
  names: gold.names,
  // vivid on dark: fully saturated, bright enough to read against #16181C
  colors: {US: '#3D7BFF', DE: '#FFC21A', IT: '#00D68F', FR: '#A066FF', CN: '#FF2D3D', RU: '#FF7A1A', CH: '#FF3DA5', GB: '#1FD1FF', IN: '#FF9F1C', JP: '#FF6B9A', NL: '#FF8A3D', BE: '#2EE6D6', TR: '#9BE22D', PL: '#FF4D6D', PT: '#22E07A', CA: '#FF5A4F', VE: '#FFE14D', TW: '#5C9DFF', AT: '#C77DFF', ES: '#FF7043', ZA: '#19D3A2', BR: '#5CE65C', CU: '#3DB2FF', ID: '#E040FB', AR: '#7FDBFF'},
  steps: gold.steps as unknown as RaceContent['steps'],
  topN: 10,
  events: [
    {at: '1965', text: 'FRANCE SWAPS DOLLARS FOR GOLD', steps: 3},
    {at: '1971', text: 'GOLD WINDOW CLOSED', steps: 3, red: true},
    {at: '1999', text: 'UK SELLS HALF ITS GOLD', steps: 3, red: true},
    {at: '2015', text: 'CHINA REVEALS ITS GOLD', steps: 3},
    {at: '2026', text: 'LATEST FIGURES', steps: 2},
  ],
  seconds: 60,
  accent: 'gold',
  endKicker: 'SINCE 2000',
  endLines: [{text: 'CHINA ×6.0', tone: 'accent'}, {text: 'RUSSIA ×5.9', tone: 'accent'}, {text: 'USA ×1.0', tone: 'muted'}],
  autoPace: true,
  tickers: [
    {label: 'GOLD PRICE', prefix: '$', suffix: '/oz', values: priceBy},
    {label: "USA'S GOLD WORTH", prefix: '$', suffix: 'bn', values: usaWorth},
  ],
  source: 'IMF International Financial Statistics (1950–2023); World Gold Council, Oct 2026 release (2026). 2024 not shown: Russia did not report. USSR not reported. Gold price: yearly average (WGC / World Bank).',
};

// Light version: off-white, dark text, saturated bars (neighbours in the ranking never share a hue family).
export const GOLD_RESERVES_RACE_LIGHT: RaceContent = {
  ...GOLD_RESERVES_RACE,
  theme: 'light',
  colorsLight: {US: '#1F5BFF', DE: '#FFB000', IT: '#00A86B', FR: '#7B3FF2', CN: '#E8182C', RU: '#FF6A13', CH: '#E5007E', GB: '#00B4D8', IN: '#FF8C00', JP: '#D6336C', NL: '#F97316', BE: '#0EA5A4', TR: '#65A30D', PL: '#BE123C', PT: '#16A34A', CA: '#DC2626', VE: '#EAB308', TW: '#2563EB', AT: '#9333EA', ES: '#C2410C', ZA: '#059669', BR: '#22C55E', CU: '#0284C7', ID: '#A21CAF', AR: '#38BDF8', SA: '#15803D', LB: '#B45309', KZ: '#0891B2', TH: '#7C3AED'},
};

// ── Who owns America's debt? Foreign holders of US Treasuries ($bn), light theme ──
import tic from './treasuryHolders.data.json';
import usDebt from '../../kit/shorts/usDebt.data.json';
const debtBn: Record<string, number> = Object.fromEntries(usDebt.rows.map(r => [String(r.y), r.a / 1000]));
export const TREASURY_HOLDERS_RACE: RaceContent = {
  brand: 'SOUND MONEY', title1: 'WHO OWNS', title2: "AMERICA'S DEBT?", highlight: 'DEBT',
  subtitle: 'foreign holders of US Treasuries · 2000–2026',
  unit: 'bn', prefix: '$',
  names: tic.names,
  colors: {JP: '#3D7BFF', CN: '#FF2D3D', GB: '#1FD1FF', BE: '#FFC21A', KY: '#2EE6D6', CA: '#FF5A4F', LU: '#A066FF', IE: '#22E07A', FR: '#7B3FF2', TW: '#5C9DFF', CH: '#FF3DA5', SG: '#FF9F1C', HK: '#FF6B9A', IN: '#FF8C00', NO: '#00B4D8', BR: '#9BE22D', SA: '#15803D', KR: '#C77DFF', RU: '#FF7A1A', DE: '#FFE14D', MX: '#19D3A2', TH: '#7FDBFF', ES: '#FF7043', IT: '#00D68F'},
  colorsLight: {JP: '#1F5BFF', CN: '#E8182C', GB: '#00A3C4', BE: '#E0A100', KY: '#0EA5A4', CA: '#DC2626', LU: '#7C3AED', IE: '#16A34A', FR: '#6D28D9', TW: '#2563EB', CH: '#E5007E', SG: '#F97316', HK: '#D6336C', IN: '#FF8C00', NO: '#0284C7', BR: '#65A30D', SA: '#15803D', KR: '#9333EA', RU: '#EA580C', DE: '#CA8A04', MX: '#059669', TH: '#0891B2', ES: '#C2410C', IT: '#00A86B'},
  steps: tic.steps as unknown as RaceContent['steps'],
  topN: 10,
  events: [
    {at: '2008', text: 'CHINA OVERTAKES JAPAN', steps: 2},
    {at: '2013', text: 'CHINA PEAKS: $1,270BN', steps: 2, red: true},
    {at: '2019', text: 'JAPAN BACK TO #1', steps: 2},
    {at: '2025', text: 'UK OVERTAKES CHINA', steps: 2},
  ],
  seconds: 60, accent: 'red', theme: 'light', autoPace: true,
  tickers: [
    {label: 'ALL FOREIGN HOLDINGS', prefix: '$', suffix: 'bn', values: tic.total},
    {label: 'TOTAL US DEBT', prefix: '$', suffix: 'bn', values: debtBn},
  ],
  endKicker: "CHINA'S HOLDINGS SINCE 2013",
  endLines: [{text: '$1,270BN', tone: 'muted'}, {text: '→ $564BN', tone: 'accent'}, {text: '−56%', tone: 'text'}],
  source: 'US Treasury TIC, Major Foreign Holders of Treasury Securities: December each year 2000–2025, September 2026. Pre-2012 regional groups (oil exporters, Caribbean centres) not shown. US debt: Treasury via FRED (2026 = June).',
};
