import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { SUBLIME } from '../../shared/edition';

/**
 * Mises à jour signées (cahier des charges, « Installateurs et mises à jour ») : chaque version
 * publie sur GitHub Releases un `latest.json` et sa signature Ed25519 `latest.json.sig`. La
 * signature porte sur les octets exacts du fichier ; la liste donne l'empreinte SHA-512 de
 * chaque installateur. L'app refuse tout ce qui n'est pas signé par la clé ci-dessous.
 */

/**
 * Clé publique Ed25519 de Kumolys (32 octets, base64). La clé privée n'est pas dans le dépôt.
 * Kumolys SubLime a sa propre clé : il n'accepte jamais une version de Substation, et l'inverse.
 */
export const UPDATE_PUBLIC_KEY = SUBLIME
  ? 'KgdbjJolG4pTSnCyvVkJ6I0Ak2vDTyJkWrWK/XlryL0='
  : 'sOYYcx3Y4gQN30C2lo+e6xpH09bR+o8c85Y3grdbyck=';

export const PRODUCT: 'kumolys-substation' | 'kumolys-sublime' = SUBLIME
  ? 'kumolys-sublime'
  : 'kumolys-substation';

/** Format d'installation : décide comment la mise à jour est appliquée. */
export type UpdateKind = 'dmg' | 'mac-zip' | 'nsis' | 'appimage' | 'deb' | 'rpm';

export interface UpdateFile {
  name: string;
  platform: 'darwin' | 'win32' | 'linux';
  arch: 'x64' | 'arm64';
  kind: UpdateKind;
  size: number;
  /** Empreinte SHA-512 du fichier, en base64. */
  sha512: string;
}

export interface UpdateManifest {
  product: typeof PRODUCT;
  version: string;
  /** Date de publication (ISO 8601). */
  date: string;
  /** Nouveautés par langue (`fr` au minimum). */
  notes: Record<string, string>;
  files: UpdateFile[];
}

export class UpdateSignatureError extends Error {
  constructor(
    readonly step: 'manifest' | 'file',
    message: string,
  ) {
    super(message);
    this.name = 'UpdateSignatureError';
  }
}

/** Clé publique Ed25519 à partir de ses 32 octets bruts (en-tête SPKI ajouté). */
export function publicKeyFromRaw(base64: string): KeyObject {
  const raw = Buffer.from(base64, 'base64');
  if (raw.length !== 32) throw new Error('Clé Ed25519 : 32 octets attendus');
  const spki = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]);
  return createPublicKey({ key: spki, format: 'der', type: 'spki' });
}

/** Empreinte courte de la clé, affichée dans Préférences › Mises à jour. */
export function keyFingerprint(base64 = UPDATE_PUBLIC_KEY): string {
  const hash = createHash('sha256').update(Buffer.from(base64, 'base64')).digest('base64');
  return `ed25519:${hash.slice(0, 4)}…${hash.slice(12, 16)}`;
}

const FILE_KINDS: readonly UpdateKind[] = ['dmg', 'mac-zip', 'nsis', 'appimage', 'deb', 'rpm'];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * Vérifie la signature de `latest.json` puis son contenu. Toute anomalie lève
 * `UpdateSignatureError` : rien n'est proposé à la personne.
 */
export function verifyManifest(
  bytes: Uint8Array,
  signatureBase64: string,
  key: KeyObject = publicKeyFromRaw(UPDATE_PUBLIC_KEY),
): UpdateManifest {
  const signature = Buffer.from(signatureBase64.trim(), 'base64');
  let ok = false;
  try {
    ok = signature.length === 64 && verify(null, bytes, key, signature);
  } catch {
    ok = false;
  }
  if (!ok) throw new UpdateSignatureError('manifest', 'Signature de latest.json invalide');
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    throw new UpdateSignatureError('manifest', 'latest.json illisible');
  }
  const m = data as Partial<UpdateManifest>;
  const valid =
    m.product === PRODUCT &&
    typeof m.version === 'string' &&
    SEMVER.test(m.version) &&
    typeof m.date === 'string' &&
    !!m.notes &&
    typeof m.notes === 'object' &&
    Array.isArray(m.files) &&
    m.files.every(
      (f) =>
        !!f &&
        typeof f.name === 'string' &&
        /^[\w.-]+$/.test(f.name) &&
        ['darwin', 'win32', 'linux'].includes(f.platform) &&
        ['x64', 'arm64'].includes(f.arch) &&
        FILE_KINDS.includes(f.kind) &&
        Number.isSafeInteger(f.size) &&
        f.size > 0 &&
        typeof f.sha512 === 'string' &&
        Buffer.from(f.sha512, 'base64').length === 64,
    );
  if (!valid) throw new UpdateSignatureError('manifest', 'latest.json incomplet');
  return m as UpdateManifest;
}

/** Compare deux versions x.y.z : négatif si a < b. */
export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d) return d;
  }
  return 0;
}

/**
 * Fichier qui met à jour cette installation. macOS : l'archive .zip (le .dmg sert à la première
 * installation). Linux : le même format que l'installation en cours.
 */
export function pickFile(
  manifest: UpdateManifest,
  platform: string,
  arch: string,
  linuxKind: 'appimage' | 'deb' | 'rpm' = 'appimage',
): UpdateFile | undefined {
  const kind: UpdateKind | undefined =
    platform === 'darwin'
      ? 'mac-zip'
      : platform === 'win32'
        ? 'nsis'
        : platform === 'linux'
          ? linuxKind
          : undefined;
  return manifest.files.find((f) => f.platform === platform && f.arch === arch && f.kind === kind);
}

/** Vérifie la taille et l'empreinte SHA-512 d'un fichier téléchargé. */
export async function verifyFile(path: string, file: UpdateFile): Promise<void> {
  const hash = createHash('sha512');
  let size = 0;
  for await (const chunk of createReadStream(path)) {
    size += (chunk as Buffer).length;
    hash.update(chunk as Buffer);
  }
  if (size !== file.size || hash.digest('base64') !== file.sha512)
    throw new UpdateSignatureError('file', `Empreinte de ${file.name} différente de latest.json`);
}
