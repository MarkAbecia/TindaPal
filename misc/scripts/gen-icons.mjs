// Renders the Expo app icons from misc/logo/tindapal-icon.svg. Re-run after changing the logo:
//   cd misc/scripts && npm install --no-save --no-package-lock @resvg/resvg-js && node gen-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Resvg } from '@resvg/resvg-js';

const here = dirname(fileURLToPath(import.meta.url));
const svg = readFileSync(join(here, '../logo/tindapal-icon.svg'), 'utf8');
const out = join(here, '../../frontend/assets/images');

const variants = {
  // iOS/Android legacy: full-bleed square; the OS rounds the corners
  'icon.png': [svg.replace('rx="28"', 'rx="0"'), 1024],
  // Android adaptive foreground: art only, shrunk into the 66% safe zone (bg color is in app.config.ts)
  'adaptive-icon.png': [
    svg
      .replace(/<rect id="bg"[^>]*\/>/, '')
      .replace('<g id="art">', '<g id="art" transform="translate(24 24) scale(0.6)">'),
    1024,
  ],
  'splash-icon.png': [svg, 512],
  'favicon.png': [svg, 48],
};

for (const [name, [source, width]] of Object.entries(variants)) {
  const png = new Resvg(source, { fitTo: { mode: 'width', value: width } }).render().asPng();
  writeFileSync(join(out, name), png);
  console.log(`${name} ${width}px`);
}
