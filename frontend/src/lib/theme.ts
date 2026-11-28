import { vars } from 'nativewind';

/** The single source of theme colors (brand tokens from the TindaPal brief).
 * Text colors hold 4.5:1 on canvas, card and surface in both schemes. The brief's accent (#C77D00)
 * and danger (#E4572E) are only ~3:1 on cream, so they're for fills, icons and large headings;
 * small text uses the *Ink variants. White text sits only on brand; dark text only on accent. */
const light = {
  canvas: '#FBF6EC',
  card: '#FFFFFF',
  surface: '#FFF6E0', // Bigas Cream
  fg: '#1E2A28',
  muted: '#5A6663',
  line: '#E6DCC6',
  brand: '#0F6B5C', // Tindahan Teal: fills (white text 6.4:1) and text
  brandInk: '#0F6B5C',
  brandSoft: '#E2F0EC',
  accent: '#F5B82E', // Mangga Yellow: fills, with onAccent text
  accentInk: '#C77D00', // large text only (wordmark "Pal")
  danger: '#E4572E', // Sili Red: fills and icons
  dangerInk: '#B83A16', // small red text
  dangerSoft: '#FCE9E3',
  onBrand: '#FFFFFF',
  onAccent: '#1E2A28',
};

export type Scheme = 'light' | 'dark';
export type Palette = typeof light;

const dark: Palette = {
  canvas: '#121816',
  card: '#1B2321',
  surface: '#222B28',
  fg: '#ECE7DD',
  muted: '#A9B3AF',
  line: '#33403C',
  brand: '#13806E', // a step lighter so fills and borders stand out on dark; white text 4.9:1
  brandInk: '#5CC4AE',
  brandSoft: '#17332D',
  accent: '#F5B82E',
  accentInk: '#F5B82E',
  danger: '#E4572E',
  dangerInk: '#FF8A6B',
  dangerSoft: '#3A211B',
  onBrand: '#FFFFFF',
  onAccent: '#1E2A28',
};

export const palettes: Record<Scheme, Palette> = { light, dark };

/** The current scheme's colors, for props that can't take a class (icons, headers). Swapped in
 * place by applyScheme; the root remounts on a change so every screen reads the new values. */
export const palette: Palette = { ...light };
export const applyScheme = (scheme: Scheme) => void Object.assign(palette, palettes[scheme]);

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

const toVars = (p: Palette) =>
  vars({
    '--canvas': rgb(p.canvas),
    '--card': rgb(p.card),
    '--surface': rgb(p.surface),
    '--fg': rgb(p.fg),
    '--muted': rgb(p.muted),
    '--line': rgb(p.line),
    '--brand': rgb(p.brand),
    '--brand-ink': rgb(p.brandInk),
    '--brand-soft': rgb(p.brandSoft),
    '--accent': rgb(p.accent),
    '--accent-ink': rgb(p.accentInk),
    '--on-accent': rgb(p.onAccent),
    '--danger': rgb(p.danger),
    '--danger-ink': rgb(p.dangerInk),
    '--danger-soft': rgb(p.dangerSoft),
  });

export const themeVars: Record<Scheme, ReturnType<typeof vars>> = { light: toVars(light), dark: toVars(dark) };
