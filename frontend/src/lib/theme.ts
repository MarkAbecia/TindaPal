import { vars } from 'nativewind';

/** The single source of theme colors (brand tokens from the TindaPal brief).
 * Text colors hold 4.5:1 on canvas, card and surface. The brief's accent (#C77D00) and danger
 * (#E4572E) are only ~3:1 on cream, so they're for fills, icons and large headings; small text
 * uses the darker *Ink variants. Dark mode (Phase 4) adds a second palette here. */
export const palette = {
  canvas: '#FBF6EC',
  card: '#FFFFFF',
  surface: '#FFF6E0', // Bigas Cream
  fg: '#1E2A28',
  muted: '#5A6663',
  line: '#E6DCC6',
  brand: '#0F6B5C', // Tindahan Teal: fills (white text 6.4:1) and text
  brandInk: '#0F6B5C',
  brandSoft: '#E2F0EC',
  accent: '#F5B82E', // Mangga Yellow: fills, with fg text
  accentInk: '#C77D00', // large text only (wordmark "Pal")
  danger: '#E4572E', // Sili Red: fills and icons
  dangerInk: '#B83A16', // small red text
  dangerSoft: '#FCE9E3',
  onBrand: '#FFFFFF',
};

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

export const themeVars = vars({
  '--canvas': rgb(palette.canvas),
  '--card': rgb(palette.card),
  '--surface': rgb(palette.surface),
  '--fg': rgb(palette.fg),
  '--muted': rgb(palette.muted),
  '--line': rgb(palette.line),
  '--brand': rgb(palette.brand),
  '--brand-ink': rgb(palette.brandInk),
  '--brand-soft': rgb(palette.brandSoft),
  '--accent': rgb(palette.accent),
  '--accent-ink': rgb(palette.accentInk),
  '--danger': rgb(palette.danger),
  '--danger-ink': rgb(palette.dangerInk),
  '--danger-soft': rgb(palette.dangerSoft),
});
