// Outils communs aux fenêtres de gestion des scripts : lecture d'un fichier choisi, analyse,
// libellés de compatibilité.

import { MAX_SUBSTATION_SCRIPT_BYTES, type SubstationScriptMeta } from '@kumolys/shared';
import { inspectScript } from '../../../lua/inspect';
import { t } from '../../lib/i18n';

export const SCRIPT_ACCEPT = '.lua,.moon,text/x-lua';

/** Lit et analyse un fichier de script ; lève une erreur lisible. */
export async function readScriptFile(
  file: File,
): Promise<{ fileName: string; source: string; meta: SubstationScriptMeta }> {
  if (file.size > MAX_SUBSTATION_SCRIPT_BYTES) throw new Error(t('scripts.settings.tooBig'));
  const source = await file.text();
  const meta = await inspectScript(source, file.name);
  return { fileName: file.name, source, meta };
}

/** Ouvre le sélecteur de fichiers du système et rend le fichier choisi (ou null). */
export function pickScriptFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = SCRIPT_ACCEPT;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function compatLabel(compat: SubstationScriptMeta['compat']): string {
  return compat === 'compatible'
    ? t('scripts.compat.compatible')
    : compat === 'partial'
      ? t('scripts.compat.partial')
      : t('scripts.compat.incompatible');
}

export function compatColor(compat: SubstationScriptMeta['compat']): string {
  return compat === 'compatible' ? '#30a46c' : compat === 'partial' ? '#d9a21b' : '#e5484d';
}

export function compatNoteLabel(note: string): string {
  if (note.startsWith('error:'))
    return t('scripts.compat.error', { message: note.slice('error:'.length) });
  switch (note) {
    case 'process':
      return t('scripts.compat.process');
    case 'ffi':
      return t('scripts.compat.ffi');
    case 'depctrl':
      return t('scripts.compat.depctrl');
    case 'fileDialogs':
      return t('scripts.compat.fileDialogs');
    case 'filtersOnly':
      return t('scripts.compat.filtersOnly');
    case 'timeout':
      return t('scripts.compat.timeout');
    default:
      return note;
  }
}

export function scriptTitle(meta: SubstationScriptMeta, fileName: string): string {
  return meta.name || fileName;
}

export function extOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot) : '.lua';
}
