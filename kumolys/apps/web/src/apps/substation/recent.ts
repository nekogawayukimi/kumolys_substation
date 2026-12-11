import type { FileEntry } from '@kumolys/shared';
import type { WindowFile } from '../../desktop/windows';

/** Extensions que Substation ouvre (comme son entrée dans le registre des apps). */
export const SUBTITLE_EXTENSIONS = ['ass', 'ssa', 'srt', 'vtt', 'xml', 'ttml', 'ttml2', 'dfxp'];

export function isSubtitleName(name: string): boolean {
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase();
  return ext !== undefined && SUBTITLE_EXTENSIONS.includes(ext);
}

const KEY = 'kumolys.substation.recent';
const MAX = 20;

/** Un sous-titre récent : ouvert dans Substation sur cet appareil, ou modifié dans Fichiers. */
export interface RecentSubtitle extends WindowFile {
  /** Date ISO de la dernière ouverture ou modification. */
  at: string;
  /** Ouvert dans Substation (plutôt que seulement modifié dans Fichiers). */
  opened?: boolean;
}

export function readOpened(storage: Pick<Storage, 'getItem'> = localStorage): RecentSubtitle[] {
  try {
    const list = JSON.parse(storage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (x): x is RecentSubtitle =>
          typeof x === 'object' &&
          x !== null &&
          typeof (x as RecentSubtitle).space === 'string' &&
          typeof (x as RecentSubtitle).path === 'string' &&
          typeof (x as RecentSubtitle).name === 'string' &&
          typeof (x as RecentSubtitle).at === 'string',
      )
      .slice(0, MAX)
      .map((x) => ({ space: x.space, path: x.path, name: x.name, at: x.at, opened: true }));
  } catch {
    return [];
  }
}

/** Retient un sous-titre ouvert (en tête de liste). */
export function rememberOpened(
  file: WindowFile,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
  now = new Date(),
): void {
  try {
    const list = readOpened(storage).filter((x) => x.space !== file.space || x.path !== file.path);
    const entry: RecentSubtitle = {
      space: file.space,
      path: file.path,
      name: file.name,
      at: now.toISOString(),
    };
    storage.setItem(KEY, JSON.stringify([entry, ...list].slice(0, MAX)));
  } catch {
    // Stockage local indisponible : la liste reste celle du serveur.
  }
}

/** Retire un sous-titre de la liste (introuvable, supprimé). */
export function forgetOpened(
  file: Pick<WindowFile, 'space' | 'path'>,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
): void {
  try {
    const list = readOpened(storage).filter((x) => x.space !== file.space || x.path !== file.path);
    storage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Stockage local indisponible.
  }
}

/**
 * Liste de l'accueil : les sous-titres ouverts ici et ceux modifiés récemment dans Fichiers (par
 * soi ou un co-éditeur), sans doublon, le plus récent d'abord.
 */
export function mergeRecent(
  opened: RecentSubtitle[],
  modified: FileEntry[],
  limit = 12,
): RecentSubtitle[] {
  const byKey = new Map<string, RecentSubtitle>();
  for (const o of opened) byKey.set(`${o.space}|${o.path}`, o);
  for (const f of modified) {
    if (f.isDir || !isSubtitleName(f.name)) continue;
    const key = `${f.space}|${f.path}`;
    const known = byKey.get(key);
    if (!known) byKey.set(key, { space: f.space, path: f.path, name: f.name, at: f.mtime });
    else if (f.mtime > known.at) byKey.set(key, { ...known, name: f.name, at: f.mtime });
  }
  return [...byKey.values()]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, limit);
}
