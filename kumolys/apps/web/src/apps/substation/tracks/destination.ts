import { writeBlobFile } from '../../../api';
import { makeZip } from '../fonts/zip';
import { openDesktopLink } from '../hostBridge';
import { substationHost } from '../hostServices';
import { freeName } from './tracks';

/**
 * Où écrire les pistes extraites : un dossier de Kumolys, ou un dossier de l'appareil. Sur
 * l'appareil : l'app pour ordinateur écrit dans le dossier choisi ; dans le navigateur, Chrome
 * et Edge aussi (File System Access) ; ailleurs, les fichiers arrivent dans Téléchargements
 * (une archive .zip s'il y en a plusieurs).
 */
export type Destination =
  | { kind: 'kumolys'; space: string; dir: string; label: string }
  | { kind: 'host'; token: string; label: string }
  | { kind: 'browser'; handle: FileSystemDirectoryHandle; label: string }
  | { kind: 'download'; label: string };

export type Conflict = 'rename' | 'replace';

export interface OutputFile {
  name: string;
  data: Uint8Array;
}

interface DirectoryPickerWindow {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
    id?: string;
  }) => Promise<FileSystemDirectoryHandle>;
}

/** Le navigateur sait écrire dans un dossier choisi (Chrome, Edge). */
export function canPickBrowserFolder(): boolean {
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

/** Choix d'un dossier de l'appareil ; null si la personne annule. */
export async function pickDeviceFolder(near?: File): Promise<Destination | null> {
  const host = substationHost().tracks;
  if (host) {
    const picked = await host.chooseFolder(near);
    return picked ? { kind: 'host', token: picked.token, label: picked.label } : null;
  }
  const pick = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!pick) return { kind: 'download', label: '' };
  try {
    const handle = await pick.call(window, { mode: 'readwrite', id: 'substation-tracks' });
    return { kind: 'browser', handle, label: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

function joinPath(dir: string, name: string): string {
  return `${dir.replace(/\/+$/, '')}/${name}`;
}

function blobOf(data: Uint8Array): Blob {
  return new Blob([data.slice().buffer]);
}

async function exists(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

function download(name: string, data: Uint8Array): void {
  const url = URL.createObjectURL(blobOf(data));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Écrit un fichier ; rend le nom réellement écrit (« (2) » ajouté si le nom existait et que
 * `conflict` vaut « rename »).
 */
export async function writeOutput(
  dest: Destination,
  file: OutputFile,
  conflict: Conflict,
): Promise<string> {
  switch (dest.kind) {
    case 'kumolys': {
      const entry = await writeBlobFile(
        dest.space,
        joinPath(dest.dir, file.name),
        blobOf(file.data),
        conflict,
      );
      return entry.name;
    }
    case 'host': {
      const host = substationHost().tracks;
      if (!host) throw new Error('host');
      return host.write(dest.token, file.name, file.data, conflict);
    }
    case 'browser': {
      const taken = new Set<string>();
      let name = file.name;
      if (conflict === 'rename') {
        for (let i = 0; i < 1000 && (await exists(dest.handle, name)); i++) {
          taken.add(name);
          name = freeName(file.name, (n) => taken.has(n));
        }
      }
      const handle = await dest.handle.getFileHandle(name, { create: true });
      const w = await handle.createWritable();
      await w.write(blobOf(file.data));
      await w.close();
      return name;
    }
    case 'download':
      download(file.name, file.data);
      return file.name;
  }
}

/** Plusieurs fichiers vers Téléchargements : une seule archive. */
export function downloadZip(zipName: string, files: OutputFile[]): void {
  download(zipName, makeZip(files));
}

/** « Ouvrir le dossier » : Fichiers de Kumolys, ou explorateur de l'ordinateur. */
export function showDestination(dest: Destination): void {
  if (dest.kind === 'kumolys') openDesktopLink(`files:${dest.space}|${dest.dir}`);
  else if (dest.kind === 'host') substationHost().tracks?.showFolder(dest.token);
}

export function canShowDestination(dest: Destination): boolean {
  return dest.kind === 'kumolys' || dest.kind === 'host';
}
