// Local font loading (no network needed at render time). Files live in public/fonts (copied from @fontsource).
import {loadFont} from '@remotion/fonts';
import {staticFile} from 'remotion';

const FACES: [family: string, file: string, weight: string, style: 'normal' | 'italic'][] = [
  ['Inter', 'inter', '200', 'normal'], ['Inter', 'inter', '300', 'normal'], ['Inter', 'inter', '400', 'normal'],
  ['Inter', 'inter', '600', 'normal'], ['Inter', 'inter', '700', 'normal'], ['Inter', 'inter', '800', 'normal'], ['Inter', 'inter', '900', 'normal'], ['Inter', 'inter', '800', 'italic'], ['Inter', 'inter', '900', 'italic'],
  ['Inter Tight', 'inter-tight', '800', 'normal'],
  ['IBM Plex Mono', 'ibm-plex-mono', '400', 'normal'], ['IBM Plex Mono', 'ibm-plex-mono', '500', 'normal'],
  ['IBM Plex Mono', 'ibm-plex-mono', '600', 'normal'], ['IBM Plex Mono', 'ibm-plex-mono', '700', 'normal'],
  ['Cormorant Garamond', 'cormorant-garamond', '600', 'normal'],
  ['Anton', 'anton', '400', 'normal'],
  ['Playfair Display', 'playfair-display', '400', 'italic'], ['Playfair Display', 'playfair-display', '800', 'italic'],
  ['Courier Prime', 'courier-prime', '400', 'normal'], ['Courier Prime', 'courier-prime', '700', 'normal'],
  ['Special Elite', 'special-elite', '400', 'normal'],
];
for (const [family, file, weight, style] of FACES) {
  loadFont({family, url: staticFile(`motion/fonts/${file}-latin-${weight}-${style}.woff2`), weight, style});
}
export const F = {
  inter: 'Inter', interTight: 'Inter Tight', plex: 'IBM Plex Mono', cormorant: 'Cormorant Garamond',
  anton: 'Anton', playfair: 'Playfair Display', courier: 'Courier Prime', elite: 'Special Elite',
};
