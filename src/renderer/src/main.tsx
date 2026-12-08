import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@kumolys-web/i18n';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import './desktop.css';
import { DesktopApp } from './DesktopApp';
import { installSubstationHost } from './host';
import { installDesktopTexts, loadAppLanguage, useAppLanguage } from './language';
import { installOfflineFetch } from './offlineFetch';
import { installNativeMenus } from './nativeMenus';
import { PreferencesApp } from './Preferences';
import type { WindowContext } from '../../shared/ipc';

installOfflineFetch({ relay: true });
installDesktopTexts();
installNativeMenus();
installSubstationHost({ instance: false });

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
