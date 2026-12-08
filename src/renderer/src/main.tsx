import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@kumolys-web/i18n';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import './desktop.css';
import { DesktopApp } from './DesktopApp';
import { installOfflineFetch } from './offlineFetch';

installOfflineFetch();

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable.');
/** Langue du système : « zh-TW »/« zh-HK » → chinois traditionnel, autre « zh » → simplifié. */
function systemLanguage(): string {
  const tag = navigator.language;
  if (/^zh-(TW|HK|MO|Hant)/i.test(tag)) return 'zh-Hant';
  if (/^zh/i.test(tag)) return 'zh-Hans';
  return tag.split('-')[0] ?? 'fr';
}
const lang = systemLanguage();

createRoot(root).render(
  <StrictMode>
    <LanguageProvider language={lang}>
      <DesktopApp />
    </LanguageProvider>
  </StrictMode>,
);
