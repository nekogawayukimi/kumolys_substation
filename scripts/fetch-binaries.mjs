#!/usr/bin/env node
/**
 * Programmes livrés avec l'app, rangés dans vendor/bin/<système>-<processeur>/ (copiés par
 * electron-builder dans resources/bin/) :
 *
 * - FFmpeg et ffprobe, version **LGPL** (aucun encodeur GPL : pas de libx264/libx265), builds
 *   de BtbN/FFmpeg-Builds pour Windows et Linux, vérifiés par leur somme SHA-256 publiée ;
 *   pour macOS, aucun build LGPL n'est publié : `scripts/build-ffmpeg-macos.sh` le compile.
 * - whisper.cpp (MIT) : compilé par `scripts/build-whisper.sh`, une variante par
 *   accélération (whisper/<cpu|cuda|vulkan|metal>/whisper-cli).
 *
 * Usage : node scripts/fetch-binaries.mjs [linux-x64|linux-arm64|win32-x64|win32-arm64]…
 * (par défaut : le système courant).
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const RELEASE = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest';
/** Branche de FFmpeg (BtbN publie « n<version>-latest »). */
const FFMPEG_BRANCH = process.env.FFMPEG_BRANCH ?? '9.1';
const TARGETS = {
  'linux-x64': { name: 'linux64', ext: 'tar.xz', exe: '' },
  'linux-arm64': { name: 'linuxarm64', ext: 'tar.xz', exe: '' },
  'win32-x64': { name: 'win64', ext: 'zip', exe: '.exe' },
  'win32-arm64': { name: 'winarm64', ext: 'zip', exe: '.exe' },
};

const root = path.resolve(import.meta.dirname, '..');
const wanted = process.argv.slice(2);
const targets = wanted.length ? wanted : [`${process.platform}-${process.arch}`];

async function download(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function findFile(dir, name) {
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true }))
    if (entry.isFile() && entry.name === name) return path.join(entry.parentPath, entry.name);
  return null;
}

const sums = (await download(`${RELEASE}/checksums.sha256`)).toString('utf8');

for (const target of targets) {
  const t = TARGETS[target];
  if (!t) {
    console.error(`${target} : pas de build LGPL publié (macOS : scripts/build-ffmpeg-macos.sh).`);
    process.exitCode = 1;
    continue;
  }
  const file = `ffmpeg-n${FFMPEG_BRANCH}-latest-${t.name}-lgpl-${FFMPEG_BRANCH}.${t.ext}`;
  const line = sums
    .split('\n')
    .find((l) => l.trim().endsWith(` ${file}`) || l.trim().endsWith(`*${file}`));
  if (!line)
    throw new Error(`${file} absent de checksums.sha256 (FFMPEG_BRANCH=${FFMPEG_BRANCH} ?)`);
  const expected = line.trim().split(/\s+/)[0];
  console.log(`Téléchargement de ${file}…`);
  const data = await download(`${RELEASE}/${file}`);
  const actual = createHash('sha256').update(data).digest('hex');
  if (actual !== expected) throw new Error(`${file} : somme SHA-256 différente, refusé.`);

  const work = mkdtempSync(path.join(tmpdir(), 'kumolys-ffmpeg-'));
  try {
    const archive = path.join(work, file);
    writeFileSync(archive, data);
    const out = path.join(work, 'x');
    mkdirSync(out);
    if (t.ext === 'zip') unzip(archive, out);
    else execFileSync('tar', ['-xJf', archive, '-C', out]);
    const dest = path.join(root, 'vendor', 'bin', target);
    mkdirSync(dest, { recursive: true });
    for (const prog of ['ffmpeg', 'ffprobe']) {
      const src = findFile(out, `${prog}${t.exe}`);
      if (!src) throw new Error(`${prog} introuvable dans ${file}`);
      copyFileSync(src, path.join(dest, `${prog}${t.exe}`));
      chmodSync(path.join(dest, `${prog}${t.exe}`), 0o755);
    }
    const licence = findFile(out, 'LICENSE.txt');
    if (licence) copyFileSync(licence, path.join(dest, 'FFMPEG-LICENSE.txt'));
    writeFileSync(path.join(dest, 'FFMPEG-SOURCE.txt'), `${RELEASE}/${file}\nsha256 ${actual}\n`);
    console.log(`→ vendor/bin/${target}/ (ffmpeg, ffprobe)`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Archive .zip : unzip, sinon (machines Windows de GitHub Actions sans unzip depuis
 * l'image du 7 décembre 2026) le tar de Windows (bsdtar, lit les .zip, présent depuis
 * Windows 10 1803). Pas Expand-Archive : lancé depuis l'étape pwsh, Windows PowerShell
 * hérite du PSModulePath de PowerShell 7 et charge son module Archive, incompatible
 * (« Cannot find an overload for "ExtractToDirectory" », 11/12/2026).
 */
function unzip(archive, out) {
  try {
    execFileSync('unzip', ['-q', archive, '-d', out]);
  } catch (err) {
    if (err?.code !== 'ENOENT' || process.platform !== 'win32') throw err;
    const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    execFileSync(tar, ['-xf', archive, '-C', out]);
  }
}
