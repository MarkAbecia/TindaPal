/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      // Colors are CSS variables from src/lib/theme.ts (one meaning per color, see CLAUDE.md)
      colors: {
        canvas: token('canvas'),
        card: token('card'),
        surface: token('surface'),
        fg: token('fg'),
        muted: token('muted'),
        line: token('line'),
        brand: { DEFAULT: token('brand'), ink: token('brand-ink'), soft: token('brand-soft') },
        accent: { DEFAULT: token('accent'), ink: token('accent-ink'), on: token('on-accent') },
        danger: { DEFAULT: token('danger'), ink: token('danger-ink'), soft: token('danger-soft') },
      },
      // React Native needs one family per weight
      fontFamily: {
        heading: ['Baloo2_800ExtraBold'],
        body: ['Inter_400Regular'],
        semibold: ['Inter_600SemiBold'],
        bold: ['Inter_700Bold'],
      },
    },
  },
  plugins: [],
};
