import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@kumolys-web/i18n';
import { configureRealtime } from '@kumolys-web/realtime';
import { SubstationPage } from '@kumolys-web/apps/substation/SubstationPage';
import '@kumolys-web/apps/substation/ui/styles/theme.css';
import '@kumolys-web/apps/substation/kumolys.css';
import '@kumolys-web/desktop-dialogs.css';
import './desktop.css';
import './sublime.css';
import type { InstanceFile, WindowContext } from '../../shared/ipc';
import { installSubstationHost } from './host';
import { installDesktopTexts, loadAppLanguage, useAppLanguage } from './language';
import { installNativeMenus } from './nativeMenus';

/**
 * Fenêtre d'un fichier d'une instance, en co-édition, avec le même éditeur que dans le
 * navigateur. Les fichiers des instances se parcourent dans l'accueil de l'app (Yukimi, 1.1.2) :
 * plus d'accueil du cloud dans une fenêtre à part.
 */
const bridge = window.kumolysDesktop;
installDesktopTexts();
installNativeMenus();
installSubstationHost({ instance: true });

function InstanceApp({ ctx }: { ctx: WindowContext }) {
  const file: InstanceFile | undefined = ctx.file;
  useEffect(() => {
    bridge.instanceFileShown(file ?? null);
    if (!file) {
      // Sans fichier : l'accueil de l'app montre les dossiers de l'instance.
      bridge.showHome();
      window.close();
    }
  }, [file]);
  if (!file) return null;
  return <SubstationPage space={file.space} path={file.path} name={file.name} />;
}

function Root({ ctx, language }: { ctx: WindowContext; language: string }) {
  return (
    <LanguageProvider language={useAppLanguage(language)}>
      <InstanceApp ctx={ctx} />
    </LanguageProvider>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable.');
void Promise.all([bridge.windowContext(), loadAppLanguage()]).then(([ctx, language]) => {
  if (ctx.origin) configureRealtime(ctx.origin);
  createRoot(root).render(
    <StrictMode>
      <Root ctx={ctx} language={language} />
    </StrictMode>,
  );
});
