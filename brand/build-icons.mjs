// Regenerates every icon from packages/shared/src/brand.ts.
// Run: node brand/build-icons.mjs   (needs Playwright's Chromium; dev-only, not a dependency)
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { mark } from '../packages/shared/src/brand.ts';

const { pin, home, homeStroke: sw, colors: c } = mark;
const homePath = (fill) => `<path d="${home}" fill="${fill}" stroke="${fill}" stroke-width="${sw}" stroke-linejoin="round"/>`;
const glyph = (pinFill, homeFill, hole = false) =>
  hole
    ? `<mask id="m"><rect width="1024" height="1024" fill="#fff"/>${homePath('#000')}</mask><path d="${pin}" fill="${pinFill}" mask="url(#m)"/>`
    : `<path d="${pin}" fill="${pinFill}"/>${homePath(homeFill)}`;
const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${inner}</svg>`;
const tile = ([top, bot], inner, rx = 0) =>
  svg(`<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bot}"/></linearGradient></defs><rect width="1024" height="1024" rx="${rx}" fill="url(#bg)"/>${inner}`);
const scaled = (s, inner) => svg(`<g transform="translate(${512 * (1 - s)} ${512 * (1 - s)}) scale(${s})">${inner}</g>`);

const files = {
  // iOS: full-bleed squares (the system rounds them); dark and tinted variants for iOS 18+
  'apps/mobile/assets/icon.png': [tile(c.tile.light, glyph(c.pin, c.home)), 1024, false],
  'apps/mobile/assets/icon-dark.png': [tile(c.tile.dark, glyph(c.pin, c.home)), 1024, true],
  'apps/mobile/assets/icon-tinted.png': [svg(glyph('#fff', '#000', true)), 1024, true],
  // Android adaptive: glyph within the 66/108 safe circle; themed (monochrome) uses a cut-out home
  'apps/mobile/assets/adaptive-foreground.png': [scaled(0.72, glyph(c.pin, c.home)), 1024, true],
  'apps/mobile/assets/adaptive-monochrome.png': [scaled(0.72, glyph('#000', '#000', true)), 1024, true],
  'apps/mobile/assets/splash-icon.png': [svg(glyph(c.onLight, c.home)), 512, true],
  'apps/mobile/assets/splash-icon-dark.png': [svg(glyph(c.onDark, c.home)), 512, true],
  'apps/mobile/assets/favicon.png': [tile(c.tile.light, glyph(c.pin, c.home), 230), 96, true],
  'apps/landing/public/apple-touch-icon.png': [tile(c.tile.light, glyph(c.pin, c.home)), 180, false],
};
const svgs = {
  'brand/zia-icon.svg': tile(c.tile.light, glyph(c.pin, c.home), 230),
  'brand/zia-icon-dark.svg': tile(c.tile.dark, glyph(c.pin, c.home), 230),
  'brand/zia-mark.svg': svg(glyph(c.onLight, c.home)),
  'brand/zia-mark-dark.svg': svg(glyph(c.onDark, c.home)),
  'apps/landing/public/favicon.svg': tile(c.tile.light, glyph(c.pin, c.home), 230),
};
for (const [f, s] of Object.entries(svgs)) writeFileSync(f, s + '\n');

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [f, [s, size, alpha]] of Object.entries(files)) {
  mkdirSync(f.slice(0, f.lastIndexOf('/')), { recursive: true });
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:${alpha ? 'transparent' : '#fff'}}svg{display:block;width:${size}px;height:${size}px}</style>${s}`);
  await page.screenshot({ path: f, omitBackground: alpha });
}
await browser.close();
console.log('icons written:', Object.keys(files).length + Object.keys(svgs).length);
