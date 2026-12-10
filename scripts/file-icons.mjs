#!/usr/bin/env node
/**
 * Icônes des fichiers de sous-titres (piste A validée par Yukimi le 2026-12-08) : depuis
 * build/file-icons/<ext>.svg, produit build/<ext>.icns (macOS), build/<ext>.ico (Windows) et
 * build/mime-icons/hicolor/<taille>/mimetypes/<type>.png (Linux).
 *
 *   node scripts/file-icons.mjs   (Playwright et Chromium requis)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(import.meta.dirname, '..');
const BUILD = path.join(ROOT, 'build');
/** Extension → types MIME de Linux (shared-mime-info) affichés avec cette icône. */
const ICONS = {
  ass: ['text/x-ssa'],
  srt: ['application/x-subrip'],
  vtt: ['text/vtt'],
  ttml: ['application/ttml+xml'],
};
const SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

/** ICO : images PNG (Windows Vista et suivants). */
function ico(images) {
  const list = images.filter((i) => i.size <= 256);
  const head = Buffer.alloc(6 + 16 * list.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(list.length, 4);
  let offset = head.length;
  list.forEach((img, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(img.size === 256 ? 0 : img.size, e);
    head.writeUInt8(img.size === 256 ? 0 : img.size, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(img.png.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += img.png.length;
  });
  return Buffer.concat([head, ...list.map((i) => i.png)]);
}

/** ICNS : entrées PNG (icp4 16, icp5 32, icp6 64, ic07 128, ic08 256, ic09 512, ic10 1024). */
function icns(images) {
  const TYPES = {
    16: 'icp4',
    32: 'icp5',
    64: 'icp6',
    128: 'ic07',
    256: 'ic08',
    512: 'ic09',
    1024: 'ic10',
  };
  const chunks = images
    .filter((i) => TYPES[i.size])
    .map((i) => {
      const h = Buffer.alloc(8);
      h.write(TYPES[i.size], 0, 'ascii');
      h.writeUInt32BE(8 + i.png.length, 4);
      return Buffer.concat([h, i.png]);
    });
  const body = Buffer.concat(chunks);
  const h = Buffer.alloc(8);
  h.write('icns', 0, 'ascii');
  h.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([h, body]);
}

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [ext, mimes] of Object.entries(ICONS)) {
  const svg = readFileSync(path.join(BUILD, 'file-icons', `${ext}.svg`), 'utf8');
  const images = [];
  for (const size of SIZES) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
    );
    const png = await page.screenshot({
      omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size },
    });
    images.push({ size, png });
  }
  writeFileSync(path.join(BUILD, `${ext}.icns`), icns(images));
  writeFileSync(path.join(BUILD, `${ext}.ico`), ico(images));
  for (const { size, png } of images.filter((i) => i.size <= 512)) {
    const dir = path.join(BUILD, 'mime-icons', 'hicolor', `${size}x${size}`, 'mimetypes');
    mkdirSync(dir, { recursive: true });
    for (const mime of mimes) writeFileSync(path.join(dir, `${mime.replace('/', '-')}.png`), png);
  }
  console.log(`→ ${ext} (.icns, .ico, ${mimes.join(', ')})`);
}
await browser.close();
