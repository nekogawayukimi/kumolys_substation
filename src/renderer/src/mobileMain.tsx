import './mobileInstall';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@kumolys-web/i18n';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import '@kumolys-web/desktop-dialogs.css';
import './desktop.css';
import './mobile.css';
import './sublime.css';
import { refreshAll } from '../../mobile/bridge';
import { MobileApp } from './MobileApp';
import { systemLanguage } from './language';
import { installOfflineFetch } from './offlineFetch';
import { excludeBuiltinFonts } from '@kumolys-web/fonts/library';

// Fichiers de l'appareil : sans instance, les appels /api de l'éditeur échouent tout de suite.
installOfflineFetch();
// Kozuka Gothic n'est pas livrée (police commerciale, dépôt public).
excludeBuiltinFonts(['kozuka']);
// Instance jointe au démarrage = attestation des 6 mois renouvelée.
void refreshAll();

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable.');
createRoot(root).render(
  <StrictMode>
    <LanguageProvider language={systemLanguage()}>
      <MobileApp />
    </LanguageProvider>
  </StrictMode>,
);
