// Asset bank registry. The skill reads this (and style-system/ASSETS.md) before building anything new.
// Add every new reusable prop here with mode, tags and the file it lives in.
export type AssetEntry = {id: string; file: string; mode: 'SIGNATURE' | 'DOCUMENT' | 'LEDGER' | 'ANY'; tags: string[]; use: string};
export const ASSETS: AssetEntry[] = [
  // SIGNATURE props
  {id: 'Card', file: 'src/sig/index.tsx', mode: 'SIGNATURE', tags: ['base', 'surface'], use: 'Base raised card (radius 20, rim, shadow)'},
  {id: 'Banknote', file: 'src/sig/index.tsx', mode: 'SIGNATURE', tags: ['money', 'cash', 'currency'], use: 'Banknote skeleton; hl → gold'},
  {id: 'VaultDoor', file: 'src/sig/index.tsx', mode: 'SIGNATURE', tags: ['gold', 'reserve', 'bank', 'safe'], use: 'Vault; open 0–1 spins 90°, glow 0–1'},
  {id: 'Connector', file: 'src/sig/index.tsx', mode: 'SIGNATURE', tags: ['link', 'flow'], use: 'Cubic connector draw-on'},
  {id: 'NameTag', file: 'src/sig/index.tsx', mode: 'ANY', tags: ['label', 'person', 'place', 'institution'], use: 'Pixel-pinned tag typed at 50 chars/s'},
  {id: 'LedgerRule', file: 'src/sig/index.tsx', mode: 'SIGNATURE', tags: ['chapter', 'title', 'sting'], use: 'Gold hairline chapter marker'},
  {id: 'BlurText', file: 'src/sig/index.tsx', mode: 'SIGNATURE', tags: ['text', 'title'], use: 'TX-BLUR / TX-TRACK text'},
  {id: 'ValueBar', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['value', 'balance', 'progress', 'purchasing power'], use: 'Pill bar with optional ghost (original value)'},
  {id: 'PriceTag', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['price', 'cost', 'inflation', 'discount'], use: 'Tag with value, up arrow, gold highlight'},
  {id: 'Gauge', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['target', 'rate', 'percent', 'central bank'], use: '240° dial with gold arc + readout'},
  {id: 'Ruler', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['measuring stick', 'money', 'inflation', 'channel motif'], use: 'Measuring stick; scale <1 shrinks it'},
  {id: 'IOUCard', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['debt', 'bond', 'government', 'loan'], use: 'Debt/bond card; tint → gold'},
  {id: 'PersonCard', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['people', 'saver', 'worker', 'pensioner', 'group'], use: 'Group card: icon + label + value bar'},
  {id: 'ItemTile', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['goods', 'house', 'food', 'car', 'energy'], use: 'Icon tile for goods/assets'},
  {id: 'CheckRow', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['list', 'recap', 'agenda'], use: 'List row with check / question badge'},
  {id: 'arcPoint', file: 'src/assets/props/index.tsx', mode: 'ANY', tags: ['particles', 'flow', 'transfer'], use: 'Quadratic arc path for value flows'},
  {id: 'Icon', file: 'src/assets/icons.tsx', mode: 'ANY', tags: ['icon'], use: 'Lucide line icons at 68 px / 4 px stroke'},
  {id: 'ChocolateBar', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['shrinkflation', 'food', 'size'], use: 'Bar of squares; missing/gone removes squares'},
  {id: 'SnackBag', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['shrinkflation', 'food', 'air'], use: 'Bag with fill level (rest is air)'},
  {id: 'Bottle', file: 'src/assets/props/index.tsx', mode: 'SIGNATURE', tags: ['shrinkflation', 'drink', 'volume'], use: 'Bottle with liquid level + volume label'},
  // LEDGER
  {id: 'Paper', file: 'src/ledger/index.tsx', mode: 'LEDGER', tags: ['background'], use: 'Grid paper + flecks + vignette'},
  {id: 'TornWipe', file: 'src/ledger/index.tsx', mode: 'LEDGER', tags: ['transition'], use: '9 f torn-paper wipe'},
  {id: 'GlyphSlam', file: 'src/ledger/index.tsx', mode: 'LEDGER', tags: ['number', 'headline'], use: 'Anton glyphs rising from a mask'},
  {id: 'Headline', file: 'src/ledger/index.tsx', mode: 'LEDGER', tags: ['headline', 'vo'], use: 'Playfair italic word reveal + highlighter'},
  {id: 'MarkerLine', file: 'src/ledger/index.tsx', mode: 'LEDGER', tags: ['underline', 'strike'], use: 'Red marker underline/strike'},
  {id: 'Stamp', file: 'src/ledger/index.tsx', mode: 'ANY', tags: ['verdict'], use: 'Rubber stamp (STAMP spring)'},
  {id: 'LiveCounter', file: 'src/ledger/index.tsx', mode: 'LEDGER', tags: ['counter', 'debt clock'], use: 'Persistent ticking counter (sourced rate only)'},
  // DOCUMENT
  {id: 'Wall+camAt', file: 'src/doc/index.tsx', mode: 'DOCUMENT', tags: ['camera', 'evidence wall'], use: 'Log-zoom travel, creep, parallax, DOF'},
  {id: 'TornDoc', file: 'src/doc/index.tsx', mode: 'DOCUMENT', tags: ['document', 'paper', 'newspaper'], use: 'Deckled paper with burn'},
  {id: 'PenCircle/Pin/RedString', file: 'src/doc/index.tsx', mode: 'DOCUMENT', tags: ['annotation'], use: 'Red pen, pins, string'},
  {id: 'HudTimeline', file: 'src/doc/index.tsx', mode: 'DOCUMENT', tags: ['date', 'era'], use: 'Persistent year ruler with gold caret'},
];
