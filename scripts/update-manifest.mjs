#!/usr/bin/env node
/**
 * Prépare latest.json et sa signature Ed25519 pour une version (cahier des charges,
 * « Installateurs et mises à jour »). Utilisé par .github/workflows/release.yml.
 *
 *   KUMOLYS_UPDATE_KEY="$(cat update-key.pem)" \
 *     node scripts/update-manifest.mjs <dossier des installateurs> <notes.md> [notes.en.md]
 *
 * La clé privée n'est lue que dans la variable d'environnement, jamais écrite sur le disque.
 */
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isSublime } from './edition.mjs';

const root = path.resolve(import.meta.dirname, '..');
const [dir, notesFr, notesEn] = process.argv.slice(2);
if (!dir || !notesFr) {
  console.error('usage : update-manifest.mjs <dossier> <notes.md> [notes.en.md]');
  process.exit(2);
}
const pem = process.env.KUMOLYS_UPDATE_KEY;
if (!pem) {
  console.error('KUMOLYS_UPDATE_KEY manquant (clé privée Ed25519, PEM PKCS#8)');
  process.exit(2);
}
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

/**
 * Kumolys-Substation-1.1.0-mac-arm64.zip (ou Kumolys-SubLime-…, l'édition SubLime) →
 * { platform, arch, kind }.
 */
export function classify(name) {
  const m =
    /^Kumolys-(?:Substation|SubLime)-(\d+\.\d+\.\d+)-(mac|win|linux)-(x64|arm64|x86_64|amd64|aarch64)\.(dmg|zip|exe|AppImage|deb|rpm)$/.exec(
      name,
    );
  if (!m) return undefined;
  // Linux nomme les architectures à sa façon (x86_64, amd64, aarch64).
  const arch = { x64: 'x64', x86_64: 'x64', amd64: 'x64', arm64: 'arm64', aarch64: 'arm64' }[m[3]];
  const platform = { mac: 'darwin', win: 'win32', linux: 'linux' }[m[2]];
  const kind = {
    dmg: 'dmg',
    zip: 'mac-zip',
    exe: 'nsis',
    AppImage: 'appimage',
    deb: 'deb',
    rpm: 'rpm',
  }[m[4]];
  if (kind === 'mac-zip' && platform !== 'darwin') return undefined;
  return { version: m[1], platform, arch, kind };
}

const files = [];
for (const name of readdirSync(dir).sort()) {
  const c = classify(name);
  if (!c) continue;
  if (c.version !== version) throw new Error(`${name} : version différente de ${version}`);
  const full = path.join(dir, name);
  const bytes = readFileSync(full);
  files.push({
    name,
    platform: c.platform,
    arch: c.arch,
    kind: c.kind,
    size: statSync(full).size,
    sha512: createHash('sha512').update(bytes).digest('base64'),
  });
}
if (!files.length) throw new Error(`Aucun installateur dans ${dir}`);

const notes = { fr: readFileSync(notesFr, 'utf8').trim() };
if (notesEn) notes.en = readFileSync(notesEn, 'utf8').trim();
const manifest = {
  product: isSublime() ? 'kumolys-sublime' : 'kumolys-substation',
  version,
  date: new Date().toISOString(),
  notes,
  files,
};
const bytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
const key = createPrivateKey(pem);
const signature = sign(null, bytes, key);

// Garde-fou : la clé privée doit correspondre à la clé publique embarquée dans l'app.
// Deux clés (SubLime puis Substation, comme dans manifest.ts), choisies selon l’édition.
const [sublimeKey, substationKey] = [
  ...readFileSync(path.join(root, 'src/main/updates/manifest.ts'), 'utf8')
    .split('UPDATE_PUBLIC_KEY = SUBLIME')[1]
    .matchAll(/'([A-Za-z0-9+/=]{44})'/g),
].map((m) => m[1]);
const embedded = isSublime() ? sublimeKey : substationKey;
const raw = createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-32);
if (raw.toString('base64') !== embedded || !verify(null, bytes, createPublicKey(key), signature))
  throw new Error('La clé privée ne correspond pas à UPDATE_PUBLIC_KEY');

writeFileSync(path.join(dir, 'latest.json'), bytes);
writeFileSync(path.join(dir, 'latest.json.sig'), `${signature.toString('base64')}\n`);
console.log(`latest.json signé : ${version}, ${files.length} fichiers`);
