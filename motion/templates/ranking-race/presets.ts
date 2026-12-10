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
