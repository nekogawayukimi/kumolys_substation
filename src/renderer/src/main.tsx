import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@kumolys-web/i18n';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import './desktop.css';
import './sublime.css';
import { DesktopApp } from './DesktopApp';
import { installSubstationHost } from './host';
import { installDesktopTexts, loadAppLanguage, useAppLanguage } from './language';
import { installOfflineFetch } from './offlineFetch';
import { installNativeMenus } from './nativeMenus';
import { PreferencesApp } from './Preferences';
import type { WindowContext } from '../../shared/ipc';
import { useUiStore } from '@kumolys-web/apps/substation/ui/state/uiStore';

installOfflineFetch({ relay: true });
installDesktopTexts();
installNativeMenus();
installSubstationHost({ instance: false });
// Réglages de l'éditeur changés dans une autre fenêtre (Préférences, « Ne plus afficher ce
// message ») : relus ici aussi.
window.addEventListener('storage', (e) => {
  if (e.key === 'moetomo-ui-preferences') void useUiStore.persist.rehydrate();
});

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable.');

function Root({ ctx, language }: { ctx: WindowContext; language: string }) {
  return (
    <LanguageProvider language={useAppLanguage(language)}>
      {ctx.kind === 'preferences' ? <PreferencesApp ctx={ctx} /> : <DesktopApp />}
    </LanguageProvider>
  );
}

void Promise.all([window.kumolysDesktop.windowContext(), loadAppLanguage()]).then(
  ([ctx, language]) =>
    createRoot(root).render(
      <StrictMode>
        <Root ctx={ctx} language={language} />
      </StrictMode>,
    ),
);
