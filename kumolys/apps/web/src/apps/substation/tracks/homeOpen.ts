import { baseName, parentPath, type FileEntry } from '@kumolys/shared';
import { writeBlobFile } from '../../../api';
import type { WindowFile } from '../../../desktop/windows';
import {
  assFile,
  baseOf,
  IMPORT_KEY,
  isSupName,
  newImportId,
  savePendingImport,
  type SourceRef,
} from './tracks';

/**
 * « Ouvrir… » de l'accueil avec une vidéo ou un .sup : un nouveau .ass est créé à côté et
 * s'ouvre dans l'éditeur, qui affiche alors les pistes de la vidéo (ou lit le PGS).
 *
 * Module léger : l'accueil est chargé par le bureau, hors de la page de l'éditeur.
 */
export async function openFromHome(entry: FileEntry): Promise<WindowFile> {
  const name = entry.name || baseName(entry.path);
  const source: SourceRef = { kind: 'kumolys', fileId: entry.id, name };
  const id = newImportId();
  savePendingImport(id, isSupName(name) ? { pgs: { source, index: null } } : { tracks: source });
  const title = baseOf(name);
  const created = await writeBlobFile(
    entry.space,
    `${parentPath(entry.path).replace(/\/+$/, '')}/${title}.ass`,
    new Blob([assFile(title, [], { [IMPORT_KEY]: id })], { type: 'text/plain' }),
    'rename',
  );
  return { space: created.space, path: created.path, name: created.name };
}
