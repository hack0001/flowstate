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
  colors: {US: '#5B8DEF', DE: '#E9C46A', IT: '#81B29A', FR: '#9C89B8', CN: '#E5544B', RU: '#E07A5F', CH: '#C9ADA7', GB: '#56CFE1', IN: '#F4A261', JP: '#D88C9A', NL: '#EF8354', BE: '#7FB7BE', TR: '#A3B18A', PL: '#B5838D', PT: '#6A994E', CA: '#8AB17D', VE: '#F2CC8F', TW: '#90BE6D'},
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
