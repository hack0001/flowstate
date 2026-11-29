// Asset catalogue: one still showing every reusable SIGNATURE prop. Render: npx remotion still AssetCatalogue previews/asset-catalogue.png
import React from 'react';
import {AbsoluteFill} from 'remotion';
import {SIG} from '../system/tokens';
import {F} from '../system/fonts';
import {Banknote, VaultDoor} from '../sig';
import {ValueBar, PriceTag, Gauge, Ruler, IOUCard, PersonCard, ItemTile, CheckRow, ChocolateBar, SnackBag, Bottle} from './props';
const L: React.FC<{x: number; y: number; t: string}> = ({x, y, t}) => <div style={{position: 'absolute', left: x - 200, width: 400, top: y, textAlign: 'center', fontFamily: F.inter, fontSize: 18, letterSpacing: '0.12em', color: SIG.textSecondary}}>{t}</div>;
export const Catalogue: React.FC = () => (
  <AbsoluteFill style={{background: SIG.bg}}>
    <Banknote x={230} y={150} w={300} denom="$1" /><L x={230} y={240} t="Banknote" />
    <Banknote x={580} y={150} w={300} denom="$35" hl={1} tint={1} /><L x={580} y={240} t="Banknote hl" />
    <VaultDoor x={950} y={170} d={230} glow={1} /><L x={950} y={300} t="VaultDoor" />
    <IOUCard x={1420} y={170} w={380} amount="$1,000" title="GOVERNMENT IOU" /><L x={1420} y={300} t="IOUCard" />
    <Gauge x={230} y={470} d={240} value={0.2} readout="2.0%" /><L x={230} y={600} t="Gauge" />
    <PriceTag x={580} y={430} value="$110" up={1} /><PriceTag x={580} y={530} value="−50%" hl={1} rot={-10} /><L x={580} y={600} t="PriceTag" />
    <PersonCard x={960} y={460} icon="PiggyBank" label="Savers" value={0.6} barColor={SIG.loss} /><L x={960} y={570} t="PersonCard" />
    <ItemTile x={1330} y={460} icon="House" /><ItemTile x={1600} y={460} icon="Wheat" hl={1} /><L x={1465} y={570} t="ItemTile" />
    <Ruler x={120} y={740} w={760} /><Ruler x={120} y={850} w={760} scale={0.7} hl={1} /><L x={500} y={900} t="Ruler (scale 1.0 / 0.7)" />
    <CheckRow x={1330} y={720} w={640} label="How" done={1} /><CheckRow x={1330} y={840} w={640} label="Why?" hl={1} done={1} badge="question" /><L x={1330} y={900} t="CheckRow" />
    <ValueBar x={1030} y={980} w={600} value={0.5} ghost={1} /><L x={1330} y={1004} t="ValueBar (ghost)" />
  </AbsoluteFill>
);

export const Catalogue2: React.FC = () => (
  <AbsoluteFill style={{background: SIG.bg}}>
    <ChocolateBar x={360} y={420} missing={2} gone={1} /><L x={360} y={620} t="ChocolateBar (missing 2)" />
    <SnackBag x={860} y={420} fill={0.5} hl={1} /><L x={860} y={640} t="SnackBag (fill 0.5)" />
    <Bottle x={1260} y={430} fill={0.82} label="28 oz" hl={1} /><L x={1260} y={660} t="Bottle" />
    <Gauge x={1620} y={420} d={260} value={0.78} readout="High" /><L x={1620} y={600} t="Gauge (text readout)" />
  </AbsoluteFill>
);
