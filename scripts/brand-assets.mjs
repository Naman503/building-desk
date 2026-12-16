// Builds every logo, icon and splash image from one drawing of the Building Desk mark:
// an isometric block with one lit window ("someone is on it").
// Run: pnpm brand   (writes into assets/brand, apps/portal/public and apps/mobile/assets)
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// sharp is a dependency of the API; borrow it rather than adding it to the root.
const sharp = createRequire(join(root, 'apps/api/package.json'))('sharp');

// Faces of the block in a 48×48 box. A point on the left face is P(u, v): u runs left to right
// across the face, v top to bottom. The right face mirrors it.
const left = (u, v) => [5 + 19 * u, 13.5 + 10.5 * u + 21 * v];
const right = (u, v) => [24 + 19 * u, 24 - 10.5 * u + 21 * v];
const quad = (f, u0, u1, v0, v1) =>
  [f(u0, v0), f(u1, v0), f(u1, v1), f(u0, v1)]
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ');

const COLS = [
  [0.18, 0.42],
  [0.58, 0.82],
];
const ROWS = [
  [0.14, 0.32],
  [0.42, 0.6],
  [0.7, 0.88],
];

/** The mark as SVG elements. `c` holds the face, window and lit-window colours. */
function mark(c) {
  const windows = (face, fill, opacity, litAt) =>
    ROWS.flatMap(([v0, v1], r) =>
      COLS.map(([u0, u1], col) => {
        const lit = litAt && litAt[0] === r && litAt[1] === col;
        return `<polygon points="${quad(face, u0, u1, v0, v1)}" fill="${lit ? c.lit : fill}" fill-opacity="${lit ? 1 : opacity}"/>`;
      }),
    ).join('');
  return [
    `<polygon points="24,3 43,13.5 24,24 5,13.5" fill="${c.top}"/>`,
    `<polygon points="5,13.5 24,24 24,45 5,34.5" fill="${c.left}"/>`,
    `<polygon points="24,24 43,13.5 43,34.5 24,45" fill="${c.right}"/>`,
    windows(left, c.window, c.windowLeft, [1, 1]),
    windows(right, c.window, c.windowRight, null),
  ].join('');
}

const LIGHT = {
  top: '#5A76FF',
  left: '#1F4BFF',
  right: '#16259A',
  window: '#FFFFFF',
  windowLeft: 0.34,
  windowRight: 0.22,
  lit: '#FF6A3D',
};
const DARK = { ...LIGHT, top: '#A9B9FF', left: '#6D8BFF', right: '#3A5BFF', lit: '#FF7A50' };
/** On the cobalt app icon the block turns white, so the lit window stands out. */
const ON_BRAND = {
  top: '#FFFFFF',
  left: '#DCE3FF',
  right: '#A8B8FF',
  window: '#1535C9',
  windowLeft: 0.28,
  windowRight: 0.3,
  lit: '#FF6A3D',
};

const svg = (size, body, viewBox = '0 0 48 48') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}" role="img" aria-label="Building Desk"><title>Building Desk</title>${body}</svg>\n`;

const brandBackground = `<defs><radialGradient id="bg" cx="0.3" cy="0.1" r="1.1"><stop offset="0" stop-color="#4A68FF"/><stop offset="0.55" stop-color="#1F3BD6"/><stop offset="1" stop-color="#0E1C80"/></radialGradient></defs><rect width="48" height="48" fill="url(#bg)"/>`;

/** The mark scaled around the centre, so icons keep a safe margin. */
const centred = (c, scale) =>
  `<g transform="translate(24 24) scale(${scale}) translate(-24 -24)">${mark(c)}</g>`;

const files = {
  'assets/brand/mark.svg': svg(48, mark(LIGHT)),
  'assets/brand/mark-dark.svg': svg(48, mark(DARK)),
  'assets/brand/app-icon.svg': svg(1024, brandBackground + centred(ON_BRAND, 0.62)),
  'apps/portal/public/favicon.svg': svg(
    48,
    `<style>@media (prefers-color-scheme: dark){.l{display:none}}@media (prefers-color-scheme: light){.d{display:none}}</style><g class="l">${mark(LIGHT)}</g><g class="d">${mark(DARK)}</g>`,
  ),
};

const pngs = [
  // iOS app icon: full bleed, iOS rounds the corners.
  ['apps/mobile/assets/icon.png', 1024, brandBackground + centred(ON_BRAND, 0.62)],
  // Android adaptive icon: the system crops to a circle or squircle inside the middle 66%.
  ['apps/mobile/assets/android-icon-foreground.png', 1024, centred(ON_BRAND, 0.46)],
  ['apps/mobile/assets/android-icon-background.png', 1024, brandBackground],
  [
    'apps/mobile/assets/android-icon-monochrome.png',
    1024,
    centred(
      { ...ON_BRAND, top: '#fff', left: '#fff', right: '#fff', window: '#000', lit: '#000' },
      0.46,
    ),
  ],
  // Splash: the mark alone; the background colour comes from app.json.
  ['apps/mobile/assets/splash-icon.png', 512, centred(ON_BRAND, 0.9)],
  ['apps/mobile/assets/favicon.png', 96, mark(LIGHT)],
  ['apps/portal/public/apple-touch-icon.png', 180, brandBackground + centred(ON_BRAND, 0.62)],
];

for (const [path, content] of Object.entries(files)) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}
for (const [path, size, body] of pngs) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  await sharp(Buffer.from(svg(size, body)))
    .png()
    .toFile(join(root, path));
}
process.stdout.write(`Wrote ${Object.keys(files).length} SVGs and ${pngs.length} PNGs.\n`);
