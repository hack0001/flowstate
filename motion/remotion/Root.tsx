import React from 'react';
import {Composition, Folder} from 'remotion';
import {KineticShort, ShortSegment, SCENES, CONTENT, type ShortContent} from '../templates/kinetic-short/KineticShort';
import {KINETIC_SHORT} from '../templates/kinetic-short/meta';
// 16:9 kit: mode components (SIGNATURE / DOCUMENT / LEDGER), props and finished sections.
import {Demo, DEMO_LEN} from '../kit/demo/Demo';
import {Catalogue, Catalogue2} from '../kit/assets/Catalogue';
import {S7_CLIPS} from '../kit/s7/Section7';
import {S8_CLIPS} from '../kit/s8/Section8';
import {setAccent, AccentName} from '../kit/system/tokens';
import {PriceEveryYear, priceLen, type PriceContent} from '../templates/price-every-year/PriceEveryYear';
import {GOLD_VS_INFLATION, US_DEBT, HOUSE_IN_GOLD} from '../templates/price-every-year/presets';
import {RankingRace, raceLen, type RaceContent} from '../templates/ranking-race/RankingRace';
import {GOLD_RESERVES_RACE, GOLD_RESERVES_RACE_LIGHT, TREASURY_HOLDERS_RACE} from '../templates/ranking-race/presets';

// Accent is set before any child computes colours, so each composition renders in its video's accent.
const withAccent = (accent: AccentName, C: React.FC) => { const W: React.FC = () => { setAccent(accent); return <C />; }; return W; };

// --props JSON exported from Flowstate's Motion Studio: {"content": {...}}
export const Root: React.FC = () => (
  <>
    <Composition id="KineticShort" component={KineticShort as React.FC<{content: ShortContent}>} durationInFrames={KINETIC_SHORT.durationInFrames}
      fps={30} width={1080} height={1920} defaultProps={{content: CONTENT}} />
    <Folder name="KineticShort-Segments">
      {SCENES.map((s, i) => (
        <Composition key={i} id={`KS-${String(i + 1).padStart(2, '0')}`} component={ShortSegment as React.FC<{content: ShortContent; index: number}>}
          durationInFrames={s.to - s.from} fps={30} width={1080} height={1920} defaultProps={{content: CONTENT, index: i}} />
      ))}
    </Folder>
    <Folder name="Kit">
      <Composition id="StyleDemo" component={withAccent('gold', Demo)} durationInFrames={DEMO_LEN} fps={30} width={1920} height={1080} />
      <Composition id="AssetCatalogue" component={withAccent('teal', Catalogue)} durationInFrames={1} fps={30} width={1920} height={1080} />
      <Composition id="AssetCatalogue2" component={withAccent('teal', Catalogue2)} durationInFrames={1} fps={30} width={1920} height={1080} />
    </Folder>
    <Folder name="Shorts">
      {/* "Price every year" template: render any content with --props='{"content": {...}}' (length follows content.seconds). */}
      <Composition id="PriceEveryYear" component={PriceEveryYear} defaultProps={{content: GOLD_VS_INFLATION}} fps={30} width={1080} height={1920}
        durationInFrames={priceLen(GOLD_VS_INFLATION)} calculateMetadata={({props}) => ({durationInFrames: priceLen((props as {content: PriceContent}).content)})} />
      <Composition id="Short-GoldVsInflation" component={PriceEveryYear} defaultProps={{content: GOLD_VS_INFLATION}} durationInFrames={priceLen(GOLD_VS_INFLATION)} fps={30} width={1080} height={1920} />
      {/* "Ranking every year" (bar chart race) template: render any content with --props='{"content": {...}}'. */}
      <Composition id="RankingRace" component={RankingRace} defaultProps={{content: GOLD_RESERVES_RACE}} fps={30} width={1080} height={1920}
        durationInFrames={raceLen(GOLD_RESERVES_RACE)} calculateMetadata={({props}) => ({durationInFrames: raceLen((props as {content: RaceContent}).content)})} />
      <Composition id="Short-GoldReserves" component={RankingRace} defaultProps={{content: GOLD_RESERVES_RACE}} durationInFrames={raceLen(GOLD_RESERVES_RACE)} fps={30} width={1080} height={1920} />
      <Composition id="Short-GoldReservesLight" component={RankingRace} defaultProps={{content: GOLD_RESERVES_RACE_LIGHT}} durationInFrames={raceLen(GOLD_RESERVES_RACE_LIGHT)} fps={30} width={1080} height={1920} />
      <Composition id="Short-GoldReservesLight30" component={RankingRace} defaultProps={{content: {...GOLD_RESERVES_RACE_LIGHT, seconds: 30}}} durationInFrames={raceLen({...GOLD_RESERVES_RACE_LIGHT, seconds: 30})} fps={30} width={1080} height={1920} />
      <Composition id="Short-USDebt" component={PriceEveryYear} defaultProps={{content: US_DEBT}} durationInFrames={priceLen(US_DEBT)} fps={30} width={1080} height={1920} />
      <Composition id="Short-HouseInGold" component={PriceEveryYear} defaultProps={{content: HOUSE_IN_GOLD}} durationInFrames={priceLen(HOUSE_IN_GOLD)} fps={30} width={1080} height={1920} />
      <Composition id="Short-TreasuryHolders" component={RankingRace} defaultProps={{content: TREASURY_HOLDERS_RACE}} durationInFrames={raceLen(TREASURY_HOLDERS_RACE)} fps={30} width={1080} height={1920} />
      <Composition id="Short-GoldReserves30" component={RankingRace} defaultProps={{content: {...GOLD_RESERVES_RACE, seconds: 30}}} durationInFrames={raceLen({...GOLD_RESERVES_RACE, seconds: 30})} fps={30} width={1080} height={1920} />
    </Folder>
    <Folder name="Video01-Section7">
      {S7_CLIPS.map((c) => <Composition key={c.id} id={c.id} component={withAccent('teal', c.C)} durationInFrames={c.d} fps={30} width={1920} height={1080} />)}
    </Folder>
    <Folder name="Video01-Section8">
      {S8_CLIPS.map((c) => <Composition key={c.id} id={c.id} component={withAccent('teal', c.C)} durationInFrames={c.d} fps={30} width={1920} height={1080} />)}
    </Folder>
  </>
);
