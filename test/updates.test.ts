import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  installKind,
  macBundle,
  macSwapScript,
  nsisElevatedArgs,
} from '../src/main/updates/install';
import {
  compareVersions,
  keyFingerprint,
  pickFile,
  publicKeyFromRaw,
  UPDATE_PUBLIC_KEY,
  UpdateSignatureError,
  verifyFile,
  verifyManifest,
  type UpdateFile,
  type UpdateManifest,
} from '../src/main/updates/manifest';
import { RELEASES, Updater } from '../src/main/updates/updater';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const other = generateKeyPairSync('ed25519');
const payload = Buffer.from('installateur de la 1.1.1');
const sha512 = createHash('sha512').update(payload).digest('base64');

function manifest(over: Partial<UpdateManifest> = {}): UpdateManifest {
  return {
    product: 'kumolys-substation',
    version: '1.1.1',
    date: '2026-12-08T10:00:00Z',
    notes: { fr: 'Forme d’onde plus rapide' },
    files: [
      {
        name: 'Kumolys-Substation-1.1.1-linux-x64.AppImage',
        platform: 'linux',
        arch: 'x64',
        kind: 'appimage',
        size: payload.length,
        sha512,
      },
      {
        name: 'Kumolys-Substation-1.1.1-mac-arm64.zip',
        platform: 'darwin',
        arch: 'arm64',
        kind: 'mac-zip',
        size: payload.length,
        sha512,
      },
    ],
    ...over,
  };
}
function signed(m: unknown, key = privateKey) {
  const bytes = Buffer.from(JSON.stringify(m));
  return { bytes, sig: sign(null, bytes, key).toString('base64') };
}

describe('latest.json signé', () => {
  it('accepte une liste signée par la bonne clé', () => {
    const { bytes, sig } = signed(manifest());
    expect(verifyManifest(bytes, sig, publicKey).version).toBe('1.1.1');
  });
  it('refuse une autre clé, une liste modifiée ou une signature absente', () => {
    const { bytes, sig } = signed(manifest(), other.privateKey);
    expect(() => verifyManifest(bytes, sig, publicKey)).toThrow(UpdateSignatureError);
    const good = signed(manifest());
    const tampered = Buffer.from(good.bytes.toString().replace('1.1.1', '9.9.9'));
    expect(() => verifyManifest(tampered, good.sig, publicKey)).toThrow(UpdateSignatureError);
    expect(() => verifyManifest(good.bytes, '', publicKey)).toThrow(UpdateSignatureError);
  });
  it('refuse un autre produit ou un nom de fichier avec un chemin', () => {
    const a = signed(manifest({ product: 'autre' as 'kumolys-substation' }));
    expect(() => verifyManifest(a.bytes, a.sig, publicKey)).toThrow(/incomplet/);
    const files = manifest().files.map((f) => ({ ...f, name: '../../evil.AppImage' }));
    const b = signed(manifest({ files }));
    expect(() => verifyManifest(b.bytes, b.sig, publicKey)).toThrow(/incomplet/);
  });
  it('la clé publique embarquée est une clé Ed25519 valide', () => {
    expect(publicKeyFromRaw(UPDATE_PUBLIC_KEY).asymmetricKeyType).toBe('ed25519');
    expect(keyFingerprint()).toMatch(/^ed25519:.{4}….{4}$/);
  });
});

describe('choix et vérification du fichier', () => {
  it('compare les versions', () => {
    expect(compareVersions('1.1.1', '1.1.0')).toBeGreaterThan(0);
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.1.0', '1.1.0')).toBe(0);
  });
  it('prend le zip sous macOS et le format installé sous Linux', () => {
    expect(pickFile(manifest(), 'darwin', 'arm64')?.kind).toBe('mac-zip');
    expect(pickFile(manifest(), 'linux', 'x64')?.kind).toBe('appimage');
    expect(pickFile(manifest(), 'linux', 'x64', 'deb')).toBeUndefined();
    expect(pickFile(manifest(), 'win32', 'x64')).toBeUndefined();
  });
  it('vérifie taille et SHA-512', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ks-up-'));
    const f = path.join(dir, 'a');
    await writeFile(f, payload);
    const entry = manifest().files[0] as UpdateFile;
    await expect(verifyFile(f, entry)).resolves.toBeUndefined();
    await writeFile(f, Buffer.from('installateur de la 1.1.X'));
    await expect(verifyFile(f, entry)).rejects.toThrow(UpdateSignatureError);
  });
});

function fakeFetch(files: Record<string, Uint8Array>): typeof fetch {
  return (async (url: string) => {
    const body = files[url];
    if (!body) return new Response('absent', { status: 404 });
    return new Response(body);
  }) as unknown as typeof fetch;
}

async function updater(fileBody: Uint8Array = payload, version = '1.1.0') {
  const dir = await mkdtemp(path.join(tmpdir(), 'ks-up-'));
  const { bytes, sig } = signed(manifest());
  const installed: string[] = [];
  const u = new Updater({
    fetch: fakeFetch({
      [`${RELEASES}/latest/download/latest.json`]: bytes,
      [`${RELEASES}/latest/download/latest.json.sig`]: Buffer.from(sig),
      [`${RELEASES}/download/v1.1.1/Kumolys-Substation-1.1.1-linux-x64.AppImage`]: fileBody,
    }),
    version,
    platform: 'linux',
    arch: 'x64',
    linuxKind: 'appimage',
    dir,
    publicKey,
    install: async (file) => {
      installed.push(await readFile(file, 'utf8'));
    },
    now: () => 1_000_000,
  });
  await u.load();
  return { u, installed, dir };
}

describe('Updater', () => {
  it('trouve, télécharge, vérifie puis installe', async () => {
    const { u, installed } = await updater();
    expect((await u.check()).status).toBe('available');
    expect((await u.download()).status).toBe('ready');
    await u.install();
    expect(installed).toEqual([payload.toString()]);
    expect(u.prefs.lastCheck).toBe(1_000_000);
  });
  it('à jour si la version publiée n’est pas plus récente', async () => {
    const { u } = await updater(payload, '1.1.1');
    expect((await u.check()).status).toBe('current');
  });
  it('« Ignorer cette version » : plus proposée sauf recherche manuelle', async () => {
    const { u } = await updater();
    await u.check();
    await u.skip('1.1.1');
    expect((await u.check()).status).toBe('current');
    expect((await u.check(true)).status).toBe('available');
  });
  it('refuse un fichier modifié en chemin et ne l’installe pas', async () => {
    const { u, installed } = await updater(Buffer.from('installateur de la 1.1.X'));
    await u.check();
    const s = await u.download();
    expect(s).toMatchObject({ status: 'rejected', step: 'file' });
    await u.install();
    expect(installed).toEqual([]);
  });
  it('refuse une liste signée par une autre clé', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ks-up-'));
    const { bytes, sig } = signed(manifest(), other.privateKey);
    const u = new Updater({
      fetch: fakeFetch({
        [`${RELEASES}/latest/download/latest.json`]: bytes,
        [`${RELEASES}/latest/download/latest.json.sig`]: Buffer.from(sig),
      }),
      version: '1.1.0',
      platform: 'linux',
      arch: 'x64',
      dir,
      publicKey,
      install: async () => {},
    });
    expect(await u.check()).toMatchObject({ status: 'rejected', step: 'manifest' });
  });
  it('recherche due au démarrage puis toutes les 24 h, sauf si désactivée', async () => {
    const { u } = await updater();
    expect(u.due()).toBe(true);
    await u.check();
    expect(u.due()).toBe(false);
    await u.setPrefs({ lastCheck: 1_000_000 - 86_400_000 });
    expect(u.due()).toBe(true);
    await u.setPrefs({ auto: false });
    expect(u.due()).toBe(false);
  });
});

describe('installation', () => {
  it('reconnaît le format installé', () => {
    expect(installKind('darwin', {})).toBe('dmg');
    expect(installKind('win32', {})).toBe('nsis');
    expect(installKind('linux', { APPIMAGE: '/x' })).toBe('appimage');
    expect(installKind('linux', {}, () => true)).toBe('deb');
    expect(installKind('linux', {}, () => false)).toBe('rpm');
  });
  it('script macOS : chemins protégés et relance', () => {
    const exe = '/Applications/Kumolys Substation.app/Contents/MacOS/Kumolys Substation';
    expect(macBundle(exe)).toBe('/Applications/Kumolys Substation.app');
    const s = macSwapScript(42, "/tmp/l'a/u.zip", '/Applications/Kumolys Substation.app');
    expect(s).toContain("'/tmp/l'\\''a/u.zip'");
    expect(s).toContain("/usr/bin/open '/Applications/Kumolys Substation.app'");
    expect(s).toContain('kill -0 42');
  });
});

describe('scripts/update-manifest.mjs', () => {
  it('refuse une clé privée qui ne correspond pas à la clé embarquée', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ks-rel-'));
    const pkg = JSON.parse(await readFile('package.json', 'utf8')) as { version: string };
    await writeFile(
      path.join(dir, `Kumolys-Substation-${pkg.version}-linux-x64.AppImage`),
      payload,
    );
    await writeFile(path.join(dir, 'notes.md'), 'Notes');
    const pem = other.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    expect(() =>
      execFileSync('node', ['scripts/update-manifest.mjs', dir, path.join(dir, 'notes.md')], {
        env: { ...process.env, KUMOLYS_UPDATE_KEY: pem },
        stdio: 'pipe',
      }),
    ).toThrow(/ne correspond pas/);
  });

  it('reconnaît les installateurs de Kumolys SubLime', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ks-rel-'));
    const pkg = JSON.parse(await readFile('package.json', 'utf8')) as { version: string };
    await writeFile(path.join(dir, `Kumolys-SubLime-${pkg.version}-mac-arm64.dmg`), payload);
    await writeFile(path.join(dir, 'notes.md'), 'Notes');
    const pem = other.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    // Installateur reconnu : l'échec vient de la clé, pas de « Aucun installateur ».
    expect(() =>
      execFileSync('node', ['scripts/update-manifest.mjs', dir, path.join(dir, 'notes.md')], {
        env: { ...process.env, KUMOLYS_UPDATE_KEY: pem },
        stdio: 'pipe',
      }),
    ).toThrow(/ne correspond pas/);
  });
});

describe('mise à jour Windows en administrateur', () => {
  it('lance l’installateur par Start-Process -Verb RunAs, chemin protégé', () => {
    const args = nsisElevatedArgs("C:\\Users\\d'Arc\\AppData\\Kumolys-Substation-1.1.1.exe", true);
    expect(args.slice(0, 5)).toEqual([
      '-NoProfile',
      '-NonInteractive',
      '-WindowStyle',
      'Hidden',
      '-EncodedCommand',
    ]);
    const command = Buffer.from(args[5]!, 'base64').toString('utf16le');
    expect(command).toBe(
      "Start-Process -FilePath 'C:\\Users\\d''Arc\\AppData\\Kumolys-Substation-1.1.1.exe' " +
        "-ArgumentList @('/S','--updated','--force-run') -Verb RunAs",
    );
    expect(Buffer.from(nsisElevatedArgs('a.exe', false)[5]!, 'base64').toString('utf16le')).toBe(
      "Start-Process -FilePath 'a.exe' -ArgumentList @('/S','--updated') -Verb RunAs",
    );
  });
});
