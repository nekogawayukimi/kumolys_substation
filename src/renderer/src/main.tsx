import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@kumolys-web/i18n';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import './desktop.css';
import { DesktopApp } from './DesktopApp';
import { installDesktopTexts, systemLanguage } from './language';
import { installOfflineFetch } from './offlineFetch';

installOfflineFetch();
installDesktopTexts();

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable.');
const lang = systemLanguage();

createRoot(root).render(
  <StrictMode>
    <LanguageProvider language={lang}>
      <DesktopApp />
    </LanguageProvider>
  </StrictMode>,
);
