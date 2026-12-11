import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { BesideMedia } from '../shared/ipc';

/**
 * Médias trouvés à côté d'un sous-titre (section projet des .ass, « Video File ») : la page
 * n'en reçoit qu'un identifiant aléatoire (« kumolys-host:<id> » une fois passé par le pont),
 * jamais le chemin, comme pour les fichiers choisis par la personne.
 */
const files = new Map<string, string>();

export const HOST_PREFIX = 'kumolys-host:';

export function hostFilePath(v: string): string | undefined {
  if (!v.startsWith(HOST_PREFIX)) return undefined;
  const file = files.get(v.slice(HOST_PREFIX.length));
  return file && existsSync(file) && statSync(file).isFile() ? file : undefined;
}

/** Chemin écrit dans la section (Aegisub : « / » ou « \\ », relatif ou absolu). */
function resolveBeside(subtitle: string, relative: string): string {
  const rel = process.platform === 'win32' ? relative : relative.replace(/\\/g, '/');
  return path.resolve(path.dirname(subtitle), rel);
}

/** Serveur d'un chemin réseau Windows (deux barres au début : serveur, partage…) ; null sinon. */
export function networkHost(p: string): string | null {
  // \\?\UNC\serveur\… : chemin réseau long ; \\?\C:\… : disque local.
  const unc = /^[\\/]{2}[?.][\\/]unc[\\/]([^\\/]+)/i.exec(p);
  if (unc) return unc[1]!.toLowerCase();
  if (/^[\\/]{2}[?.][\\/][a-z]:/i.test(p)) return null;
  const m = /^[\\/]{2}([^\\/]+)/.exec(p);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * Un .ass reçu d'ailleurs ne doit pas pouvoir faire ouvrir un chemin réseau (UNC, SMB) :
 * sous Windows, le simple fait de le lire envoie l'empreinte du mot de passe de la session à
 * ce serveur (audit de sécurité du 09/12/2026). Seul le serveur du sous-titre est accepté.
 */
export function besideAllowed(subtitle: string, file: string): boolean {
  const host = networkHost(file);
  return host === null || host === networkHost(subtitle);
}

export async function openBeside(subtitle: string, relative: unknown): Promise<BesideMedia> {
  if (typeof relative !== 'string' || !relative || relative.length > 4096)
    throw new Error('Chemin invalide.');
  const file = resolveBeside(subtitle, relative);
  if (!besideAllowed(subtitle, file))
    return { id: null, name: path.basename(file), lastModified: 0, searchedIn: path.dirname(file) };
  const name = path.basename(file);
  const searchedIn = path.dirname(file);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return { id: null, name, lastModified: 0, searchedIn };
  for (const [id, f] of files)
    if (f === file) return { id, name, lastModified: info.mtimeMs, searchedIn };
  const id = randomUUID();
  files.set(id, file);
  return { id, name, lastModified: info.mtimeMs, searchedIn };
}

/** Chemin de `media` relatif au dossier du sous-titre, avec des « / » comme Aegisub. */
export function relativeTo(subtitle: string, media: string): string {
  const rel = path.relative(path.dirname(subtitle), media);
  // Autre disque sous Windows : path.relative rend le chemin absolu.
  return rel.split(path.sep).join('/');
}

/**
 * Identifiant d'un fichier de l'ordinateur déjà choisi par la personne, pour une autre fenêtre
 * de l'app (piste ouverte dans un nouveau document, vidéo à charger) : même registre que les
 * médias trouvés à côté d'un sous-titre.
 */
export function shareFile(file: string): string {
  for (const [id, f] of files) if (f === file) return id;
  const id = randomUUID();
  files.set(id, file);
  return id;
}
