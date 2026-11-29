// Line icons (Lucide, ISC licence) styled to the system: 68 px box, 4 px stroke, round caps.
import React from 'react';
import * as L from 'lucide-react';
export type IconName = 'PiggyBank' | 'HardHat' | 'Armchair' | 'Landmark' | 'Wheat' | 'House' | 'Car' | 'ShoppingCart' | 'Fuel' | 'ScrollText' |
  'HandCoins' | 'User' | 'Briefcase' | 'Ruler' | 'Tag' | 'Building2' | 'Coins' | 'Banknote' | 'Factory' | 'Package' | 'HeartPulse' |
  'Check' | 'X' | 'ArrowUp' | 'Gauge' | 'Wallet' | 'Glasses' |
  'ShoppingBasket' | 'Search' | 'FlaskConical' | 'Users' | 'Key' | 'Scale' | 'Equal' | 'TrendingDown' | 'TrendingUp' | 'ScanSearch' | 'Film' | 'Image' | 'Pointer' | 'User' | 'Lock' | 'ArrowRight' | 'BookOpen';
export const Icon: React.FC<{name: IconName; size?: number; color?: string; stroke?: number; style?: React.CSSProperties}> = ({name, size = 68, color = '#ECE9E6', stroke = 4, style}) => {
  const C = (L as unknown as Record<string, React.FC<any>>)[name];
  return <C size={size} color={color} strokeWidth={(stroke * 24) / size} absoluteStrokeWidth={false} style={style} />;
};
