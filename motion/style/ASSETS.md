# Asset bank

Reusable building blocks, so every video gets faster and looks consistent. **Check here before drawing anything new.** If a new prop is needed, build it from tokens, add it to the bank, and log it below.

Preview of all SIGNATURE props: `the AssetCatalogue composition (npm run motion:studio)` and `asset-catalogue-2.jpg` (also in Drive: `SOUND MONEY HQ/01_BRAND/Brand Guidelines/Motion System`). Re-render it with `npx remotion still motion/remotion/index.ts AssetCatalogue out/asset-catalogue.jpg`.

## 1. Where things live

The master copy of all media is the **SOUND MONEY HQ** Drive (see `FLOWSTATE.md`). Work copies are downloaded into the kit:

| Kind | Location | Notes |
|---|---|---|
| Code props (drawn, fully animatable) | `motion/kit/assets/props/index.tsx`, `src/sig`, `src/ledger`, `src/doc` | Listed in `src/assets/registry.ts` with mode and tags |
| Icons | `motion/kit/assets/icons.tsx` | Lucide line icons (ISC licence) at 68 px / 4 px stroke. Add names to `IconName` as needed |
| Your images (logos, cut-outs, portraits) | `public/motion/assets/images/` | PNG with transparency preferred, ≥ 2x display size |
| Archive photos (DOCUMENT mode) | `public/motion/assets/archive/` | Public-domain or licensed only. Put the source in the filename or `media.json` |
| Sound effects | `public/motion/assets/sfx/` | Name by cue from `09-sound-sync.md`, e.g. `tick_soft.wav`, `whoosh_low.wav`, `stamp_thud.wav` |
| Music beds | `public/motion/assets/music/` | Licensed only |
| Finished scenes worth reusing | `motion/kit/<project>/` | e.g. `src/s8/Section8.tsx`. Copy a scene, then change its data |

## 2. Media registry (`public/motion/assets/media.json`)

Every image, photo and sound gets one entry, so the skill can find it by tag:

```json
{"id": "fed_building", "file": "archive/fed_building_1937.jpg", "type": "photo", "mode": "DOCUMENT",
 "tags": ["federal reserve", "building", "washington"], "source": "Library of Congress, public domain", "added": "2026-11-11"}
```

## 3. Code props in the bank (v0.1)

| Prop | Mode | Use | Added |
|---|---|---|---|
| Card, Pill, BlurText, NameTag, LedgerRule, Connector, Camera | SIGNATURE | Core primitives | demo |
| Banknote, VaultDoor | SIGNATURE | Money, gold reserve | demo |
| **ValueBar** | SIGNATURE | Real value / purchasing power, with a ghost of the original | Video 01 S8 |
| **PriceTag** | SIGNATURE | Prices rising, discounts (−50%) | Video 01 S8 |
| **Gauge** | SIGNATURE | Targets and rates (2%) | Video 01 S8 |
| **Ruler** | SIGNATURE | **Channel motif**: the measuring stick; `scale < 1` = money buys less | Video 01 S8 |
| **IOUCard** | SIGNATURE | Government debt / bonds | Video 01 S8 |
| **PersonCard** | SIGNATURE | Savers, workers, pensioners, creditors | Video 01 S8 |
| **ItemTile** | SIGNATURE | Goods and assets (house, wheat, car, fuel) | Video 01 S8 |
| **CheckRow** | SIGNATURE | Recaps, agendas, "how / effect / why" | Video 01 S8 |
| **arcPoint** | ANY | Value flowing between things (particles) | Video 01 S8 |
| **ChocolateBar** | SIGNATURE | Shrinkflation: squares removed | Video 01 S7 |
| **SnackBag** | SIGNATURE | Shrinkflation: contents vs air | Video 01 S7 |
| **Bottle** | SIGNATURE | Shrinkflation: volume drop with label | Video 01 S7 |
| Paper, TornWipe, GlyphSlam, Headline, MarkerLine, Stamp, LiveCounter | LEDGER | Data pages | demo |
| Wall + camAt, TornDoc, PenCircle, Pin, RedString, HudTimeline, MapLayer | DOCUMENT | Evidence-wall segments | demo |

## 4. Reusable scene templates

| Template | File | Reuse it for |
|---|---|---|
| Recap → chapter title | `S8_01_Why` | Any section opener |
| Three gauges → hero numeral | `S8_02_Target` | Comparing institutions / countries on one number |
| Split cause → same result | `S8_03_Levers` | Two causes, one outcome |
| Compounding decay chart + receipt | `S8_04_Compound` | Any "% per year over N years" claim |
| Accelerating questions → reveal word | `S8_05_Debt` | Big reveals |
| Two-sided real-value comparison | `S8_06_SaverDebtor` | Winners vs losers of a policy |
| Nominal vs real value over time | `S8_07_Discount` | Debt, wages, savings in real terms |
| Value flowing from groups to one holder | `S8_08_Absorbed` | Wealth transfer, taxes, fees |
| Relative price vs shrinking ruler | `S8_10_Ruler` | Inflation vs supply shocks |
| Closing line + sting | `S8_11_Closer` | Every video ending |
| Same price, smaller pack | `S7_01_PriceTag` | Shrinkflation / hidden price rises |
| One cause, three branches | `S7_02_ThreeChoices` | Any "three options" beat |
| Three examples, focus one at a time | `S7_03_Shrinkflation` | Lists of examples |
| Measured vs real | `S7_04_NotCounted` | Official stats vs lived reality |
| Scanner over a grid, one fails | `S7_05_Basket` | Audits, checks, "impossible to measure" |
| Two people, two gauges | `S7_06_Neighbours` | Different outcomes for different groups |
| A = B → verdict | `S7_07_Both` | Definitions, punchlines |

## 5. Rules for adding to the bank

1. Build only from tokens (`tokens.ts`, `easing.ts`). No literal colours or curves.
2. Props draw a **state** from numbers (e.g. `value`, `hl`, `scale`); scenes animate them. No timing inside props.
3. Add it to `registry.ts` and the table above (with the video it came from), re-render the catalogue, and add a CHANGELOG line.
