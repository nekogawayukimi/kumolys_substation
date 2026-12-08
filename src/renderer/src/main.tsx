import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@kumolys-web/i18n';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import './desktop.css';
import { DesktopApp } from './DesktopApp';
import { installSubstationHost } from './host';
import { installDesktopTexts, systemLanguage } from './language';
import { installOfflineFetch } from './offlineFetch';
import { installNativeMenus } from './nativeMenus';
import { PreferencesApp } from './Preferences';

installOfflineFetch({ relay: true });
installDesktopTexts();
installNativeMenus();
installSubstationHost({ instance: false });

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable.');
const lang = systemLanguage();

void window.kumolysDesktop.windowContext().then((ctx) =>
  createRoot(root).render(
    <StrictMode>
      <LanguageProvider language={lang}>
        {ctx.kind === 'preferences' ? <PreferencesApp ctx={ctx} /> : <DesktopApp />}
      </LanguageProvider>
    </StrictMode>,
  ),
);
