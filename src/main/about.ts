import { app, dialog, shell, type BrowserWindow } from 'electron';
import { PARTNER_URL, PRODUCT_NAME, REPOSITORY } from '../shared/edition';
import { mainLanguage, tr } from './texts';

/**
 * À propos de Kumolys SubLime (maquette 3 du 2026-12-10) : nom, version, description, groupe
 * Kumolys et partenariat avec Yuzuki, licences ; boutons vers le code source et le site de
 * Yuzuki, ouverts dans le navigateur du système.
 */
export async function showAbout(parent: BrowserWindow | null): Promise<void> {
  const options: Electron.MessageBoxOptions = {
    type: 'info',
    title: tr('À propos de {name}', { name: PRODUCT_NAME }),
    message: `${PRODUCT_NAME}\n${tr('Version {version}', { version: app.getVersion() })}`,
    detail: [
      tr(
        'Éditeur de sous-titres libre et gratuit pour ASS, SRT, WebVTT et TTML : calage sur la forme d’onde, Whisper, OCR et correcteur, le tout sur votre ordinateur.',
      ),
      tr(
        'Logiciel libre et open source développé par le groupe Kumolys, en partenariat avec Yuzuki (www.yuzuki.tv).',
      ),
      tr(
        'Licence AGPL-3.0. Inclut FFmpeg (LGPL), whisper.cpp (MIT), PaddleOCR (Apache-2.0) et LanguageTool (LGPL).',
      ),
      `© 2026 Kumolys · ${REPOSITORY.replace('https://', '')}`,
    ].join('\n\n'),
    buttons: ['OK', tr('Code source'), 'Yuzuki'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } = parent
    ? await dialog.showMessageBox(parent, options)
    : await dialog.showMessageBox(options);
  if (response === 1) await shell.openExternal(REPOSITORY);
  if (response === 2) await shell.openExternal(PARTNER_URL);
}

/** Guide d'utilisation du dépôt, en français ou en anglais selon la langue de l'app. */
export function guideUrl(): string {
  return `${REPOSITORY}/blob/main/docs/${mainLanguage() === 'fr' ? 'fr' : 'en'}/README.md`;
}
